package co.tay.app.feature.auth

import co.tay.app.core.common.ApiError
import co.tay.app.core.common.ErrorKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AuthValidationTest {
    @Test fun `password rules mirror the server`() {
        assertFalse(PasswordRules.isValid("Short1a"))        // 7 chars
        assertFalse(PasswordRules.isValid("alllowercase1"))  // no upper
        assertFalse(PasswordRules.isValid("ALLUPPERCASE1"))  // no lower
        assertFalse(PasswordRules.isValid("NoNumbersHere")) // no digit
        assertTrue(PasswordRules.isValid("Abcdefg1"))
        assertTrue(PasswordRules.isValid("Tay@2026-secure"))
    }

    @Test fun `password issue returns the backend messages`() {
        assertEquals("Use at least 8 characters", PasswordRules.issue(""))
        assertEquals("Use at least 8 characters", PasswordRules.issue("Ab1"))
        assertEquals("Include upper and lower case letters and a number", PasswordRules.issue("abcdefgh"))
        assertEquals("Include upper and lower case letters and a number", PasswordRules.issue("Abcdefgh"))
        assertNull(PasswordRules.issue("Abcdefg1"))
    }

    @Test fun `password rules list has the four hints in order`() {
        assertEquals(
            listOf("At least 8 characters", "An uppercase letter", "A lowercase letter", "A number"),
            PasswordRules.all.map { it.label },
        )
    }

    @Test fun `strength score and label`() {
        assertEquals(0, PasswordRules.score(""))
        assertEquals("Enter a password", PasswordRules.label(""))
        assertEquals("Weak", PasswordRules.label("abc"))              // 1 rule (lower)
        assertEquals("Fair", PasswordRules.label("abcdefgH"))         // len + upper + lower = 3
        assertEquals("Good", PasswordRules.label("abcdefH1"))         // all four, no bonus
        assertEquals(5, PasswordRules.score("abcdefH1!"))             // symbol bonus
        assertEquals("Strong", PasswordRules.label("abcdefgHIJKL1"))  // 12+ chars bonus
    }

    @Test fun `email validation`() {
        assertTrue(AuthValidation.isEmail("you@company.com"))
        assertTrue(AuthValidation.isEmail("  you@company.co.in "))
        assertFalse(AuthValidation.isEmail("you@company"))
        assertFalse(AuthValidation.isEmail("you company@x.com"))
        assertFalse(AuthValidation.isEmail(""))
    }

    @Test fun `phone is optional but must look like a phone when given`() {
        assertTrue(AuthValidation.isPhoneOrBlank(""))
        assertTrue(AuthValidation.isPhoneOrBlank("   "))
        assertTrue(AuthValidation.isPhoneOrBlank("+91 98765 43210"))
        assertTrue(AuthValidation.isPhoneOrBlank("9876543210"))
        assertFalse(AuthValidation.isPhoneOrBlank("12345"))
        assertFalse(AuthValidation.isPhoneOrBlank("abc-defg-hijk"))
    }

    @Test fun `sign-in field is classified as email or phone`() {
        assertEquals(AuthValidation.LoginId.Email("a@b.co"), AuthValidation.classifyLogin("  A@B.co "))
        for (v in listOf("9876543210", "+91 98765 43210", "098765-43210", "(+91) 98765.43210"))
            assertEquals(AuthValidation.LoginId.Phone(v), AuthValidation.classifyLogin(v))
        assertEquals(AuthValidation.LoginId.Invalid(empty = true), AuthValidation.classifyLogin("  "))
        for (v in listOf("abc", "12345", "98765 abcde", "nope@", "1234567890123456"))
            assertEquals(AuthValidation.LoginId.Invalid(empty = false), AuthValidation.classifyLogin(v))
    }

    @Test fun `sign-up phone number is required and must look like a phone number`() {
        assertEquals("Phone number is required", AuthValidation.phoneIssue("  "))
        assertEquals("Enter a valid phone number", AuthValidation.phoneIssue("12345"))
        assertEquals("Enter a valid phone number", AuthValidation.phoneIssue("a@b.co"))
        assertNull(AuthValidation.phoneIssue("+91 98765 43210"))
        assertNull(AuthValidation.phoneIssue("98765-43210"))
    }

    @Test fun `login errors are classified from the 403 message`() {
        fun forbidden(m: String) = ApiError(ErrorKind.Forbidden, m, status = 403)
        assertEquals(LoginErrorKind.Failed, classifyLoginError(ApiError(ErrorKind.Unauthenticated, "Incorrect email or password", status = 401)))
        assertEquals(LoginErrorKind.Pending, classifyLoginError(forbidden("Your request is waiting for approval from your administrator.")))
        assertEquals(LoginErrorKind.Pending, classifyLoginError(forbidden("Verify your email to finish creating your account, or contact your administrator.")))
        assertEquals(LoginErrorKind.Declined, classifyLoginError(forbidden("Your join request was declined.")))
        assertEquals(LoginErrorKind.Locked, classifyLoginError(forbidden("This account is locked. Contact support.")))
        assertEquals(LoginErrorKind.Deactivated, classifyLoginError(forbidden("Your account has been deactivated.")))
    }

    @Test fun `validation errors with field messages hide the generic message`() {
        val withFields = ApiError(ErrorKind.Validation, "Validation failed", status = 422, fields = mapOf("email" to "Already registered"))
        assertEquals(null, withFields.toFormError().message)
        assertEquals("Already registered", withFields.toFormError().fields["email"])
        val plain = ApiError(ErrorKind.Offline, "You're offline")
        assertEquals("You're offline", plain.toFormError().message)
        val validationNoFields = ApiError(ErrorKind.Validation, "Bad input", status = 422)
        assertEquals("Bad input", validationNoFields.toFormError().message)
    }

    @Test fun `timezones list leads with the device zone and has no duplicates`() {
        val zones = Timezones.zones("Asia/Kolkata", null)
        assertEquals(Timezones.device(), zones.first())
        assertEquals(zones.size, zones.toSet().size)
        assertTrue("UTC" in zones)
        assertEquals("UTC+5:30", Timezones.offsetLabel("Asia/Kolkata"))
        assertEquals("UTC+0", Timezones.offsetLabel("UTC"))
        assertEquals("", Timezones.offsetLabel("Not/AZone"))
        assertEquals("Asia/Kolkata (UTC+5:30)", Timezones.label("Asia/Kolkata"))
        assertEquals("America/New York", Timezones.label("America/New_York").substringBefore(" ("))
    }

    @Test fun `languages match the web list`() {
        assertEquals(10, Languages.SUPPORTED.size)
        assertEquals("en-IN", Languages.SUPPORTED.first().code)
        assertTrue(Languages.SUPPORTED.any { it.code == "fr-FR" && it.label == "Français" })
    }
}
