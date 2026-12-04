package co.tay.app.feature.celebrations

import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.common.Loadable
import co.tay.app.data.remote.dto.MyCelebration
import co.tay.app.data.remote.dto.SaveCelebrationRequest
import co.tay.app.domain.repository.CelebrationRepository
import co.tay.app.feature.admin.people.CelebrationKind
import co.tay.app.feature.auth.MainDispatcherRule
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.mockk
import io.mockk.slot
import kotlinx.coroutines.ExperimentalCoroutinesApi
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class MyCelebrationsViewModelTest {
    @get:Rule val main = MainDispatcherRule()

    private val repo = mockk<CelebrationRepository>()
    private val messenger = mockk<AppMessenger>(relaxed = true)

    private fun e(id: String, days: Int, name: String = id) = MyCelebration(id = id, name = name, month = 12, day = 31, daysAway = days)

    private fun vm(items: List<MyCelebration> = listOf(e("b", 20), e("a", 0))): MyCelebrationsViewModel {
        coEvery { repo.list() } returns AppResult.Success(items)
        return MyCelebrationsViewModel(repo, messenger)
    }

    @Test fun loadsTheListSortedAndGrouped() {
        val v = vm(listOf(e("far", 200), e("today", 0), e("soon", 3)))
        val s = v.state.value
        assertTrue(s.load is Loadable.Content)
        assertEquals(listOf("today"), s.groups.today.map { it.id }); assertEquals(listOf("soon"), s.groups.week.map { it.id }); assertEquals(listOf("far"), s.groups.later.map { it.id })
    }

    @Test fun aFailedLoadIsShownWithRetryAndNeverCrashes() {
        coEvery { repo.list() } returns AppResult.Failure(ApiError(ErrorKind.Network, "Offline"))
        val v = MyCelebrationsViewModel(repo, messenger)
        assertTrue(v.state.value.load is Loadable.Failed)
        coEvery { repo.list() } returns AppResult.Success(listOf(e("a", 1)))
        v.refresh()
        assertEquals(1, v.state.value.items.size)
    }

    @Test fun aFailedRefreshKeepsTheListAndTellsTheUser() {
        val v = vm()
        val err = ApiError(ErrorKind.Network, "Offline")
        coEvery { repo.list() } returns AppResult.Failure(err)
        v.refresh()
        assertEquals(2, v.state.value.items.size)
        coVerify { messenger.error(err) }
    }

    @Test fun addingWithMissingFieldsShowsErrorsAndDoesNotCallTheServer() {
        val v = vm()
        v.openAdd()
        v.save()
        val ed = v.state.value.editor!!
        assertTrue(ed.showErrors); assertEquals(setOf("name", "month", "day"), ed.visibleErrors.keys)
        coVerify(exactly = 0) { repo.create(any()) }
    }

    @Test fun addingManuallySavesAsManualThenClosesAndReloads() {
        val v = vm()
        val sent = slot<SaveCelebrationRequest>()
        coEvery { repo.create(capture(sent)) } returns AppResult.Success(e("n", 27, "Aditya"))
        v.openAdd()
        v.edit { it.copy(kind = CelebrationKind.Anniversary, name = " Priya & Raj ", day = "14", month = 2, year = "2015", note = "dinner") }
        v.save()
        assertEquals(SaveCelebrationRequest("anniversary", "Priya & Raj", 2, 14, 2015, "dinner", "manual"), sent.captured)
        assertNull(v.state.value.editor)
        coVerify(exactly = 2) { repo.list() } // first load + after saving
        coVerify { messenger.success("Date saved") }
    }

    @Test fun serverFieldErrorsStayOnTheFormAndOtherFieldsAreKept() {
        val v = vm()
        coEvery { repo.create(any()) } returns AppResult.Failure(ApiError(ErrorKind.Validation, "Invalid", fields = mapOf("day" to "No such day", "zzz" to "ignored")))
        v.openAdd(); v.edit { it.copy(name = "A", day = "31", month = 12) }
        v.save()
        val ed = v.state.value.editor!!
        assertFalse(ed.saving); assertEquals(mapOf("day" to "No such day"), ed.errors); assertEquals("A", ed.draft.name)
        // typing clears the server messages
        v.edit { it.copy(day = "30") }
        assertTrue(v.state.value.editor!!.errors.isEmpty())
    }

    @Test fun editingSendsAPatchWithClearedOptionalFieldsAsNulls() {
        val v = vm()
        val patch = slot<kotlinx.serialization.json.JsonObject>()
        coEvery { repo.update("a", capture(patch)) } returns AppResult.Success(e("a", 0))
        v.openEdit(MyCelebration("a", "birthday", "Aditya", 12, 31, year = 1993, note = "x"))
        assertEquals("a", v.state.value.editor!!.editingId)
        v.edit { it.copy(year = "", note = "") }
        v.save()
        assertEquals("null", patch.captured["year"].toString()); assertEquals("null", patch.captured["note"].toString())
        assertNull(v.state.value.editor)
        coVerify { messenger.success("Date updated") }
        coVerify(exactly = 0) { repo.create(any()) }
    }

    @Test fun deleteAsksFirstThenRemovesTheEntry() {
        val v = vm(listOf(e("a", 0, "Aditya"), e("b", 5, "Priya")))
        coEvery { repo.delete("a") } returns AppResult.Success(Unit)
        v.askDelete(e("a", 0, "Aditya"))
        assertNotNull(v.state.value.deleting)
        coVerify(exactly = 0) { repo.delete(any()) }
        v.cancelDelete()
        assertNull(v.state.value.deleting)
        v.askDelete(e("a", 0, "Aditya")); v.confirmDelete()
        assertEquals(listOf("b"), v.state.value.items.map { it.id }); assertNull(v.state.value.deleting); assertFalse(v.state.value.deleteBusy)
        coVerify { messenger.success("Aditya removed") }
    }

    @Test fun aFailedDeleteKeepsTheEntry() {
        val v = vm(listOf(e("a", 0)))
        coEvery { repo.delete("a") } returns AppResult.Failure(ApiError(ErrorKind.Network, "Offline"))
        v.askDelete(e("a", 0)); v.confirmDelete()
        assertEquals(1, v.state.value.items.size); assertFalse(v.state.value.deleteBusy)
        coVerify { messenger.error("Could not delete", "Offline") }
    }
}
