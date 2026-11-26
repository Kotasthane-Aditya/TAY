package co.tay.app.feature.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.i18n.LanguageSync
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.launch
import javax.inject.Inject

/** Backs the Language preference card (interface language only; the voice assistant's language settings are separate). */
@HiltViewModel
class LanguagePreferenceViewModel @Inject constructor(private val sync: LanguageSync) : ViewModel() {
    /** Applies the language immediately; saving it to the account happens in the background and never blocks or fails the UI. */
    fun choose(code: String) { viewModelScope.launch { sync.choose(code) } }
}
