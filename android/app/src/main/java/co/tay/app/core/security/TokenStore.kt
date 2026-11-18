package co.tay.app.core.security

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import java.time.Instant
import javax.inject.Inject
import javax.inject.Singleton

data class Tokens(val access: String, val refresh: String, val expiresAtMillis: Long) {
    /** True when the access token is expired or about to be (clock-skew tolerant). */
    fun isStale(nowMillis: Long, skewMillis: Long = 60_000) = expiresAtMillis != 0L && expiresAtMillis - nowMillis < skewMillis
}

/**
 * Where the session tokens live. Reads are synchronous (OkHttp interceptors run on network threads and cannot suspend),
 * so the current value is mirrored in memory and loaded once at start-up.
 */
interface TokenStore {
    fun current(): Tokens?
    suspend fun load()
    suspend fun save(tokens: Tokens)

    /** Synchronous variant for the refresh path, which already runs on an OkHttp thread. Never call from the main thread. */
    fun saveBlocking(tokens: Tokens)
    suspend fun clear()
    fun clearBlocking()

    /** Cached profile (encrypted too: it contains the user's email, phone and date of birth). */
    suspend fun saveProfile(json: String)
    suspend fun loadProfile(): String?
}

private val Context.secureStore by preferencesDataStore(name = "secure_session")

/** Tokens and cached profile are AES-GCM encrypted (Android Keystore key) inside a DataStore file. */
@Singleton
class DataStoreTokenStore @Inject constructor(
    @ApplicationContext private val context: Context,
    private val cipher: SecretCipher,
) : TokenStore {
    @Volatile private var memory: Tokens? = null
    @Volatile private var loaded = false

    private val access = stringPreferencesKey("a")
    private val refresh = stringPreferencesKey("r")
    private val expires = stringPreferencesKey("e")
    private val profile = stringPreferencesKey("p")

    override fun current(): Tokens? {
        if (!loaded) runBlocking { load() }
        return memory
    }

    override suspend fun load() {
        if (loaded) return
        val prefs = context.secureStore.data.first()
        val a = prefs[access]?.let(cipher::decrypt)
        val r = prefs[refresh]?.let(cipher::decrypt)
        val e = prefs[expires]?.let(cipher::decrypt)?.toLongOrNull() ?: 0L
        memory = if (a != null && r != null) Tokens(a, r, e) else null
        loaded = true
    }

    override suspend fun save(tokens: Tokens) {
        memory = tokens
        loaded = true
        context.secureStore.edit {
            it[access] = cipher.encrypt(tokens.access)
            it[refresh] = cipher.encrypt(tokens.refresh)
            it[expires] = cipher.encrypt(tokens.expiresAtMillis.toString())
        }
    }

    override fun saveBlocking(tokens: Tokens) = runBlocking { save(tokens) }

    override suspend fun clear() {
        memory = null
        loaded = true
        context.secureStore.edit { it.remove(access); it.remove(refresh); it.remove(expires); it.remove(profile) }
    }

    override fun clearBlocking() = runBlocking { clear() }

    override suspend fun saveProfile(json: String) {
        context.secureStore.edit { it[profile] = cipher.encrypt(json) }
    }

    override suspend fun loadProfile(): String? = context.secureStore.data.first()[profile]?.let(cipher::decrypt)
}

fun parseExpiryMillis(iso: String?): Long = runCatching { Instant.parse(iso).toEpochMilli() }.getOrDefault(0L)

