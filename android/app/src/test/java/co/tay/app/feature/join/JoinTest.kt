package co.tay.app.feature.join

import androidx.lifecycle.SavedStateHandle
import app.cash.turbine.test
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.common.Loadable
import co.tay.app.data.remote.dto.JoinDepartment
import co.tay.app.data.remote.dto.JoinDesignation
import co.tay.app.data.remote.dto.JoinInfoResponse
import co.tay.app.data.remote.dto.JoinOrganization
import co.tay.app.data.remote.dto.JoinRequest
import co.tay.app.data.remote.dto.JoinResponse
import co.tay.app.domain.repository.AuthRepository
import co.tay.app.domain.repository.HierarchyRepository
import co.tay.app.feature.auth.MainDispatcherRule
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.mockk
import io.mockk.slot
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class JoinLinkTest {
    @Test fun `extracts the token from https links, deep links and paths`() {
        assertEquals("abc123", JoinLink.extractToken("https://tay.co.in/join/abc123"))
        assertEquals("abc123", JoinLink.extractToken("tay://join/abc123"))
        assertEquals("abc123", JoinLink.extractToken("/join/abc123"))
        assertEquals("a-b_C9", JoinLink.extractToken("  https://tay.co.in/join/a-b_C9  "))
    }

    @Test fun `ignores query strings fragments and trailing slashes`() {
        assertEquals("abc123", JoinLink.extractToken("https://tay.co.in/join/abc123?utm=x"))
        assertEquals("abc123", JoinLink.extractToken("https://tay.co.in/join/abc123#top"))
        assertEquals("abc123", JoinLink.extractToken("https://tay.co.in/join/abc123/"))
        assertEquals("abc123", JoinLink.extractToken("Join us: https://tay.co.in/join/abc123 thanks"))
    }

    @Test fun `accepts a bare code of four or more safe characters`() {
        assertEquals("Zx9_-k", JoinLink.extractToken("Zx9_-k"))
        assertNull(JoinLink.extractToken("abc"))
    }

    @Test fun `rejects empty and unusable input`() {
        assertNull(JoinLink.extractToken(""))
        assertNull(JoinLink.extractToken("   "))
        assertNull(JoinLink.extractToken("https://tay.co.in/login"))
        assertNull(JoinLink.extractToken("two words"))
    }
}

class DesignationTreeTest {
    private fun d(id: String, parent: String? = null) = JoinDesignation(id, id.uppercase(), parent)

    @Test fun `flattens parents before children with depth and path`() {
        val flat = DesignationTree.flatten(listOf(d("c", "b"), d("a"), d("b", "a"), d("z")))
        assertEquals(listOf("a", "b", "c", "z"), flat.map { it.post.id })
        assertEquals(listOf(0, 1, 2, 0), flat.map { it.depth })
        assertEquals(listOf("A", "B"), flat[2].path)
        assertTrue(flat[0].hasChildren)
        assertFalse(flat[3].hasChildren)
    }

    @Test fun `unknown parents are roots and cycles are not dropped`() {
        val flat = DesignationTree.flatten(listOf(d("x", "missing"), d("p", "q"), d("q", "p"), d("self", "self")))
        assertEquals(setOf("x", "p", "q", "self"), flat.map { it.post.id }.toSet())
        assertEquals(4, flat.size)
        assertEquals(0, flat.first { it.post.id == "x" }.depth)
    }

    @Test fun `search matches names and ancestor names`() {
        val flat = DesignationTree.flatten(listOf(JoinDesignation("1", "Managing Director"), JoinDesignation("2", "Operations Manager", "1"), JoinDesignation("3", "Clerk", "2")))
        assertEquals(listOf("2", "3"), DesignationTree.search(flat, "operations").map { it.post.id })
        assertEquals(listOf("1", "2", "3"), DesignationTree.search(flat, "director").map { it.post.id })
        assertEquals(flat, DesignationTree.search(flat, "  "))
        assertEquals("Managing Director › Operations Manager", DesignationTree.pathLabel(flat[2].path))
    }
}

class JoinViewModelTest {
    @get:Rule val main = MainDispatcherRule()

    private val hierarchy = mockk<HierarchyRepository>(relaxed = true)
    private val auth = mockk<AuthRepository>(relaxed = true)
    private val messenger = AppMessenger()
    private val info = JoinInfoResponse(
        organization = JoinOrganization("Acme Ltd", "Acme Tasks", "#ff6600"),
        designations = listOf(JoinDesignation("d1", "Manager"), JoinDesignation("d2", "Clerk", "d1")),
        departments = listOf(JoinDepartment("dep1", "Finance")),
        requiresApproval = true, allowNewDesignations = true,
    )

    private fun vm(info: JoinInfoResponse = this.info): JoinViewModel {
        coEvery { hierarchy.joinInfo("tok") } returns AppResult.Success(info)
        return JoinViewModel(SavedStateHandle(mapOf("token" to "tok")), hierarchy, auth, messenger)
    }

    private fun JoinViewModel.fillNewUser() {
        onName(" Asha Rao "); onEmail(" asha@acme.in "); onPhone(""); onPassword("Abcdefg1"); onConfirm("Abcdefg1"); onAccepted(true); onPost("d2")
    }

    @Test fun `loads the invite for the deep-link token`() = runTest {
        val vm = vm()
        val content = vm.state.value.info as Loadable.Content
        assertEquals("Acme Ltd", content.data.organization.name)
        assertFalse(vm.state.value.invalidLink)
    }

    @Test fun `a 404 is shown as an invalid link`() = runTest {
        coEvery { hierarchy.joinInfo("tok") } returns AppResult.Failure(ApiError(ErrorKind.NotFound, "Not found", status = 404))
        val vm = JoinViewModel(SavedStateHandle(mapOf("token" to "tok")), hierarchy, auth, messenger)
        assertTrue(vm.state.value.invalidLink)
        assertTrue(vm.state.value.info is Loadable.Failed)
    }

    @Test fun `other load errors are retryable and not an invalid link`() = runTest {
        coEvery { hierarchy.joinInfo("tok") } returns AppResult.Failure(ApiError(ErrorKind.Offline, "You're offline"))
        val vm = JoinViewModel(SavedStateHandle(mapOf("token" to "tok")), hierarchy, auth, messenger)
        assertFalse(vm.state.value.invalidLink)
        coEvery { hierarchy.joinInfo("tok") } returns AppResult.Success(info)
        vm.load()
        assertTrue(vm.state.value.info is Loadable.Content)
    }

    @Test fun `validation for a new user`() {
        val f = JoinViewModel.validate(JoinForm(), signedIn = false, today = "2026-11-17")
        assertEquals(setOf("name", "email", "password", "terms", "post"), f.keys)
        val bad = JoinForm(name = "A", email = "a@b.co", phone = "1", password = "x", confirm = "y", accepted = true, post = "d1")
        val f2 = JoinViewModel.validate(bad, false, "2026-11-17")
        assertEquals("Enter a valid phone number", f2["phone"])
        assertEquals("Passwords do not match", f2["confirm"])
        assertNull(f2["password"]) // existing accounts may have older passwords: only "required" is checked
    }

    @Test fun `signed in users only need a post`() {
        assertEquals(setOf("post"), JoinViewModel.validate(JoinForm(), signedIn = true, today = "2026-11-17").keys)
        assertTrue(JoinViewModel.validate(JoinForm(post = "d1"), signedIn = true, today = "2026-11-17").isEmpty())
    }

    @Test fun `my post isn't listed needs a name`() {
        assertEquals("Enter the name of your post", JoinViewModel.validate(JoinForm(post = NEW_POST), true, "2026-11-17")["newName"])
        assertTrue(JoinViewModel.validate(JoinForm(post = NEW_POST, newName = "Buyer"), true, "2026-11-17").isEmpty())
    }

    @Test fun `date rules`() {
        val today = "2026-11-17"
        val f = JoinViewModel.validate(JoinForm(post = "d1", dateOfBirth = "2027-01-01", joinedOn = "2027-02-01"), true, today)
        assertEquals("Date of birth can’t be in the future", f["dateOfBirth"])
        assertEquals("Joining date can’t be in the future", f["joinedOn"])
        val g = JoinViewModel.validate(JoinForm(post = "d1", dateOfBirth = "1990-05-05", joinedOn = "1990-05-05"), true, today)
        assertEquals("Joining date must be after your date of birth", g["joinedOn"])
        assertTrue(JoinViewModel.validate(JoinForm(post = "d1", dateOfBirth = "1990-05-05", joinedOn = "2020-01-01"), true, today).isEmpty())
    }

    @Test fun `request body for a new user with a listed post`() {
        val req = JoinViewModel.buildRequest(JoinForm(name = " A ", email = " a@b.co ", phone = " ", password = "p", post = "d1", departmentId = "dep1", dateOfBirth = "1990-01-01"), signedIn = false)
        assertEquals(JoinRequest(name = "A", email = "a@b.co", phone = null, password = "p", designationId = "d1", departmentId = "dep1", dateOfBirth = "1990-01-01"), req)
    }

    @Test fun `request body for a signed in user with a new post`() {
        val req = JoinViewModel.buildRequest(JoinForm(name = "ignored", post = NEW_POST, newName = " Buyer ", newParentId = "d1"), signedIn = true)
        assertNull(req.name); assertNull(req.email); assertNull(req.password); assertNull(req.designationId)
        assertEquals("Buyer", req.newDesignation?.name)
        assertEquals("d1", req.newDesignation?.parentId)
    }

    @Test fun `invalid form never reaches the server`() = runTest {
        val vm = vm()
        vm.submit(signedIn = false)
        coVerify(exactly = 0) { hierarchy.join(any(), any()) }
        assertEquals("Please fix the highlighted fields.", vm.state.value.error)
    }

    @Test fun `otp result opens verification with the join token`() = runTest {
        coEvery { hierarchy.join("tok", any()) } returns AppResult.Success(JoinResponse(kind = "otp", challengeId = "ch9", destinationMasked = "a***@acme.in", devCode = "111222"))
        val vm = vm()
        vm.fillNewUser()
        vm.effects.test {
            vm.submit(false)
            val e = awaitItem() as JoinEffect.OpenOtp
            assertEquals("ch9", e.challenge.challengeId)
            assertEquals("111222", e.challenge.devCode)
            assertEquals("asha@acme.in", e.email)
            assertEquals("tok", e.token)
        }
        assertFalse(vm.state.value.busy)
    }

    @Test fun `session result does not navigate`() = runTest {
        coEvery { hierarchy.join("tok", any()) } returns AppResult.Success(JoinResponse(kind = "session"))
        val vm = vm()
        vm.onPost("d1")
        messenger.messages.test {
            vm.effects.test {
                vm.submit(signedIn = true)
                expectNoEvents()
            }
            assertEquals("Welcome to Acme Ltd", awaitItem().title)
        }
    }

    @Test fun `pending result signs a signed in user out and shows the submitted screen`() = runTest {
        coEvery { hierarchy.join("tok", any()) } returns AppResult.Success(JoinResponse(kind = "pending", organizationName = "Acme Ltd"))
        val vm = vm()
        vm.onPost("d1")
        vm.effects.test {
            vm.submit(signedIn = true)
            assertEquals(JoinEffect.Submitted("Acme Ltd"), awaitItem())
        }
        coVerify { auth.signOut() }
    }

    @Test fun `pending result for a new user does not sign out`() = runTest {
        coEvery { hierarchy.join("tok", any()) } returns AppResult.Success(JoinResponse(kind = "pending", organizationName = "Acme Ltd"))
        val vm = vm()
        vm.fillNewUser()
        vm.effects.test {
            vm.submit(false)
            assertEquals(JoinEffect.Submitted("Acme Ltd"), awaitItem())
        }
        coVerify(exactly = 0) { auth.signOut() }
    }

    @Test fun `wrong password for an existing email is shown under the password field`() = runTest {
        coEvery { hierarchy.join("tok", any()) } returns AppResult.Failure(ApiError(ErrorKind.Unauthenticated, "Incorrect password for this email.", status = 401))
        val vm = vm()
        vm.fillNewUser()
        vm.submit(false)
        assertEquals("Incorrect password for this email.", vm.state.value.fields["password"])
        assertTrue(vm.state.value.existingAccount)
        assertNull(vm.state.value.error)
        vm.onPassword("changed")
        assertFalse(vm.state.value.existingAccount)
    }

    @Test fun `server field names map onto form fields`() {
        val m = JoinViewModel.mapServerFields(mapOf("newDesignation.name" to "Too long", "designationId" to "Unknown post", "email" to "Taken"))
        assertEquals("Too long", m["newName"])
        assertEquals("Unknown post", m["post"])
        assertEquals("Taken", m["email"])
    }

    @Test fun `a company without posts that forbids new ones blocks submission`() = runTest {
        val vm = vm(info.copy(designations = emptyList(), allowNewDesignations = false))
        vm.onPost("x")
        vm.submit(true)
        coVerify(exactly = 0) { hierarchy.join(any(), any()) }
    }

    @Test fun `editing a field clears its error`() = runTest {
        val vm = vm()
        vm.submit(false)
        assertTrue("name" in vm.state.value.fields)
        vm.onName("A")
        assertFalse("name" in vm.state.value.fields)
    }
}
