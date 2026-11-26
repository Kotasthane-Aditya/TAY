package co.tay.app.core.network

import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import retrofit2.HttpException
import java.io.IOException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import javax.net.ssl.SSLException
import co.tay.app.core.i18n.tr

/** Thrown by [OfflineInterceptor] so "you are offline" is distinguishable from a flaky connection. */
class OfflineException(message: String = tr("You are offline")) : IOException(message)

object ApiErrors {
    private val lenient = Json { ignoreUnknownKeys = true; isLenient = true }

    /** Maps a non-2xx response (status + raw body) to an [ApiError] using the server's `{error:{...}}` envelope. */
    fun fromResponse(status: Int, body: String?): ApiError {
        val env: JsonObject? = runCatching { body?.let { lenient.parseToJsonElement(it).jsonObject["error"]?.jsonObject } }.getOrNull()
        val code = env?.get("code")?.jsonPrimitive?.contentOrNull
        val message = env?.get("message")?.jsonPrimitive?.contentOrNull
        val fields = env?.get("fields")?.let { runCatching { it.jsonObject.mapValues { (_, v) -> v.jsonPrimitive.content } }.getOrNull() }.orEmpty()
        val current: JsonElement? = env?.get("current")
        val requestId = env?.get("requestId")?.jsonPrimitive?.contentOrNull
        val kind = when (code) {
            "VALIDATION_FAILED" -> ErrorKind.Validation
            "UNAUTHENTICATED" -> ErrorKind.Unauthenticated
            "FORBIDDEN" -> ErrorKind.Forbidden
            "NOT_FOUND" -> ErrorKind.NotFound
            "VERSION_CONFLICT" -> ErrorKind.VersionConflict
            "DUPLICATE" -> ErrorKind.Duplicate
            "INVALID_OTP" -> ErrorKind.InvalidOtp
            "RATE_LIMITED" -> ErrorKind.RateLimited
            "AI_UNAVAILABLE" -> ErrorKind.AiUnavailable
            ApiError.SPEECH_CONSENT_REQUIRED -> ErrorKind.SpeechConsentRequired
            ApiError.SPEECH_QUOTA_EXCEEDED -> ErrorKind.RateLimited
            "SERVICE_UNAVAILABLE" -> ErrorKind.ServiceUnavailable
            else -> when {
                status == 401 -> ErrorKind.Unauthenticated
                status == 403 -> ErrorKind.Forbidden
                status == 404 -> ErrorKind.NotFound
                status == 409 -> ErrorKind.Duplicate
                status == 422 || status == 400 -> ErrorKind.Validation
                status == 429 -> ErrorKind.RateLimited
                status == 503 -> ErrorKind.ServiceUnavailable
                status >= 500 -> ErrorKind.Server
                else -> ErrorKind.Unexpected
            }
        }
        return ApiError(kind, message ?: defaultMessage(kind, status), status, code, fields, current, requestId)
    }

    fun fromThrowable(t: Throwable): ApiError = when (t) {
        is HttpException -> fromResponse(t.code(), runCatching { t.response()?.errorBody()?.string() }.getOrNull())
        is OfflineException -> ApiError(ErrorKind.Offline, tr("You are offline"))
        is SocketTimeoutException -> ApiError(ErrorKind.Network, tr("The server took too long to respond. Please try again."))
        is UnknownHostException -> ApiError(ErrorKind.Network, tr("Can't reach the server. Check your connection."))
        is SSLException -> ApiError(ErrorKind.Network, tr("Couldn't establish a secure connection to the server."))
        is IOException -> ApiError(ErrorKind.Network, tr("Network error. Check your connection."))
        is SerializationException, is IllegalArgumentException -> ApiError(ErrorKind.Unexpected, tr("The server sent an unexpected response."))
        else -> ApiError(ErrorKind.Unexpected, t.message?.takeIf { it.isNotBlank() } ?: tr("Something went wrong."))
    }

    private fun defaultMessage(kind: ErrorKind, status: Int) = when (kind) {
        ErrorKind.Unauthenticated -> tr("Your session has expired. Please sign in again.")
        ErrorKind.Forbidden -> tr("You don't have permission to do this.")
        ErrorKind.NotFound -> tr("We couldn't find that.")
        ErrorKind.RateLimited -> tr("Too many attempts. Please wait a minute and try again.")
        ErrorKind.SpeechConsentRequired -> tr("Allow voice transcription to use this feature.")
        ErrorKind.ServiceUnavailable -> tr("This service is temporarily unavailable.")
        ErrorKind.Server -> tr("The server ran into a problem. Please try again.")
        else -> tr("Request failed ({status})", "status" to status)
    }
}

/**
 * Runs a Retrofit call and converts every failure into an [AppResult.Failure]. Cancellation is rethrown so structured
 * concurrency keeps working; nothing else is swallowed.
 */
suspend inline fun <T> safeApiCall(crossinline block: suspend () -> T): AppResult<T> = try {
    AppResult.Success(block())
} catch (e: CancellationException) {
    throw e
} catch (e: Throwable) {
    AppResult.Failure(ApiErrors.fromThrowable(e))
}
