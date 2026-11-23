package co.tay.app.feature.admin.dashboard

import co.tay.app.data.remote.dto.AdminByCategory
import co.tay.app.data.remote.dto.AdminDashboardResponse
import co.tay.app.data.remote.dto.AdminTotals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DashboardStatsTest {
    // The live test database: 103 tasks, only 24 of them categorised.
    private val data = AdminDashboardResponse(
        totals = AdminTotals(total = 103, pending = 67, completed = 14, overdue = 22),
        byCategory = listOf(
            AdminByCategory("1", "Finance", "#059669", 5, 2), AdminByCategory("2", "Globex Corp", "#ea580c", 3, 2),
            AdminByCategory("3", "Human Resources", "#db2777", 6, 4), AdminByCategory("4", "Operations", "#2563eb", 6, 2),
            AdminByCategory("5", "Website Revamp", "#7c3aed", 4, 2), AdminByCategory("6", "Empty", "#000000", 0, 0),
        ),
    )

    @Test fun categorisedAndUncategorisedTasksAddUpToTheTotal() {
        val rows = DashboardStats.categoryRows(data)
        assertEquals(103, rows.sumOf { it.count })
        val un = rows.first { it.categoryId == null }
        assertEquals(DashboardStats.UNCATEGORISED, un.name); assertEquals(79, un.count); assertEquals(22 - 12, un.overdue)
        assertEquals(listOf("Uncategorised", "Human Resources", "Operations", "Finance", "Website Revamp", "Globex Corp"), rows.map { it.name })
    }

    @Test fun rowsWithNothingAreHiddenAndNoUncategorisedRowWhenEverythingHasACategory() {
        val all = data.copy(totals = AdminTotals(total = 24, overdue = 12))
        val rows = DashboardStats.categoryRows(all)
        assertEquals(5, rows.size); assertEquals(24, rows.sumOf { it.count }); assertEquals(false, rows.any { it.categoryId == null })
    }

    @Test fun noTasksNoRows() {
        assertEquals(emptyList<CategorySlice>(), DashboardStats.categoryRows(AdminDashboardResponse()))
    }

    @Test fun inconsistentServerNumbersNeverGoNegative() {
        val odd = data.copy(totals = AdminTotals(total = 10, overdue = 1))
        assertEquals(0, DashboardStats.categoryRows(odd).count { it.categoryId == null })
    }

    @Test fun ties_sortByName() {
        val d = AdminDashboardResponse(totals = AdminTotals(total = 4), byCategory = listOf(AdminByCategory("b", "beta", "#111111", 2, 0), AdminByCategory("a", "Alpha", "#222222", 2, 0)))
        assertEquals(listOf("Alpha", "beta"), DashboardStats.categoryRows(d).map { it.name })
    }

    @Test fun onTimeIsHiddenWithoutCompletedTasks() {
        assertNull(DashboardStats.onTimeText(0, 100.0))
        assertEquals("88% on time", DashboardStats.onTimeText(8, 88.0)); assertEquals("0% on time", DashboardStats.onTimeText(2, 0.0))
        assertEquals("67% on time", DashboardStats.onTimeText(3, 66.67))
    }
}
