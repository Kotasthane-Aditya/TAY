package co.tay.app.feature.capture

import co.tay.app.data.remote.dto.SpeechConfig
import co.tay.app.data.remote.dto.SpeechConsent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class VoicePlanTest {
    private fun config(enabled: Boolean = true, status: String = SpeechConsent.GRANTED, required: Boolean = true, languages: List<String> = listOf("auto", "en-IN", "hi-IN", "mr-IN")) =
        SpeechConfig(enabled = enabled, languages = languages, consent = SpeechConsent(required = required, version = "v1", status = status))

    private fun plan(config: SpeechConfig?, language: String, online: Boolean = true, bypassed: Boolean = false) =
        VoicePlanner.plan(config, language, online, bypassed)

    // ---------------------------------------------------------------- decision matrix

    @Test fun `server mode needs enabled, granted consent, a server language and a connection`() {
        for (lang in listOf("auto", "en-IN", "hi-IN", "mr-IN", "en-US")) assertEquals(lang, VoiceMode.Server, plan(config(), lang))
    }

    @Test fun `consent not granted or withdrawn asks for consent for server languages`() {
        for (status in listOf(SpeechConsent.NOT_GRANTED, SpeechConsent.WITHDRAWN)) {
            for (lang in listOf("auto", "en-IN", "hi-IN", "mr-IN")) assertEquals("$status $lang", VoiceMode.ConsentNeeded, plan(config(status = status), lang))
        }
    }

    @Test fun `consent that is not required counts as satisfied`() {
        assertEquals(VoiceMode.Server, plan(config(status = SpeechConsent.NOT_GRANTED, required = false), "auto"))
    }

    @Test fun `on device only languages never go to the server`() {
        for (lang in listOf("gu-IN", "ta-IN", "te-IN", "bn-IN", "es-ES", "fr-FR")) {
            assertEquals(lang, VoiceMode.OnDevice, plan(config(), lang))
            assertEquals(lang, VoiceMode.OnDevice, plan(config(status = SpeechConsent.NOT_GRANTED), lang)) // no consent prompt either
        }
    }

    @Test fun `disabled, missing config and offline fall back to on device`() {
        assertEquals(VoiceMode.OnDevice, plan(config(enabled = false), "mr-IN"))
        assertEquals(VoiceMode.OnDevice, plan(null, "hi-IN"))
        assertEquals(VoiceMode.OnDevice, plan(config(), "en-IN", online = false))
    }

    @Test fun `auto without the server is blocked and never becomes english`() {
        assertEquals(VoiceMode.BlockedAutoOnDevice, plan(config(enabled = false), "auto"))
        assertEquals(VoiceMode.BlockedAutoOnDevice, plan(null, "auto"))
        assertEquals(VoiceMode.BlockedAutoOnDevice, plan(config(), "auto", online = false))
        assertEquals(VoiceMode.BlockedAutoOnDevice, plan(config(), "auto", bypassed = true))
        // a blank language is auto (the server normalises '' to auto too)
        assertEquals(VoiceMode.BlockedAutoOnDevice, plan(null, ""))
        assertEquals(VoiceMode.Server, plan(config(), ""))
    }

    @Test fun `declining consent or hitting the quota bypasses the server for explicit languages`() {
        assertEquals(VoiceMode.OnDevice, plan(config(status = SpeechConsent.NOT_GRANTED), "mr-IN", bypassed = true))
        assertEquals(VoiceMode.OnDevice, plan(config(), "hi-IN", bypassed = true))
    }

    @Test fun `the servers own language list narrows what is sent`() {
        val onlyEnglish = config(languages = listOf("auto", "en-IN"))
        assertEquals(VoiceMode.Server, plan(onlyEnglish, "en-US"))   // en-* is English
        assertEquals(VoiceMode.OnDevice, plan(onlyEnglish, "mr-IN"))
        assertEquals(VoiceMode.Server, plan(config(languages = emptyList()), "mr-IN")) // unlisted = contract default
        assertTrue(VoicePlanner.serverCapable(null, "hi-IN"))
        assertFalse(VoicePlanner.serverCapable(null, "ta-IN"))
    }

    @Test fun `on device dictation is possible for every language except auto`() {
        assertTrue(VoicePlanner.onDeviceCapable("mr-IN"))
        assertFalse(VoicePlanner.onDeviceCapable("auto"))
        assertFalse(VoicePlanner.onDeviceCapable(""))
    }

    @Test fun `hints explain the mode`() {
        assertTrue(VoicePlanner.hint(VoiceMode.Server, "auto")!!.contains("detected"))
        assertFalse(VoicePlanner.hint(VoiceMode.Server, "hi-IN")!!.contains("detected"))
        assertTrue(VoicePlanner.hint(VoiceMode.OnDevice, "ta-IN")!!.contains("this device only"))
        assertEquals("Dictating on this device.", VoicePlanner.hint(VoiceMode.OnDevice, "en-US"))
        assertNotNull(VoicePlanner.hint(VoiceMode.ConsentNeeded, "auto"))
        assertNull(VoicePlanner.hint(VoiceMode.BlockedAutoOnDevice, "auto"))
        assertTrue(VoicePlanner.AUTO_BLOCKED_MESSAGE.startsWith("Auto-detect needs server transcription."))
    }

    // ---------------------------------------------------------------- languages: selector, persistence, migration, extraction

    @Test fun `selector order is auto, english, hindi, marathi, then the on device group`() {
        val codes = VoiceLanguages.all.map { it.code }
        assertEquals(listOf("auto", "en-IN", "hi-IN", "mr-IN"), codes.take(4))
        assertTrue("en-US" in codes && VoiceLanguages.isServerCapable("en-US"))
        val onDevice = VoiceLanguages.all.filterNot { it.serverCapable }.map { it.code }
        assertEquals(listOf("gu-IN", "ta-IN", "te-IN", "bn-IN", "es-ES", "fr-FR"), onDevice)
        assertEquals(codes.size, codes.toSet().size)
        assertEquals(VoiceLanguages.all.size - 1, VoiceLanguages.concrete.size)
        assertTrue(VoiceLanguages.concrete.none { it.code == "auto" })
    }

    @Test fun `a missing or unknown saved voice language migrates to auto`() {
        assertEquals("auto", VoiceLanguages.selection(null))
        assertEquals("auto", VoiceLanguages.selection(""))
        assertEquals("auto", VoiceLanguages.selection("xx-XX"))
        assertEquals("auto", VoiceLanguages.DEFAULT_PREFERENCE)
    }

    @Test fun `saved choices are kept exactly`() {
        for (c in VoiceLanguages.all.map { it.code }) assertEquals(c, VoiceLanguages.selection(c))
    }

    @Test fun `resolve still gives a concrete language for dictation and extraction fallbacks but never auto`() {
        assertEquals("hi-IN", VoiceLanguages.resolve("hi-IN", "en-IN"))
        assertEquals("fr-FR", VoiceLanguages.resolve(null, "fr-FR"))
        assertEquals("fr-FR", VoiceLanguages.resolve("auto", "fr-FR"))
        assertEquals("en-IN", VoiceLanguages.resolve("auto", null))
        assertEquals("en-IN", VoiceLanguages.resolve("xx-XX", "yy-YY"))
    }

    @Test fun `extraction language is detected, then selected unless auto, then profile, then english`() {
        assertEquals("mr-IN", VoiceLanguages.extractionLanguage("mr-IN", "hi-IN", "en-IN"))
        assertEquals("hi-IN", VoiceLanguages.extractionLanguage(null, "hi-IN", "en-IN"))
        assertEquals("hi-IN", VoiceLanguages.extractionLanguage("", "hi-IN", "en-IN"))
        assertEquals("mr-IN", VoiceLanguages.extractionLanguage(null, "auto", "mr-IN"))
        assertEquals("en-IN", VoiceLanguages.extractionLanguage(null, "auto", null))
        assertEquals("en-IN", VoiceLanguages.extractionLanguage(null, "auto", ""))
        assertEquals("en-IN", VoiceLanguages.extractionLanguage("auto", "auto", "auto"))
    }

    @Test fun `labels`() {
        assertEquals("Auto-detect", VoiceLanguages.label("auto"))
        assertEquals("Español", VoiceLanguages.label("es-ES"))
        assertEquals("मराठी", VoiceLanguages.shortLabel("mr-IN"))
        assertEquals("हिन्दी", VoiceLanguages.shortLabel("hi-IN"))
        assertEquals("English", VoiceLanguages.shortLabel("en-IN"))
    }
}
