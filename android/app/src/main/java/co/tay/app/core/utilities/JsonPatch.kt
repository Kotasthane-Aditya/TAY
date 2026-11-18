package co.tay.app.core.utilities

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * PATCH bodies must be able to send an explicit `null` ("clear the deadline") which is different from omitting the
 * field ("leave it alone"). The shared Json instance omits nulls, so partial updates are built with this DSL:
 *
 *     patch { set("title", "New"); set("dueAt", null) }   // {"title":"New","dueAt":null}
 */
class JsonPatchBuilder {
    private val map = linkedMapOf<String, JsonElement>()

    fun set(key: String, value: String?) { map[key] = value?.let(::JsonPrimitive) ?: JsonNull }
    fun set(key: String, value: Boolean?) { map[key] = value?.let(::JsonPrimitive) ?: JsonNull }
    fun set(key: String, value: Number?) { map[key] = value?.let(::JsonPrimitive) ?: JsonNull }
    fun setStrings(key: String, values: List<String>) { map[key] = JsonArray(values.map(::JsonPrimitive)) }
    fun setJson(key: String, value: JsonElement) { map[key] = value }

    /** Sets the key only when [value] is non-null (use for fields where null means "unchanged"). */
    fun setIfPresent(key: String, value: String?) { if (value != null) set(key, value) }

    internal fun build() = JsonObject(map)
}

fun patch(block: JsonPatchBuilder.() -> Unit): JsonObject = JsonPatchBuilder().apply(block).build()

/** Applies a patch on top of a serialised entity: used to build the optimistic copy of an offline edit. */
fun JsonObject.mergedWith(patch: JsonObject): JsonObject = JsonObject(this + patch)

inline fun <reified T> Json.encodeToObject(value: T): JsonObject =
    encodeToJsonElement(kotlinx.serialization.serializer<T>(), value) as JsonObject
