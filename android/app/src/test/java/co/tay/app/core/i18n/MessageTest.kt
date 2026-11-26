package co.tay.app.core.i18n

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Locale

class MessageTest {
    private val en = Locale.forLanguageTag("en-IN")

    @Test fun interpolationReplacesKnownVarsAndLeavesUnknownBraces() {
        assertEquals("Hello Anita", Message.format("Hello {name}", mapOf("name" to "Anita")))
        assertEquals("3 of 10", Message.format("{n} of {total}", mapOf("n" to 3, "total" to 10)))
        assertEquals("No vars {here}", Message.format("No vars {here}"))
        assertEquals("Keep {missing}", Message.format("Keep {missing}", mapOf("other" to 1)))
        assertEquals("Year 2026", Message.format("Year {y}", mapOf("y" to 2026)))
    }

    @Test fun pluralPicksOneOrOtherAndExactMatchesWin() {
        val m = "{count, plural, =0 {No tasks} one {# task} other {# tasks}}"
        assertEquals("No tasks", Message.format(m, mapOf("count" to 0), en))
        assertEquals("1 task", Message.format(m, mapOf("count" to 1), en))
        assertEquals("5 tasks", Message.format(m, mapOf("count" to 5), en))
        assertEquals("12,345 tasks", Message.format(m, mapOf("count" to 12345), en))
        assertEquals("2 entries in May", Message.format("{count, plural, one {# entry} other {# entries}} in {range}", mapOf("count" to 2, "range" to "May"), en))
    }

    @Test fun pluralAndPlaceholdersCombineAcrossScripts() {
        assertEquals("3 कार्य — अनिता", Message.format("{count, plural, one {# कार्य} other {# कार्य}} — {who}", mapOf("count" to 3, "who" to "अनिता"), Locale.forLanguageTag("hi-IN")))
        assertEquals("a Z", Message.format("{n, plural, one {a {x}} other {b {x}}}", mapOf("n" to 1, "x" to "Z"), en))
    }

    @Test fun malformedMessagesNeverThrow() {
        Message.format("{count, plural, one {# x", mapOf("count" to 1), en)
        Message.format("} {", mapOf("a" to 1), en)
    }

    @Test fun fallbackChainEndsWithEnglishAndHasNoLoops() {
        val fb = mapOf("hi" to "en", "mr" to "hi", "kok" to "mr", "x" to "y", "y" to "x")
        assertEquals(listOf("kok", "mr", "hi", "en"), Message.chain("kok", fb::get))
        assertEquals(listOf("en"), Message.chain("en", fb::get))
        assertEquals(listOf("x", "y", "en"), Message.chain("x", fb::get))
        assertEquals(listOf("unknown", "en"), Message.chain("unknown", fb::get))
    }

    @Test fun lookupUsesTheFirstCatalogThatHasTheKeyElseTheEnglishKey() {
        val cats = mapOf("kok" to mapOf("A" to "a-kok"), "mr" to mapOf("A" to "a-mr", "B" to "b-mr"), "hi" to mapOf("A" to "a-hi", "B" to "b-hi", "C" to "c-hi"))
        val chain = listOf("kok", "mr", "hi", "en")
        assertEquals("a-kok" to "kok", Message.lookup("A", chain, cats))
        assertEquals("b-mr" to "mr", Message.lookup("B", chain, cats))
        assertEquals("c-hi" to "hi", Message.lookup("C", chain, cats))
        assertEquals("Only English" to "en", Message.lookup("Only English", chain, cats))
        assertEquals("A" to "en", Message.lookup("A", listOf("hi"), mapOf("hi" to mapOf("A" to ""))))
        assertTrue(Message.lookup("A", listOf("en"), cats).second == "en")
    }
}
