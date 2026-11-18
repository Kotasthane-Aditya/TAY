package co.tay.app.core.common

import java.time.Instant
import java.util.UUID
import javax.inject.Inject
import javax.inject.Qualifier
import javax.inject.Singleton

@Qualifier @Retention(AnnotationRetention.BINARY) annotation class IoDispatcher
@Qualifier @Retention(AnnotationRetention.BINARY) annotation class DefaultDispatcher
@Qualifier @Retention(AnnotationRetention.BINARY) annotation class ApplicationScope

/** Time source, replaceable in tests. */
interface AppClock {
    fun now(): Instant
    fun nowMillis(): Long = now().toEpochMilli()
}

@Singleton
class SystemClock @Inject constructor() : AppClock {
    override fun now(): Instant = Instant.now()
}

/** Client-generated ids. `local_<clientId>` is the temp id of a task/expense that exists only on this device. */
object Ids {
    fun uid(prefix: String = "id"): String = "${prefix}_${UUID.randomUUID().toString().replace("-", "")}"
    const val LOCAL_PREFIX = "local_"
    fun localId(clientId: String) = "$LOCAL_PREFIX$clientId"
    fun isLocal(id: String) = id.startsWith(LOCAL_PREFIX)
}
