package co.tay.app.feature.celebrations

import app.cash.turbine.test
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.datastore.UiPrefs
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.session.SessionManager
import co.tay.app.core.voice.SpeechController
import co.tay.app.core.voice.SpeechIssue
import co.tay.app.core.voice.SpeechState
import co.tay.app.core.voice.VoiceFactory
import co.tay.app.data.remote.dto.CelebrationCandidate
import co.tay.app.data.remote.dto.MyCelebration
import co.tay.app.data.remote.dto.ParseCelebrationRequest
import co.tay.app.data.remote.dto.ParseCelebrationResponse
import co.tay.app.data.remote.dto.SaveCelebrationRequest
import co.tay.app.domain.model.User
import co.tay.app.domain.repository.AiRepository
import co.tay.app.domain.repository.CelebrationRepository
import co.tay.app.feature.auth.MainDispatcherRule
import co.tay.app.feature.capture.FakeAudioRecorder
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
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

/** "remind me on 31 dec to give birthday wish to aditya": typed or spoken, read by the assistant, checked, then saved to My dates. */
@OptIn(ExperimentalCoroutinesApi::class)
class CelebrationQuickAddViewModelTest {
    @get:Rule val main = MainDispatcherRule()

    private val speech = mockk<SpeechController>(relaxed = true) {
        every { finals } returns MutableSharedFlow()
        every { partial } returns MutableStateFlow("")
        every { level } returns MutableStateFlow(0f)
        every { issue } returns MutableStateFlow<SpeechIssue?>(null)
        every { state } returns MutableStateFlow(SpeechState.Idle)
    }
    private val voice = mockk<VoiceFactory> {
        every { speechController() } returns speech
        every { audioRecorder() } returns FakeAudioRecorder()
        every { recognitionAvailable() } returns true
    }
    private val ai = mockk<AiRepository>(relaxed = true)
    private val repo = mockk<CelebrationRepository>()
    private val messenger = mockk<AppMessenger>(relaxed = true)
    private val session = mockk<SessionManager> { every { currentUser } returns User(id = "me", name = "Me", email = "m@x.in", language = "hi-IN", timezone = "Asia/Kolkata") }
    private val monitor = FakeNetworkMonitor(true)
    private val prefs = mockk<UserPreferences>(relaxed = true) { every { flow } returns flowOf(UiPrefs()) }
    private val saved = mutableListOf<SaveCelebrationRequest>()

    private fun vm(online: Boolean = true): CelebrationQuickAddViewModel {
        coEvery { ai.speechConfig() } returns AppResult.Failure(ApiError(ErrorKind.NotFound, "x", 404))
        coEvery { repo.create(any()) } answers {
            val r = firstArg<SaveCelebrationRequest>(); saved += r
            AppResult.Success(MyCelebration("srv-${saved.size}", r.kind, r.name, r.month, r.day, source = r.source))
        }
        monitor.setOnline(online)
        return CelebrationQuickAddViewModel(ai, repo, session, monitor, messenger, prefs, voice)
    }

    private val said = "remind me on 31 dec to give birthday wish to aditya"
    private fun found(vararg c: CelebrationCandidate) = AppResult.Success(ParseCelebrationResponse("ex-1", "gemini", c.toList()))
    private val aditya = CelebrationCandidate("c1", "birthday", "Aditya", 12, 31, sourceText = said)

    @Test fun addReadsTheSentenceAndShowsAnEditableReviewWithoutSavingAnything() {
        val req = slot<ParseCelebrationRequest>()
        coEvery { ai.parseCelebration(capture(req)) } returns found(aditya)
        val v = vm()
        v.setText(said)
        v.parse()
        val rv = v.state.value.review!!
        assertEquals(1, rv.drafts.size); assertEquals("Aditya", rv.drafts[0].name); assertEquals("31", rv.drafts[0].day); assertEquals(12, rv.drafts[0].month)
        assertEquals("ex-1", rv.extractionId)
        assertEquals(said, req.captured.text); assertEquals("text", req.captured.source); assertEquals("Asia/Kolkata", req.captured.timezone)
        assertEquals("hi-IN", req.captured.language) // typed text uses the profile language, like the other quick-adds
        assertTrue(saved.isEmpty())
        coVerify(exactly = 0) { repo.create(any()) }
    }

    @Test fun saveSendsTheEditedValuesWithSourceAiThenResetsAndAnnouncesIt() = runTest {
        coEvery { ai.parseCelebration(any()) } returns found(aditya)
        val v = vm()
        v.events.test {
            v.setText(said); v.parse()
            v.edit("c1") { it.copy(name = "Aditya K", year = "1993", note = "send cake") }
            v.save()
            assertEquals(CelebrationQuickAddEvent.Saved(1), awaitItem())
        }
        assertEquals(listOf(SaveCelebrationRequest("birthday", "Aditya K", 12, 31, 1993, "send cake", "ai")), saved)
        assertNull(v.state.value.review); assertEquals("", v.state.value.voice.text); assertEquals(QuickBusy.None, v.state.value.busy)
        coVerify { messenger.success("1 date saved") }
        coVerify { ai.feedback(match { it.candidateId == "c1" && it.accepted && it.corrections.isEmpty() }) }
    }

    @Test fun severalDatesInOneSentenceAreAllReviewedAndRemovedOnesAreNotSaved() = runTest {
        coEvery { ai.parseCelebration(any()) } returns found(aditya, CelebrationCandidate("c2", "anniversary", "Priya", 2, 14))
        val v = vm()
        v.events.test {
            v.setText("aditya birthday 31 dec and priya anniversary 14 feb"); v.parse()
            assertEquals(2, v.state.value.review!!.drafts.size)
            v.remove("c1")
            assertEquals(listOf("c2"), v.state.value.review!!.drafts.map { it.candidateId })
            v.save()
            assertEquals(CelebrationQuickAddEvent.Saved(1), awaitItem())
        }
        assertEquals(listOf("Priya"), saved.map { it.name })
    }

    @Test fun anIncompleteDateMustBeFixedBeforeSaving() {
        coEvery { ai.parseCelebration(any()) } returns found(CelebrationCandidate("c1", name = "Aditya", month = 0, day = 0))
        val v = vm()
        v.setText("aditya birthday"); v.parse()
        v.save()
        assertTrue(v.state.value.review!!.showErrors); assertNotNull(v.state.value.message)
        coVerify(exactly = 0) { repo.create(any()) }
        v.edit("c1") { it.copy(day = "31", month = 12) }
        v.save()
        assertEquals(1, saved.size)
    }

    @Test fun nothingFoundGivesAFriendlyMessageAndOffersTheManualForm() {
        coEvery { ai.parseCelebration(any()) } returns found()
        val v = vm()
        v.setText("what a lovely day"); v.parse()
        val s = v.state.value
        assertNull(s.review); assertTrue(s.nothingFound); assertTrue(s.message!!.contains("couldn't find"))
        assertEquals("what a lovely day", s.voice.text) // the text is kept so the user can fix it
        v.setText("what a lovely day!") // editing clears the message
        assertNull(v.state.value.message); assertFalse(v.state.value.nothingFound)
    }

    @Test fun tooShortTextAsksForMoreAndDoesNotCallTheAssistant() {
        val v = vm()
        v.setText("a"); v.parse()
        assertNotNull(v.state.value.message)
        coVerify(exactly = 0) { ai.parseCelebration(any()) }
    }

    @Test fun offlineTheAssistantIsNotCalledAndManualEntryIsOffered() {
        val v = vm(online = false)
        v.setText(said); v.parse()
        assertTrue(v.state.value.nothingFound); assertTrue(v.state.value.message!!.contains("offline"))
        coVerify(exactly = 0) { ai.parseCelebration(any()) }
    }

    @Test fun anUnavailableAssistantFallsBackToTheManualForm() {
        coEvery { ai.parseCelebration(any()) } returns AppResult.Failure(ApiError(ErrorKind.AiUnavailable, "down", 503))
        val v = vm()
        v.setText(said); v.parse()
        assertTrue(v.state.value.nothingFound); assertNull(v.state.value.review); assertEquals(QuickBusy.None, v.state.value.busy)
        // an older server without the endpoint: the manual form would fail the same way, so only the server message is shown
        coEvery { ai.parseCelebration(any()) } returns AppResult.Failure(ApiError(ErrorKind.NotFound, "no", 404))
        v.parse()
        assertFalse(v.state.value.nothingFound); assertEquals("no", v.state.value.message)
    }

    @Test fun aRejectedRequestShowsTheServerMessage() {
        coEvery { ai.parseCelebration(any()) } returns AppResult.Failure(ApiError(ErrorKind.Validation, "Text is too long", 422))
        val v = vm()
        v.setText(said); v.parse()
        assertEquals("Text is too long", v.state.value.message); assertFalse(v.state.value.nothingFound)
    }

    @Test fun aFailureHalfWayKeepsTheSavedOnesAndRetryNeverDuplicates() = runTest {
        coEvery { ai.parseCelebration(any()) } returns found(aditya, CelebrationCandidate("c2", "anniversary", "Priya", 2, 14))
        val v = vm()
        v.setText("two dates"); v.parse()
        var fail = true
        coEvery { repo.create(match { it.name == "Priya" }) } answers {
            if (fail) AppResult.Failure(ApiError(ErrorKind.Validation, "Bad", fields = mapOf("day" to "No such day")))
            else AppResult.Success(MyCelebration("srv-p", "anniversary", "Priya", 2, 14, source = "ai"))
        }
        v.events.test {
            v.save()
            assertEquals(CelebrationQuickAddEvent.Saved(1), awaitItem()) // the list reloads with what was saved
            assertEquals(mapOf("day" to "No such day"), v.state.value.review!!.serverErrors["c2"])
            assertEquals(QuickBusy.None, v.state.value.busy)
            fail = false
            v.save()
            assertEquals(CelebrationQuickAddEvent.Saved(2), awaitItem())
        }
        assertNull(v.state.value.review)
        coVerify(exactly = 1) { repo.create(match { it.name == "Aditya" }) }
    }

    @Test fun cancelThrowsTheReviewAwayWithoutSaving() {
        coEvery { ai.parseCelebration(any()) } returns found(aditya)
        val v = vm()
        v.setText(said); v.parse(); v.cancelReview()
        assertNull(v.state.value.review); assertTrue(saved.isEmpty())
    }

    @Test fun excludingEveryDateAsksForOne() {
        coEvery { ai.parseCelebration(any()) } returns found(aditya)
        val v = vm()
        v.setText(said); v.parse()
        v.edit("c1") { it.copy(include = false) }
        v.save()
        assertTrue(saved.isEmpty()); assertNotNull(v.state.value.message)
    }
}
