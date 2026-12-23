package co.tay.app.core.datastore

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import co.tay.app.core.designsystem.ThemePref
import co.tay.app.domain.model.TaskKind
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import javax.inject.Inject
import javax.inject.Singleton

enum class TaskViewMode { List, Board, Calendar }

data class UiPrefs(
    val theme: ThemePref = ThemePref.System,
    /** When true the organisation's brand colour is applied. Users can opt out and keep the tay product colour. */
    val useOrgBranding: Boolean = true,
    val taskView: TaskViewMode = TaskViewMode.Calendar,
    val voiceLanguage: String? = null,
)

private val Context.prefsStore by preferencesDataStore(name = "ui_prefs")

/** Non-sensitive preferences (theme, task view, voice language). Secrets never go here: see core/security. */
@Singleton
class UserPreferences @Inject constructor(@ApplicationContext private val context: Context) {
    private val theme = stringPreferencesKey("theme")
    private val orgBrand = booleanPreferencesKey("use_org_branding")
    private val taskView = stringPreferencesKey("task_view")
    private val voiceLang = stringPreferencesKey("voice_language")
    /** Per user, so two people signing in on one phone do not inherit each other's mode. */
    private fun taskKindKey(userId: String) = stringPreferencesKey("task_kind_$userId")

    val flow: Flow<UiPrefs> = context.prefsStore.data.map { p ->
        UiPrefs(
            theme = p[theme]?.let { v -> ThemePref.entries.firstOrNull { it.name == v } } ?: ThemePref.System,
            useOrgBranding = p[orgBrand] ?: true,
            taskView = p[taskView]?.let { v -> TaskViewMode.entries.firstOrNull { it.name == v } } ?: TaskViewMode.Calendar,
            voiceLanguage = p[voiceLang],
        )
    }

    /** Last Individual / Organizational choice of this signed-in user (null = never chosen: the screen defaults to Organizational). */
    suspend fun taskKind(userId: String): TaskKind? = TaskKind.fromWire(context.prefsStore.data.first()[taskKindKey(userId)])
    suspend fun setTaskKind(userId: String, kind: TaskKind) = context.prefsStore.edit { it[taskKindKey(userId)] = kind.wire }

    suspend fun setTheme(value: ThemePref) = context.prefsStore.edit { it[theme] = value.name }
    suspend fun setUseOrgBranding(value: Boolean) = context.prefsStore.edit { it[orgBrand] = value }
    suspend fun setTaskView(value: TaskViewMode) = context.prefsStore.edit { it[taskView] = value.name }
    suspend fun setVoiceLanguage(value: String?) = context.prefsStore.edit { if (value == null) it.remove(voiceLang) else it[voiceLang] = value }
}
