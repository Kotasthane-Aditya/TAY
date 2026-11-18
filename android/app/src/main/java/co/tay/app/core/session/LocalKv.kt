package co.tay.app.core.session

import co.tay.app.data.local.KvDao
import co.tay.app.data.local.KvEntity
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import javax.inject.Inject
import javax.inject.Singleton

/** Small typed key/value helper over the `kv` table (id maps, cached lookups, owner id). Not for secrets. */
@Singleton
class LocalKv @Inject constructor(private val dao: KvDao, val json: Json) {
    suspend fun getString(key: String): String? = dao.get(key)
    suspend fun putString(key: String, value: String) = dao.put(KvEntity(key, value))
    suspend fun remove(key: String) = dao.delete(key)

    suspend inline fun <reified T> getJson(key: String): T? =
        getString(key)?.let { runCatching { json.decodeFromString<T>(it) }.getOrNull() }

    suspend inline fun <reified T> putJson(key: String, value: T) = putString(key, json.encodeToString(value))

    suspend fun getMapping(map: String, key: String): String? = readMap(map)[key]

    suspend fun putMapping(map: String, key: String, value: String) {
        val current = readMap(map).toMutableMap()
        current[key] = value
        putString(map, json.encodeToString<Map<String, String>>(current))
    }

    private suspend fun readMap(map: String): Map<String, String> =
        getString(map)?.let { runCatching { json.decodeFromString<Map<String, String>>(it) }.getOrNull() }.orEmpty()
}
