package co.tay.app.feature.tasks.voice

import co.tay.app.core.utilities.Format
import co.tay.app.data.remote.dto.CandidateCategory
import co.tay.app.data.remote.dto.CandidateDeadline
import co.tay.app.data.remote.dto.CandidateFollowUp
import co.tay.app.data.remote.dto.ScoredPriority
import co.tay.app.data.remote.dto.ScoredString
import co.tay.app.data.remote.dto.ScoredStrings
import co.tay.app.data.remote.dto.TaskCandidate
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.Designation
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.TaskSource
import co.tay.app.domain.model.Team
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Assign by voice: who the sentence is for, the cleaned title, and what goes into the form. */
class TaskVoiceLogicTest {
    private val karan = DirectoryEntry("karan", "Karan Mehta")
    private val sneha = DirectoryEntry("sneha", "Sneha Iyer")
    private val anita = DirectoryEntry("anita", "Anita Desai")
    private val priya = DirectoryEntry("priya", "Priya Sharma")
    private val rahulV = DirectoryEntry("rahulv", "Rahul Verma")
    private val rahulK = DirectoryEntry("rahulk", "Rahul Kumar")
    private val meera = DirectoryEntry("meera", "Meera Joshi", active = false)
    private val me = DirectoryEntry("me", "Rahul Verma Admin")
    private val people = listOf(karan, sneha, anita, priya, rahulV, rahulK, meera)
    private val finance = Team("t-fin", name = "Finance Team", memberIds = listOf("karan", "meera", "sneha"))
    private val teams = listOf(finance)

    private fun match(text: String, meId: String? = "me") = AssigneeMatcher.match(text, people, teams, meId)

    // ---- who

    @Test fun `first names of several people`() {
        val m = match("Assign the quarterly checklist to Karan and Sneha by Friday")
        assertEquals(listOf("karan", "sneha"), m.personIds)
        assertNull(m.teamId)
    }

    @Test fun `people come out in the order they were said`() {
        assertEquals(listOf("sneha", "karan"), match("Sneha and Karan should send the report").personIds)
    }

    @Test fun `a full name wins and matching is case-insensitive`() {
        assertEquals(listOf("priya"), match("ask PRIYA sharma to review it").personIds)
    }

    @Test fun `a first name shared by two people is ambiguous, not guessed`() {
        val m = match("Ask Rahul to call the vendor")
        assertTrue(m.personIds.isEmpty())
        assertEquals(listOf("Rahul"), m.ambiguous)
    }

    @Test fun `the full name settles a shared first name`() {
        val m = match("Ask Rahul Kumar to call the vendor")
        assertEquals(listOf("rahulk"), m.personIds)
        assertTrue(m.ambiguous.isEmpty())
    }

    @Test fun `inactive people are never picked`() {
        assertTrue(match("Assign this to Meera").personIds.isEmpty())
    }

    @Test fun `a name must be a whole word`() {
        assertTrue(match("Assign this to Karanveer").personIds.isEmpty())
    }

    @Test fun `me and myself mean the signed-in person only in an assigning phrase`() {
        assertEquals(listOf("me"), match("Assign this to me: call the bank").personIds)
        assertEquals(listOf("me"), match("I will do it myself").personIds)
        assertTrue(match("Remind me to call the bank").personIds.isEmpty())
        assertTrue(match("Assign this to me", meId = null).personIds.isEmpty())
    }

    @Test fun `a team name picks the team and its active members`() {
        val m = match("Give the finance team the invoice reconciliation by Monday")
        assertEquals("t-fin", m.teamId)
        assertEquals(listOf("karan", "sneha"), m.personIds) // Meera is inactive
        assertTrue("finance team" in m.spoken.map { it.lowercase() })
    }

    @Test fun `names in another script do not match a latin directory`() {
        val m = match("कारण को रिपोर्ट भेजने का काम दो")
        assertTrue(m.personIds.isEmpty())
    }

    // ---- title

    @Test fun `assign X to NAMES leaves just the task`() {
        val said = "Assign quarterly compliance checklist to Karan and Sneha"
        assertEquals("Quarterly compliance checklist", AssigneeMatcher.cleanTitle(said, match(said).spoken))
    }

    @Test fun `ask NAME to do X leaves the action`() {
        val said = "Ask Anita to submit the weekly report"
        assertEquals("Submit the weekly report", AssigneeMatcher.cleanTitle(said, match(said).spoken))
    }

    @Test fun `give the team X leaves X`() {
        val said = "Give the finance team the invoice reconciliation"
        assertEquals("Invoice reconciliation", AssigneeMatcher.cleanTitle(said, match(said).spoken))
    }

    @Test fun `assign this to me colon leaves the task`() {
        val said = "Assign this to me: call the bank about GST refund"
        assertEquals("Call the bank about GST refund", AssigneeMatcher.cleanTitle(said, match(said).spoken))
    }

    @Test fun `words that are not names are never removed`() {
        val said = "Send the report to the client and ask Karan to review"
        val t = AssigneeMatcher.cleanTitle(said, match(said).spoken)
        assertTrue(t, t.contains("to the client"))
    }

    @Test fun `nothing sensible left keeps the original`() {
        assertEquals("Assign to Karan", AssigneeMatcher.cleanTitle("Assign to Karan", listOf("Karan")))
        assertEquals("Do it", AssigneeMatcher.cleanTitle("Do it", emptyList()))
    }

    // ---- priority

    @Test fun `an explicit priority is read from the words`() {
        assertEquals(Priority.Low, TaskVoiceLogic.explicitPriority("give it low priority"))
        assertEquals(Priority.High, TaskVoiceLogic.explicitPriority("priority high please"))
        assertEquals(Priority.Medium, TaskVoiceLogic.explicitPriority("Medium priority task"))
        assertEquals(Priority.High, TaskVoiceLogic.explicitPriority("this is urgent"))
        assertNull(TaskVoiceLogic.explicitPriority("call the bank"))
    }

    // ---- build + apply

    private val fri = "2026-11-27T11:30:00Z"
    private fun candidate(
        title: String = "Assign quarterly compliance checklist to Karan and Sneha",
        description: String? = null, due: String? = fri, priority: Priority = Priority.High, priorityConf: Double = 0.7,
        cat: CandidateCategory = CandidateCategory(), tags: List<String> = emptyList(), followUp: CandidateFollowUp = CandidateFollowUp(),
    ) = TaskCandidate(
        candidateId = "c1", sourceText = title, actionItem = ScoredString(title, 0.9), description = description,
        deadline = CandidateDeadline(value = due, confidence = if (due != null) 0.9 else 0.0), category = cat,
        tags = ScoredStrings(tags, if (tags.isEmpty()) 0.0 else 0.6), priority = ScoredPriority(priority, priorityConf), followUp = followUp,
    )

    private val cats = listOf(Category("cat-fin", name = "Finance", prefix = "FIN"), Category("cat-old", name = "Old", prefix = "OLD", active = false))
    private val said = "Assign quarterly compliance checklist to Karan and Sneha by Friday 5pm high priority"

    private fun build(c: TaskCandidate? = candidate(), text: String = said, cats: List<Category> = this.cats, voice: Boolean = true) =
        TaskVoiceLogic.build(text, c, people, teams, cats, "me", voice)

    @Test fun `build fills title people deadline and priority`() {
        val f = build()
        assertEquals("Quarterly compliance checklist", f.title)
        assertEquals(setOf("karan", "sneha"), f.assigneeIds)
        assertEquals(Format.toLocalDateTime(fri), f.due)
        assertEquals(Priority.High, f.priority)
        assertEquals(listOf("Title", "Assignees", "Deadline", "Priority"), f.filled)
        assertFalse(f.basicRules)
    }

    @Test fun `spoken priority beats the assistant's guess`() {
        val f = build(candidate(priority = Priority.High), text = "Give Anita the invoices by Monday, low priority")
        assertEquals(Priority.Low, f.priority)
    }

    @Test fun `no confidence means the priority is left alone`() {
        val f = build(candidate(priority = Priority.Medium, priorityConf = 0.0))
        assertNull(TaskVoiceLogic.explicitPriority("x")); assertEquals(Priority.High, f.priority) // "high priority" was said
        val g = build(candidate(priority = Priority.Medium, priorityConf = 0.0), text = "Assign the checklist to Karan")
        assertNull(g.priority)
    }

    @Test fun `category by id or by name, only active ones`() {
        assertEquals("cat-fin", build(candidate(cat = CandidateCategory(categoryId = "cat-fin", label = "Finance", confidence = 0.9))).categoryId)
        assertEquals("cat-fin", build(candidate(cat = CandidateCategory(label = "finance", confidence = 0.6))).categoryId)
        assertNull(build(candidate(cat = CandidateCategory(categoryId = "cat-old", label = "Old", confidence = 0.9))).categoryId)
        assertNull(build(candidate(cat = CandidateCategory(categoryId = "nope"))).categoryId)
    }

    @Test fun `a description that just repeats the sentence is dropped`() {
        assertNull(build(candidate(description = said)).description)
        assertEquals("Check the figures first", build(candidate(description = "Check the figures first")).description)
    }

    @Test fun `follow-up becomes days before the deadline`() {
        val f = build(candidate(followUp = CandidateFollowUp(required = true, note = "Check progress", dueAt = "2026-11-25T11:30:00Z")))
        assertEquals(2, f.followUpDays); assertEquals("Check progress", f.followUpNote)
        assertNull(build(candidate(followUp = CandidateFollowUp(required = true, dueAt = "2026-11-29T11:30:00Z"))).followUpDays) // after the deadline
    }

    @Test fun `without the assistant the sentence still gives a title and the people`() {
        val f = build(c = null, text = "Ask Anita to submit the weekly report")
        assertEquals("Submit the weekly report", f.title)
        assertEquals(setOf("anita"), f.assigneeIds)
        assertTrue(f.basicRules); assertNull(f.due)
        assertEquals(listOf("Title", "Assignees"), f.filled)
    }

    // ---- posts: "all the Operations Executive people should meet me"

    private val md = Designation("d-md", name = "Managing Director")
    private val opsMgr = Designation("d-opsm", name = "Operations Manager", parentId = "d-md")
    private val opsExec = Designation("d-opse", name = "Operations Executive", parentId = "d-opsm")
    private val exec = Designation("d-exec", name = "Executive")
    private val procExec = Designation("d-proc", name = "Procurement Executive", parentId = "d-opsm")
    private val posts = listOf(md, opsMgr, opsExec, exec, procExec)
    private val boss = DirectoryEntry("boss", "Priya Sharma", designationId = "d-md")
    private val oe1 = DirectoryEntry("oe1", "Karan Mehta", designationId = "d-opse")
    private val oe2 = DirectoryEntry("oe2", "Vikram Rao", designationId = "d-opse")
    private val oeInactive = DirectoryEntry("oe3", "Meera Joshi", active = false, designationId = "d-opse")
    private val mgr = DirectoryEntry("mgr", "Rahul Verma", designationId = "d-opsm")
    private val staff = listOf(boss, oe1, oe2, oeInactive, mgr)

    private fun matchPosts(text: String, meId: String? = "boss", ppl: List<DirectoryEntry> = staff) = AssigneeMatcher.match(text, ppl, emptyList(), meId, posts)

    @Test fun `a post name picks everyone who holds it`() {
        val m = matchPosts("All the Operations Executive people should meet me at 1:00 pm tomorrow")
        assertEquals(listOf("oe1", "oe2"), m.personIds)          // the inactive one is left out
        assertEquals(listOf(AssigneeMatcher.PostHit("d-opse", "Operations Executive", 2)), m.posts)
        assertTrue(m.emptyPosts.isEmpty())
    }

    @Test fun `the plural of a post works too`() {
        assertEquals(listOf("oe1", "oe2"), matchPosts("Operations Executives please send your reports").personIds)
        assertEquals(listOf("mgr"), matchPosts("tell the operations managers about the audit").personIds)
    }

    @Test fun `the longer post wins over a shorter one it contains`() {
        // "Executive" is also a post, but "Operations Executive" was said.
        val m = matchPosts("Operations Executive people should attend", ppl = staff + DirectoryEntry("x", "Other Exec", designationId = "d-exec"))
        assertEquals(listOf("oe1", "oe2"), m.personIds)
    }

    @Test fun `the speaker is not one of the people they address`() {
        val m = matchPosts("all Operations Managers should meet me", meId = "mgr")
        assertTrue(m.personIds.isEmpty())
        assertEquals(listOf("Operations Manager"), m.emptyPosts)
    }

    @Test fun `a post nobody holds is reported, not silently ignored`() {
        val m = matchPosts("All Procurement Executive people should send quotes")
        assertTrue(m.personIds.isEmpty())
        assertEquals(listOf("Procurement Executive"), m.emptyPosts)
    }

    @Test fun `a post can be combined with a named person`() {
        val m = matchPosts("Rahul and all the Operations Executive people should meet me")
        assertEquals(setOf("mgr", "oe1", "oe2"), m.personIds.toSet())
    }

    @Test fun `without posts known nothing is picked for a post name`() {
        assertTrue(AssigneeMatcher.match("All the Operations Executive people should meet me", staff, emptyList(), "boss").personIds.isEmpty())
    }

    @Test fun `the example sentence becomes a task for the executives to meet the managing director`() {
        val said = "All the Operations Executive people should meet me at 1:00 pm tomorrow"
        val cand = candidate(title = "All the Operations Executive people should meet me", due = fri, priority = Priority.Medium, priorityConf = 0.0)
        val f = TaskVoiceLogic.build(said, cand, staff, emptyList(), emptyList(), "boss", true, designations = posts, meName = "Priya Sharma", mePost = "Managing Director")
        assertEquals("Meet Priya Sharma (Managing Director)", f.title)
        assertEquals(setOf("oe1", "oe2"), f.assigneeIds)
        assertEquals(Format.toLocalDateTime(fri), f.due)
        assertEquals(listOf("Operations Executive"), f.posts.map { it.name })
        assertTrue(f.viaVoice)
    }

    @Test fun `me in the title is only rewritten when the task goes to other people`() {
        assertEquals("Meet Priya Sharma (MD)", AssigneeMatcher.speakerToName("Meet me", "Priya Sharma", "MD"))
        assertEquals("Review Priya Sharma's draft", AssigneeMatcher.speakerToName("Review my draft", "Priya Sharma", null))
        assertEquals("Meet me", AssigneeMatcher.speakerToName("Meet me", null, null))
        val own = TaskVoiceLogic.build("Remind me to meet Karan", candidate(title = "Remind me to meet Karan"), staff, emptyList(), emptyList(), "boss", false, designations = posts, meName = "Priya Sharma", mePost = "Managing Director")
        assertEquals(setOf("oe1"), own.assigneeIds) // Karan is named; "me" is not an assignee here
    }

    @Test fun `all the POST should is taken off the front of the title`() {
        val m = matchPosts("All the Operations Executive people should submit the weekly report")
        assertEquals("Submit the weekly report", AssigneeMatcher.cleanTitle("All the Operations Executive people should submit the weekly report", m.spoken))
    }

    // ---- "from the Operations Executive team John and Andrew should ...": the post is only where the names come from

    private val hrExec = Designation("d-hr", name = "HR Executive")
    private val posts2 = posts + hrExec
    private val john = DirectoryEntry("john", "John Dsouza", designationId = "d-opse")
    private val andrew = DirectoryEntry("andrew", "Andrew Lee", designationId = "d-opse")
    private val johnHr = DirectoryEntry("johnhr", "John Mathew", designationId = "d-hr")
    private val squad = listOf(boss, oe1, oe2, john, andrew, johnHr, mgr)
    private fun matchScope(text: String) = AssigneeMatcher.match(text, squad, emptyList(), "boss", posts2)

    @Test fun `from the POST team NAMES gives the task only to the people named`() {
        val m = matchScope("from Operations Executive team john, andrew should meet me at 1:00 pm tomorrow")
        assertEquals(listOf("john", "andrew"), m.personIds)
        assertTrue(m.posts.isEmpty()); assertTrue(m.emptyPosts.isEmpty()); assertTrue(m.ambiguous.isEmpty())
    }

    @Test fun `a first name shared with someone outside the post means the one in the post`() {
        assertEquals(listOf("john"), matchScope("From the Operations Executive team John should meet me").personIds)
        assertEquals(listOf("johnhr"), matchScope("John from the HR Executive team should meet me").personIds)
        assertTrue(matchScope("John should meet me").personIds.isEmpty())
        assertEquals(listOf("John"), matchScope("John should meet me").ambiguous)
    }

    @Test fun `names before the post and among or of work the same`() {
        assertEquals(listOf("andrew", "john"), matchScope("Andrew and John of Operations Executive should meet me").personIds)
        assertEquals(listOf("john", "andrew"), matchScope("among the Operations Executives john and andrew should meet me").personIds)
    }

    @Test fun `everyone from POST and all of POST still mean the whole post`() {
        val all = listOf("oe1", "oe2", "john", "andrew")
        assertEquals(all, matchScope("everyone from Operations Executive should meet me").personIds)
        assertEquals(all, matchScope("all of the Operations Executive team should meet me").personIds)
    }

    @Test fun `from the POST team with nobody named is for the whole post`() {
        val m = matchScope("from the Operations Executive team please meet me")
        assertEquals(listOf("oe1", "oe2", "john", "andrew"), m.personIds)
        assertEquals(listOf(AssigneeMatcher.PostHit("d-opse", "Operations Executive", 4)), m.posts)
    }

    @Test fun `the scoped sentence becomes a clean title for exactly the two people`() {
        val said = "from Operations Executive team john, andrew should meet me at 1:00 pm tomorrow"
        for (ai in listOf(said, "From Operations Executive team john, andrew should meet me", "Meet me")) {
            val f = TaskVoiceLogic.build(said, candidate(title = ai, due = fri, priority = Priority.Medium, priorityConf = 0.0), squad, emptyList(), emptyList(), "boss", true, designations = posts2, meName = "Priya Sharma", mePost = "Managing Director")
            assertTrue("$ai -> ${f.title}", f.title!!.startsWith("Meet Priya Sharma (Managing Director)"))
            assertTrue(f.title!!, !Regex("john|andrew|operations", RegexOption.IGNORE_CASE).containsMatchIn(f.title!!))
            assertEquals(setOf("john", "andrew"), f.assigneeIds)
            assertTrue(f.posts.isEmpty())
        }
    }
}
