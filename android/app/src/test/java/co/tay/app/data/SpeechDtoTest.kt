package co.tay.app.data

import co.tay.app.core.network.TayJson
import co.tay.app.data.remote.dto.SpeechConfig
import co.tay.app.data.remote.dto.SpeechConsent
import co.tay.app.data.remote.dto.SpeechConsentRequest
import co.tay.app.data.remote.dto.TranscribeResponse
import kotlinx.serialization.encodeToString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Every response variant of the multilingual voice contract (§3-5), plus forward compatibility. */
class SpeechDtoTest {
    private fun transcribe(json: String) = TayJson.decodeFromString<TranscribeResponse>(json)

    @Test fun `full transcribe success`() {
        val r = transcribe(
            """{"transcript":"उद्या morning 10 वाजता client meeting ठेव.","language":"mr-IN","detectedLanguage":"mr-IN","requestedLanguage":"auto",
            "languageUncertain":false,"suggestedLanguage":"hi-IN","possiblyIncomplete":false,"transcriptionProvider":"gemini",
            "transcriptionModel":"gemini-3.5-transcribe","processingStatus":"completed","durationMs":6400}""",
        )
        assertEquals("उद्या morning 10 वाजता client meeting ठेव.", r.transcript)
        assertEquals("mr-IN", r.language); assertEquals("mr-IN", r.detectedLanguage); assertEquals("auto", r.requestedLanguage)
        assertFalse(r.languageUncertain); assertEquals("hi-IN", r.suggestedLanguage); assertFalse(r.possiblyIncomplete)
        assertEquals("gemini", r.transcriptionProvider); assertEquals("gemini-3.5-transcribe", r.transcriptionModel)
        assertEquals("completed", r.processingStatus); assertEquals(6400L, r.durationMs)
        assertNull(r.confidence)
    }

    @Test fun `explicit language answer has no detectedLanguage`() {
        val r = transcribe("""{"transcript":"buy milk","language":"en-IN","requestedLanguage":"en-IN","processingStatus":"completed","durationMs":2100}""")
        assertNull(r.detectedLanguage); assertEquals("en-IN", r.language)
        assertFalse(r.languageUncertain); assertFalse(r.possiblyIncomplete); assertNull(r.suggestedLanguage)
    }

    @Test fun `uncertain, incomplete and suggestion variants`() {
        val u = transcribe("""{"transcript":"मला उद्या","language":"","languageUncertain":true,"possiblyIncomplete":true,"durationMs":5000}""")
        assertTrue(u.languageUncertain); assertTrue(u.possiblyIncomplete); assertEquals("", u.language); assertNull(u.detectedLanguage)
        val s = transcribe("""{"transcript":"kal meeting hai","language":"en-IN","suggestedLanguage":"hi-IN"}""")
        assertEquals("hi-IN", s.suggestedLanguage)
    }

    @Test fun `legacy hint echo with a fixed confidence still decodes`() {
        val r = transcribe("""{"transcript":"buy milk","language":"en-IN","confidence":0.9,"durationMs":0,"transcriptionProvider":"client","processingStatus":"client_transcript"}""")
        assertEquals(0.9, r.confidence!!, 0.0)
        assertEquals("client", r.transcriptionProvider); assertEquals("client_transcript", r.processingStatus)
    }

    @Test fun `old minimal shape and unknown fields are tolerated`() {
        val r = transcribe("""{"transcript":"hi","language":"en-IN","durationMs":10,"somethingNew":{"a":1},"words":[1,2,3]}""")
        assertEquals("hi", r.transcript)
        val empty = transcribe("{}")
        assertEquals("", empty.transcript); assertNull(empty.confidence)
    }

    @Test fun `nulls in optional fields decode as absent`() {
        val r = transcribe("""{"transcript":"x","language":null,"detectedLanguage":null,"suggestedLanguage":null,"confidence":null,"languageUncertain":null,"durationMs":null}""")
        assertNull(r.detectedLanguage); assertNull(r.suggestedLanguage); assertNull(r.confidence)
        assertFalse(r.languageUncertain); assertEquals("", r.language); assertEquals(0L, r.durationMs)
    }

    // ---------------------------------------------------------------- config

    private fun config(json: String) = TayJson.decodeFromString<SpeechConfig>(json)

    @Test fun `config enabled with granted consent`() {
        val c = config(
            """{"enabled":true,"reason":null,"provider":"gemini","model":"gemini-3.5-transcribe","languages":["auto","en-IN","hi-IN","mr-IN"],
            "limits":{"maxDurationSeconds":120,"maxUploadBytes":10485760},
            "consent":{"required":true,"version":"2026-11-v1","status":"granted","grantedAt":"2026-11-18T10:00:00.000Z",
            "disclosure":{"title":"Allow voice transcription?","body":"Recordings are sent to Google's Gemini.","bullets":["Not stored","Withdraw any time"]}}}""",
        )
        assertTrue(c.enabled); assertNull(c.reason); assertEquals("gemini", c.provider)
        assertEquals(listOf("auto", "en-IN", "hi-IN", "mr-IN"), c.languages)
        assertEquals(120, c.limits.maxDurationSeconds); assertEquals(10_485_760L, c.limits.maxUploadBytes)
        assertTrue(c.consent.granted); assertTrue(c.consent.satisfied); assertEquals("2026-11-v1", c.consent.version)
        assertEquals("2026-11-18T10:00:00.000Z", c.consent.grantedAt)
        assertEquals(2, c.consent.disclosure.bullets.size); assertEquals("Allow voice transcription?", c.consent.disclosure.title)
    }

    @Test fun `config not granted, withdrawn and disabled reasons`() {
        val ng = config("""{"enabled":true,"consent":{"required":true,"version":"v","status":"not_granted","disclosure":{"title":"t","body":"b","bullets":[]}}}""")
        assertFalse(ng.consent.granted); assertFalse(ng.consent.satisfied); assertNull(ng.consent.grantedAt)
        val w = config("""{"enabled":true,"consent":{"required":true,"version":"v","status":"withdrawn","disclosure":{}}}""")
        assertEquals(SpeechConsent.WITHDRAWN, w.consent.status); assertFalse(w.consent.satisfied)
        for (reason in listOf("disabled", "not_configured", "consent_storage_unavailable")) {
            val d = config("""{"enabled":false,"reason":"$reason","provider":"none","languages":[],"consent":{"required":true,"version":"v","status":"not_granted","disclosure":{"title":"t","body":"b","bullets":[]}}}""")
            assertFalse(d.enabled); assertEquals(reason, d.reason)
        }
    }

    @Test fun `config tolerates missing parts and unknown fields`() {
        val c = config("""{"enabled":true,"future":{"x":1}}""")
        assertTrue(c.enabled); assertEquals(120, c.limits.maxDurationSeconds); assertTrue(c.languages.isEmpty())
        assertEquals(SpeechConsent.NOT_GRANTED, c.consent.status)
        assertFalse(config("{}").enabled)
    }

    @Test fun `consent request body`() {
        assertEquals("""{"granted":true,"version":"2026-11-v1"}""", TayJson.encodeToString(SpeechConsentRequest(true, "2026-11-v1")))
        val withdrawn = TayJson.decodeFromString<SpeechConsent>("""{"required":true,"version":"v","status":"withdrawn","disclosure":{"title":"t","body":"b","bullets":["x"]}}""")
        assertEquals("withdrawn", withdrawn.status)
    }
}
