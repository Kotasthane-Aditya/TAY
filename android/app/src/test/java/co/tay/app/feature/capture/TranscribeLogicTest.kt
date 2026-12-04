package co.tay.app.feature.capture

import co.tay.app.core.common.ApiError
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.network.ApiErrors
import co.tay.app.core.voice.StopReason
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TranscribeLogicTest {
    private fun err(status: Int, code: String, message: String = "m", fields: String = "") =
        ApiErrors.fromResponse(status, """{"error":{"code":"$code","message":"$message"$fields}}""")

    @Test fun `consent required opens the dialog`() {
        val n = TranscribeLogic.noticeFor(err(403, "SPEECH_CONSENT_REQUIRED"), "auto")
        assertTrue(n.consentRequired)
    }

    @Test fun `quota exceeded explains and offers no retry, dictation only for an explicit language`() {
        val auto = TranscribeLogic.noticeFor(err(429, "SPEECH_QUOTA_EXCEEDED"), "auto")
        assertFalse(auto.canRetry); assertFalse(auto.offerDictation); assertTrue(auto.quotaExceeded)
        val mr = TranscribeLogic.noticeFor(err(429, "SPEECH_QUOTA_EXCEEDED"), "mr-IN")
        assertFalse(mr.canRetry); assertTrue(mr.offerDictation)
        assertTrue(mr.message.contains("allowance"))
    }

    @Test fun `rate limited can be retried but is not quota`() {
        val n = TranscribeLogic.noticeFor(err(429, "RATE_LIMITED"), "hi-IN")
        assertTrue(n.canRetry); assertFalse(n.quotaExceeded)
        assertTrue(n.message.contains("Wait a moment"))
    }

    @Test fun `unsupported language points to another language or the device`() {
        val n = TranscribeLogic.noticeFor(err(422, "VALIDATION_FAILED", fields = ""","fields":{"language":"Unsupported"}"""), "ta-IN")
        assertFalse(n.canRetry); assertTrue(n.offerDictation)
        val auto = TranscribeLogic.noticeFor(err(422, "VALIDATION_FAILED", fields = ""","fields":{"language":"Unsupported"}"""), "auto")
        assertFalse(auto.offerDictation)
    }

    @Test fun `bad audio shows the server message without retry`() {
        val n = TranscribeLogic.noticeFor(err(422, "VALIDATION_FAILED", fields = ""","fields":{"audio":"No speech detected"}"""), "auto")
        assertEquals("No speech detected", n.message)
        assertFalse(n.canRetry)
    }

    @Test fun `unavailable, offline and network keep the audio for retry and offer dictation for explicit languages`() {
        val unavailable = TranscribeLogic.noticeFor(err(503, "AI_UNAVAILABLE"), "mr-IN")
        assertTrue(unavailable.canRetry); assertTrue(unavailable.offerDictation)
        assertTrue(TranscribeLogic.noticeFor(err(503, "AI_UNAVAILABLE"), "auto").let { it.canRetry && !it.offerDictation })
        assertTrue(TranscribeLogic.noticeFor(ApiError(ErrorKind.Offline, "off"), "hi-IN").canRetry)
        assertTrue(TranscribeLogic.noticeFor(ApiError(ErrorKind.Network, "net"), "hi-IN").canRetry)
        assertTrue(TranscribeLogic.noticeFor(err(500, "INTERNAL"), "hi-IN").canRetry)
    }

    @Test fun `merge appends, and replaces the previous chunk of the same audio`() {
        assertEquals("hello", TranscribeLogic.merge("", null, "hello"))
        assertEquals("one two", TranscribeLogic.merge("one", null, "two"))
        assertEquals("typed first. मराठी text", TranscribeLogic.merge("typed first. wrong text", "wrong text", "मराठी text"))
        // the user edited the chunk: do not delete their text, append
        assertEquals("edited text new", TranscribeLogic.merge("edited text", "wrong", "new"))
        assertEquals("a b", TranscribeLogic.merge("a  ", "", "b"))
    }

    @Test fun `stop notices`() {
        assertNull(TranscribeLogic.stopNotice(StopReason.User))
        assertTrue(TranscribeLogic.stopNotice(StopReason.TimeLimit)!!.contains("2-minute"))
        assertTrue(TranscribeLogic.stopNotice(StopReason.Interrupted)!!.contains("interrupted"))
        assertTrue(TranscribeLogic.stopNotice(StopReason.Lifecycle)!!.contains("background"))
        assertEquals("00:12 / 02:00", TranscribeLogic.clockWithLimit(12_400, 120_000))
    }
}
