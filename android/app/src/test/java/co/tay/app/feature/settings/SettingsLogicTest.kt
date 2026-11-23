package co.tay.app.feature.settings

import co.tay.app.core.datastore.UiPrefs
import co.tay.app.data.remote.dto.SpeechConfig
import co.tay.app.data.remote.dto.SpeechConsent
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.CategoryType
import co.tay.app.domain.model.NotificationPrefs
import co.tay.app.domain.model.User
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SettingsLogicTest {
    private val user = User(id = "u", name = "Asha Rao", email = "a@x.in", phone = "999", dateOfBirth = "1990-05-01")
    private val today = LocalDate.of(2026, 11, 17)

    @Test fun cleanFormIsNotDirtyAndSendsNothing() {
        val f = ProfileForm.of(user)
        assertFalse(f.dirty(user)); assertTrue(f.toPatch(user).isEmpty()); assertTrue(f.validate(today).isEmpty())
    }

    @Test fun clearingTheDateOfBirthSendsAnExplicitNull() {
        val f = ProfileForm.of(user).copy(dateOfBirth = null)
        assertTrue(f.dirty(user))
        val p = f.toPatch(user)
        assertEquals(setOf("dateOfBirth"), p.keys); assertEquals(JsonNull, p["dateOfBirth"])
    }

    @Test fun changedFieldsAreTrimmedAndOthersLeftAlone() {
        val p = ProfileForm.of(user).copy(name = "  Asha R ", phone = "", dateOfBirth = LocalDate.of(1991, 1, 2)).toPatch(user)
        assertEquals(setOf("name", "phone", "dateOfBirth"), p.keys)
        assertEquals("Asha R", p["name"]!!.jsonPrimitive.content); assertEquals("", p["phone"]!!.jsonPrimitive.content); assertEquals("1991-01-02", p["dateOfBirth"]!!.jsonPrimitive.content)
    }

    @Test fun profileValidation() {
        val errors = ProfileForm(" ", "", today.plusDays(1)).validate(today)
        assertEquals(setOf("name", "dateOfBirth"), errors.keys)
    }

    @Test fun notificationTogglesAndJson() {
        val p = NotificationKey.Sms.set(NotificationPrefs(), true)
        assertTrue(NotificationKey.Sms.get(p)); assertTrue(NotificationKey.Push.get(p))
        val j = p.toJson().jsonObject
        assertEquals(setOf("push", "email", "sms", "dailyDigest"), j.keys); assertTrue(j["sms"]!!.jsonPrimitive.boolean)
        assertFalse(NotificationKey.DailyDigest.get(NotificationKey.DailyDigest.set(p, false)))
    }

    @Test fun categoryFormRules() {
        assertEquals(setOf("name", "prefix"), CategoryForm(name = " ", prefix = "A").validate().keys)
        assertEquals(setOf("prefix"), CategoryForm(name = "Work", prefix = "ABCDEF").validate().keys)
        assertTrue(CategoryForm(name = "Work", prefix = "wk").validate().isEmpty())
        assertEquals("WK-0001", CategoryForm(name = "Work", prefix = "wk").numberPreview)
        assertEquals("PREFIX-0007", CategoryRules.numberPreview("", 7))
        val editing = CategoryForm.of(Category("c", name = "Home", type = CategoryType.Client, prefix = "HM", nextSequence = 12))
        assertEquals("HM-0012", editing.numberPreview); assertEquals("client", CategoryRules.wire(editing.type))
    }

    @Test fun timeZoneOptionsAlwaysIncludeTheCurrentZone() {
        val z = TimeZones.options("Mars/Olympus")
        assertTrue("Asia/Kolkata" in z); assertTrue("Mars/Olympus" in z); assertEquals(z.sorted(), z)
    }

    // ---------------- voice input ----------------

    private fun voice(enabled: Boolean = true, status: String = SpeechConsent.GRANTED, config: Boolean = true) =
        VoiceSettingsState(config = if (config) SpeechConfig(enabled = enabled, consent = SpeechConsent(status = status, version = "v")) else null)

    @Test fun `consent status text and actions follow the server state`() {
        val granted = voice()
        assertEquals(VoiceSettingsLogic.Status.Granted, VoiceSettingsLogic.status(granted))
        assertEquals("Allowed", VoiceSettingsLogic.statusText(VoiceSettingsLogic.status(granted)))
        assertTrue(VoiceSettingsLogic.canWithdraw(granted)); assertFalse(VoiceSettingsLogic.canAllow(granted))

        val withdrawn = voice(status = SpeechConsent.WITHDRAWN)
        assertEquals("Withdrawn", VoiceSettingsLogic.statusText(VoiceSettingsLogic.status(withdrawn)))
        assertTrue(VoiceSettingsLogic.canAllow(withdrawn)); assertFalse(VoiceSettingsLogic.canWithdraw(withdrawn))

        val none = voice(status = SpeechConsent.NOT_GRANTED)
        assertEquals("Not allowed", VoiceSettingsLogic.statusText(VoiceSettingsLogic.status(none)))
        assertTrue(VoiceSettingsLogic.canAllow(none))
    }

    @Test fun `no actions while the feature is off or the config is unknown`() {
        val off = voice(enabled = false)
        assertEquals(VoiceSettingsLogic.Status.Unavailable, VoiceSettingsLogic.status(off))
        assertFalse(VoiceSettingsLogic.canAllow(off)); assertFalse(VoiceSettingsLogic.canWithdraw(off))
        val unknown = voice(config = false)
        assertEquals(VoiceSettingsLogic.Status.Unknown, VoiceSettingsLogic.status(unknown))
        assertFalse(VoiceSettingsLogic.canAllow(unknown)); assertFalse(VoiceSettingsLogic.canWithdraw(unknown))
    }

    @Test fun `the settings voice selector shows auto for a missing preference and is independent of the profile language`() {
        assertEquals("auto", SettingsUiState(prefs = UiPrefs(voiceLanguage = null), language = "mr-IN").voiceLanguage)
        assertEquals("hi-IN", SettingsUiState(prefs = UiPrefs(voiceLanguage = "hi-IN"), language = "en-IN").voiceLanguage)
        assertEquals("auto", SettingsUiState(prefs = UiPrefs(voiceLanguage = "nonsense")).voiceLanguage)
    }
}
