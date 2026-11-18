package co.tay.app.feature.admin.org

import co.tay.app.domain.model.*
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.*
import org.junit.Test

class HexTest {
    @Test fun validity() {
        assertTrue(Hex.isValid("#4f46e5")); assertTrue(Hex.isValid("#ABCDEF"))
        assertFalse(Hex.isValid("4f46e5")); assertFalse(Hex.isValid("#fff")); assertFalse(Hex.isValid("#gggggg")); assertFalse(Hex.isValid(""))
        assertEquals("#4f46e5", Hex.normalize(" 4f46e5 ")); assertEquals("#4f46e5", Hex.normalize("#4f46e5"))
    }

    @Test fun contrast() {
        assertEquals(1.0, Hex.luminance("#ffffff"), 0.001); assertEquals(0.0, Hex.luminance("#000000"), 0.001)
        assertTrue(Hex.isLowContrast("#ffff99")); assertFalse(Hex.isLowContrast("#4f46e5")); assertFalse(Hex.isLowContrast("not a colour"))
        assertEquals(21.0, Hex.contrastWithWhite("#000000"), 0.1)
    }
}

class CategoryRulesTest {
    @Test fun prefixRules() {
        assertTrue(CategoryRules.isValidPrefix("HR")); assertTrue(CategoryRules.isValidPrefix("ABCDE"))
        assertFalse(CategoryRules.isValidPrefix("H")); assertFalse(CategoryRules.isValidPrefix("ABCDEF")); assertFalse(CategoryRules.isValidPrefix("hr")); assertFalse(CategoryRules.isValidPrefix("H1"))
        assertEquals("ABCDE", CategoryRules.normalizePrefix("ab-c1de fg"))
    }

    @Test fun suggestions() {
        assertEquals("HUM", CategoryRules.suggestPrefix("Human"))
        assertEquals("HR", CategoryRules.suggestPrefix("Human Resources"))
        assertEquals("ABGDE", CategoryRules.suggestPrefix("Alpha Beta Gamma Delta Epsilon Zeta"))
        assertEquals("", CategoryRules.suggestPrefix("123"))
    }

    @Test fun numbering() {
        assertEquals("HR-0001", CategoryRules.fmtNumber("HR", 1)); assertEquals("XX-0001", CategoryRules.fmtNumber("", 0)); assertEquals("HR-12345", CategoryRules.fmtNumber("HR", 12345))
        val existing = Category(id = "c", name = "HR", prefix = "HR", nextSequence = 7)
        assertEquals("HR-0007", CategoryRules.preview(CategoryForm(prefix = "HR"), existing))
        assertEquals("HR-0003", CategoryRules.preview(CategoryForm(prefix = "HR", reset = "3"), existing))
        assertTrue(CategoryRules.resetsLower(existing, "3")); assertFalse(CategoryRules.resetsLower(existing, "9")); assertFalse(CategoryRules.resetsLower(existing, ""))
    }

    @Test fun validation() {
        val ok = CategoryForm(name = "HR", prefix = "HR", color = "#4f46e5")
        assertTrue(CategoryRules.validate(ok).isEmpty())
        assertEquals(setOf("name", "prefix", "color"), CategoryRules.validate(CategoryForm(color = "red")).keys)
        assertTrue("nextSequence" in CategoryRules.validate(ok.copy(reset = "0")))
        assertTrue("nextSequence" in CategoryRules.validate(ok.copy(reset = "1000000")))
        assertTrue(CategoryRules.validate(ok.copy(reset = "999999")).isEmpty())
    }

    @Test fun payloads() {
        val f = CategoryForm(name = " HR ", type = CategoryType.Client, prefix = "HR", color = "#ABCDEF", reset = "12")
        val p = CategoryRules.updatePatch(f)
        assertEquals("HR", p["name"]!!.jsonPrimitive.content); assertEquals("client", p["type"]!!.jsonPrimitive.content)
        assertEquals("#abcdef", p["color"]!!.jsonPrimitive.content); assertEquals(12, p["nextSequence"]!!.jsonPrimitive.content.toInt())
        assertFalse(CategoryRules.updatePatch(f.copy(reset = "")).containsKey("nextSequence"))
        assertEquals(false, CategoryRules.activePatch(false)["active"]!!.jsonPrimitive.boolean)
        val req = CategoryRules.createRequest(f)
        assertEquals("HR", req.name); assertNull(req.nextSequence)
    }

    @Test fun sortingActiveFirst() {
        val list = listOf(
            Category(id = "1", name = "b", type = CategoryType.Project), Category(id = "2", name = "a", type = CategoryType.Project, active = false),
            Category(id = "3", name = "c", type = CategoryType.Project), Category(id = "4", name = "d", type = CategoryType.Client),
        )
        assertEquals(listOf("1", "3", "2"), CategoryRules.sorted(list, CategoryType.Project).map { it.id })
        assertEquals(3, CategoryRules.counts(list)[CategoryType.Project])
    }
}

class RuleRulesTest {
    private fun rule(event: NotificationEvent, enabled: Boolean = true, ch: List<NotificationChannel> = listOf(NotificationChannel.Push), lead: Int = 60) =
        NotificationRule(id = event.name, event = event, channels = ch, leadMinutes = lead, enabled = enabled)

    @Test fun sortedByEventOrder() {
        val s = RuleRules.sorted(listOf(rule(NotificationEvent.TaskOverdue), rule(NotificationEvent.TaskAssigned), rule(NotificationEvent.FollowUpDue)))
        assertEquals(listOf(NotificationEvent.TaskAssigned, NotificationEvent.FollowUpDue, NotificationEvent.TaskOverdue), s.map { it.event })
    }

    @Test fun editingState() {
        val r = rule(NotificationEvent.DeadlineApproaching)
        var d = RuleRules.draftOf(r)
        assertFalse(RuleRules.isDirty(r, d))
        d = RuleRules.toggleChannel(d, NotificationChannel.Email)
        assertTrue(RuleRules.isDirty(r, d))
        d = RuleRules.toggleChannel(d, NotificationChannel.Email)
        assertFalse(RuleRules.isDirty(r, d))
        assertTrue(RuleRules.isDirty(r, d.copy(enabled = false)))
        assertTrue(RuleRules.isDirty(r, d.copy(leadMinutes = 15)))
    }

    @Test fun validationRequiresAChannelWhenEnabled() {
        assertTrue(RuleRules.validate(RuleDraft(enabled = true)).containsKey("channels"))
        assertTrue(RuleRules.validate(RuleDraft(enabled = false)).isEmpty())
        assertTrue(RuleRules.validate(RuleDraft(enabled = true, channels = setOf(NotificationChannel.Sms))).isEmpty())
    }

    @Test fun leadOptionsKeepCustomValue() {
        assertEquals(5, RuleRules.leadOptions(60).size)
        val o = RuleRules.leadOptions(45)
        assertEquals(6, o.size); assertEquals(45 to "45 minutes before", o.first())
    }

    @Test fun requestEscalationOnlyForOverdue() {
        val overdue = rule(NotificationEvent.TaskOverdue)
        val q = RuleRules.request(overdue, RuleRules.draftOf(overdue))
        assertEquals(24, q.escalateAfterHours); assertEquals(EscalateTo.Manager, q.escalateTo)
        val q2 = RuleRules.request(overdue, RuleRules.draftOf(overdue).copy(escalateAfterHours = 48, escalateTo = EscalateTo.Admin))
        assertEquals(48, q2.escalateAfterHours); assertEquals(EscalateTo.Admin, q2.escalateTo)
        val a = rule(NotificationEvent.TaskAssigned)
        val q3 = RuleRules.request(a, RuleRules.draftOf(a).copy(escalateAfterHours = 5))
        assertNull(q3.escalateAfterHours); assertNull(q3.escalateTo)
        assertEquals(a.event, q3.event)
        assertEquals(listOf(NotificationChannel.Push, NotificationChannel.Email), RuleRules.request(a, RuleDraft(channels = setOf(NotificationChannel.Email, NotificationChannel.Push))).channels)
    }
}

class BrandingRulesTest {
    private val original = Branding(appName = "Acme", primaryColor = "#4f46e5", logoDataUrl = "data:image/png;base64,AAAA")

    @Test fun validation() {
        assertTrue(BrandingRules.validate(BrandingRules.draftOf(original)).isEmpty())
        assertEquals(setOf("appName", "primaryColor"), BrandingRules.validate(BrandingDraft(appName = " ", color = "blue")).keys)
        assertEquals("#4f46e5", BrandingRules.previewColor(BrandingDraft(color = "bad")))
        assertEquals("#abcdef", BrandingRules.previewColor(BrandingDraft(color = "#ABCDEF")))
    }

    @Test fun dirtyIgnoresColourCase() {
        val d = BrandingRules.draftOf(original)
        assertFalse(BrandingRules.isDirty(original, d.copy(color = "#4F46E5")))
        assertTrue(BrandingRules.isDirty(original, d.copy(appName = "Other")))
        assertTrue(BrandingRules.isDirty(original, d.copy(logo = null)))
    }

    @Test fun patchContainsOnlyChangedKeysAndExplicitNullForRemovedLogo() {
        val d = BrandingRules.draftOf(original)
        val removed = BrandingRules.patchOf(original, d.copy(logo = null)).getValue("branding").jsonObject
        assertEquals(setOf("logoDataUrl"), removed.keys)
        assertEquals(JsonNull, removed["logoDataUrl"])
        val changed = BrandingRules.patchOf(original, d.copy(appName = " New ", color = "#ABCDEF")).getValue("branding").jsonObject
        assertEquals(setOf("appName", "primaryColor"), changed.keys)
        assertEquals("New", changed["appName"]!!.jsonPrimitive.content); assertEquals("#abcdef", changed["primaryColor"]!!.jsonPrimitive.content)
        val newLogo = BrandingRules.patchOf(original, d.copy(logo = "data:image/png;base64,BBBB")).getValue("branding").jsonObject
        assertEquals("data:image/png;base64,BBBB", newLogo["logoDataUrl"]!!.jsonPrimitive.content)
    }

    @Test fun logoSizing() {
        assertEquals(256 to 128, BrandingRules.fitWithin(1024, 512)); assertEquals(100 to 50, BrandingRules.fitWithin(100, 50))
        assertEquals(128 to 256, BrandingRules.fitWithin(500, 1000)); assertEquals(256 to 256, BrandingRules.fitWithin(4000, 4000))
        assertEquals(1, BrandingRules.sampleSize(300, 300)); assertEquals(4, BrandingRules.sampleSize(2000, 3000))
        assertTrue(BrandingRules.isWithinServerLimit("x".repeat(300 * 1024))); assertFalse(BrandingRules.isWithinServerLimit("x".repeat(300 * 1024 + 1)))
        assertTrue(BrandingRules.LOGO_TARGET_CHARS < BrandingRules.LOGO_MAX_CHARS)
        assertEquals("data:image/png;base64,AQID", BrandingRules.dataUrl("image/png", byteArrayOf(1, 2, 3)))
        assertTrue(BrandingRules.isAllowedMime("image/PNG")); assertFalse(BrandingRules.isAllowedMime("image/svg+xml")); assertFalse(BrandingRules.isAllowedMime(null))
    }
}

class ProfileWhitelistCarryTest {
    @Test fun currencyAndTimezones() {
        assertEquals(9, ProfileRules.CURRENCIES.size)
        assertTrue(ProfileRules.currencyLabel("INR").startsWith("INR — Indian rupee ("))
        val zones = ProfileRules.timezones("Mars/Base", setOf("Asia/Kolkata", "UTC", "Etc/GMT+1", "Europe/London", "EST5EDT"))
        assertEquals(listOf("Mars/Base", "Asia/Kolkata", "Europe/London", "UTC"), zones)
        assertEquals("Asia/Kolkata", ProfileRules.zoneLabel("Asia/Kolkata")); assertEquals("America/New York", ProfileRules.zoneLabel("America/New_York"))
        assertEquals("Odd", ProfileRules.industries("Odd").first())
    }

    @Test fun profilePatchClearsIndustryWithNull() {
        val p = ProfileRules.patchOf(ProfileDraft(name = " Acme ", industry = "", timezone = "UTC", currency = "USD"))
        assertEquals("Acme", p["name"]!!.jsonPrimitive.content); assertEquals(JsonNull, p["industry"])
        assertTrue(ProfileRules.validate(ProfileDraft(name = " ")).containsKey("name"))
    }

    @Test fun whitelistValidationAndPayload() {
        val existing = listOf(WhitelistEntry("1", "Teams", "com.microsoft.teams"))
        assertTrue(WhitelistRules.validate("Slack", "com.slack", existing).isEmpty())
        assertEquals(setOf("name", "identifier"), WhitelistRules.validate("", "!!", existing).keys)
        assertEquals("Already on the list", WhitelistRules.validate("T", "COM.microsoft.TEAMS", existing)["identifier"])
        assertTrue(WhitelistRules.validate("Teams2", "com.microsoft.teams", existing, editingId = "1").isEmpty())
        val added = WhitelistRules.add(existing, " Slack ", " com.slack ")
        assertEquals(2, added.size); assertEquals("Slack", added[1].name); assertTrue(added[1].enabled); assertTrue(added[1].id.length <= 64)
        assertFalse(WhitelistRules.toggle(added, "1", false)[0].enabled)
        assertEquals(1, WhitelistRules.remove(added, "1").size)
        val arr = WhitelistRules.patchOf(existing).getValue("whitelist") as JsonArray
        assertEquals("com.microsoft.teams", arr[0].jsonObject["identifier"]!!.jsonPrimitive.content)
        assertEquals(true, arr[0].jsonObject["enabled"]!!.jsonPrimitive.boolean)
    }

    @Test fun carryForward() {
        assertTrue(CarryRules.validate(CarryDraft(threshold = "3")).isEmpty())
        for (bad in listOf("0", "11", "", "x")) assertTrue(bad, CarryRules.validate(CarryDraft(threshold = bad)).containsKey("agingThreshold"))
        val cf = CarryForward(true, CarryPeriod.Weekly, 4)
        assertFalse(CarryRules.isDirty(cf, CarryRules.draftOf(cf)))
        val body = CarryRules.patchOf(CarryDraft(true, CarryPeriod.Weekly, "5")).getValue("carryForward").jsonObject
        assertEquals("weekly", body["period"]!!.jsonPrimitive.content); assertEquals(5, body["agingThreshold"]!!.jsonPrimitive.content.toInt()); assertEquals(true, body["enabled"]!!.jsonPrimitive.boolean)
        assertTrue(CarryRules.hint("1").endsWith("1 time.")); assertTrue(CarryRules.hint("").contains("N times"))
    }

    @Test fun tabsFollowPermissions() {
        fun u(vararg p: String) = User(id = "1", name = "n", email = "e", permissions = p.toList())
        assertEquals(listOf(OrgTab.Profile, OrgTab.Carry), OrgTab.visible(u(Perm.ORG_MANAGE)))
        assertEquals(listOf(OrgTab.Branding, OrgTab.Whitelist), OrgTab.visible(u(Perm.BRANDING_MANAGE)))
        assertEquals(4, OrgTab.visible(u(Perm.ORG_MANAGE, Perm.BRANDING_MANAGE)).size)
        assertTrue(OrgTab.visible(null).isEmpty())
    }

    @Suppress("unused") private val keep: JsonObject? = null
}
