package co.tay.app.core.voice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SpeechLogicTest {
    private fun run(start: SpeechModel, vararg events: SpeechEvent): Pair<SpeechModel, List<SpeechEffect>> {
        var m = start
        val all = mutableListOf<SpeechEffect>()
        for (e in events) { val (n, fx) = SpeechLogic.reduce(m, e); m = n; all += fx }
        return m to all
    }

    private val listening = SpeechLogic.reduce(SpeechModel(), SpeechEvent.Start(preferOffline = false)).first

    @Test fun startBeginsASession() {
        val (m, fx) = SpeechLogic.reduce(SpeechModel(), SpeechEvent.Start(preferOffline = true))
        assertEquals(SpeechState.Listening, m.state)
        assertTrue(m.sessionActive)
        assertEquals(listOf<SpeechEffect>(SpeechEffect.StartSession(true)), fx)
    }

    @Test fun startWhileListeningIsIgnored() {
        val (m, fx) = SpeechLogic.reduce(listening, SpeechEvent.Start(false))
        assertEquals(listening, m); assertTrue(fx.isEmpty())
    }

    @Test fun finalResultIsEmittedAndTheSessionRestarts() {
        val (m, fx) = run(listening, SpeechEvent.Partial("send the rep"), SpeechEvent.Final("send the report"))
        assertEquals("", m.partial); assertFalse(m.sessionActive)
        assertEquals(listOf(SpeechEffect.EmitFinal("send the report"), SpeechEffect.ScheduleRestart(SpeechLogic.RESTART_DELAY_MS)), fx)
        val (again, fx2) = SpeechLogic.reduce(m, SpeechEvent.RestartDue)
        assertTrue(again.sessionActive); assertEquals(listOf<SpeechEffect>(SpeechEffect.StartSession(false)), fx2)
    }

    @Test fun noMatchAndTimeoutRestartSilently() {
        for (code in listOf(SpeechErrors.NO_MATCH, SpeechErrors.SPEECH_TIMEOUT)) {
            val (m, fx) = SpeechLogic.reduce(listening, SpeechEvent.Error(code))
            assertEquals(SpeechState.Listening, m.state); assertNull(m.issue)
            assertEquals(listOf<SpeechEffect>(SpeechEffect.ScheduleRestart(SpeechLogic.RESTART_DELAY_MS)), fx)
        }
    }

    @Test fun tooManySilentSessionsStopDictationWithoutFallingBackToTyping() {
        var m = listening
        var last: Pair<SpeechModel, List<SpeechEffect>> = m to emptyList()
        repeat(SpeechLogic.MAX_SILENT_RESTARTS + 1) {
            last = SpeechLogic.reduce(m, SpeechEvent.Error(SpeechErrors.NO_MATCH))
            m = last.first
            if (m.state == SpeechState.Listening) m = SpeechLogic.reduce(m, SpeechEvent.RestartDue).first
        }
        assertEquals(SpeechState.Idle, m.state)
        assertEquals(SpeechFailure.NoSpeech, m.issue?.failure)
        assertFalse(m.issue!!.fallbackToTyping)
    }

    @Test fun speechResetsTheSilenceCounter() {
        var m = listening
        repeat(5) { m = SpeechLogic.reduce(SpeechLogic.reduce(m, SpeechEvent.Error(SpeechErrors.NO_MATCH)).first, SpeechEvent.RestartDue).first }
        assertEquals(5, m.silentRestarts)
        m = SpeechLogic.reduce(m, SpeechEvent.Partial("hello")).first
        assertEquals(0, m.silentRestarts)
    }

    @Test fun partialTextIsKeptWhenASessionEndsWithAnError() {
        val (m, fx) = run(listening, SpeechEvent.Partial("call the client"), SpeechEvent.Error(SpeechErrors.NO_MATCH))
        assertTrue(SpeechEffect.EmitFinal("call the client") in fx)
        assertEquals("", m.partial)
    }

    @Test fun busyRecognizerIsRetriedThenGivenUp() {
        var m = listening
        repeat(SpeechLogic.MAX_BUSY_RETRIES) {
            val (n, fx) = SpeechLogic.reduce(m, SpeechEvent.Error(SpeechErrors.RECOGNIZER_BUSY))
            assertEquals(SpeechState.Listening, n.state)
            assertTrue(fx.any { it is SpeechEffect.ScheduleRestart })
            m = SpeechLogic.reduce(n, SpeechEvent.RestartDue).first
        }
        val (end, _) = SpeechLogic.reduce(m, SpeechEvent.Error(SpeechErrors.RECOGNIZER_BUSY))
        assertEquals(SpeechState.Idle, end.state); assertEquals(SpeechFailure.Busy, end.issue?.failure)
    }

    @Test fun networkErrorTriesOfflineOnceThenFallsBackToTyping() {
        val (retry, fx) = SpeechLogic.reduce(listening, SpeechEvent.Error(SpeechErrors.NETWORK))
        assertTrue(retry.preferOffline); assertEquals(SpeechState.Listening, retry.state)
        assertTrue(fx.any { it is SpeechEffect.ScheduleRestart })
        val started = SpeechLogic.reduce(retry, SpeechEvent.RestartDue)
        assertEquals(listOf<SpeechEffect>(SpeechEffect.StartSession(true)), started.second)
        val (end, _) = SpeechLogic.reduce(started.first, SpeechEvent.Error(SpeechErrors.NETWORK_TIMEOUT))
        assertEquals(SpeechFailure.Network, end.issue?.failure); assertTrue(end.issue!!.fallbackToTyping)
    }

    @Test fun permissionLanguageAudioAndServiceFailuresAreFatalWithClearMessages() {
        val cases = mapOf(
            SpeechErrors.INSUFFICIENT_PERMISSIONS to SpeechFailure.PermissionDenied,
            SpeechErrors.LANGUAGE_NOT_SUPPORTED to SpeechFailure.LanguageUnsupported,
            SpeechErrors.LANGUAGE_UNAVAILABLE to SpeechFailure.LanguageUnsupported,
            SpeechErrors.AUDIO to SpeechFailure.AudioUnavailable,
        )
        for ((code, failure) in cases) {
            val (m, fx) = SpeechLogic.reduce(listening, SpeechEvent.Error(code))
            assertEquals(SpeechState.Idle, m.state); assertEquals(failure, m.issue?.failure)
            assertTrue(m.issue!!.message.isNotBlank()); assertTrue(SpeechEffect.CancelSession in fx)
        }
        assertEquals(SpeechFailure.ServiceUnavailable, SpeechLogic.reduce(SpeechModel(), SpeechEvent.ServiceMissing).first.issue?.failure)
        assertEquals(SpeechFailure.PermissionDenied, SpeechLogic.reduce(SpeechModel(), SpeechEvent.PermissionMissing).first.issue?.failure)
    }

    @Test fun clientErrorsAreRetriedTwice() {
        var m = listening
        repeat(SpeechLogic.MAX_CLIENT_RETRIES) { m = SpeechLogic.reduce(SpeechLogic.reduce(m, SpeechEvent.Error(SpeechErrors.CLIENT)).first, SpeechEvent.RestartDue).first }
        assertEquals(SpeechState.Listening, m.state)
        assertEquals(SpeechState.Idle, SpeechLogic.reduce(m, SpeechEvent.Error(SpeechErrors.CLIENT)).first.state)
    }

    @Test fun stopAsksTheEngineToFinishAndDeliversWhatWasHeard() {
        val (stopped, fx) = SpeechLogic.reduce(listening, SpeechEvent.Stop)
        assertEquals(SpeechState.Idle, stopped.state)
        assertTrue(SpeechEffect.StopSession in fx); assertTrue(fx.any { it is SpeechEffect.ScheduleFlush })
        val (done, out) = SpeechLogic.reduce(stopped, SpeechEvent.Final("buy milk"))
        assertEquals(listOf<SpeechEffect>(SpeechEffect.EmitFinal("buy milk")), out) // no restart after a stop
        assertFalse(done.sessionActive)
    }

    @Test fun flushTimeoutCommitsThePartialWhenTheEngineNeverAnswers() {
        val (m, fx) = run(listening, SpeechEvent.Partial("remind me tomorrow"), SpeechEvent.Stop, SpeechEvent.FlushTimeout)
        assertTrue(SpeechEffect.EmitFinal("remind me tomorrow") in fx)
        assertFalse(m.sessionActive)
    }

    @Test fun errorAfterStopOnlyKeepsThePartial() {
        val (m, fx) = run(listening, SpeechEvent.Partial("order paper"), SpeechEvent.Stop, SpeechEvent.Error(SpeechErrors.NO_MATCH))
        assertNull(m.issue); assertTrue(SpeechEffect.EmitFinal("order paper") in fx)
        assertFalse(fx.any { it is SpeechEffect.ScheduleRestart })
    }

    @Test fun pauseKeepsTheStateAndResumeStartsAgain() {
        val (paused, _) = SpeechLogic.reduce(listening, SpeechEvent.Pause)
        assertEquals(SpeechState.Paused, paused.state)
        val (resumed, fx) = SpeechLogic.reduce(paused.copy(sessionActive = false), SpeechEvent.Start(false))
        assertEquals(SpeechState.Listening, resumed.state); assertEquals(listOf<SpeechEffect>(SpeechEffect.StartSession(false)), fx)
    }

    @Test fun startingWhileAStopIsPendingKeepsThePreviousPartial() {
        val (_, fx) = run(listening, SpeechEvent.Partial("first task"), SpeechEvent.Stop, SpeechEvent.Start(false))
        assertTrue(SpeechEffect.EmitFinal("first task") in fx)
    }

    @Test fun clearIssueRemovesTheMessage() {
        val failed = SpeechLogic.reduce(SpeechModel(), SpeechEvent.ServiceMissing).first
        assertNotNull(failed.issue); assertNull(SpeechLogic.reduce(failed, SpeechEvent.ClearIssue).first.issue)
    }

    @Test fun rmsRisesFastAndFallsSlowlyWithinZeroToOne() {
        val up = SpeechLogic.smoothRms(10f, 0f)
        val down = SpeechLogic.smoothRms(-2f, 1f)
        assertTrue(up in 0.5f..1f); assertTrue(down in 0.5f..1f)
        assertEquals(0f, SpeechLogic.smoothRms(-50f, 0f), 0f)
        assertEquals(1f, SpeechLogic.smoothRms(99f, 1f), 0f)
    }

    @Test fun textHelpers() {
        assertEquals("a b", SpeechLogic.appendText("a", " b "))
        assertEquals("b", SpeechLogic.appendText("", "b"))
        assertEquals("a", SpeechLogic.appendText("a", "  "))
        assertEquals("01:05", SpeechLogic.clock(65_400)); assertEquals("00:00", SpeechLogic.clock(-5))
    }

    @Test fun micPermissionFlow() {
        assertEquals(MicStep.Granted, MicPermissionLogic.next(granted = true, blockedBefore = true))
        assertEquals(MicStep.ExplainThenAsk, MicPermissionLogic.next(granted = false, blockedBefore = false))
        assertEquals(MicStep.OpenSettings, MicPermissionLogic.next(granted = false, blockedBefore = true))
    }

    @Test fun ttsTextIsChunkedOnSentenceBoundaries() {
        val text = (1..40).joinToString(" ") { "Sentence number $it ends here." }
        val chunks = SpeechOutput.chunkForSpeech(text, 200)
        assertTrue(chunks.size > 1); assertTrue(chunks.all { it.length <= 200 })
        assertEquals(text.replace(" ", ""), chunks.joinToString("").replace(" ", ""))
        assertEquals(listOf("short"), SpeechOutput.chunkForSpeech(" short ", 200))
    }
}
