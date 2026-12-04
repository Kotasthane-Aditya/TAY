package co.tay.app.core.i18n

import android.content.Context
import android.content.res.Configuration
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.unit.LayoutDirection
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

@Serializable
data class LanguageEntry(
    val code: String,
    val native: String,
    val english: String,
    val script: String,
    val rtl: Boolean = false,
    val locale: String,
    val fallback: String? = null,
    val status: String = "complete",
) { val partial: Boolean get() = status != "complete" }

@Serializable
private data class Registry(val default: String = "en", val languages: List<LanguageEntry>)

/**
 * The interface-language engine (independent of the AI voice assistant, whose language settings are untouched).
 * Catalogs and the language list are bundled as assets (the JSON files under `assets/i18n`, generated from the repo-level `i18n` folder, so web
 * and Android share terminology). English text is the key: an unknown key shows the English text.
 *
 *  - In Compose use [tr] (recomposes immediately when the language changes). Outside Compose use [t].
 *  - Persisted in SharedPreferences (read synchronously at start, so there is no flash of English).
 */
object I18n {
    private const val PREFS = "tay_i18n"
    private const val KEY_LANGUAGE = "ui_language"
    private const val KEY_PENDING = "ui_language_pending"
    const val DEFAULT = "en"

    /** Hidden QA language: every translated string is wrapped in ⟦ ⟧, so visible text without brackets is hard-coded English. */
    const val PSEUDO = "qps"

    private val json = Json { ignoreUnknownKeys = true }
    private val catalogs = ConcurrentHashMap<String, Map<String, String>>()
    private val missing = ConcurrentHashMap<String, MutableSet<String>>()
    private var appContext: Context? = null

    var languages: List<LanguageEntry> = listOf(LanguageEntry("en", "English", "English", "Latn", false, "en-IN", null))
        private set

    /** Snapshot state: reading it inside a composition subscribes the composable to language changes. */
    private var current by mutableStateOf(DEFAULT)
    val language: String get() = current
    val entry: LanguageEntry get() = entryOf(current)
    val isRtl: Boolean get() = entry.rtl
    val layoutDirection: LayoutDirection get() = if (isRtl) LayoutDirection.Rtl else LayoutDirection.Ltr

    fun entryOf(code: String): LanguageEntry = languages.firstOrNull { it.code == code } ?: languages.first()
    fun isSupported(code: String?) = code != null && (code == PSEUDO || languages.any { it.code == code })
    fun missingTranslations(code: String): Set<String> = missing[code]?.toSet() ?: emptySet()

    /** Call once from Application.onCreate. Loads the registry and the saved language (and its fallbacks) synchronously. */
    fun init(context: Context) {
        val app = context.applicationContext
        appContext = app
        runCatching { languages = json.decodeFromString<Registry>(app.assets.open("i18n/languages.json").bufferedReader().readText()).languages }
        val saved = savedLanguage()
        val code = if (isSupported(saved)) saved!! else DEFAULT
        chainFor(code).forEach { loadCatalog(it) }
        current = code
    }

    fun savedLanguage(): String? = appContext?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)?.getString(KEY_LANGUAGE, null)
    fun pendingLanguage(): String? = appContext?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)?.getString(KEY_PENDING, null)?.takeIf { isSupported(it) }
    fun setPending(code: String?) {
        appContext?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)?.edit()?.apply { if (code == null) remove(KEY_PENDING) else putString(KEY_PENDING, code) }?.apply()
    }

    private fun chainFor(code: String) = Message.chain(code, { c -> languages.firstOrNull { it.code == c }?.fallback })

    private fun loadCatalog(code: String) {
        if (code == DEFAULT || catalogs.containsKey(code)) return
        val app = appContext ?: return
        runCatching { catalogs[code] = json.decodeFromString<Map<String, String>>(app.assets.open("i18n/$code.json").bufferedReader().readText()) }
            .onFailure { catalogs[code] = emptyMap() }
    }

    /** Switches the whole interface now and remembers the choice on this device. Returns false for unknown codes. */
    fun setLanguage(code: String): Boolean {
        if (!isSupported(code)) return false
        chainFor(code).forEach { loadCatalog(it) }
        appContext?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)?.edit()?.putString(KEY_LANGUAGE, code)?.apply()
        current = code
        return true
    }

    /** Back to English and forget this device's saved choice (sign-out): the next person starts in English. */
    fun resetToDefault() {
        appContext?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)?.edit()?.remove(KEY_LANGUAGE)?.remove(KEY_PENDING)?.apply()
        current = DEFAULT
    }

    /** Locale for dates/numbers: the language's own locale if the JVM knows it, else the first fallback that it does, else en-IN. */
    fun formatLocale(code: String = current): Locale {
        val known = Locale.getAvailableLocales().mapTo(HashSet()) { it.language }
        var cur: LanguageEntry? = languages.firstOrNull { it.code == code }
        var hops = 0
        while (cur != null && hops++ < 5) {
            val tag = Locale.forLanguageTag(cur.locale)
            if (tag.language in known) return tag
            cur = cur.fallback?.let { f -> languages.firstOrNull { it.code == f } }
        }
        return Locale.forLanguageTag("en-IN")
    }

    /** Locale for Android resources (system widgets). */
    fun resourceLocale(code: String = current): Locale = formatLocale(code)

    /** Context whose resources use the saved language: for MainActivity.attachBaseContext (system dialogs/pickers). */
    fun wrap(base: Context): Context {
        val code = base.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_LANGUAGE, null)?.takeIf { it != DEFAULT } ?: return base
        val locale = Locale.forLanguageTag(languages.firstOrNull { it.code == code }?.locale ?: return base)
        val cfg = Configuration(base.resources.configuration)
        cfg.setLocale(locale)
        return base.createConfigurationContext(cfg)
    }

    fun translate(key: String, vars: Map<String, Any?>, code: String): String {
        if (code == PSEUDO) return "⟦" + Message.format(key, vars, Locale.forLanguageTag("en-IN")) + "⟧"
        val (value, from) = Message.lookup(key, chainFor(code), catalogs)
        if (from == DEFAULT && code != DEFAULT) missing.getOrPut(code) { ConcurrentHashMap.newKeySet() }.add(key)
        return Message.format(value, vars, formatLocale(code))
    }

    /** Translate outside Compose (view models, notifications, workers). */
    fun t(key: String, vars: Map<String, Any?> = emptyMap()): String = translate(key, vars, current)
    fun t(key: String, vararg vars: Pair<String, Any?>): String = translate(key, vars.toMap(), current)
}

/**
 * Translate. English text is the key. Works in Compose, view models, notifications and workers alike: it reads the language's
 * snapshot state, so a composable that calls it recomposes by itself when the interface language changes.
 */
fun tr(key: String, vararg vars: Pair<String, Any?>): String = I18n.translate(key, vars.toMap(), I18n.language)

/** Marks a string for extraction without translating it now (constants outside Compose); translate it where it is shown. */
fun trk(key: String): String = key
