package co.tay.app.data.repository

import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.network.TayJson
import co.tay.app.core.voice.WavEncoder
import co.tay.app.data.remote.api.AiApi
import co.tay.app.testutil.FakeDraftDao
import kotlinx.coroutines.runBlocking
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.SocketPolicy
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.concurrent.TimeUnit

/** `AiRepositoryImpl` speech endpoints against a local MockWebServer (no real server is ever contacted). */
class TranscribeRepositoryTest {
    private lateinit var server: MockWebServer
    private lateinit var repo: AiRepositoryImpl
    private val drafts = FakeDraftDao()
    private val wav = WavEncoder.encode(ShortArray(16_000) { (it % 50).toShort() })

    private fun build(timeoutMs: Long = 5_000) {
        val client = OkHttpClient.Builder().readTimeout(timeoutMs, TimeUnit.MILLISECONDS).callTimeout(timeoutMs * 3, TimeUnit.MILLISECONDS).build()
        val retrofit = Retrofit.Builder().baseUrl(server.url("/api/v1/")).client(client)
            .addConverterFactory(TayJson.asConverterFactory("application/json; charset=UTF-8".toMediaType())).build()
        repo = AiRepositoryImpl(retrofit.create(AiApi::class.java), drafts)
    }

    @Before fun setUp() { server = MockWebServer(); server.start(); build() }
    @After fun tearDown() = server.shutdown()

    private fun json(body: String, code: Int = 200) = MockResponse().setResponseCode(code).setHeader("Content-Type", "application/json").setBody(body)
    private fun error(status: Int, code: String, message: String = "m", fields: String = "") =
        json("""{"error":{"code":"$code","message":"$message"$fields,"requestId":"req-1"}}""", status)

    private fun transcribe(language: String = "auto", durationMs: Long = 1000) = runBlocking { repo.transcribe(wav, language, durationMs) }

    @Test fun `success sends the contract multipart and decodes every field`() {
        server.enqueue(json("""{"transcript":"उद्या client meeting ठेव","language":"mr-IN","detectedLanguage":"mr-IN","requestedLanguage":"auto","languageUncertain":false,"possiblyIncomplete":true,"processingStatus":"completed","durationMs":1000,"unknown":1}"""))
        val r = transcribe("auto", 1000)
        r as AppResult.Success
        assertEquals("mr-IN", r.value.detectedLanguage); assertTrue(r.value.possiblyIncomplete)

        val req = server.takeRequest()
        assertEquals("POST", req.method); assertEquals("/api/v1/ai/transcribe", req.path)
        assertTrue(req.getHeader("Content-Type")!!.startsWith("multipart/form-data"))
        val body = req.body.readByteArray()
        val text = String(body, Charsets.ISO_8859_1)
        assertTrue(text.contains("""name="audio"; filename="intake.wav""""))
        assertTrue(text.contains("Content-Type: audio/wav"))
        assertTrue(Regex("""name="language"\r\n(Content-[^\r]*\r\n)*\r\nauto\r\n""").containsMatchIn(text))
        assertTrue(Regex("""name="client"\r\n(Content-[^\r]*\r\n)*\r\nandroid\r\n""").containsMatchIn(text))
        assertTrue(Regex("""name="durationMs"\r\n(Content-[^\r]*\r\n)*\r\n1000\r\n""").containsMatchIn(text))
        assertFalse(text.contains("transcriptHint"))
        assertTrue(text.contains("RIFF") && text.contains("WAVE")) // the WAV bytes are in the audio part
        assertTrue(body.size > wav.size)
    }

    @Test fun `an explicit language is sent as is`() {
        server.enqueue(json("""{"transcript":"x","language":"hi-IN"}"""))
        transcribe("hi-IN")
        val text = String(server.takeRequest().body.readByteArray(), Charsets.ISO_8859_1)
        assertTrue(Regex("""name="language"\r\n(Content-[^\r]*\r\n)*\r\nhi-IN\r\n""").containsMatchIn(text))
    }

    @Test fun `403 consent required`() {
        server.enqueue(error(403, "SPEECH_CONSENT_REQUIRED", "Allow voice transcription first"))
        val e = (transcribe() as AppResult.Failure).error
        assertEquals(ErrorKind.SpeechConsentRequired, e.kind); assertEquals(403, e.status); assertFalse(e.retryable)
        assertEquals("req-1", e.requestId)
    }

    @Test fun `422 validation keeps the field message`() {
        server.enqueue(error(422, "VALIDATION_FAILED", "Please fix", ""","fields":{"audio":"No speech detected"}"""))
        val e = (transcribe() as AppResult.Failure).error
        assertEquals(ErrorKind.Validation, e.kind); assertEquals("No speech detected", e.fieldError("audio")); assertFalse(e.retryable)
    }

    @Test fun `429 rate limited is retryable`() {
        server.enqueue(error(429, "RATE_LIMITED", "Slow down"))
        val e = (transcribe() as AppResult.Failure).error
        assertEquals(ErrorKind.RateLimited, e.kind); assertTrue(e.retryable); assertFalse(e.isSpeechQuotaExceeded)
    }

    @Test fun `429 monthly quota is not retryable`() {
        server.enqueue(error(429, "SPEECH_QUOTA_EXCEEDED", "Monthly limit"))
        val e = (transcribe() as AppResult.Failure).error
        assertEquals(ErrorKind.RateLimited, e.kind); assertTrue(e.isSpeechQuotaExceeded); assertFalse(e.retryable)
    }

    @Test fun `503 ai unavailable is a single attempt and nothing is queued as a draft`() {
        server.enqueue(error(503, "AI_UNAVAILABLE", "Transcription unavailable"))
        val e = (transcribe() as AppResult.Failure).error
        assertEquals(ErrorKind.AiUnavailable, e.kind); assertTrue(e.retryable)
        assertEquals(1, server.requestCount)
        assertTrue("transcription failures must never create offline drafts", drafts.map.isEmpty())
    }

    @Test fun `a slow server times out as a network error`() {
        build(timeoutMs = 300)
        server.enqueue(json("{}").setSocketPolicy(SocketPolicy.NO_RESPONSE))
        val e = (transcribe() as AppResult.Failure).error
        assertEquals(ErrorKind.Network, e.kind); assertTrue(e.retryable); assertTrue(e.isConnectivity)
    }

    @Test fun `config and consent endpoints`() {
        server.enqueue(json("""{"enabled":true,"languages":["auto","en-IN","hi-IN","mr-IN"],"consent":{"required":true,"version":"2026-11-v1","status":"not_granted","disclosure":{"title":"T","body":"B","bullets":["x"]}}}"""))
        val c = runBlocking { repo.speechConfig() } as AppResult.Success
        assertTrue(c.value.enabled); assertEquals("2026-11-v1", c.value.consent.version)
        val getReq = server.takeRequest()
        assertEquals("GET", getReq.method); assertEquals("/api/v1/ai/speech/config", getReq.path)

        server.enqueue(json("""{"required":true,"version":"2026-11-v1","status":"granted","grantedAt":"2026-11-18T10:00:00.000Z","disclosure":{"title":"T","body":"B","bullets":[]}}"""))
        val g = runBlocking { repo.setSpeechConsent(true, "2026-11-v1") } as AppResult.Success
        assertTrue(g.value.granted)
        val put = server.takeRequest()
        assertEquals("PUT", put.method); assertEquals("/api/v1/ai/speech/consent", put.path)
        assertEquals("""{"granted":true,"version":"2026-11-v1"}""", put.body.readUtf8())

        server.enqueue(json("""{"required":true,"version":"2026-11-v1","status":"withdrawn","disclosure":{}}"""))
        val w = runBlocking { repo.setSpeechConsent(false, "2026-11-v1") } as AppResult.Success
        assertEquals("withdrawn", w.value.status)
        assertEquals("""{"granted":false,"version":"2026-11-v1"}""", server.takeRequest().body.readUtf8())
    }

    @Test fun `consent version mismatch is a validation error with the version field`() {
        server.enqueue(error(422, "VALIDATION_FAILED", "Stale", ""","fields":{"version":"Out of date"}"""))
        val e = (runBlocking { repo.setSpeechConsent(true, "old") } as AppResult.Failure).error
        assertEquals(ErrorKind.Validation, e.kind); assertEquals("Out of date", e.fieldError("version"))
    }
}
