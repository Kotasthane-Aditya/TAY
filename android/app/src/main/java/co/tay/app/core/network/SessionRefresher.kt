package co.tay.app.core.network

import co.tay.app.core.common.AppClock
import co.tay.app.core.security.TokenStore
import co.tay.app.core.security.Tokens
import co.tay.app.core.security.parseExpiryMillis
import co.tay.app.data.remote.dto.RefreshRequest
import co.tay.app.data.remote.dto.RefreshResponse
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import okhttp3.Call
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.locks.ReentrantLock
import javax.inject.Inject
import javax.inject.Named
import javax.inject.Singleton
import kotlin.concurrent.withLock

sealed interface SessionEvent {
    /** The refresh token was rejected (expired, revoked or already used): the user must sign in again. */
    data object Expired : SessionEvent
}

sealed interface RefreshOutcome {
    data class Refreshed(val tokens: Tokens) : RefreshOutcome
    data object NoSession : RefreshOutcome
    data object Expired : RefreshOutcome
    data class NetworkFailure(val cause: IOException) : RefreshOutcome
}

/**
 * The only place the refresh token is exchanged.
 *
 * Refresh tokens are **single-use and rotated** by the server (`/auth/refresh` revokes the one presented). If two
 * requests refreshed in parallel, the second would present an already-revoked token and sign the user out. So:
 *  - refreshing is serialised behind one lock;
 *  - a caller passes the access token it *used*; if the stored token already differs, another thread refreshed while
 *    this one waited, and the stored tokens are returned without a second network call;
 *  - the rotated pair is persisted before the lock is released.
 *
 * Only a definitive rejection (401/403/400 from the refresh endpoint) clears the session. A network failure leaves the
 * session intact so the user can keep working offline and retry later.
 */
@Singleton
class SessionRefresher @Inject constructor(
    private val tokenStore: TokenStore,
    private val clock: AppClock,
    private val json: Json,
    @Named("refresh") private val refreshClient: Call.Factory,
    @Named("baseUrl") private val baseUrl: String,
) {
    private val lock = ReentrantLock()
    private val _events = MutableSharedFlow<SessionEvent>(extraBufferCapacity = 4)
    val events: SharedFlow<SessionEvent> = _events.asSharedFlow()

    fun refresh(staleAccessToken: String?): RefreshOutcome = lock.withLock {
        val current = tokenStore.current() ?: return RefreshOutcome.NoSession
        if (staleAccessToken != null && current.access != staleAccessToken && !current.isStale(clock.nowMillis())) {
            return RefreshOutcome.Refreshed(current)
        }
        val body = json.encodeToString(RefreshRequest(current.refresh))
            .toRequestBody("application/json".toMediaType())
        val request = Request.Builder().url(baseUrl + "auth/refresh").post(body).header("Accept", "application/json").build()
        try {
            refreshClient.newCall(request).execute().use { response ->
                when {
                    response.isSuccessful -> {
                        val parsed = json.decodeFromString<RefreshResponse>(response.body.string())
                        val next = Tokens(parsed.accessToken, parsed.refreshToken, parseExpiryMillis(parsed.expiresAt))
                        tokenStore.saveBlocking(next)
                        RefreshOutcome.Refreshed(next)
                    }
                    response.code in 400..403 -> {
                        tokenStore.clearBlocking()
                        _events.tryEmit(SessionEvent.Expired)
                        RefreshOutcome.Expired
                    }
                    else -> RefreshOutcome.NetworkFailure(IOException("Refresh failed (${response.code})"))
                }
            }
        } catch (e: IOException) {
            RefreshOutcome.NetworkFailure(e)
        }
    }

    /** Called by the app when it learns the session is dead for another reason (e.g. a 401 on `/me`). */
    fun notifyExpired() {
        tokenStore.clearBlocking()
        _events.tryEmit(SessionEvent.Expired)
    }
}
