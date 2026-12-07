package co.tay.app.feature.auth

import co.tay.app.core.common.ApiError
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.i18n.tr

/** Client-side validation shared by the auth, join and contact forms. Mirrors the web regexes exactly. */
object AuthValidation {
    private val EMAIL_RE = Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")
    private val PHONE_RE = Regex("^[+\\d][\\d\\s-]{6,}$")

    fun isEmail(value: String) = EMAIL_RE.matches(value.trim())

    /**
     * What the sign-in field holds: an email address or a phone number. Mirrors the backend's `classifyLogin`: an "@"
     * means email, otherwise 7-15 digits with only spaces, dashes, dots, brackets and "+".
     */
    sealed interface LoginId {
        data class Email(val value: String) : LoginId
        data class Phone(val value: String) : LoginId
        /** [empty] distinguishes "nothing typed" from "typed something that is neither an email nor a phone number". */
        data class Invalid(val empty: Boolean) : LoginId
    }

    private val PHONE_CHARS_RE = Regex("^[\\d\\s+().-]+$")

    fun classifyLogin(raw: String): LoginId {
        val v = raw.trim()
        if (v.isEmpty()) return LoginId.Invalid(empty = true)
        if (v.contains('@')) return if (isEmail(v)) LoginId.Email(v.lowercase()) else LoginId.Invalid(empty = false)
        val digits = v.count { it.isDigit() }
        return if (PHONE_CHARS_RE.matches(v) && digits in 7..15) LoginId.Phone(v) else LoginId.Invalid(empty = false)
    }

    /** Same phone number however it is written ("+91 89997 26068", "089997-26068" and "8999726068" differ only in punctuation or prefix). */
    fun phonesMatch(a: String, b: String): Boolean {
        fun key(v: String) = v.filter { it.isDigit() }.takeLast(10)
        return key(a).isNotEmpty() && key(a) == key(b)
    }

    /** Same email address ignoring case and surrounding spaces. */
    fun emailsMatch(a: String, b: String) = a.trim().equals(b.trim(), ignoreCase = true)

    /** Phone is optional everywhere: a blank value is valid. */
    fun isPhoneOrBlank(value: String) = value.isBlank() || PHONE_RE.matches(value.trim())

    /** Sign-up: the phone number is the one required contact. Same rule as the backend (7-15 digits, usual punctuation only). */
    fun phoneIssue(value: String): String? = when {
        value.isBlank() -> tr("Phone number is required")
        classifyLogin(value) is LoginId.Phone -> null
        else -> tr("Enter a valid phone number")
    }
}

class PasswordRule(val id: String, val label: String, val test: (String) -> Boolean)

/** Same rules as the server's `passwordIssue`: 8+ characters, upper case, lower case and a number. */
object PasswordRules {
    val all: List<PasswordRule> get() = listOf(
        PasswordRule("len", tr("At least 8 characters")) { it.length >= 8 },
        PasswordRule("upper", tr("An uppercase letter")) { p -> p.any { it in 'A'..'Z' } },
        PasswordRule("lower", tr("A lowercase letter")) { p -> p.any { it in 'a'..'z' } },
        PasswordRule("num", tr("A number")) { p -> p.any { it in '0'..'9' } },
    )

    fun isValid(password: String) = all.all { it.test(password) }

    /** The backend's message for a password that breaks the rules (null when acceptable). */
    fun issue(password: String): String? = when {
        password.length < 8 -> tr("Use at least 8 characters")
        !all[1].test(password) || !all[2].test(password) || !all[3].test(password) -> tr("Include upper and lower case letters and a number")
        else -> null
    }

    /** 0 (empty) .. 5, like the web strength meter. */
    fun score(password: String): Int {
        if (password.isEmpty()) return 0
        val passed = all.count { it.test(password) }
        val bonus = if (password.length >= 12 || password.any { !(it in 'A'..'Z' || it in 'a'..'z' || it in '0'..'9') }) 1 else 0
        return minOf(passed + if (passed == 4) bonus else 0, 5)
    }

    fun label(password: String): String = when (score(password)) {
        0 -> tr("Enter a password")
        1, 2 -> tr("Weak")
        3 -> tr("Fair")
        4 -> tr("Good")
        else -> tr("Strong")
    }
}

/** An [ApiError] split into per-field messages and a general message (web `splitError`). */
data class FormError(val fields: Map<String, String> = emptyMap(), val message: String? = null, val kind: ErrorKind? = null)

fun ApiError.toFormError(): FormError {
    val hasFields = fields.isNotEmpty()
    // With field messages the general "validation failed" text is redundant; show it only when nothing else explains the failure.
    return FormError(fields, if (hasFields && kind == ErrorKind.Validation) null else message, kind)
}

enum class LoginErrorKind {
    Failed, Deactivated, Locked, Pending, Declined;

    val title: String get() = when (this) {
        Failed -> tr("Sign-in failed"); Deactivated -> tr("Account deactivated"); Locked -> tr("Account locked")
        Pending -> tr("Waiting for approval"); Declined -> tr("Join request declined")
    }
}

/** Maps a failed sign-in to the banner variant (web LoginPage). Only 403 responses carry account-state messages. */
fun classifyLoginError(error: ApiError): LoginErrorKind {
    if (error.kind != ErrorKind.Forbidden) return LoginErrorKind.Failed
    val m = error.message
    return when {
        Regex("waiting for approval|verify your email", RegexOption.IGNORE_CASE).containsMatchIn(m) -> LoginErrorKind.Pending
        Regex("declined", RegexOption.IGNORE_CASE).containsMatchIn(m) -> LoginErrorKind.Declined
        Regex("locked", RegexOption.IGNORE_CASE).containsMatchIn(m) -> LoginErrorKind.Locked
        else -> LoginErrorKind.Deactivated
    }
}
