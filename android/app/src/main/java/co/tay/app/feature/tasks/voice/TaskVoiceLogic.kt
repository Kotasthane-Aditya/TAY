package co.tay.app.feature.tasks.voice

import co.tay.app.core.i18n.tr
import co.tay.app.core.utilities.Format
import co.tay.app.data.remote.dto.TaskCandidate
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.Designation
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.Team
import java.time.Duration
import java.time.LocalDateTime

/**
 * Finds the people (and team) a spoken or typed assignment is for, by looking for their names in the text: "Assign the
 * checklist to Karan and Sneha", "Ask Anita to ...", "give the finance team ...", "assign this to me". Pure Kotlin.
 *
 * Names are matched as whole words, case-insensitively, against the active people of the organisation: a full name wins,
 * a first name counts when only one person has it. A first name shared by several people is reported as ambiguous instead
 * of guessing. Names written in another script than the directory's (e.g. Devanagari for a Latin directory) cannot match;
 * the user then picks the people by hand.
 */
object AssigneeMatcher {
    data class Match(
        val personIds: List<String> = emptyList(),
        val teamId: String? = null,
        /** The words as they appeared in the text (names, "me", team phrase): used to clean them out of the title. */
        val spoken: List<String> = emptyList(),
        /** First names that several people share and that were not narrowed down: nobody is picked for them. */
        val ambiguous: List<String> = emptyList(),
        /** Posts named in the sentence ("all the Operations Executive people") with how many people were taken from each. */
        val posts: List<PostHit> = emptyList(),
        /** Posts that were named but that nobody holds yet. */
        val emptyPosts: List<String> = emptyList(),
    )

    /** A post (job title) that was named, and the number of people who hold it. */
    data class PostHit(val id: String, val name: String, val count: Int)

    /** Words that follow a post name and mean "the people who hold it": "Operations Executive people", "...staff". */
    private val GROUP_WORDS = setOf("people", "members", "staff", "employees", "folks", "team", "everyone", "persons")

    /** "Executive" → "Executives", "Secretary" → "Secretaries": the plural a speaker may use for a post. */
    private fun plurals(word: String): List<String> = buildList {
        add(word + "s"); add(word + "es")
        if (word.length > 2 && word.endsWith("y") && word[word.length - 2] !in "aeiou") add(word.dropLast(1) + "ies")
    }

    private val SCOPE_WORDS = setOf("from", "of", "in", "among", "amongst", "within")
    private val ALL_WORDS = setOf("all", "every", "each", "everyone", "everybody", "whole", "entire")

    private val WORD = Regex("[\\p{L}\\p{N}]+")
    private class Tok(val text: String, val lower: String, val start: Int, val end: Int)

    private fun tokens(s: String): List<Tok> = WORD.findAll(s).map { Tok(it.value, it.value.lowercase(), it.range.first, it.range.last + 1) }.toList()

    /**
     * Is the post at toks[at] only the place the named people come from ("from the Operations Executive team John and Andrew
     * should ...") rather than everyone who holds it ("all the Operations Executive people ...", "everyone from Operations Executive")?
     */
    private fun isScope(toks: List<Tok>, at: Int): Boolean {
        var i = at - 1
        if (i >= 0 && toks[i].lower == "the") i--
        if (i < 0 || toks[i].lower !in SCOPE_WORDS) return false
        val before = toks.getOrNull(i - 1)?.lower
        if (before != null && before in ALL_WORDS) return false // "everyone from ...", "all of ..."
        val beforeThat = toks.getOrNull(i - 2)?.lower
        return !(beforeThat != null && beforeThat in ALL_WORDS)
    }

    private fun indexOfSeq(hay: List<Tok>, needle: List<String>, used: BooleanArray): Int {
        if (needle.isEmpty() || needle.size > hay.size) return -1
        for (i in 0..hay.size - needle.size) {
            if (needle.indices.all { j -> !used[i + j] && hay[i + j].lower == needle[j] }) return i
        }
        return -1
    }

    fun match(text: String, people: List<DirectoryEntry>, teams: List<Team>, meId: String?, designations: List<Designation> = emptyList()): Match {
        val toks = tokens(text)
        if (toks.isEmpty()) return Match()
        val used = BooleanArray(toks.size)
        val found = LinkedHashMap<String, Int>() // person id -> position of the first word
        val spoken = ArrayList<String>()
        val active = people.filter { it.active }

        fun mark(i: Int, len: Int) { for (j in i until i + len) used[j] = true }
        fun phrase(i: Int, len: Int) = text.substring(toks[i].start, toks[i + len - 1].end)

        // Posts first: "all the Operations Executive people" means everyone who holds that post. The speaker is left out of the
        // group they are addressing (a boss telling "all managers" something is not one of the people it is for).
        val postHits = ArrayList<PostHit>()
        val emptyPosts = ArrayList<String>()
        val activeIds = active.mapTo(HashSet()) { it.id }
        // A post used as "the place the named people come from" is not expanded: see [isScope].
        class Scope(val post: Designation, val at: Int, val members: List<DirectoryEntry>)
        val scopes = ArrayList<Scope>()
        val scopeIds = HashSet<String>()
        for (d in designations.sortedByDescending { tokens(it.name).size }) {
            val nt = tokens(d.name).map { it.lower }
            if (nt.isEmpty()) continue
            val variants = (listOf(nt) + plurals(nt.last()).map { nt.dropLast(1) + it }).distinct()
            var at = -1; var len = 0
            for (v in variants) { val i = indexOfSeq(toks, v, used); if (i >= 0) { at = i; len = v.size; break } }
            if (at < 0) continue
            // "... people" / "... members" right after the post name belongs to it.
            if (at + len < toks.size && !used[at + len] && toks[at + len].lower in GROUP_WORDS) len++
            mark(at, len); spoken += phrase(at, len)
            val holders = active.filter { it.designationId == d.id && it.id in activeIds }
            val members = holders.filter { it.id != meId }
            if (isScope(toks, at)) {
                holders.forEach { scopeIds += it.id }
                scopes += Scope(d, at, members)
                continue
            }
            members.forEach { found.putIfAbsent(it.id, at) }
            if (members.isEmpty()) emptyPosts += d.name else postHits += PostHit(d.id, d.name, members.size)
        }

        // Teams next, so "finance team" is not read as a person called Finance.
        var teamId: String? = null
        val teamMembers = LinkedHashSet<String>()
        for (t in teams) {
            val nt = tokens(t.name).map { it.lower }
            if (nt.isEmpty()) continue
            val base = if (nt.size > 1 && nt.last() == "team") nt.dropLast(1) else nt
            val candidates = listOf(nt, base + "team").distinct()
            var at = -1; var len = 0
            for (c in candidates) { val i = indexOfSeq(toks, c, used); if (i >= 0) { at = i; len = c.size; break } }
            if (at < 0) continue
            mark(at, len); spoken += phrase(at, len)
            if (teamId == null) teamId = t.id
            val activeIds = active.mapTo(HashSet()) { it.id }
            t.memberIds.filter { it in activeIds }.forEach { teamMembers += it }
        }

        // Full names (two or more words).
        for (p in active) {
            val nt = tokens(p.name).map { it.lower }
            if (nt.size < 2) continue
            val i = indexOfSeq(toks, nt, used)
            if (i >= 0) { mark(i, nt.size); found[p.id] = i; spoken += phrase(i, nt.size) }
        }

        // First names.
        val ambiguous = ArrayList<String>()
        val byFirst = active.groupBy { tokens(it.name).firstOrNull()?.lower.orEmpty() }.filterKeys { it.length >= 2 }
        for ((first, all) in byFirst) {
            val i = toks.indices.firstOrNull { !used[it] && toks[it].lower == first } ?: continue
            // "John from the Operations Executive team": the John who holds that post.
            val list = all.filter { it.id in scopeIds }.ifEmpty { all }
            when {
                list.size == 1 -> { if (list[0].id !in found) { found[list[0].id] = i; spoken += toks[i].text }; used[i] = true }
                list.none { it.id in found } -> { ambiguous += toks[i].text; used[i] = true }
                else -> used[i] = true // "Priya" when "Priya Sharma" was already named in full: nothing new
            }
        }

        // "me" / "myself": the signed-in person.
        if (meId != null) {
            for (i in toks.indices) {
                val w = toks[i].lower
                val self = w == "myself" || (w == "me" && i > 0 && toks[i - 1].lower in setOf("to", "for", "assign", "give", "allot"))
                if (self && !used[i]) { found.putIfAbsent(meId, i); spoken += toks[i].text; used[i] = true }
            }
        }

        // "From the Operations Executive team ..." with nobody named: it is for the whole post after all.
        if (found.isEmpty()) {
            for (sc in scopes) {
                sc.members.forEach { found.putIfAbsent(it.id, sc.at) }
                if (sc.members.isEmpty()) emptyPosts += sc.post.name else postHits += PostHit(sc.post.id, sc.post.name, sc.members.size)
            }
        }

        val ids = LinkedHashSet<String>()
        found.entries.sortedBy { it.value }.forEach { ids += it.key }
        teamMembers.forEach { ids += it }
        return Match(ids.toList(), teamId, spoken.distinct(), ambiguous.distinct(), postHits, emptyPosts)
    }

    /**
     * Takes the assignment wording out of a title the AI left it in: "Assign quarterly checklist to Karan and Sneha" →
     * "Quarterly checklist", "Ask Anita to submit the report" → "Submit the report". Only phrases made of the [spoken] names
     * are removed; the original is kept if nothing sensible is left.
     */
    fun cleanTitle(title: String, spoken: List<String>): String {
        val original = title.trim()
        if (original.isEmpty() || spoken.isEmpty()) return original
        val alt = spoken.sortedByDescending { it.length }.joinToString("|") { Regex.escape(it) }
        val name = "(?:the\\s+)?(?:$alt)(?:\\s+team)?"
        val names = "$name(?:\\s*(?:,|&|and)\\s*$name)*"
        val rules = listOf(
            // "Assign this to me: call the bank" / "assign a task to Karan - ..."
            Regex("^\\s*(?:please\\s+)?(?:assign|give|allot|delegate|send)\\s+(?:this|that|a task|the task|task)\\s+to\\s+$names\\s*[:,\\-–]?\\s*", RegexOption.IGNORE_CASE),
            // "Ask Anita to submit the report"
            Regex("^\\s*(?:please\\s+)?(?:ask|tell|request|get|have|let)\\s+$names\\s+to\\s+", RegexOption.IGNORE_CASE),
            // "Give the finance team the invoice reconciliation"
            Regex("^\\s*(?:please\\s+)?(?:give|assign|allot|delegate)\\s+$names\\s+(?:the\\s+|a\\s+|an\\s+)?", RegexOption.IGNORE_CASE),
            // "All the Operations Executive people should meet me" / "Karan and Sneha must send the report"
            Regex("^\\s*(?:please\\s+)?(?:all|every|each|everyone in|everybody in)?\\s*(?:of\\s+)?$names\\s+(?:should|must|need to|needs to|have to|has to|will|shall|can|could)\\s+", RegexOption.IGNORE_CASE),
            // "From the Operations Executive team John and Andrew should meet me"
            Regex("^\\s*(?:please\\s+)?(?:from|of|in|among|amongst|within)\\s+$names\\s*[:,\\-–]?\\s*$names\\s+(?:should|must|need to|needs to|have to|has to|will|shall|can|could)\\s+", RegexOption.IGNORE_CASE),
            // "... to Karan and Sneha" / "... for Karan"
            Regex("\\s+(?:to|for)\\s+$names\\b", RegexOption.IGNORE_CASE),
        )
        var t = original
        for (r in rules) t = r.replace(t, "")
        t = t.replace(Regex("^\\s*(?:please\\s+)?(?:assign|allot|delegate)\\s+", RegexOption.IGNORE_CASE), "")
        t = t.replace(Regex("\\s{2,}"), " ").trim().trim(':', ',', '-', '–', ' ')
        // Only the assigning verb is left ("Assign to Karan" → "Assign"): that is not a task, keep what was said.
        if (t.length < 2 || t.lowercase() in setOf("assign", "allot", "delegate", "give", "ask", "tell", "send", "please")) return original
        return t.replaceFirstChar { it.uppercase() }
    }

    /**
     * For a task that goes to other people, "me" in the title means the person who made it, which the assignees would read as
     * themselves: "Meet me" → "Meet Priya Sharma (Managing Director)". [post] is added when known.
     */
    fun speakerToName(title: String, name: String?, post: String?): String {
        if (name.isNullOrBlank()) return title
        val who = if (post.isNullOrBlank()) name else "$name ($post)"
        return title.replace(Regex("\\bme\\b", RegexOption.IGNORE_CASE), who).replace(Regex("\\bmy\\b", RegexOption.IGNORE_CASE), "$name's")
    }
}

/** What the voice box found in the words, ready to be put into a task form (null = not mentioned, leave the field alone). */
data class TaskFill(
    val title: String? = null,
    val description: String? = null,
    val categoryId: String? = null,
    val priority: Priority? = null,
    val due: LocalDateTime? = null,
    val tags: List<String> = emptyList(),
    val followUpDays: Int? = null,
    val followUpNote: String? = null,
    val assigneeIds: Set<String> = emptySet(),
    val teamId: String? = null,
    val viaVoice: Boolean = false,
    /** Names of the fields that were filled, for the "Filled from what you said" line. */
    val filled: List<String> = emptyList(),
    /** Names heard that could not be matched to one person. */
    val ambiguous: List<String> = emptyList(),
    /** "basic rules" when the AI could not be used (offline / unavailable). */
    val basicRules: Boolean = false,
    /** Posts named in the sentence, with the number of people taken from each. */
    val posts: List<AssigneeMatcher.PostHit> = emptyList(),
    /** Posts that were named but have no people yet. */
    val emptyPosts: List<String> = emptyList(),
    /** The words the task came from: they may name the audience the cleaned title leaves out ("with the backend team"). */
    val sourceText: String? = null,
)

object TaskVoiceLogic {
    private val EXPLICIT_PRIORITY = Regex("\\b(high|medium|low)\\s+priority\\b|\\bpriority\\s+(?:is\\s+|of\\s+)?(high|medium|low)\\b", RegexOption.IGNORE_CASE)
    private val URGENT = Regex("\\b(urgent|urgently|asap|immediately)\\b", RegexOption.IGNORE_CASE)

    /** A priority the speaker said outright ("low priority", "urgent"). It beats the AI's guess. */
    fun explicitPriority(text: String): Priority? {
        EXPLICIT_PRIORITY.find(text)?.let { m ->
            val w = (m.groupValues[1].ifEmpty { m.groupValues[2] }).lowercase()
            return when (w) { "high" -> Priority.High; "low" -> Priority.Low; else -> Priority.Medium }
        }
        return if (URGENT.containsMatchIn(text)) Priority.High else null
    }

    fun build(
        text: String,
        candidate: TaskCandidate?,
        people: List<DirectoryEntry>,
        teams: List<Team>,
        categories: List<Category>,
        meId: String?,
        viaVoice: Boolean,
        basicRules: Boolean = candidate == null,
        designations: List<Designation> = emptyList(),
        meName: String? = null,
        mePost: String? = null,
    ): TaskFill {
        val said = text.trim()
        val who = AssigneeMatcher.match(said, people, teams, meId, designations)
        val rawTitle = candidate?.actionItem?.value?.takeIf { it.isNotBlank() } ?: said
        var title = AssigneeMatcher.cleanTitle(rawTitle, who.spoken)
        // A task for other people: "meet me" has to name who "me" is.
        if (who.personIds.isNotEmpty() && who.personIds.any { it != meId }) title = AssigneeMatcher.speakerToName(title, meName, mePost)
        title = title.take(200)

        val due = candidate?.deadline?.value?.let { Format.toLocalDateTime(it) }
        val priority = explicitPriority(said) ?: candidate?.priority?.takeIf { it.confidence > 0.0 }?.value
        val activeCats = categories.filter { it.active }
        val categoryId = candidate?.category?.let { c ->
            activeCats.firstOrNull { it.id == c.categoryId }?.id ?: c.label?.let { l -> activeCats.firstOrNull { it.name.equals(l, ignoreCase = true) }?.id }
        }
        val tags = candidate?.tags?.takeIf { it.confidence > 0.0 }?.value.orEmpty().map { it.trim() }.filter { it.isNotEmpty() }.distinct().take(8)
        // The assistant echoes the whole sentence as the description when it has nothing better: that is noise here.
        val description = candidate?.description?.trim()?.takeIf { it.isNotEmpty() && !it.equals(said, ignoreCase = true) }
        val fu = candidate?.followUp
        val fuDue = fu?.takeIf { it.required }?.dueAt?.let { Format.toLocalDateTime(it) }
        val followUpDays = if (fuDue != null && due != null && fuDue.isBefore(due)) Duration.between(fuDue, due).toDays().toInt().coerceIn(0, 60) else null

        val filled = buildList {
            add(tr("Title"))
            if (who.personIds.isNotEmpty()) add(tr("Assignees"))
            if (due != null) add(tr("Deadline"))
            if (priority != null) add(tr("Priority"))
            if (categoryId != null) add(tr("Category"))
            if (tags.isNotEmpty()) add(tr("Tags"))
            if (followUpDays != null) add(tr("Follow-up"))
        }
        return TaskFill(
            title = title.ifBlank { null }, description = description, categoryId = categoryId, priority = priority, due = due, tags = tags,
            followUpDays = followUpDays, followUpNote = fu?.note?.trim()?.ifEmpty { null }.takeIf { followUpDays != null },
            assigneeIds = who.personIds.toSet(), teamId = who.teamId, viaVoice = viaVoice, filled = filled, ambiguous = who.ambiguous, basicRules = basicRules,
            posts = who.posts, emptyPosts = who.emptyPosts, sourceText = said,
        )
    }
}
