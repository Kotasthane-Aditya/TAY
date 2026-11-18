package co.tay.app.core.session

import co.tay.app.core.common.ApplicationScope
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.common.IoDispatcher
import co.tay.app.core.network.ApiErrors
import co.tay.app.core.network.SessionEvent
import co.tay.app.core.network.SessionRefresher
import co.tay.app.core.security.TokenStore
import co.tay.app.core.security.Tokens
import co.tay.app.core.security.parseExpiryMillis
import co.tay.app.data.local.TayDatabase
import co.tay.app.data.remote.api.AuthApi
import co.tay.app.data.remote.dto.AuthSession
import co.tay.app.data.remote.dto.LogoutRequest
import co.tay.app.domain.model.Organization
import co.tay.app.domain.model.User
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import javax.inject.Inject
import javax.inject.Singleton

enum class SignOutReason { SessionExpired, UserRequested }

sealed interface SessionState {
    /** App just started; tokens are being loaded and the profile fetched. Show the splash. */
    data object Booting : SessionState
    data class Anonymous(val reason: SignOutReason? = null) : SessionState
    data class Authenticated(val user: User, val organization: Organization?) : SessionState
}

@Serializable private data class CachedProfile(val user: User, val organization: Organization? = null)

/**
 * Owns "who is signed in" (web `authStore`). Every screen reads [state]; navigation reacts to it, so a dead session
 * from *anywhere* (refresh rejected, `/me` 401) lands on the login screen without each screen handling it.
 *
 * Data policy (matches the web): a session that merely *expires* keeps the offline outbox so nothing the user typed is
 * lost; an explicit sign-out, or signing in as a *different* user, wipes all device-local data so one person's queue is
 * never synced under another account.
 */
@Singleton
class SessionManager @Inject constructor(
    private val tokenStore: TokenStore,
    private val refresher: SessionRefresher,
    private val authApi: AuthApi,
    private val db: TayDatabase,
    private val kv: LocalKv,
    private val json: Json,
    @ApplicationScope private val scope: CoroutineScope,
    @IoDispatcher private val io: CoroutineDispatcher,
) {
    private val _state = MutableStateFlow<SessionState>(SessionState.Booting)
    val state: StateFlow<SessionState> = _state.asStateFlow()

    val user: StateFlow<User?> get() = userFlow
    private val userFlow = MutableStateFlow<User?>(null)
    val organizationFlow = MutableStateFlow<Organization?>(null)

    val currentUser: User? get() = userFlow.value
    val isAuthenticated: Boolean get() = _state.value is SessionState.Authenticated

    init {
        scope.launch {
            refresher.events.collect { if (it is SessionEvent.Expired) onExpired() }
        }
    }

    /** Loads tokens, then confirms them with `/me`. Offline start falls back to the cached profile. */
    suspend fun bootstrap() {
        tokenStore.load()
        if (tokenStore.current() == null) { publish(SessionState.Anonymous()); return }
        try {
            val me = authApi.me()
            setUser(me.user, me.organization)
        } catch (e: Throwable) {
            val err = ApiErrors.fromThrowable(e)
            val cached = tokenStore.loadProfile()?.let { runCatching { json.decodeFromString<CachedProfile>(it) }.getOrNull() }
            when {
                err.retryable && cached != null -> setUser(cached.user, cached.organization, persist = false)
                err.kind == ErrorKind.Unauthenticated -> { tokenStore.clear(); publish(SessionState.Anonymous(SignOutReason.SessionExpired)) }
                // Offline with no cached profile, or a transient server error: stay signed out of the UI but keep tokens.
                else -> publish(SessionState.Anonymous())
            }
        }
    }

    /** Called after login / OTP verification / onboarding hand back a session. */
    suspend fun acceptSession(session: AuthSession) {
        val previousOwner = kv.getString(OWNER_KEY)
        if (previousOwner != null && previousOwner != session.user.id) wipeLocalData()
        kv.putString(OWNER_KEY, session.user.id)
        tokenStore.save(Tokens(session.accessToken, session.refreshToken, parseExpiryMillis(session.expiresAt)))
        setUser(session.user, session.organization)
    }

    suspend fun setUser(user: User, organization: Organization?, persist: Boolean = true) {
        if (persist) tokenStore.saveProfile(json.encodeToString(CachedProfile(user, organization)))
        publish(SessionState.Authenticated(user, organization))
    }

    suspend fun setOrganization(organization: Organization) {
        val u = userFlow.value ?: return
        setUser(u, organization)
    }

    /** Explicit sign-out: revoke the refresh token (best effort), wipe local data, clear the profile. */
    suspend fun signOut() {
        val refresh = tokenStore.current()?.refresh
        runCatching { authApi.logout(LogoutRequest(refresh)) } // best effort: offline sign-out must still work
        tokenStore.clear()
        wipeLocalData()
        publish(SessionState.Anonymous(SignOutReason.UserRequested))
    }

    private suspend fun onExpired() {
        if (_state.value is SessionState.Authenticated || _state.value is SessionState.Booting) {
            publish(SessionState.Anonymous(SignOutReason.SessionExpired))
        }
    }

    private suspend fun wipeLocalData() = withContext(io) {
        db.clearAllTables()
    }

    private fun publish(state: SessionState) {
        _state.value = state
        userFlow.value = (state as? SessionState.Authenticated)?.user
        organizationFlow.value = (state as? SessionState.Authenticated)?.organization
    }

    companion object { private const val OWNER_KEY = "ownerUserId" }
}

val StateFlow<SessionState>.userOrNull get() = map { (it as? SessionState.Authenticated)?.user }.distinctUntilChanged()
