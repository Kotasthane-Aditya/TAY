package co.tay.app.core.i18n

import co.tay.app.data.remote.api.PreferencesApi
import co.tay.app.data.remote.dto.UpdateUserPreferencesRequest
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Keeps the interface language in step with the account (GET/PUT /user/preferences). The device choice always wins locally and
 * is applied before any network call; every failure is swallowed so the chosen language is never lost.
 */
@Singleton
class LanguageSync @Inject constructor(private val api: PreferencesApi) {

    /** The user picked [code] in Settings: apply it now, then save it to the account (retried later when offline). */
    suspend fun choose(code: String): Boolean {
        if (!I18n.setLanguage(code)) return false
        push(code)
        return true
    }

    private suspend fun push(code: String) {
        runCatching { api.put(UpdateUserPreferencesRequest(code)) }
            .onSuccess { if (I18n.pendingLanguage() == code) I18n.setPending(null) }
            .onFailure { I18n.setPending(code) }
    }

    /**
     * Sign-out, step 1: a language change still waiting to reach the account is sent while the token is still valid. Step 2 is
     * [I18n.resetToDefault], once signed out: the sign-in and sign-up screens, and the next person, start in English. Signing in
     * restores the account's language from the server.
     */
    suspend fun flushPending() { I18n.pendingLanguage()?.let { push(it) } }

    /**
     * After sign-in or app start: a change made offline is pushed first; otherwise the account's language wins (so the choice
     * follows the person across Web and Android); with nothing on the account yet, this device's explicit choice is saved to it.
     */
    suspend fun reconcile() {
        runCatching {
            val pending = I18n.pendingLanguage()
            if (pending != null) { push(pending); return }
            val remote = api.get().language
            val local = I18n.savedLanguage()
            when {
                I18n.isSupported(remote) -> if (remote != I18n.language) I18n.setLanguage(remote!!)
                I18n.isSupported(local) -> push(local!!)
            }
        }
    }
}
