package co.tay.app.core.network

import co.tay.app.core.common.ErrorKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.net.SocketTimeoutException
import java.net.UnknownHostException

class ApiErrorsTest {
    @Test fun `422 validation keeps field messages`() {
        val e = ApiErrors.fromResponse(422, """{"error":{"code":"VALIDATION_FAILED","message":"Please fix the highlighted fields","fields":{"email":"Enter a valid email","password":"Use at least 8 characters"},"requestId":"r1"}}""")
        assertEquals(ErrorKind.Validation, e.kind)
        assertEquals("Enter a valid email", e.fields["email"])
        assertEquals("Use at least 8 characters", e.fieldError("password"))
        assertEquals("r1", e.requestId)
        assertFalse(e.retryable)
    }

    @Test fun `409 version conflict carries the server copy`() {
        val e = ApiErrors.fromResponse(409, """{"error":{"code":"VERSION_CONFLICT","message":"changed","current":{"id":"t1","version":7}}}""")
        assertEquals(ErrorKind.VersionConflict, e.kind)
        assertNotNull(e.current)
        assertFalse(e.retryable)
    }

    @Test fun `duplicate, otp and permission codes`() {
        assertEquals(ErrorKind.Duplicate, ApiErrors.fromResponse(409, """{"error":{"code":"DUPLICATE","message":"x"}}""").kind)
        assertEquals(ErrorKind.InvalidOtp, ApiErrors.fromResponse(400, """{"error":{"code":"INVALID_OTP","message":"Incorrect code"}}""").kind)
        assertEquals(ErrorKind.Forbidden, ApiErrors.fromResponse(403, """{"error":{"code":"FORBIDDEN","message":"no"}}""").kind)
    }

    @Test fun `429 and 5xx are retryable, 503 service unavailable too`() {
        assertTrue(ApiErrors.fromResponse(429, """{"error":{"code":"RATE_LIMITED","message":"slow down"}}""").retryable)
        assertTrue(ApiErrors.fromResponse(500, """{"error":{"code":"INTERNAL","message":"oops"}}""").retryable)
        assertTrue(ApiErrors.fromResponse(503, """{"error":{"code":"SERVICE_UNAVAILABLE","message":"email"}}""").retryable)
    }

    @Test fun `non JSON bodies and unknown shapes degrade gracefully`() {
        val e = ApiErrors.fromResponse(502, "<html>Bad gateway</html>")
        assertEquals(ErrorKind.Server, e.kind)
        assertTrue(e.message.isNotBlank())
        assertEquals(ErrorKind.NotFound, ApiErrors.fromResponse(404, null).kind)
    }

    @Test fun `connectivity failures are classified`() {
        assertEquals(ErrorKind.Offline, ApiErrors.fromThrowable(OfflineException()).kind)
        assertEquals(ErrorKind.Network, ApiErrors.fromThrowable(SocketTimeoutException()).kind)
        assertEquals(ErrorKind.Network, ApiErrors.fromThrowable(UnknownHostException()).kind)
        assertTrue(ApiErrors.fromThrowable(IOException("boom")).isConnectivity)
        assertEquals(ErrorKind.Unexpected, ApiErrors.fromThrowable(kotlinx.serialization.SerializationException("bad")).kind)
    }
}
