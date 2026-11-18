package co.tay.app.feature.admin.dashboard

import co.tay.app.data.remote.dto.AdminAlert
import co.tay.app.data.remote.dto.AdminDashboardResponse
import co.tay.app.data.remote.dto.AdminWorkload
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AlertRulesTest {
    private val alerts = listOf(
        AdminAlert("1", kind = "overdue"), AdminAlert("2", kind = "overdue"), AdminAlert("3", kind = "aging"), AdminAlert("4", kind = "escalated"),
    )

    @Test fun `counts per filter`() {
        val c = AlertRules.counts(alerts)
        assertEquals(4, c[AlertFilter.All]); assertEquals(2, c[AlertFilter.Overdue]); assertEquals(1, c[AlertFilter.Aging]); assertEquals(1, c[AlertFilter.Escalated])
    }

    @Test fun `filtering keeps order and all returns everything`() {
        assertEquals(listOf("1", "2"), AlertRules.filter(alerts, AlertFilter.Overdue).map { it.taskId })
        assertEquals(4, AlertRules.filter(alerts, AlertFilter.All).size)
        assertEquals(listOf("4"), AlertRules.filter(alerts, AlertFilter.Escalated).map { it.taskId })
    }

    @Test fun `escalated alerts cannot be escalated again`() {
        assertTrue(AlertRules.canEscalate(alerts[0])); assertFalse(AlertRules.canEscalate(alerts[3]))
    }

    @Test fun `workload is ordered by open plus overdue`() {
        val d = AdminDashboardResponse(workload = listOf(AdminWorkload("a", "A", open = 1, overdue = 0), AdminWorkload("b", "B", open = 2, overdue = 5), AdminWorkload("c", "C", open = 4, overdue = 1)))
        assertEquals(listOf("b", "c", "a"), AlertRules.workloadOrder(d).map { it.userId })
    }
}
