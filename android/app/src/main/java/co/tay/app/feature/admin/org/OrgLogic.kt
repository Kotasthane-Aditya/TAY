package co.tay.app.feature.admin.org

import co.tay.app.core.common.Ids
import co.tay.app.core.utilities.patch
import co.tay.app.data.remote.dto.UpsertCategoryRequest
import co.tay.app.data.remote.dto.UpsertNotificationRuleRequest
import co.tay.app.domain.model.Branding
import co.tay.app.domain.model.CarryForward
import co.tay.app.domain.model.CarryPeriod
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.CategoryType
import co.tay.app.domain.model.EscalateTo
import co.tay.app.domain.model.NotificationChannel
import co.tay.app.domain.model.NotificationEvent
import co.tay.app.domain.model.NotificationRule
import co.tay.app.domain.model.WhitelistEntry
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.time.ZoneId
import java.util.Base64
import java.util.Currency
import java.util.Locale
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import co.tay.app.core.i18n.tr
import co.tay.app.core.i18n.trk

// Pure, unit-tested rules for the organisation screens (categories & numbering, notification rules, organisation & branding).

/** Colour entered as `#rrggbb` (the only format the server accepts for category and branding colours). */
object Hex {
    private val RE = Regex("^#[0-9a-fA-F]{6}$")
    fun isValid(s: String) = RE.matches(s)

    /** Accepts "4f46e5" or "#4f46e5" while typing. */
    fun normalize(typed: String): String = typed.trim().let { if (it.startsWith("#")) it else "#$it" }

    private fun channels(hex: String): List<Double> {
        val n = hex.substring(1).toLong(16)
        return listOf((n shr 16) and 255, (n shr 8) and 255, n and 255).map { v ->
            val c = v / 255.0
            if (c <= 0.03928) c / 12.92 else ((c + 0.055) / 1.055).pow(2.4)
        }
    }

    /** WCAG relative luminance (web `luminance`). */
    fun luminance(hex: String): Double {
        if (!isValid(hex)) return 0.0
        val ch = channels(hex)
        return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
    }

    fun contrastWithWhite(hex: String): Double = 1.05 / (luminance(hex) + 0.05)

    /** True when the colour is too light for links/highlights on white (web warning). */
    fun isLowContrast(hex: String): Boolean = isValid(hex) && (luminance(hex) > 0.6 || contrastWithWhite(hex) < 3)
}

// ---------------------------------------------------------------- categories

val CategoryType.wire: String
    get() = when (this) { CategoryType.Department -> "department"; CategoryType.Project -> "project"; CategoryType.Client -> "client" }

val CategoryType.label: String
    get() = when (this) { CategoryType.Department -> tr("Department"); CategoryType.Project -> tr("Project"); CategoryType.Client -> tr("Client") }

val CategoryType.plural: String
    get() = when (this) { CategoryType.Department -> tr("Departments"); CategoryType.Project -> tr("Projects"); CategoryType.Client -> tr("Clients") }

data class CategoryForm(
    val name: String = "",
    val type: CategoryType = CategoryType.Department,
    val prefix: String = "",
    val prefixTouched: Boolean = false,
    val color: String = CategoryRules.SWATCHES.first(),
    /** "Reset numbering to" (existing categories only); blank = leave the sequence alone. */
    val reset: String = "",
)

object CategoryRules {
    val TYPES = listOf(CategoryType.Department, CategoryType.Project, CategoryType.Client)
    val SWATCHES = listOf("#4f46e5", "#2563eb", "#0891b2", "#059669", "#65a30d", "#d97706", "#ea580c", "#dc2626", "#db2777", "#7c3aed", "#475569")
    private val PREFIX_RE = Regex("^[A-Z]{2,5}$")

    /** "HR-0001" (web `fmtNumber`). */
    fun fmtNumber(prefix: String, n: Int): String = "${prefix.ifEmpty { "XX" }}-${max(1, n).toString().padStart(4, '0')}"

    /** Suggests a 2–5 letter prefix from a category name (initials or first letters). */
    fun suggestPrefix(name: String): String {
        val words = name.uppercase().replace(Regex("[^A-Z\\s]"), " ").split(Regex("\\s+")).filter { it.isNotEmpty() }
        if (words.isEmpty()) return ""
        if (words.size == 1) return words[0].take(3)
        return words.map { it[0] }.joinToString("").take(5).padEnd(2, words[0].getOrElse(1) { 'X' })
    }

    /** What typing in the prefix field keeps: capital letters only, at most 5. */
    fun normalizePrefix(raw: String): String = raw.uppercase().filter { it in 'A'..'Z' }.take(5)

    fun isValidPrefix(p: String) = PREFIX_RE.matches(p)

    fun resetNumber(reset: String): Int? = reset.trim().toIntOrNull()

    fun validate(f: CategoryForm): Map<String, String> {
        val e = linkedMapOf<String, String>()
        if (f.name.isBlank()) e["name"] = tr("Name is required")
        if (!isValidPrefix(f.prefix)) e["prefix"] = tr("Prefix must be 2–5 capital letters")
        if (!Hex.isValid(f.color)) e["color"] = tr("Use a hex colour like #4f46e5")
        if (f.reset.isNotBlank()) {
            val n = resetNumber(f.reset)
            if (n == null || n < 1 || n > 999_999) e["nextSequence"] = tr("Enter a whole number from 1 to 999999")
        }
        return e
    }

    /** True when resetting to a number lower than the current sequence (new tasks could clash with existing numbers). */
    fun resetsLower(existing: Category?, reset: String): Boolean {
        val n = resetNumber(reset) ?: return false
        return existing != null && n < existing.nextSequence
    }

    fun preview(f: CategoryForm, existing: Category?): String = fmtNumber(f.prefix, resetNumber(f.reset) ?: existing?.nextSequence ?: 1)

    fun initialForm(target: Category?, defaultType: CategoryType, randomColor: String = SWATCHES.first()) =
        if (target == null) CategoryForm(type = defaultType, color = randomColor)
        else CategoryForm(name = target.name, type = target.type, prefix = target.prefix, prefixTouched = true, color = target.color)

    fun createRequest(f: CategoryForm) = UpsertCategoryRequest(
        name = f.name.trim(), type = f.type, prefix = f.prefix, color = f.color.lowercase(), nextSequence = null,
    )

    fun updatePatch(f: CategoryForm) = patch {
        set("name", f.name.trim())
        set("type", f.type.wire)
        set("prefix", f.prefix)
        set("color", f.color.lowercase())
        resetNumber(f.reset)?.let { set("nextSequence", it) }
    }

    fun activePatch(active: Boolean) = patch { set("active", active) }

    fun sorted(list: List<Category>, type: CategoryType) =
        list.filter { it.type == type }.sortedWith(compareByDescending<Category> { it.active }.thenBy { it.name.lowercase() })

    fun counts(list: List<Category>): Map<CategoryType, Int> = TYPES.associateWith { t -> list.count { it.type == t } }

    fun deleteConflictMessage(serverMessage: String) = tr("{serverMessage} Deactivating hides it from new tasks while keeping existing task numbers intact.", "serverMessage" to serverMessage)
}

// ---------------------------------------------------------------- notification rules

data class RuleMeta(val event: NotificationEvent, val description: String, val hasLead: Boolean = false, val hasEscalation: Boolean = false)

data class RuleDraft(
    val enabled: Boolean = true,
    val channels: Set<NotificationChannel> = emptySet(),
    val leadMinutes: Int = 0,
    val escalateAfterHours: Int? = null,
    val escalateTo: EscalateTo? = null,
)

val NotificationChannel.label: String get() = when (this) { NotificationChannel.Push -> tr("Push"); NotificationChannel.Email -> tr("Email"); NotificationChannel.Sms -> "SMS" }

object RuleRules {
    val EVENTS get() = listOf(
        RuleMeta(NotificationEvent.TaskAssigned, tr("When a task is assigned or reassigned to someone.")),
        RuleMeta(NotificationEvent.TaskUpdated, tr("When a task’s details, status or deadline change.")),
        RuleMeta(NotificationEvent.DeadlineApproaching, tr("Reminds assignees before a task is due."), hasLead = true),
        RuleMeta(NotificationEvent.FollowUpDue, tr("Reminds the owner before a scheduled follow-up."), hasLead = true),
        RuleMeta(NotificationEvent.TaskOverdue, tr("Alerts when a task passes its deadline, then escalates if still open."), hasEscalation = true),
    )
    val CHANNELS = listOf(NotificationChannel.Push, NotificationChannel.Email, NotificationChannel.Sms)
    val LEADS get() = listOf(15 to tr("15 minutes before"), 60 to tr("1 hour before"), 240 to tr("4 hours before"), 1440 to tr("1 day before"), 2880 to tr("2 days before"))
    val ESCALATE_HOURS = listOf(4, 12, 24, 48, 72)
    const val DEFAULT_ESCALATE_HOURS = 24
    val DEFAULT_ESCALATE_TO = EscalateTo.Manager

    fun meta(e: NotificationEvent): RuleMeta = EVENTS.firstOrNull { it.event == e } ?: RuleMeta(e, "")

    fun label(e: NotificationEvent) = e.label

    /** Rules in the order of [EVENTS] (the order the web shows them). */
    fun sorted(rules: List<NotificationRule>): List<NotificationRule> =
        rules.sortedBy { r -> EVENTS.indexOfFirst { it.event == r.event }.let { if (it < 0) Int.MAX_VALUE else it } }

    fun draftOf(r: NotificationRule) = RuleDraft(r.enabled, r.channels.toSet(), r.leadMinutes, r.escalateAfterHours, r.escalateTo)

    fun isDirty(r: NotificationRule, d: RuleDraft) = d != draftOf(r)

    fun toggleChannel(d: RuleDraft, c: NotificationChannel) = d.copy(channels = if (c in d.channels) d.channels - c else d.channels + c)

    fun validate(d: RuleDraft): Map<String, String> =
        if (d.enabled && d.channels.isEmpty()) mapOf("channels" to tr("Pick at least one channel")) else emptyMap()

    /** Lead options; a custom stored value is listed first so it stays selectable. */
    fun leadOptions(current: Int): List<Pair<Int, String>> =
        if (LEADS.any { it.first == current }) LEADS else listOf(current to tr("{current} minutes before", "current" to current)) + LEADS

    fun escalateHours(d: RuleDraft) = d.escalateAfterHours ?: DEFAULT_ESCALATE_HOURS
    fun escalateTo(d: RuleDraft) = d.escalateTo ?: DEFAULT_ESCALATE_TO

    /** Escalation values are only meaningful for the overdue event; they are sent as shown in the form. */
    fun request(r: NotificationRule, d: RuleDraft): UpsertNotificationRuleRequest {
        val esc = meta(r.event).hasEscalation
        return UpsertNotificationRuleRequest(
            event = r.event,
            channels = CHANNELS.filter { it in d.channels },
            leadMinutes = d.leadMinutes,
            escalateAfterHours = if (esc) escalateHours(d) else null,
            escalateTo = if (esc) escalateTo(d) else null,
            enabled = d.enabled,
        )
    }
}

// ---------------------------------------------------------------- organisation profile

data class ProfileDraft(val name: String = "", val industry: String = "", val timezone: String = "UTC", val currency: String = "INR")

object ProfileRules {
    val CURRENCIES = listOf("INR", "USD", "EUR", "GBP", "AED", "SGD", "AUD", "CAD", "JPY")
    private val NAMES get() = mapOf(
        "INR" to tr("Indian rupee"), "USD" to tr("US dollar"), "EUR" to tr("Euro"), "GBP" to tr("British pound"), "AED" to tr("UAE dirham"),
        "SGD" to tr("Singapore dollar"), "AUD" to tr("Australian dollar"), "CAD" to tr("Canadian dollar"), "JPY" to tr("Japanese yen"),
    )
    /** Stored/sent as these English values; translate for display with `tr(it)`. */
    val INDUSTRIES = listOf(
        trk("Manufacturing"), trk("Information Technology"), trk("Financial Services"), trk("Healthcare"), trk("Retail"), trk("Education"), trk("Logistics"),
        trk("Professional Services"), trk("Government"), trk("Other"),
    )

    fun currencySymbol(code: String): String = runCatching { Currency.getInstance(code).getSymbol(Locale("en", "IN")) }.getOrDefault(code)

    /** "INR — Indian rupee (₹)" (web `currencyLabel`). */
    fun currencyLabel(code: String) = "$code — ${NAMES[code] ?: code} (${currencySymbol(code)})"

    fun industries(current: String): List<String> = if (current.isNotEmpty() && current !in INDUSTRIES) listOf(current) + INDUSTRIES else INDUSTRIES

    /** Region-style IANA zones, plus UTC and the organisation's current zone if it is unusual. */
    fun timezones(current: String, available: Set<String> = ZoneId.getAvailableZoneIds()): List<String> {
        val list = available.filter { it.contains('/') && !it.startsWith("Etc/") && !it.startsWith("SystemV/") || it == "UTC" }.sorted()
        return if (current in list || current.isEmpty()) list else listOf(current) + list
    }

    fun zoneLabel(zone: String) = zone.replace('_', ' ')

    fun draftOf(o: co.tay.app.domain.model.Organization) = ProfileDraft(o.name, o.industry.orEmpty(), o.timezone, o.currency ?: "INR")

    fun isDirty(o: co.tay.app.domain.model.Organization, d: ProfileDraft) = d != draftOf(o)

    fun validate(d: ProfileDraft): Map<String, String> = if (d.name.isBlank()) mapOf("name" to tr("Name is required")) else emptyMap()

    /** Industry is cleared with an explicit null when left blank. */
    fun patchOf(d: ProfileDraft): JsonObject = patch {
        set("name", d.name.trim())
        set("industry", d.industry.ifEmpty { null })
        set("timezone", d.timezone)
        set("currency", d.currency)
    }
}

// ---------------------------------------------------------------- branding

data class BrandingDraft(
    val appName: String = "",
    /** The colour as typed (may be invalid while editing). */
    val color: String = "#4f46e5",
    /** `data:` URL, or null for no logo. */
    val logo: String? = null,
)

object BrandingRules {
    val SWATCHES = listOf("#4f46e5", "#2563eb", "#0891b2", "#0d9488", "#059669", "#65a30d", "#d97706", "#ea580c", "#dc2626", "#db2777", "#7c3aed", "#111827")
    const val DEFAULT_COLOR = "#4f46e5"

    /** Server limit for `branding.logoDataUrl` (backend/src/routes/org.js LOGO_MAX). */
    const val LOGO_MAX_CHARS = 300 * 1024

    /** The logo is re-encoded to stay comfortably below the server limit (and below the web's 200 KB). */
    const val LOGO_TARGET_CHARS = 200 * 1024
    const val LOGO_MAX_EDGE = 256
    const val APP_NAME_MAX = 40

    fun draftOf(b: Branding) = BrandingDraft(b.appName, b.primaryColor, b.logoDataUrl?.takeIf { it.isNotEmpty() })

    fun isDirty(b: Branding, d: BrandingDraft) =
        d.appName != b.appName || d.color.lowercase() != b.primaryColor.lowercase() || (d.logo ?: "") != (b.logoDataUrl ?: "")

    fun validate(d: BrandingDraft): Map<String, String> {
        val e = linkedMapOf<String, String>()
        if (d.appName.isBlank()) e["appName"] = tr("App name is required")
        if (!Hex.isValid(d.color)) e["primaryColor"] = tr("Use a hex colour like #4f46e5")
        return e
    }

    /** The colour to preview: the typed one when valid, else the product default. */
    fun previewColor(d: BrandingDraft) = if (Hex.isValid(d.color)) d.color.lowercase() else DEFAULT_COLOR

    /**
     * `PATCH /org` body: `{ "branding": { … } }` with only the changed keys. Removing the logo sends an explicit
     * `"logoDataUrl": null` (the server deletes it); an unchanged logo is not re-uploaded.
     */
    fun patchOf(original: Branding, d: BrandingDraft): JsonObject {
        val inner = patch {
            if (d.appName.trim() != original.appName) set("appName", d.appName.trim())
            if (d.color.lowercase() != original.primaryColor.lowercase()) set("primaryColor", d.color.lowercase())
            if ((d.logo ?: "") != (original.logoDataUrl ?: "")) set("logoDataUrl", d.logo)
        }
        return patch { setJson("branding", inner) }
    }

    /** Scale (w, h) down to fit within [max] on the longer edge, keeping the aspect ratio. Never scales up. */
    fun fitWithin(w: Int, h: Int, max: Int = LOGO_MAX_EDGE): Pair<Int, Int> {
        if (w <= 0 || h <= 0) return 1 to 1
        val longest = max(w, h)
        if (longest <= max) return w to h
        val scale = max.toDouble() / longest
        return max(1, (w * scale).roundToInt()) to max(1, (h * scale).roundToInt())
    }

    /** Power-of-two sample size so decoding never loads much more than [max] pixels on the long edge. */
    fun sampleSize(w: Int, h: Int, max: Int = LOGO_MAX_EDGE): Int {
        var s = 1
        while (min(w, h) / (s * 2) >= max) s *= 2
        return s
    }

    fun dataUrl(mime: String, bytes: ByteArray): String = "data:$mime;base64," + Base64.getEncoder().encodeToString(bytes)

    fun isWithinServerLimit(dataUrl: String) = dataUrl.length <= LOGO_MAX_CHARS

    val ALLOWED_MIME = listOf("image/png", "image/jpeg", "image/webp")
    fun isAllowedMime(mime: String?) = mime != null && mime.lowercase() in ALLOWED_MIME
}

// ---------------------------------------------------------------- whitelist

object WhitelistRules {
    private val ID_RE = Regex("^[a-z0-9][a-z0-9.\\-_]{1,99}$", RegexOption.IGNORE_CASE)

    fun validate(name: String, identifier: String, existing: List<WhitelistEntry>, editingId: String? = null): Map<String, String> {
        val e = linkedMapOf<String, String>()
        val id = identifier.trim()
        if (name.isBlank()) e["name"] = tr("Name is required")
        if (!ID_RE.matches(id)) e["identifier"] = tr("Use an app/package identifier like com.example.app")
        else if (existing.any { it.id != editingId && it.identifier.equals(id, ignoreCase = true) }) e["identifier"] = tr("Already on the list")
        return e
    }

    fun add(list: List<WhitelistEntry>, name: String, identifier: String): List<WhitelistEntry> =
        list + WhitelistEntry(Ids.uid("wl"), name.trim(), identifier.trim(), true)

    fun edit(list: List<WhitelistEntry>, id: String, name: String, identifier: String) =
        list.map { if (it.id == id) it.copy(name = name.trim(), identifier = identifier.trim()) else it }

    fun toggle(list: List<WhitelistEntry>, id: String, enabled: Boolean) = list.map { if (it.id == id) it.copy(enabled = enabled) else it }
    fun remove(list: List<WhitelistEntry>, id: String) = list.filter { it.id != id }

    fun patchOf(list: List<WhitelistEntry>): JsonObject = patch {
        setJson(
            "whitelist",
            JsonArray(list.map { w -> JsonObject(mapOf("id" to JsonPrimitive(w.id), "name" to JsonPrimitive(w.name), "identifier" to JsonPrimitive(w.identifier), "enabled" to JsonPrimitive(w.enabled))) }),
        )
    }
}

// ---------------------------------------------------------------- carry-forward

data class CarryDraft(val enabled: Boolean = false, val period: CarryPeriod = CarryPeriod.Daily, val threshold: String = "3")

object CarryRules {
    fun draftOf(c: CarryForward) = CarryDraft(c.enabled, c.period, c.agingThreshold.toString())
    fun isDirty(c: CarryForward, d: CarryDraft) = d != draftOf(c)

    /** web: whole number from 1 to 10. */
    fun validate(d: CarryDraft): Map<String, String> {
        val n = d.threshold.trim().toIntOrNull()
        return if (n == null || n < 1 || n > 10) mapOf("agingThreshold" to tr("Enter a whole number from 1 to 10")) else emptyMap()
    }

    fun patchOf(d: CarryDraft): JsonObject = patch {
        setJson(
            "carryForward",
            patch {
                set("enabled", d.enabled)
                set("period", if (d.period == CarryPeriod.Weekly) "weekly" else "daily")
                set("agingThreshold", d.threshold.trim().toInt())
            },
        )
    }

    fun hint(threshold: String): String {
        val n = threshold.trim().toIntOrNull()
        return if (n == 1) tr("Flag a task as aging on the admin dashboard after it has been carried forward 1 time.")
        else tr("Flag a task as aging on the admin dashboard after it has been carried forward {count} times.", "count" to (if (n != null && n > 0) n.toString() else "N"))
    }
}
