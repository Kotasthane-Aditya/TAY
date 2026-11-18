package co.tay.app.core.notify

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringSetPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.first
import javax.inject.Inject
import javax.inject.Singleton

private val Context.notifyStore by preferencesDataStore(name = "notify_state")

/** Remembers which server notifications were already raised as system notifications (Preferences DataStore). */
@Singleton
class ShownNotificationStore @Inject constructor(@ApplicationContext private val context: Context) {
    private val key = stringSetPreferencesKey("shown_ids")

    suspend fun load(): Set<String> = context.notifyStore.data.first()[key].orEmpty()
    suspend fun save(ids: Set<String>) { context.notifyStore.edit { it[key] = ids } }

    /** Call on sign-out so the next account starts clean. */
    suspend fun clear() { context.notifyStore.edit { it.remove(key) } }
}
