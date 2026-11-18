package co.tay.app.core.common

import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import javax.inject.Inject
import javax.inject.Singleton

enum class MessageKind { Success, Error, Info, Warning }

data class UiMessage(val kind: MessageKind, val title: String, val body: String? = null)

/**
 * App-wide toasts (web `toast()`). Inject it into a ViewModel and call [success]/[error]; the shell shows a Snackbar,
 * even if the screen that raised it has already navigated away.
 */
@Singleton
class AppMessenger @Inject constructor() {
    private val _messages = MutableSharedFlow<UiMessage>(extraBufferCapacity = 8, onBufferOverflow = BufferOverflow.DROP_OLDEST)
    val messages: SharedFlow<UiMessage> = _messages.asSharedFlow()

    fun show(message: UiMessage) { _messages.tryEmit(message) }
    fun success(title: String, body: String? = null) = show(UiMessage(MessageKind.Success, title, body))
    fun error(title: String, body: String? = null) = show(UiMessage(MessageKind.Error, title, body))
    fun info(title: String, body: String? = null) = show(UiMessage(MessageKind.Info, title, body))
    fun warning(title: String, body: String? = null) = show(UiMessage(MessageKind.Warning, title, body))
    fun error(error: ApiError) = error(error.message)
}
