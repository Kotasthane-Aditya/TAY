package co.tay.app.feature.admin.org

import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.session.SessionManager
import co.tay.app.domain.model.*
import co.tay.app.domain.repository.OrgRepository
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.slot
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class OrganizationViewModelTest {
    private val dispatcher = StandardTestDispatcher()
    private val org = Organization(
        id = "o", name = "Acme", branding = Branding("Acme", "#4f46e5", "data:image/png;base64,AAAA"),
        carryForward = CarryForward(true, CarryPeriod.Daily, 3),
    )
    private val repo = mockk<OrgRepository>()
    private val logos = object : LogoEncoder { override suspend fun encode(uri: String): LogoResult = if (uri == "bad") LogoResult.Error("Use a PNG or JPG image") else LogoResult.Ok("data:image/png;base64,NEW") }
    private val session = mockk<SessionManager> { every { currentUser } returns User(id = "u", name = "n", email = "e", permissions = listOf(Perm.ORG_MANAGE, Perm.BRANDING_MANAGE)) }
    private val messenger = AppMessenger()

    @Before fun setUp() { Dispatchers.setMain(dispatcher); coEvery { repo.organization() } returns AppResult.Success(org) }
    @After fun tearDown() { Dispatchers.resetMain() }

    private fun vm() = OrganizationViewModel(repo, logos, session, messenger)

    @Test fun removingTheLogoSendsExplicitNullAndUpdatesState() = runTest(dispatcher) {
        val body = slot<JsonObject>()
        val saved = org.copy(branding = org.branding.copy(logoDataUrl = null))
        coEvery { repo.updateOrganization(capture(body)) } returns AppResult.Success(saved)
        val vm = vm(); advanceUntilIdle()
        vm.selectTab(OrgTab.Branding); vm.removeLogo()
        assertTrue(vm.state.value.dirty)
        vm.save(); advanceUntilIdle()
        assertEquals(JsonNull, body.captured.getValue("branding").jsonObject["logoDataUrl"])
        assertNull(vm.state.value.branding.logo)
        assertFalse(vm.state.value.dirty)
    }

    @Test fun invalidColourBlocksSaveWithoutCallingServer() = runTest(dispatcher) {
        val vm = vm(); advanceUntilIdle()
        vm.selectTab(OrgTab.Branding); vm.onColor("zzz")
        vm.save(); advanceUntilIdle()
        assertTrue(vm.state.value.errors.containsKey("primaryColor"))
        coVerify(exactly = 0) { repo.updateOrganization(any()) }
    }

    @Test fun serverFieldErrorsAreMappedToTheForm() = runTest(dispatcher) {
        coEvery { repo.updateOrganization(any()) } returns AppResult.Failure(ApiError(ErrorKind.Validation, "Fix", 422, fields = mapOf("branding.primaryColor" to "Use a hex colour like #4f46e5")))
        val vm = vm(); advanceUntilIdle()
        vm.selectTab(OrgTab.Branding); vm.onColor("#112233")
        vm.save(); advanceUntilIdle()
        assertEquals("Use a hex colour like #4f46e5", vm.state.value.errors["primaryColor"])
        assertFalse(vm.state.value.saving)
    }

    @Test fun logoPickSetsDraftOrError() = runTest(dispatcher) {
        val vm = vm(); advanceUntilIdle()
        vm.selectTab(OrgTab.Branding)
        vm.pickLogo("good"); advanceUntilIdle()
        assertEquals("data:image/png;base64,NEW", vm.state.value.branding.logo)
        vm.pickLogo("bad"); advanceUntilIdle()
        assertEquals("Use a PNG or JPG image", vm.state.value.errors["logo"])
    }

    @Test fun whitelistEditsStayLocalUntilSaved() = runTest(dispatcher) {
        val vm = vm(); advanceUntilIdle()
        vm.selectTab(OrgTab.Whitelist)
        vm.openAddEntry(); vm.onEntryName("Teams"); vm.onEntryIdentifier("com.microsoft.teams"); vm.commitEntry()
        assertEquals(1, vm.state.value.whitelist.size)
        assertTrue(vm.state.value.dirty)
        coVerify(exactly = 0) { repo.updateOrganization(any()) }
        vm.reset()
        assertTrue(vm.state.value.whitelist.isEmpty())
    }

    @Test fun tabsRespectPermissions() = runTest(dispatcher) {
        every { session.currentUser } returns User(id = "u", name = "n", email = "e", permissions = listOf(Perm.BRANDING_MANAGE))
        val vm = vm(); advanceUntilIdle()
        assertEquals(listOf(OrgTab.Branding, OrgTab.Whitelist), vm.state.value.tabs)
        assertEquals(OrgTab.Branding, vm.state.value.tab)
        vm.selectTab(OrgTab.Profile)
        assertEquals(OrgTab.Branding, vm.state.value.tab)
    }
}
