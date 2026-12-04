package co.tay.app.feature.admin.people

import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.Loadable
import co.tay.app.core.session.SessionManager
import co.tay.app.data.remote.dto.CelebrationsResponse
import co.tay.app.domain.model.AccountType
import co.tay.app.domain.model.Organization
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.SystemRole
import co.tay.app.domain.model.User
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.OrgRepository
import co.tay.app.feature.auth.MainDispatcherRule
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

/** The team sections are for business admins only: nobody else ever calls the team endpoint. */
@OptIn(ExperimentalCoroutinesApi::class)
class CelebrationsViewModelTest {
    @get:Rule val main = MainDispatcherRule()

    private val org = mockk<OrgRepository>(relaxed = true)
    private val lookup = mockk<LookupRepository>(relaxed = true) { every { people } returns MutableStateFlow(emptyList()) }
    private val messenger = mockk<AppMessenger>(relaxed = true)

    private fun vm(user: User): CelebrationsViewModel {
        coEvery { org.celebrations(any()) } returns AppResult.Success(CelebrationsResponse())
        val session = mockk<SessionManager> {
            every { currentUser } returns user
            every { organizationFlow } returns MutableStateFlow<Organization?>(null)
        }
        return CelebrationsViewModel(org, lookup, session, messenger)
    }

    private val base = User(id = "u", name = "U", email = "u@x.in")

    @Test fun anIndividualAccountNeverCallsTheTeamEndpoint() {
        val v = vm(base.copy(accountType = AccountType.Individual, role = SystemRole.Individual, permissions = listOf(Perm.TASK_VIEW_ALL, Perm.EMPLOYEE_MANAGE)))
        v.refresh(); v.setWindow(60)
        assertFalse(v.showTeam)
        coVerify(exactly = 0) { org.celebrations(any()) }
        coVerify(exactly = 0) { lookup.load() }
    }

    @Test fun aBusinessEmployeeWithoutTeamPermissionsNeverCallsItEither() {
        val v = vm(base.copy(accountType = AccountType.Business, role = SystemRole.Employee))
        v.refresh()
        assertFalse(v.showTeam); assertFalse(v.canManage)
        coVerify(exactly = 0) { org.celebrations(any()) }
    }

    @Test fun aBusinessAdminLoadsTheTeamAsBefore() {
        val v = vm(base.copy(accountType = AccountType.Business, role = SystemRole.Manager, permissions = listOf(Perm.TASK_VIEW_ALL)))
        assertTrue(v.showTeam); assertFalse(v.canManage)
        assertTrue(v.state.value.load is Loadable.Content)
        coVerify(exactly = 1) { org.celebrations(30) }
        v.setWindow(60)
        coVerify(exactly = 1) { org.celebrations(60) }
        assertEquals(60, v.state.value.days)
    }

    @Test fun employeeManagersCanAlsoFillMissingDates() {
        val v = vm(base.copy(accountType = AccountType.Business, role = SystemRole.Manager, permissions = listOf(Perm.EMPLOYEE_MANAGE)))
        assertTrue(v.showTeam); assertTrue(v.canManage)
    }
}
