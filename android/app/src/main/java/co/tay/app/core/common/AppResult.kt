package co.tay.app.core.common

import kotlinx.serialization.json.JsonElement

/** Why a request failed. Mirrors the server's ErrorCode plus the two client-side network conditions. */
enum class ErrorKind {
    Validation, Unauthenticated, Forbidden, NotFound, VersionConflict, Duplicate, InvalidOtp,
    RateLimited, AiUnavailable, ServiceUnavailable, Server, Network, Offline, Unexpected,
    /** 403 `SPEECH_CONSENT_REQUIRED`: the user has not allowed server speech transcription (show the consent dialog). */
    SpeechConsentRequired,
}

/**
 * The single error type every repository returns. Messages are safe to show to users.
 * [fields] carries per-field validation messages (HTTP 422), [current] the server copy on a 409 VERSION_CONFLICT.
 */
data class ApiError(
    val kind: ErrorKind,
    val message: String,
    val status: Int = 0,
    val code: String? = null,
    val fields: Map<String, String> = emptyMap(),
    val current: JsonElement? = null,
    val requestId: String? = null,
) {
    /** True when retrying later may succeed (used by the offline outbox). Same rule as the web `ApiError.retryable`. */
    val retryable: Boolean
        get() = !isSpeechQuotaExceeded && !isIncomeUnavailable && (
            kind == ErrorKind.Offline || kind == ErrorKind.Network || kind == ErrorKind.Server ||
                kind == ErrorKind.RateLimited || kind == ErrorKind.ServiceUnavailable || status >= 500
            )

    /** 429 `SPEECH_QUOTA_EXCEEDED`: the monthly transcription cap. A [ErrorKind.RateLimited] that waiting will not fix. */
    val isSpeechQuotaExceeded: Boolean get() = code == ApiError.SPEECH_QUOTA_EXCEEDED

    /** `/income*` answered 404 (older server) or 503 FEATURE_UNAVAILABLE (database not migrated): income can't be used here. */
    val isIncomeUnavailable: Boolean get() = code == INCOME_UNAVAILABLE

    val isConnectivity: Boolean get() = kind == ErrorKind.Offline || kind == ErrorKind.Network

    fun fieldError(vararg names: String): String? = names.firstNotNullOfOrNull { fields[it] }

    companion object {
        const val INCOME_UNAVAILABLE = "INCOME_UNAVAILABLE"
        const val INCOME_UNAVAILABLE_MESSAGE = "Income isn't available on this server yet"
        const val SPEECH_QUOTA_EXCEEDED = "SPEECH_QUOTA_EXCEEDED"
        const val SPEECH_CONSENT_REQUIRED = "SPEECH_CONSENT_REQUIRED"
    }
}

sealed interface AppResult<out T> {
    data class Success<T>(val value: T) : AppResult<T>
    data class Failure(val error: ApiError) : AppResult<Nothing>
}

inline fun <T, R> AppResult<T>.map(transform: (T) -> R): AppResult<R> = when (this) {
    is AppResult.Success -> AppResult.Success(transform(value))
    is AppResult.Failure -> this
}

inline fun <T> AppResult<T>.onSuccess(block: (T) -> Unit): AppResult<T> {
    if (this is AppResult.Success) block(value)
    return this
}

inline fun <T> AppResult<T>.onFailure(block: (ApiError) -> Unit): AppResult<T> {
    if (this is AppResult.Failure) block(error)
    return this
}

fun <T> AppResult<T>.getOrNull(): T? = (this as? AppResult.Success)?.value
fun <T> AppResult<T>.errorOrNull(): ApiError? = (this as? AppResult.Failure)?.error

fun <T> T.asSuccess(): AppResult<T> = AppResult.Success(this)
fun ApiError.asFailure(): AppResult<Nothing> = AppResult.Failure(this)

/** What a screen shows while it loads remote data. Immutable; ViewModels expose it as StateFlow. */
sealed interface Loadable<out T> {
    data object Loading : Loadable<Nothing>
    data class Content<T>(val data: T, val refreshing: Boolean = false, val fromCache: Boolean = false) : Loadable<T>
    data class Failed(val error: ApiError) : Loadable<Nothing>
}

val <T> Loadable<T>.dataOrNull: T? get() = (this as? Loadable.Content)?.data
