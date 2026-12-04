package co.tay.app.feature.celebrations

import co.tay.app.core.network.TayJson
import co.tay.app.data.remote.dto.CelebrationCandidate
import co.tay.app.data.remote.dto.ExtractResponse
import co.tay.app.data.remote.dto.ParseCelebrationResponse
import co.tay.app.data.remote.dto.SaveCelebrationRequest
import kotlinx.serialization.encodeToString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The assistant's answer is read leniently: plain or scored fields, a `date` fallback, and an older server with none. */
class CelebrationCandidateTest {
    private fun parse(json: String) = TayJson.decodeFromString<CelebrationCandidate>(json)

    @Test fun plainFields() {
        val c = parse("""{"candidateId":"c1","kind":"birthday","name":"Aditya","month":12,"day":31,"year":null,"note":"give birthday wish","confidence":0.9,"sourceText":"remind me on 31 dec to give birthday wish to aditya"}""")
        assertEquals(CelebrationCandidate("c1", "birthday", "Aditya", 12, 31, null, "give birthday wish", 0.9, "remind me on 31 dec to give birthday wish to aditya"), c)
    }

    @Test fun scoredFieldsLikeTheExpenseCandidate() {
        val c = parse("""{"candidateId":"c2","kind":{"value":"Anniversary","confidence":0.8},"name":{"value":"Priya","confidence":0.95},"month":{"value":2,"confidence":0.9},"day":{"value":"14","confidence":0.9},"year":{"value":2015,"confidence":0.4},"confidence":{"value":0.7}}""")
        assertEquals("anniversary", c.kind); assertEquals("Priya", c.name); assertEquals(2, c.month); assertEquals(14, c.day); assertEquals(2015, c.year)
        assertEquals(0.7, c.confidence!!, 0.0)
    }

    @Test fun monthAndDayFromADateWhenTheyAreNotSeparate() {
        assertEquals(12 to 31, parse("""{"name":"A","date":"2026-12-31"}""").let { it.month to it.day })
        assertEquals(2 to 14, parse("""{"name":"A","date":"02-14"}""").let { it.month to it.day })
        // numbers sent as strings or decimals
        assertEquals(12 to 31, parse("""{"name":"A","month":"12","day":31.0}""").let { it.month to it.day })
    }

    @Test fun missingPiecesGiveASafeCandidateForTheUserToFix() {
        val c = parse("""{"name":"Aditya"}""")
        assertEquals("birthday", c.kind); assertEquals(0, c.month); assertEquals(0, c.day); assertNull(c.year); assertEquals("", c.candidateId)
        assertEquals(CelebrationCandidate(), parse("""["not","an","object"]"""))
        assertNull(parse("""{"name":"A","month":1,"day":2,"year":0}""").year)
    }

    @Test fun extractionWithoutCelebrationsStillDecodes() {
        val old = TayJson.decodeFromString<ExtractResponse>("""{"extractionId":"x","candidates":[],"expenses":[]}""")
        assertEquals(emptyList<CelebrationCandidate>(), old.celebrations)
        val withDates = TayJson.decodeFromString<ExtractResponse>("""{"extractionId":"x","celebrations":[{"candidateId":"c1","name":"Aditya","month":12,"day":31}]}""")
        assertEquals(listOf("Aditya"), withDates.celebrations.map { it.name })
        assertEquals(1, TayJson.decodeFromString<ParseCelebrationResponse>("""{"extractionId":"p","provider":"gemini","celebrations":[{"name":"A","month":1,"day":1}]}""").celebrations.size)
        assertEquals(0, TayJson.decodeFromString<ParseCelebrationResponse>("""{}""").celebrations.size)
    }

    @Test fun theCandidateRoundTrips() {
        val c = CelebrationCandidate("c1", "birthday", "Aditya", 12, 31, 1993, "x", 0.5, "s")
        assertEquals(c, TayJson.decodeFromString<CelebrationCandidate>(TayJson.encodeToString(c)))
    }

    @Test fun theSaveRequestSendsSourceAndOmitsEmptyOptionalFields() {
        val json = TayJson.encodeToString(SaveCelebrationRequest("birthday", "Aditya", 12, 31, source = "ai"))
        assertEquals("""{"kind":"birthday","name":"Aditya","month":12,"day":31,"source":"ai"}""", json)
    }
}
