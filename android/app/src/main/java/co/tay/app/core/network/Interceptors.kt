package co.tay.app.core.network

import co.tay.app.core.common.AppClock
import co.tay.app.core.security.TokenStore
import okhttp3.Authenticator
import okhttp3.Interceptor
import okhttp3.Request
import okhttp3.Response
import okhttp3.Route
import java.io.IOException
import javax.inject.Inject
import javax.inject.Singleton

private const val AUTH = "Authorization"

/** Paths that never carry a bearer token (login, register, OTP, refresh, password reset, logout). */
private fun Request.isAuthEndpoint() = url.encodedPath.contains("/auth/")

/**
 * Adds `Authorization: Bearer …` to API calls and refreshes the access token *before* sending when it is about to
 * expire, so the common case never produces a 401 round-trip. The tokens are never logged.
 */
@Singleton
class AuthInterceptor @Inject constructor(
    private val tokens: TokenStore,
    private val refresher: SessionRefresher,
    private val clock: AppClock,
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val original = chain.request()
        val builder = original.newBuilder().header("Accept", "application/json")
        if (original.isAuthEndpoint()) return chain.proceed(builder.build())

        var current = tokens.current()
        if (current != null && current.isStale(clock.nowMillis())) {
            val outcome = refresher.refresh(current.access)
            if (outcome is RefreshOutcome.Refreshed) current = outcome.tokens
            // On NetworkFailure we still try with the old token: the server may accept it and the 401 path retries.
        }
        current?.let { builder.header(AUTH, "Bearer ${it.access}") }
        return chain.proceed(builder.build())
    }
}

/**
 * Called by OkHttp on a 401. Exchanges the refresh token (serialised in [SessionRefresher]) and retries once with the
 * new access token. Gives up (returns null → the 401 reaches the caller) after one retry, or when the session is gone.
 */
@Singleton
class TokenAuthenticator @Inject constructor(private val refresher: SessionRefresher) : Authenticator {
    override fun authenticate(route: Route?, response: Response): Request? {
        val request = response.request
        if (request.isAuthEndpoint()) return null
        val sentToken = request.header(AUTH)?.removePrefix("Bearer ") ?: return null // public call: nothing to refresh
        if (responseCount(response) >= 2) return null
        return when (val outcome = refresher.refresh(sentToken)) {
            is RefreshOutcome.Refreshed -> request.newBuilder().header(AUTH, "Bearer ${outcome.tokens.access}").build()
            RefreshOutcome.NoSession, RefreshOutcome.Expired -> null
            // Don't sign the user out because the network dropped mid-refresh: surface it as a connectivity error.
            is RefreshOutcome.NetworkFailure -> throw IOException("Couldn't refresh the session", outcome.cause)
        }
    }

    private fun responseCount(response: Response): Int {
        var r: Response? = response
        var n = 1
        while (r?.priorResponse != null) { n++; r = r.priorResponse }
        return n
    }
}

/** Fails fast with [OfflineException] when the device has no network, or the developer "simulate offline" switch is on. */
@Singleton
class OfflineInterceptor @Inject constructor(private val monitor: NetworkMonitor) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        if (!monitor.canAttemptRequests()) throw OfflineException()
        return chain.proceed(chain.request())
    }
}
