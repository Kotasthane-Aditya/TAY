package co.tay.app.feature.expenses

import app.cash.turbine.test
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.datastore.UiPrefs
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.network.ApiErrors
import co.tay.app.core.session.SessionManager
import co.tay.app.core.voice.RecorderState
import co.tay.app.core.voice.RecordingQuality
import co.tay.app.core.voice.SpeechController
import co.tay.app.core.voice.SpeechIssue
import co.tay.app.core.voice.SpeechState
import co.tay.app.core.voice.StopReason
import co.tay.app.core.voice.VoiceFactory
import co.tay.app.data.remote.dto.ParseExpenseRequest
import co.tay.app.data.remote.dto.ParseExpenseResponse
import co.tay.app.data.remote.dto.SpeechConfig
import co.tay.app.data.remote.dto.SpeechConsent
import co.tay.app.data.remote.dto.SpeechDisclosure
import co.tay.app.data.remote.dto.TranscribeResponse
import co.tay.app.domain.model.User
import co.tay.app.domain.repository.AiRepository
import co.tay.app.domain.repository.ExpenseRepository
import co.tay.app.feature.auth.MainDispatcherRule
import co.tay.app.feature.capture.FakeAudioRecorder
import co.tay.app.feature.capture.VoiceMode
import co.tay.app.testutil.FakeNetworkMonitor
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.slot
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

/** The Accounts quick-add voice control: same multilingual pipeline as the Capture screen, expenses only. */
@OptIn(ExperimentalCoroutinesApi::class)
class QuickAddVoiceTest {
    @get:Rule val main = MainDispatcherRule()

    private val recorder = FakeAudioRecorder()
    private val speechState = MutableStateFlow(SpeechState.Idle)
    private val speech = mockk<SpeechController>(relaxed = true) {
        every { finals } returns MutableSharedFlow()
        every { partial } returns MutableStateFlow("")
        every { level } returns MutableStateFlow(0f)
        every { issue } returns MutableStateFlow<SpeechIssue?>(null)
        every { state } returns speechState
    }
    private val voice = mockk<VoiceFactory> {
        every { speechController() } returns speech
        every { audioRecorder() } returns recorder
        every { recognitionAvailable() } returns true
    }
    private val ai = mockk<AiRepository>(relaxed = true)
    private val expenses = mockk<ExpenseRepository>(relaxed = true)
    private val session = mockk<SessionManager> {
        every { currentUser } returns User(id = "me", name = "Me", email = "m@x.in", language = "hi-IN")
        every { organizationFlow } returns MutableStateFlow(null)
    }
    private val monitor = FakeNetworkMonitor(true)
    private val prefs = mockk<UserPreferences>(relaxed = true)

    private fun consent(status: String = SpeechConsent.GRANTED) =
        SpeechConsent(required = true, version = "v1", status = status, disclosure = SpeechDisclosure("Allow?", "Sent to Gemini.", listOf("Not stored")))

    private fun config(status: String = SpeechConsent.GRANTED, enabled: Boolean = true) =
        SpeechConfig(enabled = enabled, languages = listOf("auto", "en-IN", "hi-IN", "mr-IN"), consent = consent(status))

    private fun transcript(text: String, detected: String? = null, language: String = detected.orEmpty()) =
        AppResult.Success(TranscribeResponse(text, language, detectedLanguage = detected, durationMs = 4000))

    private fun failure(status: Int, code: String, message: String = "m") =
        AppResult.Failure(ApiErrors.fromResponse(status, """{"error":{"code":"$code","message":"$message"}}"""))

    private fun vm(cfg: SpeechConfig? = config(), saved: String? = null, online: Boolean = true): QuickAddViewModel {
        every { prefs.flow } returns flowOf(UiPrefs(voiceLanguage = saved))
        coEvery { ai.speechConfig() } returns (cfg?.let { AppResult.Success(it) } ?: AppResult.Failure(ApiError(ErrorKind.NotFound, "x", 404)))
        monitor.setOnline(online)
        return QuickAddViewModel(ai, expenses, session, monitor, AppMessenger(), prefs, voice).also { it.refreshSpeechConfig() }
    }

    // ---- language control (same persisted preference as Capture / Settings)

    @Test fun `the selection is the persisted preference, auto by default`() {
        assertEquals("auto", vm().state.value.language)
        assertEquals("mr-IN", vm(saved = "mr-IN").state.value.language)
        val v = vm(); v.setLanguage("hi-IN")
        assertEquals("hi-IN", v.state.value.language)
        coVerify { prefs.setVoiceLanguage("hi-IN") }
    }

    @Test fun `the compact selector offers auto english hindi marathi and never hides a saved other language`() {
        assertEquals(listOf("auto", "en-IN", "hi-IN", "mr-IN"), QuickVoice.languageOptions("auto"))
        assertEquals(listOf("auto", "en-IN", "hi-IN", "mr-IN", "gu-IN"), QuickVoice.languageOptions("gu-IN"))
        assertEquals(listOf("Auto", "English", "हिन्दी", "मराठी"), QuickVoice.languageOptions("auto").map { QuickVoice.chipLabel(it) })
    }

    @Test fun `the language cannot change while recording`() {
        val v = vm(); v.startCapture(); v.setLanguage("mr-IN")
        assertEquals("auto", v.state.value.language)
    }

    // ---- server pipeline

    @Test fun `with the server on, the mic records with AudioRecord and never starts the platform recogniser`() {
        val v = vm()
        assertEquals(VoiceMode.Server, v.state.value.plan)
        v.startCapture()
        assertEquals(1, recorder.started)
        io.mockk.verify(exactly = 0) { speech.start(any(), any()) }
        assertTrue(v.state.value.isRecording); assertTrue(v.state.value.usedVoice)
    }

    @Test fun `a finished recording is uploaded with auto and the transcript is appended to the editable text`() = runTest {
        val v = vm()
        v.setText("Spent 100 on tea")
        coEvery { ai.transcribe(any(), any(), any()) } returns transcript("चाय पर सौ रुपये", detected = "hi-IN")
        v.startCapture(); recorder.finish()
        coVerify { ai.transcribe(any(), "auto", 4000) }
        assertEquals("Spent 100 on tea चाय पर सौ रुपये", v.state.value.text)
        assertEquals("hi-IN", v.state.value.detectedLanguage)
        assertFalse(v.state.value.transcribing)
    }

    @Test fun `an explicit language is sent as the hint`() = runTest {
        val v = vm(saved = "mr-IN")
        coEvery { ai.transcribe(any(), any(), any()) } returns transcript("शंभर रुपये", detected = "mr-IN")
        v.startCapture(); recorder.finish()
        coVerify { ai.transcribe(any(), "mr-IN", any()) }
    }

    @Test fun `the parser gets the detected language for voice text, the profile language for typed text`() = runTest {
        val req = slot<ParseExpenseRequest>()
        coEvery { ai.parseExpense(capture(req)) } returns AppResult.Success(ParseExpenseResponse("x1", "heuristic", emptyList()))
        coEvery { ai.transcribe(any(), any(), any()) } returns transcript("शंभर रुपये चाय", detected = "mr-IN")
        val v = vm()
        v.startCapture(); recorder.finish()
        v.parse()
        assertEquals("mr-IN", req.captured.language); assertEquals("voice", req.captured.source)

        val typed = vm()
        typed.setText("Spent 50 on tea"); typed.parse()
        assertEquals("typed text keeps the profile language", "hi-IN", req.captured.language); assertEquals("text", req.captured.source)
    }

    @Test fun `auto without a detected language falls back to the profile language`() {
        assertEquals("hi-IN", QuickVoice.parseLanguage(true, null, "auto", "hi-IN"))
        assertEquals("mr-IN", QuickVoice.parseLanguage(true, null, "mr-IN", "hi-IN"))
        assertEquals("en-IN", QuickVoice.parseLanguage(true, null, "auto", null))
        assertEquals("hi-IN", QuickVoice.parseLanguage(true, "hi-IN", "mr-IN", "en-IN"))
        assertEquals("en-IN", QuickVoice.parseLanguage(false, "hi-IN", "mr-IN", null))
    }

    @Test fun `transcribing blocks the mic and Add until it finishes`() = runTest {
        val gate = kotlinx.coroutines.CompletableDeferred<AppResult<TranscribeResponse>>()
        coEvery { ai.transcribe(any(), any(), any()) } coAnswers { gate.await() }
        val v = vm(); v.startCapture(); recorder.finish()
        assertTrue(v.state.value.transcribing); assertFalse(v.state.value.micEnabled)
        v.setText("Spent 5 on tea"); v.parse()
        assertEquals("parse is ignored while transcribing", QuickBusy.None, v.state.value.busy)
        gate.complete(transcript("ok", detected = "en-IN")); assertFalse(v.state.value.transcribing)
    }

    // ---- consent

    @Test fun `first server use asks for consent, Allow records, Not now dictates on device for an explicit language`() = runTest {
        val v = vm(config(SpeechConsent.NOT_GRANTED), saved = "mr-IN")
        assertEquals(VoiceMode.ConsentNeeded, v.state.value.plan)
        v.startCapture()
        assertTrue(v.state.value.consentDialog); assertEquals(0, recorder.started)
        coEvery { ai.setSpeechConsent(true, "v1") } returns AppResult.Success(consent())
        v.events.test {
            v.allowConsent()
            assertEquals(QuickAddEvent.StartCapture, awaitItem())
        }
        assertFalse(v.state.value.consentDialog); assertEquals(VoiceMode.Server, v.state.value.plan)

        val d = vm(config(SpeechConsent.NOT_GRANTED), saved = "mr-IN")
        d.showConsent()
        d.events.test { d.declineConsent(); assertEquals(QuickAddEvent.StartCapture, awaitItem()) }
        assertEquals(VoiceMode.OnDevice, d.state.value.plan)
        d.startCapture()
        io.mockk.verify { speech.start("mr-IN", any()) }
    }

    @Test fun `declining consent with auto selected blocks the mic with the clear message`() {
        val v = vm(config(SpeechConsent.NOT_GRANTED)); v.showConsent(); v.declineConsent()
        assertEquals(VoiceMode.BlockedAutoOnDevice, v.state.value.plan); assertFalse(v.state.value.micEnabled)
        v.startCapture(); assertEquals(0, recorder.started)
        io.mockk.verify(exactly = 0) { speech.start(any(), any()) }
    }

    @Test fun `a server consent_required answer reopens the dialog and keeps the audio for the retry`() = runTest {
        coEvery { ai.transcribe(any(), any(), any()) } returnsMany listOf(failure(403, "SPEECH_CONSENT_REQUIRED"), transcript("ok", "en-IN"))
        val v = vm(); v.startCapture(); recorder.finish()
        assertTrue(v.state.value.consentDialog); assertTrue(v.state.value.hasAudio)
        coEvery { ai.setSpeechConsent(true, "v1") } returns AppResult.Success(consent())
        v.allowConsent()
        coVerify(exactly = 2) { ai.transcribe(any(), any(), any()) }
        assertEquals("ok", v.state.value.text)
    }

    // ---- errors and fallbacks

    @Test fun `no usable server config (404, disabled, offline) degrades to dictation or the auto message`() {
        val notFound = vm(cfg = null)
        assertEquals(VoiceMode.BlockedAutoOnDevice, notFound.state.value.plan)
        val disabled = vm(config(enabled = false), saved = "hi-IN")
        assertEquals(VoiceMode.OnDevice, disabled.state.value.plan)
        disabled.startCapture()
        io.mockk.verify { speech.start("hi-IN", any()) }
        assertEquals(0, recorder.started)
        val offline = vm(saved = "mr-IN", online = false)
        assertEquals(VoiceMode.OnDevice, offline.state.value.plan)
    }

    @Test fun `too short and silent recordings are explained and nothing is uploaded`() = runTest {
        val v = vm(); v.startCapture(); recorder.finish(quality = RecordingQuality.TooShort)
        assertTrue(v.state.value.transcribeNotice!!.message.contains("too short"))
        v.startCapture(); recorder.finish(quality = RecordingQuality.Silent)
        assertTrue(v.state.value.transcribeNotice!!.message.contains("No sound"))
        coVerify(exactly = 0) { ai.transcribe(any(), any(), any()) }
    }

    @Test fun `rate limit keeps the audio for Retry, validation errors drop it, quota turns the server off`() = runTest {
        coEvery { ai.transcribe(any(), any(), any()) } returnsMany listOf(failure(429, "RATE_LIMITED"), transcript("fine", "en-IN"))
        val v = vm(); v.startCapture(); recorder.finish()
        assertTrue(v.state.value.transcribeNotice!!.canRetry); assertTrue(v.state.value.hasAudio)
        v.retryTranscription()
        assertEquals("fine", v.state.value.text); assertNull(v.state.value.transcribeNotice)

        coEvery { ai.transcribe(any(), any(), any()) } returns failure(422, "VALIDATION_FAILED", "No speech detected")
        val bad = vm(); bad.startCapture(); recorder.finish()
        assertFalse(bad.state.value.transcribeNotice!!.canRetry); assertFalse(bad.state.value.hasAudio)

        coEvery { ai.transcribe(any(), any(), any()) } returns failure(429, "SPEECH_QUOTA_EXCEEDED")
        val quota = vm(saved = "hi-IN"); quota.startCapture(); recorder.finish()
        assertTrue(quota.state.value.serverBypassed); assertEquals(VoiceMode.OnDevice, quota.state.value.plan)
        assertTrue(quota.state.value.transcribeNotice!!.offerDictation)
    }

    @Test fun `a server outage offers retry and typing, an empty transcript is rejected`() = runTest {
        coEvery { ai.transcribe(any(), any(), any()) } returns failure(503, "SERVICE_UNAVAILABLE")
        val v = vm(); v.startCapture(); recorder.finish()
        assertTrue(v.state.value.transcribeNotice!!.message.contains("unavailable")); assertEquals("", v.state.value.text)
        coEvery { ai.transcribe(any(), any(), any()) } returns transcript("   ", "en-IN")
        val e = vm(); e.startCapture(); recorder.finish()
        assertTrue(e.state.value.transcribeNotice!!.message.contains("No speech")); assertEquals("", e.state.value.text)
    }

    @Test fun `permission denied surfaces a typing fallback issue`() {
        val v = vm(); v.permissionDenied()
        io.mockk.verify { speech.permissionMissing() }
    }

    // ---- lifecycle / interruption

    @Test fun `going to the background or leaving the view stops capture and keeps what was recorded`() = runTest {
        coEvery { ai.transcribe(any(), any(), any()) } returns transcript("kept", "en-IN")
        val v = vm(); v.startCapture()
        v.onBackgrounded()
        assertEquals(StopReason.Lifecycle, recorder.lastStopReason)
        recorder.finish(reason = StopReason.Lifecycle)
        assertEquals("kept", v.state.value.text)
        assertTrue(v.state.value.recordingNotice!!.contains("background"))
        val idle = vm(); idle.onBackgrounded(); assertEquals(0, recorder.stopped.coerceAtMost(0))
    }

    @Test fun `a call interruption notice is shown and the state survives as ViewModel state`() = runTest {
        coEvery { ai.transcribe(any(), any(), any()) } returns transcript("part", "en-IN")
        val v = vm(); v.startCapture(); recorder.finish(reason = StopReason.Interrupted)
        assertTrue(v.state.value.recordingNotice!!.contains("interrupted"))
        assertEquals("part", v.state.value.text)
    }

    @Test fun `the recorder and the recogniser are released with the ViewModel`() {
        val v = vm()
        val m = QuickAddViewModel::class.java.getDeclaredMethod("onCleared").apply { isAccessible = true }
        m.invoke(v)
        assertTrue(recorder.released)
        io.mockk.verify { speech.release() }
    }

    @Test fun `dictation on device keeps the existing flow when an explicit language is chosen`() {
        val v = vm(config(enabled = false), saved = "en-IN")
        assertEquals(VoiceMode.OnDevice, v.state.value.plan)
        assertTrue(v.state.value.micEnabled)
        assertEquals(RecorderState.Idle, v.state.value.recorder)
    }
}
