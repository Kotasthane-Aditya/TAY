package co.tay.app.feature.admin.dashboard

import co.tay.app.data.remote.dto.AdminDashboardResponse
import co.tay.app.core.i18n.tr

/** One slice of the "Tasks by category" chart. [categoryId] is null for the derived "Uncategorised" row. */
data class CategorySlice(val categoryId: String?, val name: String, val color: String?, val count: Int, val overdue: Int)

/** Pure numbers behind the admin dashboard charts (kept out of the composables so they can be unit tested). */
object DashboardStats {
    val UNCATEGORISED: String get() = tr("Uncategorised")

    /**
     * Category rows, largest first. The server only counts tasks that HAVE a category, so the rows alone do not add up to the
     * total: the difference is shown as an "Uncategorised" row (derived from the totals, no extra request).
     */
    fun categoryRows(d: AdminDashboardResponse): List<CategorySlice> {
        val rows = d.byCategory.filter { it.count > 0 || it.overdue > 0 }.map { CategorySlice(it.categoryId, it.name, it.color, it.count, it.overdue) }
        val uncategorised = (d.totals.total - d.byCategory.sumOf { it.count }).coerceAtLeast(0)
        val uncategorisedOverdue = (d.totals.overdue - d.byCategory.sumOf { it.overdue }).coerceAtLeast(0)
        val all = if (uncategorised > 0 || uncategorisedOverdue > 0) rows + CategorySlice(null, UNCATEGORISED, null, uncategorised, uncategorisedOverdue) else rows
        return all.sortedWith(compareByDescending<CategorySlice> { it.count }.thenBy { it.name.lowercase() })
    }

    /** "88% on time", or null when the person has not completed anything yet (the server then reports a meaningless 100). */
    fun onTimeText(completed: Int, rate: Double): String? = if (completed <= 0) null else tr("{round}% on time", "round" to Math.round(rate))
}
