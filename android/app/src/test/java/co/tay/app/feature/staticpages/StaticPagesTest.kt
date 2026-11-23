package co.tay.app.feature.staticpages

import app.cash.turbine.test
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.data.remote.dto.SupportTicketResponse
import co.tay.app.domain.repository.AuthRepository
import co.tay.app.feature.auth.MainDispatcherRule
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.mockk
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class ContactViewModelTest {
    @get:Rule val main = MainDispatcherRule()

    private val auth = mockk<AuthRepository>(relaxed = true)
    private val messenger = AppMessenger()

    @Test fun `validation matches the web form`() {
        val f = ContactViewModel.validate(ContactUiState(name = " ", email = "bad", subject = "", message = "short"))
        assertEquals(setOf("name", "email", "subject", "message"), f.keys)
        assertEquals("Tell us a bit more (10+ characters)", f["message"])
        assertTrue(ContactViewModel.validate(ContactUiState(name = "A", email = "a@b.co", subject = "General question", message = "0123456789")).isEmpty())
    }

    @Test fun `prefills name and email once without overwriting typed input`() {
        val vm = ContactViewModel(auth, messenger)
        vm.prefill("Asha", "asha@x.in")
        assertEquals("Asha", vm.state.value.name)
        vm.onName("Someone else")
        vm.prefill("Other", "other@x.in")
        assertEquals("Someone else", vm.state.value.name)
        assertEquals("asha@x.in", vm.state.value.email)
    }

    @Test fun `signed out the form starts empty`() {
        val vm = ContactViewModel(auth, messenger)
        vm.prefill(null, null)
        assertEquals("", vm.state.value.name)
        assertEquals("", vm.state.value.email)
    }

    @Test fun `successful submit shows the reference and confirms by toast`() = runTest {
        coEvery { auth.submitSupportTicket(any(), any(), any(), any()) } returns AppResult.Success(SupportTicketResponse("id", "SUP-ABC123"))
        val vm = ContactViewModel(auth, messenger)
        vm.onName("Asha"); vm.onEmail("asha@x.in"); vm.onSubject("General question"); vm.onMessage("  Hello there, need help  ")
        messenger.messages.test {
            vm.submit()
            assertEquals("Message sent", awaitItem().title)
        }
        assertEquals("SUP-ABC123", vm.state.value.reference)
        assertEquals("asha@x.in", vm.state.value.sentTo)
        coVerify { auth.submitSupportTicket("Asha", "asha@x.in", "General question", "Hello there, need help") }
        vm.sendAnother()
        assertNull(vm.state.value.reference)
        assertEquals("", vm.state.value.message)
    }

    @Test fun `offline error gets the friendly message`() = runTest {
        coEvery { auth.submitSupportTicket(any(), any(), any(), any()) } returns AppResult.Failure(ApiError(ErrorKind.Offline, "No connection"))
        val vm = ContactViewModel(auth, messenger)
        vm.onName("Asha"); vm.onEmail("asha@x.in"); vm.onSubject("Partnership"); vm.onMessage("0123456789")
        vm.submit()
        assertEquals("You’re offline. Reconnect and try again, or email us directly.", vm.state.value.error)
        assertFalse(vm.state.value.busy)
        assertNull(vm.state.value.reference)
    }

    @Test fun `server field errors are shown under the fields`() = runTest {
        coEvery { auth.submitSupportTicket(any(), any(), any(), any()) } returns
            AppResult.Failure(ApiError(ErrorKind.Validation, "Validation failed", status = 422, fields = mapOf("message" to "Too long")))
        val vm = ContactViewModel(auth, messenger)
        vm.onName("Asha"); vm.onEmail("asha@x.in"); vm.onSubject("Partnership"); vm.onMessage("0123456789")
        vm.submit()
        assertEquals("Too long", vm.state.value.fields["message"])
    }

    @Test fun `invalid input does not hit the server`() = runTest {
        val vm = ContactViewModel(auth, messenger)
        vm.submit()
        coVerify(exactly = 0) { auth.submitSupportTicket(any(), any(), any(), any()) }
    }
}

class StaticContentTest {
    @Test fun `faq has the fourteen web questions across the web topics`() {
        assertEquals(14, SupportContent.FAQS.size)
        assertEquals(listOf("All", "Voice capture", "AI", "Offline", "Deadlines", "Follow-ups", "Teams", "Reports", "Integrations", "Account"), SupportContent.TOPICS)
    }

    @Test fun `faq filter requires every term and respects the topic`() {
        assertEquals(14, SupportContent.filter("", "All").size)
        assertEquals(2, SupportContent.filter("", "Voice capture").size)
        assertTrue(SupportContent.filter("snooze", "All").any { it.q == "What is snooze?" })
        assertTrue(SupportContent.filter("offline sync conflict", "All").isNotEmpty())
        assertTrue(SupportContent.filter("zzzz-nothing", "All").isEmpty())
        assertTrue(SupportContent.filter("snooze", "Voice capture").isEmpty())
    }

    @Test fun `terms and privacy have the web sections in order`() {
        assertEquals(
            listOf("acceptance", "service", "accounts", "business", "voice-ai", "acceptable-use", "content", "integrations", "availability", "fees", "termination", "liability", "law", "contact"),
            LegalContent.TERMS.sections.map { it.id },
        )
        assertEquals(
            listOf("scope", "collect", "voice", "ai", "use", "sharing", "retention", "security", "rights", "children", "contact"),
            LegalContent.PRIVACY.sections.map { it.id },
        )
        assertEquals("1 October 2026", LegalContent.LAST_UPDATED)
    }

    @Test fun `privacy policy discloses server transcription by Gemini and how to withdraw`() {
        val voice = LegalContent.PRIVACY.sections.first { it.id == "voice" }.blocks.filterIsInstance<LegalBlock.Para>().map { it.text }
        val sentence = voice.single { it.contains("Gemini") }
        assertTrue(sentence.contains("Google"))
        assertTrue(sentence.contains("do not store") || sentence.contains("does not store"))
        assertTrue(sentence.contains("withdraw") && sentence.contains("Settings"))
    }

    @Test fun `company details are interpolated into the legal text`() {
        val accounts = LegalContent.TERMS.sections.first { it.id == "accounts" }.blocks.filterIsInstance<LegalBlock.Bullets>().single()
        assertTrue(accounts.items.any { it == "Tell us immediately at support@tay.co.in if you suspect unauthorised access." })
        val law = (LegalContent.TERMS.sections.first { it.id == "law" }.blocks.single() as LegalBlock.Para).text
        assertTrue(law.contains("Courts at Ahmednagar, Maharashtra"))
    }

    @Test fun `rich text parses bold doc links and mail links`() {
        val segs = RichText.parse("See **bold** and [[doc:privacy|Privacy Policy]], mail [[mail:legal@tay.co.in]].")
        assertEquals(
            listOf(
                RichSegment.Plain("See "), RichSegment.Bold("bold"), RichSegment.Plain(" and "), RichSegment.DocLink(DocKey.Privacy, "Privacy Policy"),
                RichSegment.Plain(", mail "), RichSegment.MailLink("legal@tay.co.in"), RichSegment.Plain("."),
            ),
            segs,
        )
        assertEquals("See bold and Privacy Policy, mail legal@tay.co.in.", RichText.plain("See **bold** and [[doc:privacy|Privacy Policy]], mail [[mail:legal@tay.co.in]]."))
        assertEquals(listOf<RichSegment>(RichSegment.Plain("no markup")), RichText.parse("no markup"))
    }

    @Test fun `every markup token in the legal text resolves`() {
        val all = (LegalContent.TERMS.sections + LegalContent.PRIVACY.sections).flatMap { it.blocks }.flatMap {
            when (it) { is LegalBlock.Para -> listOf(it.text); is LegalBlock.Bullets -> it.items }
        } + LegalContent.TERMS.intro + LegalContent.PRIVACY.intro + LegalContent.draftNotice("Terms of Use")
        all.forEach { text ->
            assertFalse("unparsed markup left in: $text", RichText.plain(text).let { it.contains("[[") || it.contains("**") })
        }
    }

    @Test fun `doc keys round trip and in-app tab order is stable`() {
        assertEquals(DocKey.Terms, DocKey.fromKey("terms"))
        assertNull(DocKey.fromKey("nope"))
        assertNull(DocKey.fromKey(null))
        assertEquals(listOf("about", "support", "contact", "terms", "privacy"), DocKey.ORDER.map { it.key })
        assertNotNull(DocKey.entries.firstOrNull { it.title == "Support center" })
    }

    @Test fun `phone uri has no spaces`() {
        assertEquals("tel:+912410000000", Company.PHONE_URI)
    }
}
