package co.tay.app.feature.auth

import androidx.lifecycle.SavedStateHandle
import app.cash.turbine.test
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.data.remote.dto.OnboardingRequest
import co.tay.app.data.remote.dto.OtpChallenge
import co.tay.app.data.remote.dto.VerifyOtpResponse
import co.tay.app.domain.model.AccountType
import co.tay.app.domain.model.User
import co.tay.app.domain.repository.AuthRepository
import co.tay.app.domain.repository.RegisterResult
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.mockk
import io.mockk.slot
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class AuthViewModelsTest {
    @get:Rule val main = MainDispatcherRule()

    private val auth = mockk<AuthRepository>(relaxed = true)
    private val messenger = AppMessenger()
    private val prefs = mockk<UserPreferences>(relaxed = true)

    private fun fail(kind: ErrorKind, message: String, status: Int = 0, fields: Map<String, String> = emptyMap()) =
        AppResult.Failure(ApiError(kind, message, status = status, fields = fields))

    // ---------------- Login ----------------

    @Test fun `login requires email or phone number and password`() = runTest {
        val vm = LoginViewModel(auth)
        vm.submit()
        assertEquals("Email or phone number is required", vm.state.value.fields["identifier"])
        assertEquals("Password is required", vm.state.value.fields["password"])
        coVerify(exactly = 0) { auth.login(any(), any()) }
    }

    @Test fun `login rejects a value that is neither an email nor a phone number`() = runTest {
        val vm = LoginViewModel(auth)
        vm.onIdentifier("nobody"); vm.onPassword("Secret123")
        vm.submit()
        assertEquals("Enter a valid email or phone number", vm.state.value.fields["identifier"])
        coVerify(exactly = 0) { auth.login(any(), any()) }
    }

    @Test fun `login accepts a phone number and passes it through`() = runTest {
        coEvery { auth.login(any(), any()) } returns AppResult.Success(mockk<User>())
        val vm = LoginViewModel(auth)
        vm.onIdentifier(" +91 98200 11111 "); vm.onPassword("Secret123")
        vm.submit()
        coVerify { auth.login("+91 98200 11111", "Secret123") }
        assertNull(vm.state.value.fields["identifier"])
    }

    @Test fun `login trims the email and does not navigate on success`() = runTest {
        coEvery { auth.login(any(), any()) } returns AppResult.Success(mockk<User>())
        val vm = LoginViewModel(auth)
        vm.onIdentifier("  a@b.co "); vm.onPassword("Secret123")
        vm.submit()
        coVerify { auth.login("a@b.co", "Secret123") }
        assertFalse(vm.state.value.busy)
        assertNull(vm.state.value.error)
    }

    @Test fun `login shows the server message and classifies a pending-approval 403`() = runTest {
        coEvery { auth.login(any(), any()) } returns fail(ErrorKind.Forbidden, "Your request is waiting for approval.", 403)
        val vm = LoginViewModel(auth)
        vm.onIdentifier("a@b.co"); vm.onPassword("x")
        vm.submit()
        assertEquals(LoginErrorKind.Pending, vm.state.value.error?.kind)
        assertEquals("Your request is waiting for approval.", vm.state.value.error?.message)
    }

    @Test fun `login wrong password is a failed sign-in`() = runTest {
        coEvery { auth.login(any(), any()) } returns fail(ErrorKind.Unauthenticated, "Incorrect email or password", 401)
        val vm = LoginViewModel(auth)
        vm.onIdentifier("a@b.co"); vm.onPassword("x")
        vm.submit()
        assertEquals(LoginErrorKind.Failed, vm.state.value.error?.kind)
    }

    // ---------------- Register ----------------

    @Test fun `register validates every field like the web`() {
        val empty = RegisterViewModel.validate(RegisterUiState())
        assertEquals(setOf("name", "phone", "password", "terms"), empty.keys)
        assertEquals("Phone number is required", empty["phone"])
        val s = RegisterUiState(name = "A", email = "bad", phone = "12", password = "weak", accepted = false)
        val f = RegisterViewModel.validate(s)
        assertEquals("Enter a valid email", f["email"])
        assertEquals("Enter a valid phone number", f["phone"])
        assertEquals("Password does not meet all the requirements below", f["password"])
        assertNull(f["confirm"])
        assertEquals("Please accept the Terms of Use and Privacy Policy", f["terms"])
        assertNull(f["name"])
        val ok = RegisterUiState(
            name = "Asha", email = "asha@x.in", confirmEmail = "asha@x.in", phone = "+91 98765 43210", confirmPhone = "98765 43210",
            password = "Abcdefg1", confirmPassword = "Abcdefg1", accepted = true,
        )
        assertTrue(RegisterViewModel.validate(ok).isEmpty())
        // The email is optional: blank is fine, a typed one must still be valid.
        assertTrue(RegisterViewModel.validate(ok.copy(email = "")).isEmpty())
        assertEquals("Enter a valid email", RegisterViewModel.validate(ok.copy(email = "asha@")) ["email"])
    }

    @Test fun `register needs the phone, email and password typed twice`() {
        val ok = RegisterUiState(
            name = "Asha", email = "asha@x.in", confirmEmail = "asha@x.in", phone = "98765 43210", confirmPhone = "+91 98765 43210",
            password = "Abcdefg1", confirmPassword = "Abcdefg1", accepted = true,
        )
        assertTrue(RegisterViewModel.validate(ok).isEmpty())
        assertEquals("Phone numbers do not match", RegisterViewModel.validate(ok.copy(confirmPhone = "98765 43211"))["confirmPhone"])
        assertEquals("Enter your phone number again", RegisterViewModel.validate(ok.copy(confirmPhone = ""))["confirmPhone"])
        assertEquals("Emails do not match", RegisterViewModel.validate(ok.copy(confirmEmail = "asha@y.in"))["confirmEmail"])
        assertEquals("Enter your email again", RegisterViewModel.validate(ok.copy(confirmEmail = ""))["confirmEmail"])
        assertEquals("Passwords do not match", RegisterViewModel.validate(ok.copy(confirmPassword = "Abcdefg2"))["confirmPassword"])
        assertEquals("Enter your password again", RegisterViewModel.validate(ok.copy(confirmPassword = ""))["confirmPassword"])
        // No email, no email confirmation needed; the confirmation is ignored when the email is blank.
        assertTrue(RegisterViewModel.validate(ok.copy(email = "", confirmEmail = "")).isEmpty())
        // A mistyped confirmation is not reported twice: an invalid first value is reported on its own field.
        assertNull(RegisterViewModel.validate(ok.copy(phone = "12", confirmPhone = "34"))["confirmPhone"])
    }

    @Test fun `register sends a trimmed payload and never opens a code screen`() = runTest {
        coEvery { auth.register(any(), any(), any(), any()) } returns AppResult.Success(RegisterResult.SignedIn)
        val vm = RegisterViewModel(auth)
        vm.onName(" Asha "); vm.onEmail(" asha@x.in "); vm.onConfirmEmail("ASHA@x.in"); vm.onPhone(" +91 98765 43210 "); vm.onConfirmPhone("98765 43210"); vm.onPassword("Abcdefg1"); vm.onConfirmPassword("Abcdefg1"); vm.onAccepted(true)
        vm.submit()
        coVerify { auth.register("Asha", "asha@x.in", "+91 98765 43210", "Abcdefg1") }
        assertNull(vm.state.value.error)
    }

    @Test fun `a server that still asks for a code shows a message instead of a code screen`() = runTest {
        val challenge = OtpChallenge("c1", "email", "a***@x.in", devCode = "123456")
        coEvery { auth.register(any(), any(), any(), any()) } returns AppResult.Success(RegisterResult.VerifyCode(challenge))
        val vm = RegisterViewModel(auth)
        vm.onName("Asha"); vm.onEmail("asha@x.in"); vm.onConfirmEmail("asha@x.in"); vm.onPhone("98765 43210"); vm.onConfirmPhone("98765 43210"); vm.onPassword("Abcdefg1"); vm.onConfirmPassword("Abcdefg1"); vm.onAccepted(true)
        vm.submit()
        assertFalse(vm.state.value.busy)
        assertEquals("This server still asks for a verification code when creating an account. Ask your TAY admin to update the server, then try again.", vm.state.value.error)
    }

    @Test fun `register that signs the user in has no error and is not busy`() = runTest {
        coEvery { auth.register(any(), any(), any(), any()) } returns AppResult.Success(RegisterResult.SignedIn)
        val vm = RegisterViewModel(auth)
        vm.onName("Asha"); vm.onPhone("98765 43210"); vm.onConfirmPhone("98765 43210"); vm.onPassword("Abcdefg1"); vm.onConfirmPassword("Abcdefg1"); vm.onAccepted(true)
        vm.submit()
        coVerify { auth.register("Asha", null, "98765 43210", "Abcdefg1") }
        assertFalse(vm.state.value.busy)
        assertNull(vm.state.value.error)
    }

    @Test fun `register with only a phone number sends no email`() = runTest {
        coEvery { auth.register(any(), any(), any(), any()) } returns AppResult.Success(RegisterResult.SignedIn)
        val vm = RegisterViewModel(auth)
        vm.onName("Asha"); vm.onPhone("98765 43210"); vm.onConfirmPhone("98765 43210"); vm.onPassword("Abcdefg1"); vm.onConfirmPassword("Abcdefg1"); vm.onAccepted(true)
        vm.submit()
        coVerify { auth.register("Asha", null, "98765 43210", "Abcdefg1") }
        assertNull(vm.state.value.error)
    }

    @Test fun `register phone errors from the server land under the phone field`() = runTest {
        coEvery { auth.register(any(), any(), any(), any()) } returns fail(ErrorKind.Duplicate, "An account with this phone number already exists", 409, mapOf("phone" to "Already registered"))
        val vm = RegisterViewModel(auth)
        vm.onName("A"); vm.onPhone("98765 43210"); vm.onConfirmPhone("98765 43210"); vm.onPassword("Abcdefg1"); vm.onConfirmPassword("Abcdefg1"); vm.onAccepted(true)
        vm.submit()
        assertEquals("Already registered", vm.state.value.fields["phone"])
    }

    @Test fun `register server field errors land under the right field`() = runTest {
        coEvery { auth.register(any(), any(), any(), any()) } returns fail(ErrorKind.Duplicate, "An account with this email already exists", 409, mapOf("email" to "Already registered"))
        val vm = RegisterViewModel(auth)
        vm.onName("A"); vm.onEmail("a@b.co"); vm.onConfirmEmail("a@b.co"); vm.onPhone("98765 43210"); vm.onConfirmPhone("98765 43210"); vm.onPassword("Abcdefg1"); vm.onConfirmPassword("Abcdefg1"); vm.onAccepted(true)
        vm.submit()
        assertEquals("Already registered", vm.state.value.fields["email"])
        assertFalse(vm.state.value.busy)
    }

    @Test fun `register does not call the server when validation fails`() = runTest {
        val vm = RegisterViewModel(auth)
        vm.submit()
        coVerify(exactly = 0) { auth.register(any(), any(), any(), any()) }
        assertTrue(vm.state.value.fields.isNotEmpty())
    }

    // ---------------- Forgot / Reset ----------------

    @Test fun `forgot password validates then emits the challenge for a neutral OTP screen`() = runTest {
        val challenge = OtpChallenge("c2", "email", "a***@x.in")
        coEvery { auth.forgotPassword("a@x.in") } returns AppResult.Success(challenge)
        val vm = ForgotPasswordViewModel(auth)
        vm.onIdentifier(" "); vm.submit()
        assertEquals("Email or phone number is required", vm.state.value.fieldError)
        vm.onIdentifier("nope"); vm.submit()
        assertEquals("Enter a valid email or phone number", vm.state.value.fieldError)
        coVerify(exactly = 0) { auth.forgotPassword(any()) }
        vm.onIdentifier(" a@x.in ")
        vm.effects.test {
            vm.submit()
            assertEquals(challenge, (awaitItem() as ForgotEffect.OpenOtp).challenge)
        }
    }

    @Test fun `forgot password accepts a phone number and opens the SMS challenge`() = runTest {
        val challenge = OtpChallenge("c3", "sms", "+••••••••3210")
        coEvery { auth.forgotPassword("+91 98765 43210") } returns AppResult.Success(challenge)
        val vm = ForgotPasswordViewModel(auth)
        vm.onIdentifier(" +91 98765 43210 ")
        vm.effects.test {
            vm.submit()
            val e = awaitItem() as ForgotEffect.OpenOtp
            assertEquals("sms", e.challenge.channel)
            assertEquals("+91 98765 43210", e.identifier)
        }
    }

    @Test fun `reset password enforces rules and confirm`() = runTest {
        val vm = ResetPasswordViewModel(SavedStateHandle(mapOf("resetToken" to "tok-123456789")), auth, messenger)
        vm.onPassword("weak"); vm.onConfirm("other"); vm.submit()
        assertEquals("Password does not meet all the requirements below", vm.state.value.fields["newPassword"])
        assertEquals("Passwords do not match", vm.state.value.fields["confirm"])
        coVerify(exactly = 0) { auth.resetPassword(any(), any()) }
    }

    @Test fun `reset password success toasts and completes`() = runTest {
        coEvery { auth.resetPassword("tok-123456789", "Abcdefg1") } returns AppResult.Success(Unit)
        val vm = ResetPasswordViewModel(SavedStateHandle(mapOf("resetToken" to "tok-123456789")), auth, messenger)
        vm.onPassword("Abcdefg1"); vm.onConfirm("Abcdefg1")
        messenger.messages.test {
            vm.effects.test {
                vm.submit()
                assertEquals(ResetEffect.Done, awaitItem())
            }
            assertEquals("Password updated", awaitItem().title)
        }
    }

    @Test fun `reset password without a token reports it`() = runTest {
        val vm = ResetPasswordViewModel(SavedStateHandle(), auth, messenger)
        assertFalse(vm.hasToken)
        vm.onPassword("Abcdefg1"); vm.submit()
        coVerify(exactly = 0) { auth.resetPassword(any(), any()) }
    }

    // ---------------- Onboarding ----------------

    @Test fun `onboarding steps depend on the account type and join choice`() {
        val ind = OnboardingUiState()
        assertEquals(listOf("Account type", "Preferences"), ind.steps)
        val biz = ind.copy(accountType = AccountType.Business)
        assertEquals(3, biz.steps.size)
        assertEquals(listOf("Account type"), biz.copy(joining = true).steps)
    }

    @Test fun `individual onboarding sends language timezone and no organization`() = runTest {
        val req = slot<OnboardingRequest>()
        coEvery { auth.onboard(capture(req)) } returns AppResult.Success(mockk<User>())
        val vm = OnboardingViewModel(auth, messenger, prefs)
        vm.onLanguage("hi-IN"); vm.onTimezone("Asia/Kolkata")
        vm.next()                       // to preferences
        assertEquals(1, vm.state.value.step)
        vm.next()                       // finish
        assertEquals(AccountType.Individual, req.captured.accountType)
        assertEquals("hi-IN", req.captured.language)
        assertEquals("Asia/Kolkata", req.captured.timezone)
        assertNull(req.captured.organization)
    }

    @Test fun `onboarding voice language defaults to auto, is saved locally and never changes the profile language`() = runTest {
        val req = slot<OnboardingRequest>()
        coEvery { auth.onboard(capture(req)) } returns AppResult.Success(mockk<User>())
        val vm = OnboardingViewModel(auth, messenger, prefs)
        assertEquals("auto", vm.state.value.voiceLanguage)
        vm.onLanguage("en-IN"); vm.onVoiceLanguage("mr-IN")
        vm.next(); vm.next()
        assertEquals("en-IN", req.captured.language)
        coVerify { prefs.setVoiceLanguage("mr-IN") }
        // Unknown values fall back to auto.
        vm.onVoiceLanguage("xx-XX")
        assertEquals("auto", vm.state.value.voiceLanguage)
    }

    @Test fun `business onboarding requires an organisation name`() = runTest {
        val vm = OnboardingViewModel(auth, messenger, prefs)
        vm.selectType(AccountType.Business)
        vm.next(); vm.next()
        assertEquals(2, vm.state.value.step)
        vm.next()
        assertEquals("Organisation name is required", vm.state.value.fields["organization.name"])
        coVerify(exactly = 0) { auth.onboard(any()) }
    }

    @Test fun `business onboarding sends the organisation and jumps back to the step with a server error`() = runTest {
        val req = slot<OnboardingRequest>()
        coEvery { auth.onboard(capture(req)) } returns fail(ErrorKind.Validation, "x", 422, mapOf("organization.name" to "Too long"))
        val vm = OnboardingViewModel(auth, messenger, prefs)
        vm.selectType(AccountType.Business)
        vm.next(); vm.next()
        vm.onOrgName("  Acme  "); vm.onIndustry("Logistics"); vm.onSize("11-50")
        vm.next()
        assertEquals("Acme", req.captured.organization?.name)
        assertEquals("Logistics", req.captured.organization?.industry)
        assertEquals("11-50", req.captured.organization?.size)
        assertEquals("Too long", vm.state.value.fields["organization.name"])
        assertEquals(2, vm.state.value.step)
        assertFalse(vm.state.value.busy)
    }

    @Test fun `join my company extracts the token and opens the join page`() = runTest {
        val vm = OnboardingViewModel(auth, messenger, prefs)
        vm.selectJoin()
        vm.onJoinInput("nonsense with spaces")
        vm.next()
        assertEquals(co.tay.app.feature.join.JoinLink.INVALID_INPUT_MESSAGE, vm.state.value.joinError)
        vm.onJoinInput("https://tay.co.in/join/AbC_123-x")
        vm.effects.test {
            vm.next()
            assertEquals("AbC_123-x", (awaitItem() as OnboardingEffect.OpenJoin).token)
        }
    }

    @Test fun `back never goes below the first step`() {
        val vm = OnboardingViewModel(auth, messenger, prefs)
        vm.back()
        assertEquals(0, vm.state.value.step)
    }

    // ---------------- Verify OTP ----------------

    private fun otpVm(purpose: String = "register", joinToken: String? = null, devCode: String? = null) = VerifyOtpViewModel(
        SavedStateHandle(buildMap {
            put("challengeId", "ch-1"); put("destinationMasked", "a***@x.in"); put("purpose", purpose)
            joinToken?.let { put("joinToken", it) }; devCode?.let { put("devCode", it) }
        }),
        auth, messenger,
    )

    @Test fun `otp knows when the code went by SMS and follows the channel of a resent code`() = runTest {
        val sms = VerifyOtpViewModel(SavedStateHandle(mapOf("challengeId" to "ch-1", "destinationMasked" to "+••••••••3210", "purpose" to "register", "channel" to "sms")), auth, messenger)
        assertTrue(sms.state.value.isSms)
        assertFalse(otpVm().state.value.isSms)
        coEvery { auth.resendOtp("ch-1") } returns AppResult.Success(OtpChallenge("ch-2", "sms", "+••••••••3210"))
        main.dispatcher.scheduler.advanceTimeBy(31_000)
        sms.resend()
        assertEquals("ch-2", sms.state.value.challengeId)
        assertTrue(sms.state.value.isSms)
    }

    @Test fun `otp starts with the 30 second resend cooldown and counts down`() = runTest {
        val vm = otpVm()
        assertEquals(30, vm.state.value.cooldown)
        main.dispatcher.scheduler.advanceTimeBy(10_001)
        assertEquals(20, vm.state.value.cooldown)
        main.dispatcher.scheduler.advanceTimeBy(25_000)
        assertEquals(0, vm.state.value.cooldown)
    }

    @Test fun `dev code is exposed only when the server returned one`() {
        assertNull(otpVm().state.value.devCode)
        assertEquals("123456", otpVm(devCode = "123456").state.value.devCode)
        assertNull(otpVm(devCode = " ").state.value.devCode)
    }

    @Test fun `typing filters to digits and the sixth digit submits automatically`() = runTest {
        coEvery { auth.verifyOtp(any(), any()) } returns AppResult.Success(VerifyOtpResponse(kind = "session"))
        val vm = otpVm()
        vm.onCodeChange("12a3")
        assertEquals("123", vm.state.value.code)
        coVerify(exactly = 0) { auth.verifyOtp(any(), any()) }
        vm.onCodeChange("123456")
        coVerify(exactly = 1) { auth.verifyOtp("ch-1", "123456") }
    }

    @Test fun `pasting a longer string keeps the first six digits`() = runTest {
        coEvery { auth.verifyOtp(any(), any()) } returns AppResult.Success(VerifyOtpResponse(kind = "session"))
        val vm = otpVm()
        vm.onCodeChange("123 456 789")
        coVerify { auth.verifyOtp("ch-1", "123456") }
    }

    @Test fun `short code shows an error and does not call the server`() = runTest {
        val vm = otpVm()
        vm.onCodeChange("123")
        vm.submit()
        assertEquals("Enter all 6 digits", vm.state.value.error)
        coVerify(exactly = 0) { auth.verifyOtp(any(), any()) }
    }

    @Test fun `session result emits no navigation effect and toasts`() = runTest {
        coEvery { auth.verifyOtp(any(), any()) } returns AppResult.Success(VerifyOtpResponse(kind = "session"))
        val vm = otpVm()
        messenger.messages.test {
            vm.effects.test {
                vm.onCodeChange("123456")
                expectNoEvents()
            }
            assertEquals("Email verified", awaitItem().title)
        }
        assertFalse(vm.state.value.busy)
    }

    @Test fun `join session result toasts a welcome`() = runTest {
        coEvery { auth.verifyOtp(any(), any()) } returns AppResult.Success(VerifyOtpResponse(kind = "session"))
        val vm = otpVm("join", joinToken = "tok")
        assertTrue(vm.state.value.isJoin)
        messenger.messages.test {
            vm.onCodeChange("123456")
            assertEquals("Welcome", awaitItem().title)
        }
    }

    @Test fun `pending result goes to the join submitted screen`() = runTest {
        coEvery { auth.verifyOtp(any(), any()) } returns AppResult.Success(VerifyOtpResponse(kind = "pending", organizationName = "Acme"))
        val vm = otpVm("join", "tok")
        vm.effects.test {
            vm.onCodeChange("123456")
            assertEquals(OtpEffect.Pending("Acme"), awaitItem())
        }
    }

    @Test fun `reset result passes the reset token on`() = runTest {
        coEvery { auth.verifyOtp(any(), any()) } returns AppResult.Success(VerifyOtpResponse(kind = "reset", resetToken = "rt-1234567890"))
        val vm = otpVm("reset")
        assertTrue(vm.state.value.isReset)
        vm.effects.test {
            vm.onCodeChange("123456")
            assertEquals(OtpEffect.Reset("rt-1234567890"), awaitItem())
        }
    }

    @Test fun `invalid or expired code shows the server message and clears the field`() = runTest {
        coEvery { auth.verifyOtp(any(), any()) } returns fail(ErrorKind.InvalidOtp, "That code is incorrect or has expired.", 400)
        val vm = otpVm()
        vm.onCodeChange("111111")
        assertEquals("That code is incorrect or has expired.", vm.state.value.error)
        assertEquals("", vm.state.value.code)
        assertFalse(vm.state.value.busy)
        // typing again clears the error
        vm.onCodeChange("2")
        assertNull(vm.state.value.error)
    }

    @Test fun `resend is blocked during the cooldown then refreshes the challenge`() = runTest {
        coEvery { auth.resendOtp("ch-1") } returns AppResult.Success(OtpChallenge("ch-2", "email", "a***@x.in", devCode = "654321"))
        val vm = otpVm()
        vm.resend()
        coVerify(exactly = 0) { auth.resendOtp(any()) }
        main.dispatcher.scheduler.advanceTimeBy(31_000)
        assertEquals(0, vm.state.value.cooldown)
        vm.resend()
        coVerify(exactly = 1) { auth.resendOtp("ch-1") }
        assertEquals("ch-2", vm.state.value.challengeId)
        assertEquals("654321", vm.state.value.devCode)
        assertEquals(30, vm.state.value.cooldown)
        assertEquals("A new code was sent to a***@x.in.", vm.state.value.info)
    }

    @Test fun `resend failure surfaces the server message`() = runTest {
        coEvery { auth.resendOtp(any()) } returns fail(ErrorKind.RateLimited, "Too many requests. Try again later.", 429)
        val vm = otpVm()
        main.dispatcher.scheduler.advanceTimeBy(31_000)
        vm.resend()
        assertEquals("Too many requests. Try again later.", vm.state.value.error)
        assertFalse(vm.state.value.resending)
    }
}
