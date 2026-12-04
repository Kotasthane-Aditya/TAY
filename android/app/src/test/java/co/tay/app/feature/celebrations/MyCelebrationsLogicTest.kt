package co.tay.app.feature.celebrations

import co.tay.app.data.remote.dto.CelebrationCandidate
import co.tay.app.data.remote.dto.MyCelebration
import co.tay.app.feature.admin.people.CelebrationKind
import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MyCelebrationsLogicTest {
    private fun entry(id: String, days: Int, name: String = id, kind: String = "birthday", years: Int? = null, month: Int = 12, day: Int = 31) =
        MyCelebration(id = id, kind = kind, name = name, month = month, day = day, years = years, daysAway = days)

    private fun draft(name: String = "Aditya", day: String = "31", month: Int? = 12, year: String = "", note: String = "", kind: CelebrationKind = CelebrationKind.Birthday) =
        CelebrationDraft("x", kind, name, day, month, year, note)

    // ---- grouping and ordering
    @Test fun groupsIntoTodayThisWeekAndLaterSortedByDaysThenName() {
        val g = MyCelebrationRules.group(listOf(entry("a", 40), entry("b", 0, "Zed"), entry("c", 6), entry("d", 7), entry("e", 0, "Amy"), entry("f", 1)))
        assertEquals(listOf("e", "b"), g.today.map { it.id })
        assertEquals(listOf("f", "c"), g.week.map { it.id })
        assertEquals(listOf("d", "a"), g.later.map { it.id })
        assertTrue(MyCelebrationRules.group(emptyList()).isEmpty)
    }

    // ---- labels
    @Test fun labelsForTheList() {
        assertEquals("31 Dec", MyCelebrationRules.dayMonth(12, 31, Locale.ENGLISH))
        assertEquals("29 Feb", MyCelebrationRules.dayMonth(2, 29, Locale.ENGLISH)) // leap day is a valid date
        assertEquals("Today", MyCelebrationRules.whenLabel(entry("a", 0)))
        assertEquals("Tomorrow", MyCelebrationRules.whenLabel(entry("a", 1)))
        assertEquals("In 27 days", MyCelebrationRules.whenLabel(entry("a", 27)))
        assertEquals("Turns 33", MyCelebrationRules.yearsLabel(entry("a", 1, years = 33)))
        assertEquals("5 years", MyCelebrationRules.yearsLabel(entry("a", 1, kind = "anniversary", years = 5)))
        assertEquals("1 year", MyCelebrationRules.yearsLabel(entry("a", 1, kind = "anniversary", years = 1)))
        assertNull(MyCelebrationRules.yearsLabel(entry("a", 1)))
        assertEquals("Birthday", MyCelebrationRules.kindLabel(CelebrationKind.Birthday))
        assertEquals("Anniversary", MyCelebrationRules.kindLabel(CelebrationKind.Anniversary))
        assertEquals(CelebrationKind.Anniversary, MyCelebrationRules.kindOf("Anniversary"))
        assertEquals(CelebrationKind.Birthday, MyCelebrationRules.kindOf("something-else"))
    }

    @Test fun monthLengthsAllowLeapDayUnlessAYearSaysOtherwise() {
        assertEquals(29, MyCelebrationRules.daysIn(2)); assertEquals(29, MyCelebrationRules.daysIn(2, 2024)); assertEquals(28, MyCelebrationRules.daysIn(2, 2023))
        assertEquals(30, MyCelebrationRules.daysIn(4)); assertEquals(31, MyCelebrationRules.daysIn(12))
    }

    // ---- validation
    @Test fun aCompleteDraftHasNoIssues() {
        assertTrue(MyCelebrationRules.issues(draft(), 2026).isEmpty())
        assertTrue(MyCelebrationRules.issues(draft(day = "29", month = 2), 2026).isEmpty()) // 29 Feb with no year
        assertTrue(MyCelebrationRules.issues(draft(day = "29", month = 2, year = "2024"), 2026).isEmpty())
        assertTrue(MyCelebrationRules.issues(draft(year = "1993", note = "send a gift"), 2026).isEmpty())
    }

    @Test fun eachMissingOrWrongFieldIsReportedOnItsOwnField() {
        assertEquals(setOf("name"), MyCelebrationRules.issues(draft(name = "  "), 2026).keys)
        assertEquals(setOf("name"), MyCelebrationRules.issues(draft(name = "x".repeat(201)), 2026).keys)
        assertEquals(setOf("month"), MyCelebrationRules.issues(draft(month = null), 2026).keys)
        assertEquals(setOf("day"), MyCelebrationRules.issues(draft(day = ""), 2026).keys)
        assertEquals(setOf("day"), MyCelebrationRules.issues(draft(day = "32"), 2026).keys)
        assertEquals(setOf("day"), MyCelebrationRules.issues(draft(day = "0"), 2026).keys)
        assertEquals(setOf("day"), MyCelebrationRules.issues(draft(day = "31", month = 4), 2026).keys) // April has 30
        assertEquals(setOf("day"), MyCelebrationRules.issues(draft(day = "30", month = 2), 2026).keys)
        assertEquals(setOf("day"), MyCelebrationRules.issues(draft(day = "29", month = 2, year = "2023"), 2026).keys)
        assertEquals(setOf("year"), MyCelebrationRules.issues(draft(year = "1899"), 2026).keys)
        assertEquals(setOf("year"), MyCelebrationRules.issues(draft(year = "2027"), 2026).keys)
        assertEquals(setOf("year"), MyCelebrationRules.issues(draft(year = "abc"), 2026).keys)
        assertEquals(setOf("note"), MyCelebrationRules.issues(draft(note = "n".repeat(301)), 2026).keys)
        assertEquals(setOf("name", "month", "day"), MyCelebrationRules.issues(draft(name = "", day = "", month = null), 2026).keys)
    }

    // ---- draft mapping
    @Test fun aCandidateBecomesAnEditableIncludedAiDraft() {
        val d = MyCelebrationRules.fromCandidate(CelebrationCandidate("c1", "anniversary", " Priya ", 2, 14, 2015, "dinner", 0.8, "Priya's anniversary is on 14 Feb"), 0)
        assertEquals("c1", d.candidateId); assertEquals(CelebrationKind.Anniversary, d.kind); assertEquals("Priya", d.name)
        assertEquals("14", d.day); assertEquals(2, d.month); assertEquals("2015", d.year); assertEquals("dinner", d.note)
        assertEquals("ai", d.source); assertTrue(d.include); assertEquals(0.8, d.confidence!!, 0.0); assertEquals("Priya's anniversary is on 14 Feb", d.heard)
    }

    @Test fun anIncompleteCandidateLeavesTheMissingFieldsBlankForTheUserToFill() {
        val d = MyCelebrationRules.fromCandidate(CelebrationCandidate("", name = "Aditya", month = 0, day = 0), 3)
        assertEquals("cel-3", d.candidateId); assertEquals("", d.day); assertNull(d.month)
        assertEquals(setOf("month", "day"), MyCelebrationRules.issues(d, 2026).keys)
    }

    @Test fun anExistingEntryBecomesAnEditableManualDraft() {
        val d = MyCelebrationRules.fromEntry(MyCelebration("m1", "birthday", "Aditya", 12, 31, year = 1993, note = "cake", source = "ai"))
        assertEquals("m1", d.candidateId); assertEquals("31", d.day); assertEquals(12, d.month); assertEquals("1993", d.year); assertEquals("cake", d.note)
        assertEquals(MyCelebrationRules.blank().copy(candidateId = "manual"), MyCelebrationRules.blank())
    }

    // ---- request bodies
    @Test fun theRequestIsTrimmedAndOptionalFieldsAreOmitted() {
        val r = MyCelebrationRules.toRequest(draft(name = " Aditya ", day = " 31 ", note = "  "))
        assertEquals("birthday", r.kind); assertEquals("Aditya", r.name); assertEquals(12, r.month); assertEquals(31, r.day)
        assertNull(r.year); assertNull(r.note); assertEquals("manual", r.source)
        val withAll = MyCelebrationRules.toRequest(draft(kind = CelebrationKind.Anniversary, year = "2015", note = " dinner ").copy(source = "ai"))
        assertEquals("anniversary", withAll.kind); assertEquals(2015, withAll.year); assertEquals("dinner", withAll.note); assertEquals("ai", withAll.source)
    }

    @Test fun thePatchClearsAClearedYearAndNoteWithExplicitNulls() {
        val p = MyCelebrationRules.toPatch(draft(name = "Aditya K", year = "", note = ""))
        assertEquals("Aditya K", p["name"]?.toString()?.trim('"'))
        assertTrue(p.containsKey("year") && p["year"].toString() == "null")
        assertTrue(p.containsKey("note") && p["note"].toString() == "null")
        assertEquals("31", p["day"].toString())
    }

    @Test fun serverFieldErrorsKeepOnlyKnownFields() {
        assertEquals(mapOf("day" to "bad", "name" to "short"), MyCelebrationRules.serverErrors(mapOf("day" to "bad", "name" to "short", "x" to "y")))
    }

    @Test fun savedMessageIsPlural() {
        assertEquals("1 date saved", MyCelebrationRules.savedMessage(1)); assertEquals("3 dates saved", MyCelebrationRules.savedMessage(3))
    }
}
