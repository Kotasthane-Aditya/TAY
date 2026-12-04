package co.tay.app.feature.admin.people

import co.tay.app.data.remote.dto.CelebrationItem
import co.tay.app.data.remote.dto.CelebrationsResponse
import co.tay.app.domain.model.MembershipStatus
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.User
import java.net.URLEncoder
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale
import co.tay.app.core.i18n.tr

// Pure helpers for birthdays & work anniversaries (web features/admin/components/celebrations.tsx + CelebrationsPage).

enum class CelebrationKind { Birthday, Anniversary }

data class CelebrationEntry(val kind: CelebrationKind, val item: CelebrationItem)

/** Selectable look-ahead windows (web `Segmented`: 7 / 30 / 90 days). */
val CELEBRATION_WINDOWS = listOf(7, 30, 90)

object CelebrationRules {
    /** Team birthdays & anniversaries: business accounts with employee.manage or task.view_all (what the server's team endpoint allows). */
    fun canViewTeam(user: User?): Boolean = user != null && user.isBusiness && user.canAny(Perm.EMPLOYEE_MANAGE, Perm.TASK_VIEW_ALL)

    fun whenLabel(daysAway: Int) = when (daysAway) {
        0 -> tr("Today")
        1 -> tr("Tomorrow")
        else -> tr("In {daysAway} days", "daysAway" to daysAway)
    }

    /** "Sat, 18 Oct" — never the year (the birth year must not be exposed). */
    fun dayMonth(ymd: String, locale: Locale = co.tay.app.core.i18n.I18n.formatLocale()): String =
        parseYmd(ymd)?.format(DateTimeFormatter.ofPattern("EEE, d MMM", locale)) ?: ymd

    fun occasion(kind: CelebrationKind, item: CelebrationItem, orgName: String?): String {
        if (kind == CelebrationKind.Birthday) return tr("Birthday")
        val y = item.years ?: 0
        return tr("{years, plural, one {# year at {org}} other {# years at {org}}}", "years" to y, "org" to (orgName ?: tr("the company")))
    }

    fun todays(r: CelebrationsResponse): List<CelebrationEntry> =
        r.birthdays.filter { it.daysAway == 0 }.map { CelebrationEntry(CelebrationKind.Birthday, it) } +
            r.anniversaries.filter { it.daysAway == 0 }.map { CelebrationEntry(CelebrationKind.Anniversary, it) }

    /** Items 1..6 days away. */
    fun thisWeek(items: List<CelebrationItem>) = items.filter { it.daysAway in 1..6 }
    fun later(items: List<CelebrationItem>) = items.filter { it.daysAway >= 7 }

    /** Dashboard widget: today and this week, birthdays and anniversaries merged, soonest first, at most [limit]. */
    fun widgetItems(r: CelebrationsResponse, limit: Int = 5): List<CelebrationEntry> =
        (r.birthdays.map { CelebrationEntry(CelebrationKind.Birthday, it) } + r.anniversaries.map { CelebrationEntry(CelebrationKind.Anniversary, it) })
            .sortedWith(compareBy<CelebrationEntry>({ it.item.daysAway }, { it.item.name }))
            .take(limit)

    fun missingTotal(r: CelebrationsResponse) = r.missing.dateOfBirth + r.missing.joinedOn

    /** "2 employees have no date of birth and 1 has no joining date — add them so nobody is missed." */
    fun missingMessage(r: CelebrationsResponse): String {
        val dob = r.missing.dateOfBirth
        val joined = r.missing.joinedOn
        return when {
            dob > 0 && joined > 0 -> tr("{dob, plural, one {# employee has} other {# employees have}} no date of birth and {joined, plural, one {# has} other {# have}} no joining date — add them so nobody is missed.", "dob" to dob, "joined" to joined)
            dob > 0 -> tr("{dob, plural, one {# employee has} other {# employees have}} no date of birth — add them so nobody is missed.", "dob" to dob)
            joined > 0 -> tr("{joined, plural, one {# has} other {# have}} no joining date — add them so nobody is missed.", "joined" to joined)
            else -> ""
        }
    }

    /** Active, approved employees lacking a date (for the "fill missing dates" sheet). */
    fun missingDates(employees: List<User>): List<User> =
        employees.filter { it.active && (it.membershipStatus == null || it.membershipStatus == MembershipStatus.Active) && (it.dateOfBirth.isNullOrEmpty() || it.joinedOn.isNullOrEmpty()) }
            .sortedBy { it.name.lowercase() }

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8").replace("+", "%20")

    fun wishesSubject(kind: CelebrationKind, name: String): String {
        val first = name.split(' ').first()
        return if (kind == CelebrationKind.Birthday) tr("Happy birthday, {first}!", "first" to first) else tr("Happy work anniversary, {first}!", "first" to first)
    }

    fun wishesBody(kind: CelebrationKind, item: CelebrationItem, orgName: String?): String {
        val first = item.name.split(' ').first()
        return if (kind == CelebrationKind.Birthday) tr("Hi {first},\n\nWishing you a very happy birthday and a wonderful year ahead!\n\n", "first" to first)
        else {
            val y = item.years ?: 0
            tr("Hi {first},\n\nCongratulations on completing {years, plural, one {# year} other {# years}} at {org}! Thank you for everything you do.\n\n", "first" to first, "years" to y, "org" to (orgName ?: tr("the company")))
        }
    }

    /** `mailto:` URI for a wish (web `wishesHref`). */
    fun wishesMailto(kind: CelebrationKind, item: CelebrationItem, email: String?, orgName: String?): String =
        "mailto:${email?.let(::enc) ?: ""}?subject=${enc(wishesSubject(kind, item.name))}&body=${enc(wishesBody(kind, item, orgName))}"

    fun validateDates(dob: LocalDate?, joined: LocalDate?, today: LocalDate): Map<String, String> {
        val e = linkedMapOf<String, String>()
        if (dob != null && !dob.isBefore(today)) e["dateOfBirth"] = tr("Date of birth must be in the past")
        if (joined != null && joined.isAfter(today)) e["joinedOn"] = tr("Joining date can’t be in the future")
        else if (joined != null && dob != null && !joined.isAfter(dob)) e["joinedOn"] = tr("Joining date must be after the date of birth")
        return e
    }
}
