package co.tay.app.domain.model

import co.tay.app.core.i18n.tr

/**
 * The Tasks screen mode for organisation accounts (the "Individual tasks" / "Organizational tasks" control).
 *
 * - [Individual]: tasks I created and that are assigned to nobody but me (personal to-dos).
 * - [Organizational]: every other task I can see: assigned to me by others, delegated or shared by me and, for people
 *   with `task.view_all`, the whole organisation.
 *
 * The rule lives here (pure Kotlin) so the network query, the offline cache filter and the screen share one definition.
 */
enum class TaskKind(val wire: String, val label: String) {
    Individual("individual", tr("Individual tasks")),
    Organizational("organizational", tr("Organizational tasks"));

    companion object {
        fun fromWire(value: String?): TaskKind? = entries.firstOrNull { it.wire == value }

        /** A personal to-do: created by [meId] and assigned to nobody but [meId]. */
        fun isIndividual(task: Task, meId: String): Boolean = task.createdBy == meId && task.assigneeIds.all { it == meId }

        fun matches(kind: TaskKind, task: Task, meId: String): Boolean = isIndividual(task, meId) == (kind == Individual)

        /** Defensive, idempotent filter: an older server ignores `kind`, so the client applies the same rule to what it got. */
        fun filter(tasks: List<Task>, kind: TaskKind?, meId: String?): List<Task> =
            if (kind == null || meId == null) tasks else tasks.filter { matches(kind, it, meId) }

        /**
         * What the list should show for an account: organisation accounts always have a kind (their last choice, else
         * [Organizational]); individual accounts have none (no organisation, nothing is sent).
         */
        fun resolve(requested: TaskKind?, stored: TaskKind?, isBusiness: Boolean): TaskKind? =
            if (!isBusiness) null else requested ?: stored ?: Organizational

        /**
         * The legacy `scope` sent beside `kind` so an older server keeps working: a superset the client then narrows.
         * Without TASK_VIEW_ALL "every task I can see" is created-by-me OR assigned-to-me = `mine`; `assigned` would hide the
         * tasks a person created for others, so an assigner could not see what they assigned.
         */
        fun legacyScope(kind: TaskKind, canViewAll: Boolean): String = when (kind) {
            Individual -> "mine"
            Organizational -> if (canViewAll) "org" else "mine"
        }

        /**
         * Which kind a dashboard tile's tasks belong to, so the list it opens shows them: all personal to-dos open the
         * Individual list; anything else (or a mix) opens Organizational. No tasks: null (keep the user's choice).
         */
        fun suggest(tasks: List<Task>, meId: String?): TaskKind? = when {
            meId == null || tasks.isEmpty() -> null
            tasks.all { isIndividual(it, meId) } -> Individual
            else -> Organizational
        }
    }
}
