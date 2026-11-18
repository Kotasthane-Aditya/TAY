package co.tay.app.core.export

import java.io.Reader

/**
 * A tiny forward-only XML tokenizer, enough for SpreadsheetML (elements, attributes, text, CDATA, predefined and numeric entities).
 * It is deliberately independent of android.util.Xml so spreadsheet reading is pure JVM (unit-testable), and it never resolves
 * DOCTYPE/entity declarations, so there is no XXE or entity-expansion surface. Namespace prefixes are dropped (`x:row` → `row`).
 */
internal class MiniXml(reader: Reader) {
    enum class Event { START, END, TEXT, EOF }

    private val input = if (reader.markSupported()) reader else java.io.BufferedReader(reader)
    private var peeked = -2
    private var pendingEnd: String? = null

    var name: String = ""
        private set
    var text: String = ""
        private set
    private val attrMap = HashMap<String, String>()
    val attrs: Map<String, String> get() = attrMap

    fun attr(key: String): String? = attrMap[key]

    private fun read(): Int {
        if (peeked != -2) { val p = peeked; peeked = -2; return p }
        return input.read()
    }

    private fun peek(): Int {
        if (peeked == -2) peeked = input.read()
        return peeked
    }

    fun next(): Event {
        pendingEnd?.let { name = it; pendingEnd = null; return Event.END }
        val sb = StringBuilder()
        while (true) {
            val c = read()
            if (c == -1) {
                if (sb.isNotEmpty()) { text = decode(sb.toString()); return Event.TEXT }
                return Event.EOF
            }
            if (c != '<'.code) { sb.append(c.toChar()); continue }
            // markup begins: flush pending text first
            if (sb.isNotEmpty()) {
                peeked = '<'.code
                text = decode(sb.toString())
                return Event.TEXT
            }
            when (peek()) {
                '?'.code -> { skipUntil("?>"); continue }
                '!'.code -> {
                    read()
                    if (peek() == '-'.code) { skipUntil("-->"); continue }
                    if (peek() == '['.code) { // CDATA
                        skipPast("[CDATA[")
                        val data = readUntil("]]>")
                        if (data.isNotEmpty()) { text = data; return Event.TEXT }
                        continue
                    }
                    skipDoctype(); continue
                }
                '/'.code -> {
                    read()
                    val n = StringBuilder()
                    while (true) { val ch = read(); if (ch == -1 || ch == '>'.code) break; n.append(ch.toChar()) }
                    name = local(n.toString().trim())
                    return Event.END
                }
                else -> return readStartTag()
            }
        }
    }

    private fun readStartTag(): Event {
        val n = StringBuilder()
        var c = read()
        while (c != -1 && !c.toChar().isWhitespace() && c != '>'.code && c != '/'.code) { n.append(c.toChar()); c = read() }
        name = local(n.toString())
        attrMap.clear()
        var selfClose = false
        while (true) {
            while (c != -1 && c.toChar().isWhitespace()) c = read()
            if (c == -1) break
            if (c == '>'.code) break
            if (c == '/'.code) { selfClose = true; c = read(); continue }
            val key = StringBuilder()
            while (c != -1 && c != '='.code && !c.toChar().isWhitespace() && c != '>'.code && c != '/'.code) { key.append(c.toChar()); c = read() }
            while (c != -1 && c.toChar().isWhitespace()) c = read()
            if (c == '='.code) {
                c = read()
                while (c != -1 && c.toChar().isWhitespace()) c = read()
                val quote = c
                val value = StringBuilder()
                if (quote == '"'.code || quote == '\''.code) {
                    c = read()
                    while (c != -1 && c != quote) { value.append(c.toChar()); c = read() }
                    c = read()
                } else {
                    while (c != -1 && !c.toChar().isWhitespace() && c != '>'.code) { value.append(c.toChar()); c = read() }
                }
                attrMap[local(key.toString())] = decode(value.toString())
            } else if (key.isNotEmpty()) attrMap[local(key.toString())] = ""
        }
        if (selfClose) pendingEnd = name
        return Event.START
    }

    private fun local(qname: String) = qname.substringAfter(':')

    private fun skipUntil(end: String) { readUntil(end) }

    private fun skipPast(token: String) {
        for (ch in token) { if (read() == -1) return; }
    }

    private fun readUntil(end: String): String {
        val sb = StringBuilder()
        while (true) {
            val c = read()
            if (c == -1) return sb.toString()
            sb.append(c.toChar())
            if (sb.length >= end.length && sb.endsWith(end)) { sb.setLength(sb.length - end.length); return sb.toString() }
        }
    }

    private fun skipDoctype() {
        var depth = 0
        while (true) {
            val c = read()
            if (c == -1) return
            when (c.toChar()) { '[' -> depth++; ']' -> depth--; '>' -> if (depth <= 0) return }
        }
    }

    companion object {
        fun decode(s: String): String {
            if (s.indexOf('&') < 0) return s
            val out = StringBuilder(s.length)
            var i = 0
            while (i < s.length) {
                val ch = s[i]
                if (ch != '&') { out.append(ch); i++; continue }
                val semi = s.indexOf(';', i + 1)
                if (semi < 0 || semi - i > 10) { out.append(ch); i++; continue }
                val ent = s.substring(i + 1, semi)
                val repl: String? = when {
                    ent == "amp" -> "&"; ent == "lt" -> "<"; ent == "gt" -> ">"; ent == "quot" -> "\""; ent == "apos" -> "'"
                    ent.startsWith("#x") || ent.startsWith("#X") -> ent.substring(2).toIntOrNull(16)?.let(::codePoint)
                    ent.startsWith("#") -> ent.substring(1).toIntOrNull()?.let(::codePoint)
                    else -> null
                }
                if (repl == null) { out.append(ch); i++ } else { out.append(repl); i = semi + 1 }
            }
            return out.toString()
        }

        private fun codePoint(cp: Int): String? = if (cp in 0..0x10FFFF && cp !in 0xD800..0xDFFF) String(Character.toChars(cp)) else null
    }
}
