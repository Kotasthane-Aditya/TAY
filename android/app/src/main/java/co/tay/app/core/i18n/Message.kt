package co.tay.app.core.i18n

import java.text.NumberFormat
import java.util.Locale

/**
 * Message formatting shared with the web app: `{name}` interpolation and a small ICU subset for plurals,
 * `"{count, plural, one {# task} other {# tasks}}"` (`=0 {…}` exact matches too). Pure Kotlin so it is unit-tested on the JVM.
 */
object Message {
    private val pluralHead = Regex("""^\{\s*(\w+)\s*,\s*plural\s*,""")
    private val simpleVar = Regex("""^\{(\w+)\}""")

    /** Replaceable in tests; the default uses ICU plural rules from the platform and falls back to one/other. */
    var pluralCategory: (n: Double, locale: Locale) -> String = { n, locale ->
        runCatching { android.icu.text.PluralRules.forLocale(locale).select(n) }.getOrElse { if (n == 1.0) "one" else "other" }
    }

    private fun closing(s: String, open: Int): Int {
        var depth = 0
        for (i in open until s.length) {
            if (s[i] == '{') depth++ else if (s[i] == '}') { depth--; if (depth == 0) return i }
        }
        return -1
    }

    private fun number(n: Double, locale: Locale): String =
        runCatching { NumberFormat.getInstance(locale).format(n) }.getOrElse { n.toString() }

    fun format(template: String, vars: Map<String, Any?> = emptyMap(), locale: Locale = Locale.ENGLISH): String {
        if (vars.isEmpty() && '{' !in template) return template
        val out = StringBuilder()
        var i = 0
        while (i < template.length) {
            val ch = template[i]
            if (ch != '{') { out.append(ch); i++; continue }
            val rest = template.substring(i)
            val head = pluralHead.find(rest)
            if (head != null) {
                val end = closing(template, i)
                if (end > 0) {
                    val raw = vars[head.groupValues[1]]
                    val n = (raw as? Number)?.toDouble() ?: raw?.toString()?.toDoubleOrNull() ?: 0.0
                    val options = LinkedHashMap<String, String>()
                    var p = i + head.value.length
                    while (p < end) {
                        while (p < end && template[p].isWhitespace()) p++
                        val sel = Regex("""^[=\w]+""").find(template.substring(p, end)) ?: break
                        p += sel.value.length
                        while (p < end && template[p].isWhitespace()) p++
                        if (template.getOrNull(p) != '{') break
                        val close = closing(template, p)
                        if (close < 0 || close > end) break
                        options[sel.value] = template.substring(p + 1, close)
                        p = close + 1
                    }
                    val exact = if (n == Math.floor(n)) options["=${n.toLong()}"] else null
                    val body = exact ?: options[pluralCategory(n, locale)] ?: options["other"] ?: ""
                    out.append(format(body.replace("#", number(n, locale)), vars, locale))
                    i = end + 1
                    continue
                }
            }
            val m = simpleVar.find(rest)
            if (m != null && m.groupValues[1] in vars) { out.append(vars[m.groupValues[1]]?.toString() ?: ""); i += m.value.length; continue }
            out.append(ch); i++
        }
        return out.toString()
    }

    /** [selected, its fallback, …, base] without duplicates (max 6 hops). */
    fun chain(code: String, fallbackOf: (String) -> String?, base: String = "en"): List<String> {
        val chain = ArrayList<String>()
        var cur: String? = code
        while (cur != null && cur !in chain && chain.size < 6) { chain += cur; cur = fallbackOf(cur) }
        if (base !in chain) chain += base
        return chain
    }

    /** The translation from the first catalog in [chain] that has [key] (empty counts as missing); the key itself otherwise. */
    fun lookup(key: String, chain: List<String>, catalogs: Map<String, Map<String, String>>, base: String = "en"): Pair<String, String> {
        for (code in chain) {
            if (code == base) break
            val v = catalogs[code]?.get(key)
            if (!v.isNullOrEmpty()) return v to code
        }
        return key to base
    }
}
