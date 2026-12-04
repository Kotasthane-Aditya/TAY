package co.tay.app.feature.capture

import app.cash.turbine.test
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.datastore.UiPrefs
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.network.ApiErrors
import co.tay.app.core.network.TayJson
import co.tay.app.core.session.SessionManager
import co.tay.app.core.voice.AudioRecorder
import co.tay.app.core.voice.RecordedAudio
import co.tay.app.core.voice.RecorderEvent
import co.tay.app.core.voice.RecorderState
import co.tay.app.core.voice.RecordingQuality
import co.tay.app.core.voice.SpeechController
import co.tay.app.core.voice.SpeechFailure
import co.tay.app.core.voice.SpeechIssue
import co.tay.app.core.voice.SpeechState
import co.tay.app.core.voice.StopReason
import co.tay.app.core.voice.VoiceFactory
import co.tay.app.data.remote.dto.ExtractRequest
import co.tay.app.data.remote.dto.ExtractResponse
import co.tay.app.data.remote.dto.SpeechConfig
import co.tay.app.data.remote.dto.SpeechConsent
import co.tay.app.data.remote.dto.SpeechDisclosure
import co.tay.app.data.remote.dto.TaskCandidate
import co.tay.app.data.remote.dto.TranscribeResponse
import co.tay.app.domain.model.User
import co.tay.app.domain.repository.AiRepository
import co.tay.app.feature.auth.MainDispatcherRule
import co.tay.app.testutil.FakeNetworkMonitor
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.slot
import io.mockk.verify
import kotlinx.coroutines.CompletableDeferred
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

class FakeAudioRecorder : AudioRecorder {
    override val state = MutableStateFlow(RecorderState.Idle)
    override val level = MutableStateFlow(0f)
    override val elapsedMs = MutableStateFlow(0L)
    override val events = MutableSharedFlow<RecorderEvent>(extraBufferCapacity = 8)
    var started = 0; var stopped = 0; var released = false
    var lastStopReason: StopReason? = null
    override fun start() { started++; state.value = RecorderState.Recording }
    override fun pause() { state.value = RecorderState.Paused }
    override fun resume() { state.value = RecorderState.Recording }
    override fun stop(reason: StopReason) { stopped++; lastStopReason = reason; state.value = RecorderState.Idle }
    override fun release() { released = true }
    /** What the real controller does after stop(): emit the finished recording. */
    fun finish(durationMs: Long = 4000, reason: StopReason = StopReason.User, quality: RecordingQuality = RecordingQuality.Ok) {
        state.value = RecorderState.Idle
        events.tryEmit(RecorderEvent.Finished(RecordedAudio(ByteArray(64) { 1 }, durationMs), reason, quality))
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class CaptureViewModelTest {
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
    private val auth = mockk<SessionManager> { every { currentUser } returns User(id = "me", name = "Me", email = "m@x.in", language = "en-IN") }
    private val monitor = FakeNetworkMonitor(true)
    private val prefs = mockk<UserPreferences>(relaxed = true) { every { flow } returns flowOf(UiPrefs(voiceLanguage = null)) }
    private val session = ReviewSession(TayJson)

    private fun consent(status: String = SpeechConsent.GRANTED) =
        SpeechConsent(required = true, version = "2026-11-v1", status = status, disclosure = SpeechDisclosure("Allow?", "Sent to Gemini.", listOf("Not stored")))

    private fun config(status: String = SpeechConsent.GRANTED, enabled: Boolean = true) =
        SpeechConfig(enabled = enabled, languages = listOf("auto", "en-IN", "hi-IN", "mr-IN"), consent = consent(status))

    private fun transcript(text: String, detected: String? = null, language: String = detected.orEmpty(), uncertain: Boolean = false, suggested: String? = null, incomplete: Boolean = false) =
        AppResult.Success(TranscribeResponse(text, language, detectedLanguage = detected, languageUncertain = uncertain, suggestedLanguage = suggested, possiblyIncomplete = incomplete, durationMs = 4000))

    private fun failure(status: Int, code: String, message: String = "m", fields: String = "") =
        AppResult.Failure(ApiErrors.fromResponse(status, """{"error":{"code":"$code","message":"$message"$fields}}"""))

    private fun vm(cfg: SpeechConfig? = config(), savedLanguage: String? = null, online: Boolean = true): CaptureViewModel {
        every { prefs.flow } returns flowOf(UiPrefs(voiceLanguage = savedLanguage))
        every { ai.observeDrafts() } returns flowOf(emptyList())
        coEvery { ai.speechConfig() } returns (cfg?.let { AppResult.Success(it) } ?: AppResult.Failure(ApiError(ErrorKind.Network, "x")))
        monitor.setOnline(online)
        val vm = CaptureViewModel(ai, session, auth, monitor, prefs, TayJson, voice)
        vm.refreshSpeechConfig()
        return vm
    }

    // ---------------------------------------------------------------- language preference

    @Test fun `a missing saved language means auto and a saved one is restored`() {
        assertEquals("auto", vm().state.value.language)
        assertEquals("mr-IN", vm(savedLanguage = "mr-IN").state.value.language)
        assertEquals("auto", vm(savedLanguage = "garbage").state.value.language)
    }

    @Test fun `changing the language persists the selection`() {
        val vm = vm()
        vm.setLanguage("hi-IN")
        assertEquals("hi-IN", vm.state.value.language)
        coVerify { prefs.setVoiceLanguage("hi-IN") }
        vm.setLanguage("auto")
        coVerify { prefs.setVoiceLanguage("auto") }
    }

    // ---------------------------------------------------------------- modes

    @Test fun `the speech config is fetched on open and a failure means server mode is off`() {
        val ok = vm()
        assertEquals(VoiceMode.Server, ok.state.value.plan)
        coVerify(atLeast = 1) { ai.speechConfig() }
        val failed = vm(cfg = null)
        assertNull(failed.state.value.speechConfig)
        assertEquals(VoiceMode.BlockedAutoOnDevice, failed.state.value.plan)
    }

    @Test fun `offline does not fetch the config and auto is blocked`() {
        val vm = vm(online = false)
        coVerify(exactly = 0) { ai.speechConfig() }
        assertEquals(VoiceMode.BlockedAutoOnDevice, vm.state.value.plan)
        assertFalse(vm.state.value.micEnabled)
    }

    @Test fun `server mode records with AudioRecord only and never starts the recogniser`() {
        val vm = vm()
        vm.startCapture()
        assertEquals(1, recorder.started)
        verify(exactly = 0) { speech.start(any(), any()) }
        assertTrue(vm.state.value.isRecording); assertTrue(vm.state.value.listening)
    }

    @Test fun `on device mode uses the recogniser in the selected language`() {
        val vm = vm(cfg = config(enabled = false), savedLanguage = "hi-IN")
        vm.startCapture()
        verify { speech.start("hi-IN", false) }
        assertEquals(0, recorder.started)
    }

    @Test fun `on device only languages dictate on the device even when the server is on`() {
        val vm = vm(savedLanguage = "ta-IN")
        assertEquals(VoiceMode.OnDevice, vm.state.value.plan)
        vm.startCapture()
        verify { speech.start("ta-IN", false) }
        assertEquals(0, recorder.started)
    }

    @Test fun `auto without the server never starts anything and never defaults to english`() {
        val vm = vm(cfg = config(enabled = false))
        vm.startCapture()
        verify(exactly = 0) { speech.start(any(), any()) }
        assertEquals(0, recorder.started)
        assertEquals(VoiceMode.BlockedAutoOnDevice, vm.state.value.plan)
    }

    // ---------------------------------------------------------------- consent

    @Test fun `consent needed shows the dialog instead of recording`() {
        val vm = vm(cfg = config(SpeechConsent.NOT_GRANTED))
        assertEquals(VoiceMode.ConsentNeeded, vm.state.value.plan)
        vm.startCapture()
        assertTrue(vm.state.value.consentDialog)
        assertEquals(0, recorder.started)
    }

    @Test fun `allow puts the consent then asks the screen to start`() = runTest {
        coEvery { ai.setSpeechConsent(true, "2026-11-v1") } returns AppResult.Success(consent(SpeechConsent.GRANTED))
        val vm = vm(cfg = config(SpeechConsent.WITHDRAWN))
        vm.startCapture()
        vm.events.test {
            vm.allowConsent()
            assertEquals(CaptureEvent.StartCapture, awaitItem())
        }
        coVerify { ai.setSpeechConsent(true, "2026-11-v1") }
        assertFalse(vm.state.value.consentDialog)
        assertEquals(VoiceMode.Server, vm.state.value.plan)
        vm.startCapture()
        assertEquals(1, recorder.started)
    }

    @Test fun `allow failure keeps the dialog open with a message`() {
        coEvery { ai.setSpeechConsent(any(), any()) } returns AppResult.Failure(ApiError(ErrorKind.Offline, "off"))
        val vm = vm(cfg = config(SpeechConsent.NOT_GRANTED))
        vm.startCapture(); vm.allowConsent()
        assertTrue(vm.state.value.consentDialog); assertFalse(vm.state.value.consentBusy)
        assertTrue(vm.state.value.consentError!!.contains("offline"))
        assertEquals(VoiceMode.ConsentNeeded, vm.state.value.plan)
    }

    @Test fun `not now with an explicit language falls back to on device dictation`() = runTest {
        val vm = vm(cfg = config(SpeechConsent.NOT_GRANTED), savedLanguage = "mr-IN")
        vm.startCapture()
        vm.events.test {
            vm.declineConsent()
            assertEquals(CaptureEvent.StartCapture, awaitItem())
        }
        assertEquals(VoiceMode.OnDevice, vm.state.value.plan)
        vm.startCapture()
        verify { speech.start("mr-IN", false) }
        coVerify(exactly = 0) { ai.setSpeechConsent(any(), any()) }
    }

    @Test fun `not now with auto leaves the mic blocked`() {
        val vm = vm(cfg = config(SpeechConsent.NOT_GRANTED))
        vm.startCapture(); vm.declineConsent()
        assertEquals(VoiceMode.BlockedAutoOnDevice, vm.state.value.plan)
        vm.startCapture()
        assertEquals(0, recorder.started)
        verify(exactly = 0) { speech.start(any(), any()) }
    }

    // ---------------------------------------------------------------- transcription

    @Test fun `stopping a recording uploads it and fills the editable transcript`() {
        coEvery { ai.transcribe(any(), "auto", 4000) } returns transcript("उद्या client meeting ठेव", detected = "mr-IN")
        val vm = vm()
        vm.setTranscript("existing")
        vm.startCapture(); recorder.finish()
        val s = vm.state.value
        assertEquals("existing उद्या client meeting ठेव", s.transcript)
        assertEquals("mr-IN", s.detectedLanguage); assertFalse(s.transcribing); assertTrue(s.hasAudio)
        assertNull(s.transcribeNotice)
        assertEquals("mr-IN", s.extractionLanguage)
    }

    @Test fun `extract is blocked while transcribing`() {
        val gate = CompletableDeferred<AppResult<TranscribeResponse>>()
        coEvery { ai.transcribe(any(), any(), any()) } coAnswers { gate.await() }
        val vm = vm()
        vm.setTranscript("buy milk tomorrow")
        vm.startCapture(); recorder.finish()
        assertTrue(vm.state.value.transcribing)
        vm.extract()
        coVerify(exactly = 0) { ai.extract(any()) }
        gate.complete(transcript("hello there"))
        assertFalse(vm.state.value.transcribing)
    }

    @Test fun `extraction uses the detected language, then the selection, then the profile language`() {
        val req = slot<ExtractRequest>()
        coEvery { ai.extract(capture(req)) } returns AppResult.Success(ExtractResponse(extractionId = "e", candidates = listOf(TaskCandidate("c1"))))
        coEvery { ai.transcribe(any(), any(), any()) } returns transcript("बाजारातून दूध आणा", detected = "mr-IN")
        val vm = vm()
        vm.startCapture(); recorder.finish()
        vm.extract()
        assertEquals("mr-IN", req.captured.language)
        assertEquals("voice", req.captured.source)
        // typed text with auto selected: profile language, never the literal "auto"
        val typed = vm()
        typed.setMode(CaptureMode.Type); typed.setTranscript("buy milk")
        typed.extract()
        assertEquals("en-IN", req.captured.language)
    }

    @Test fun `an empty transcript never reaches extraction`() {
        coEvery { ai.transcribe(any(), any(), any()) } returns transcript("   ")
        val vm = vm()
        vm.startCapture(); recorder.finish()
        assertEquals("", vm.state.value.transcript)
        assertTrue(vm.state.value.transcribeNotice != null)
        assertFalse(vm.state.value.hasAudio)
        vm.extract()
        coVerify(exactly = 0) { ai.extract(any()) }
    }

    @Test fun `too short and silent recordings are not uploaded`() {
        val vm = vm()
        vm.startCapture(); recorder.finish(quality = RecordingQuality.TooShort)
        assertTrue(vm.state.value.transcribeNotice!!.message.contains("too short"))
        vm.startCapture(); recorder.finish(quality = RecordingQuality.Silent)
        assertTrue(vm.state.value.transcribeNotice!!.message.contains("No sound"))
        coVerify(exactly = 0) { ai.transcribe(any(), any(), any()) }
        assertFalse(vm.state.value.hasAudio)
    }

    @Test fun `auto stop and interruptions are explained and the audio is still transcribed`() {
        coEvery { ai.transcribe(any(), any(), any()) } returns transcript("something said")
        val limit = vm()
        limit.startCapture(); recorder.finish(durationMs = 120_000, reason = StopReason.TimeLimit)
        assertTrue(limit.state.value.recordingNotice!!.contains("2-minute"))
        assertEquals("something said", limit.state.value.transcript)
        val call = vm()
        call.startCapture(); recorder.finish(reason = StopReason.Interrupted)
        assertTrue(call.state.value.recordingNotice!!.contains("interrupted"))
        assertEquals("something said", call.state.value.transcript)
    }

    @Test fun `leaving the app ends the recording and keeps the audio`() {
        coEvery { ai.transcribe(any(), any(), any()) } returns transcript("kept")
        val vm = vm()
        vm.startCapture()
        vm.onBackgrounded()
        assertEquals(StopReason.Lifecycle, recorder.lastStopReason)
        recorder.finish(reason = StopReason.Lifecycle)
        assertEquals("kept", vm.state.value.transcript)
        assertTrue(vm.state.value.recordingNotice!!.contains("background"))
    }

    @Test fun `clear while recording discards the recording`() {
        val vm = vm()
        vm.startCapture()
        vm.reset()
        recorder.finish()
        coVerify(exactly = 0) { ai.transcribe(any(), any(), any()) }
        assertEquals("", vm.state.value.transcript)
        assertFalse(vm.state.value.hasAudio)
    }

    @Test fun `pause and resume go to the recorder`() {
        val vm = vm()
        vm.startCapture(); vm.pause()
        assertEquals(RecorderState.Paused, recorder.state.value)
        assertTrue(vm.state.value.paused)
        vm.resumeCapture()
        assertEquals(RecorderState.Recording, recorder.state.value)
        assertEquals(1, recorder.started)
        verify(exactly = 0) { speech.pause() }
    }

    @Test fun `a recorder failure becomes a visible issue`() {
        val vm = vm()
        recorder.events.tryEmit(RecorderEvent.Failed(SpeechFailure.PermissionDenied, "Microphone access is needed"))
        assertEquals(SpeechFailure.PermissionDenied, vm.state.value.speechIssue?.failure)
        assertEquals(CaptureMode.Type, vm.state.value.mode)
        recorder.events.tryEmit(RecorderEvent.Failed(SpeechFailure.AudioUnavailable, "Busy"))
        assertEquals(CaptureMode.Type, vm.state.value.mode)
    }

    // ---------------------------------------------------------------- errors

    @Test fun `403 consent required opens the dialog and sends the kept audio after allow`() = runTest {
        var calls = 0
        coEvery { ai.transcribe(any(), any(), any()) } answers { if (calls++ == 0) failure(403, "SPEECH_CONSENT_REQUIRED") else transcript("now allowed") }
        coEvery { ai.setSpeechConsent(true, any()) } returns AppResult.Success(consent(SpeechConsent.GRANTED))
        val vm = vm()
        vm.startCapture(); recorder.finish()
        assertTrue(vm.state.value.consentDialog); assertTrue(vm.state.value.hasAudio)
        vm.allowConsent()
        assertEquals("now allowed", vm.state.value.transcript)
        assertFalse(vm.state.value.consentDialog)
        assertEquals(2, calls)
    }

    @Test fun `429 quota explains, keeps no audio, offers no retry and switches to on device`() {
        coEvery { ai.transcribe(any(), any(), any()) } returns failure(429, "SPEECH_QUOTA_EXCEEDED", "Monthly cap")
        val vm = vm(savedLanguage = "mr-IN")
        vm.startCapture(); recorder.finish()
        val s = vm.state.value
        assertTrue(s.transcribeNotice!!.quotaExceeded); assertFalse(s.transcribeNotice.canRetry); assertTrue(s.transcribeNotice.offerDictation)
        assertFalse(s.hasAudio)
        assertEquals(VoiceMode.OnDevice, s.plan)
        vm.retryTranscription()
        coVerify(exactly = 1) { ai.transcribe(any(), any(), any()) }
    }

    @Test fun `503 keeps the audio, retry succeeds and nothing is queued`() {
        var calls = 0
        coEvery { ai.transcribe(any(), any(), any()) } answers { if (calls++ == 0) failure(503, "AI_UNAVAILABLE") else transcript("second time") }
        val vm = vm(savedLanguage = "hi-IN")
        vm.startCapture(); recorder.finish()
        val n = vm.state.value.transcribeNotice!!
        assertTrue(n.canRetry); assertTrue(n.offerDictation); assertTrue(vm.state.value.hasAudio)
        assertEquals("", vm.state.value.transcript)
        vm.retryTranscription()
        assertEquals("second time", vm.state.value.transcript)
        assertNull(vm.state.value.transcribeNotice)
        coVerify(exactly = 0) { ai.saveDraft(any()) }
    }

    @Test fun `a network failure while offline is kept for retry and never saved as a draft`() {
        coEvery { ai.transcribe(any(), any(), any()) } returns AppResult.Failure(ApiError(ErrorKind.Offline, "You are offline"))
        val vm = vm()
        vm.startCapture(); recorder.finish()
        assertTrue(vm.state.value.transcribeNotice!!.canRetry); assertTrue(vm.state.value.hasAudio)
        coVerify(exactly = 0) { ai.saveDraft(any()) }
    }

    @Test fun `422 shows the message without retry and drops the audio`() {
        coEvery { ai.transcribe(any(), any(), any()) } returns failure(422, "VALIDATION_FAILED", "x", ""","fields":{"audio":"No speech detected"}""")
        val vm = vm()
        vm.startCapture(); recorder.finish()
        val n = vm.state.value.transcribeNotice!!
        assertEquals("No speech detected", n.message); assertFalse(n.canRetry)
        assertFalse(vm.state.value.hasAudio)
    }

    @Test fun `dictate on this device instead switches to the recogniser`() = runTest {
        coEvery { ai.transcribe(any(), any(), any()) } returns failure(503, "AI_UNAVAILABLE")
        val vm = vm(savedLanguage = "mr-IN")
        vm.startCapture(); recorder.finish()
        vm.events.test {
            vm.dictateOnDevice()
            assertEquals(CaptureEvent.StartCapture, awaitItem())
        }
        vm.startCapture()
        verify { speech.start("mr-IN", false) }
    }

    @Test fun `dictate on this device is not offered for auto`() {
        coEvery { ai.transcribe(any(), any(), any()) } returns failure(503, "AI_UNAVAILABLE")
        val vm = vm()
        vm.startCapture(); recorder.finish()
        assertFalse(vm.state.value.transcribeNotice!!.offerDictation)
        vm.dictateOnDevice()
        assertFalse(vm.state.value.serverBypassed)
    }

    // ---------------------------------------------------------------- language prompts

    @Test fun `an uncertain language offers re-transcription which replaces the text`() {
        val langs = mutableListOf<String>()
        coEvery { ai.transcribe(any(), capture(langs), any()) } answers {
            if (langs.size == 1) transcript("mala udya kaam ahe", uncertain = true) else transcript("मला उद्या काम आहे", language = "mr-IN")
        }
        val vm = vm()
        vm.setTranscript("typed earlier.")
        vm.startCapture(); recorder.finish()
        assertTrue(vm.state.value.languageUncertain); assertNull(vm.state.value.detectedLanguage)
        assertEquals("typed earlier. mala udya kaam ahe", vm.state.value.transcript)
        vm.transcribeAs("mr-IN")
        assertEquals(listOf("auto", "mr-IN"), langs)
        assertEquals("typed earlier. मला उद्या काम आहे", vm.state.value.transcript)
        assertFalse(vm.state.value.languageUncertain)
        assertEquals("mr-IN", vm.state.value.extractionLanguage)
        assertEquals("auto", vm.state.value.language) // the selector is not changed
    }

    @Test fun `a suggestion is one tap and can be dismissed`() {
        coEvery { ai.transcribe(any(), "en-IN", any()) } returns transcript("kal meeting hai", language = "en-IN", suggested = "hi-IN")
        coEvery { ai.transcribe(any(), "hi-IN", any()) } returns transcript("कल मीटिंग है", language = "hi-IN")
        val vm = vm(savedLanguage = "en-IN")
        vm.startCapture(); recorder.finish()
        assertEquals("hi-IN", vm.state.value.suggestedLanguage)
        vm.transcribeAs("hi-IN")
        assertEquals("कल मीटिंग है", vm.state.value.transcript)
        assertNull(vm.state.value.suggestedLanguage)
    }

    @Test fun `possibly incomplete is surfaced and the detected chip only appears with a detected language`() {
        coEvery { ai.transcribe(any(), any(), any()) } returns transcript("short", incomplete = true)
        val vm = vm()
        vm.startCapture(); recorder.finish()
        assertTrue(vm.state.value.possiblyIncomplete); assertNull(vm.state.value.detectedLanguage)
    }

    @Test fun `re-transcribing only works for server languages`() {
        coEvery { ai.transcribe(any(), any(), any()) } returns transcript("one")
        val vm = vm()
        vm.startCapture(); recorder.finish()
        vm.transcribeAs("ta-IN")
        vm.transcribeAs("auto")
        coVerify(exactly = 1) { ai.transcribe(any(), any(), any()) }
    }

    @Test fun `the profile language stays out of the selector`() {
        val vm = vm()
        assertEquals("auto", vm.state.value.language)
        assertEquals("en-IN", vm.state.value.profileLanguage)
    }
}
