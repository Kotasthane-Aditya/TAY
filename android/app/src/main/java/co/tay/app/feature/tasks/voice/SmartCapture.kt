package co.tay.app.feature.tasks.voice

import co.tay.app.data.remote.dto.ExtractResponse
import co.tay.app.data.remote.dto.TaskCandidate
import co.tay.app.domain.model.Ownership
import co.tay.app.feature.capture.MoneyKind
import co.tay.app.feature.capture.detailedSummary

/** Where the sentence typed or spoken in the New task assistant box goes. */
sealed interface SmartRoute {
    /** Exactly one task and nothing else: the form is filled and the user reviews it and presses Create, as always. */
    data class FillForm(val candidate: TaskCandidate) : SmartRoute

    /** Anything else (an expense, income, a birthday or anniversary, or two or more tasks): the capture review screen. */
    data object Review : SmartRoute

    /** Nothing the assistant could file: a friendly message, the text stays in the box. */
    data object NothingFound : SmartRoute
}

/**
 * The rule of "smart capture" on the New task screen, pure so it is unit tested. Whatever is found, nothing is saved here:
 * the user always checks it (in the form or on the review screen) and presses Save.
 */
object SmartCapture {
    fun route(r: ExtractResponse): SmartRoute {
        val tasks = r.candidates.size
        val others = r.expenses.size + r.celebrations.size
        return when {
            tasks + others == 0 -> SmartRoute.NothingFound
            tasks == 1 && others == 0 -> SmartRoute.FillForm(r.candidates.first())
            else -> SmartRoute.Review
        }
    }

    /** "2 tasks, 1 personal expense & 1 date": the small summary of what was understood. [defaultOwnership] is the account type's. */
    fun summary(r: ExtractResponse, defaultOwnership: Ownership): String =
        detailedSummary(r.candidates.size, r.expenses.map { MoneyKind(it.type, it.ownership ?: defaultOwnership) }, r.celebrations.size)
}
