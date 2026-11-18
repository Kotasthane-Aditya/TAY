package co.tay.app.core.network

import kotlinx.serialization.json.Json

/**
 * One Json configuration for the whole app (network, Room, outbox).
 *  - ignoreUnknownKeys: newer servers may add fields.
 *  - coerceInputValues: unknown enum values / nulls for non-null fields fall back to the property default.
 *  - explicitNulls = false: null properties are *omitted* from requests (the zod schemas use `.optional()`, which
 *    rejects null). Use `JsonPatch` when a request must send an explicit null.
 *  - encodeDefaults = true: defaulted request fields (priority, source...) are still sent.
 */
val TayJson: Json = Json {
    ignoreUnknownKeys = true
    coerceInputValues = true
    explicitNulls = false
    encodeDefaults = true
}
