package co.tay.app.feature.capture

import co.tay.app.data.local.DraftEntity
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.json.Json
import javax.inject.Inject
import javax.inject.Singleton

/**
 * In-memory hand-over from the capture / sync screens to the review screen. Being a singleton it survives rotation and
 * back navigation; after process death it is empty and the review screen says "Nothing to review" (like the web store
 * after a reload): drafts persist in Room, the live extraction does not, and the AI is never called implicitly.
 */
@Singleton
class ReviewSession @Inject constructor(private val json: Json) {
    private val _payload = MutableStateFlow<ReviewPayload?>(null)
    val payload: StateFlow<ReviewPayload?> = _payload.asStateFlow()

    fun open(payload: ReviewPayload) { _payload.value = payload }

    /** Loads a `ready_for_review` draft. Returns false when the draft is not reviewable. */
    fun openDraft(draft: DraftEntity): Boolean {
        val p = CaptureDrafts.toPayload(draft, json) ?: return false
        _payload.value = p
        return true
    }

    fun clear() { _payload.value = null }

    /** "Edit transcript" on the review screen: the capture screen picks this up and shows the text again. */
    data class EditRequest(val transcript: String, val language: String, val source: CaptureSource)
    private val _editRequest = MutableStateFlow<EditRequest?>(null)
    val editRequest: StateFlow<EditRequest?> = _editRequest.asStateFlow()
    fun requestEdit(request: EditRequest) { _editRequest.value = request }
    fun consumeEdit() { _editRequest.value = null }
}
