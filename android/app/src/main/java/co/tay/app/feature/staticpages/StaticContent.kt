package co.tay.app.feature.staticpages

/** Company facts used across the static pages (web `static/common.tsx`). */
object Company {
    const val NAME = "Tablabs Technology Pvt. Ltd."
    const val PRODUCT = "tay.co.in"
    const val CITY = "Ahmednagar, Maharashtra, India"
    const val WEBSITE = "tay.co.in"
    const val WEBSITE_URL = "https://tay.co.in"
    const val SUPPORT_EMAIL = "support@tay.co.in"
    const val PRIVACY_EMAIL = "privacy@tay.co.in"
    const val LEGAL_EMAIL = "legal@tay.co.in"
    const val PHONE = "+91 241 000 0000"
    const val HOURS = "Monday – Saturday, 10:00 AM – 7:00 PM IST"
    val PHONE_URI get() = "tel:" + PHONE.replace(" ", "")
}

enum class DocKey(val key: String, val title: String, val subtitle: String, val tabLabel: String) {
    About("about", "About tay.co.in", "An AI task manager that turns what you say into tracked, followed-up work.", "About"),
    Support("support", "Support center", "Answers to common questions and ways to reach us.", "Support center"),
    Contact("contact", "Contact us", "Questions, feedback or a problem? We usually reply within one business day.", "Contact us"),
    Terms("terms", "Terms of Use", "The rules for using tay.co.in.", "Terms of Use"),
    Privacy("privacy", "Privacy Policy", "What we collect, why, and the choices you have.", "Privacy Policy");

    companion object {
        /** Tab order of the in-app Help & legal pages. */
        val ORDER = listOf(About, Support, Contact, Terms, Privacy)
        fun fromKey(key: String?): DocKey? = entries.firstOrNull { it.key == key }
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// About
// ---------------------------------------------------------------------------------------------------------------------

object AboutContent {
    const val MISSION_EYEBROW = "Our mission"
    const val MISSION =
        "Turn the things people say — in meetings, on calls, on the move — into clear, tracked work, so commitments are kept without the overhead of manual task entry."

    class Capability(val title: String, val body: String)

    val CAPABILITIES = listOf(
        Capability("Voice & form intake", "Speak naturally or type into a structured form. Continuous dictation can capture several tasks in one go."),
        Capability("AI extraction", "The assistant identifies the action item, deadline, category, priority and any follow-up — and shows its confidence for each."),
        Capability("Follow-ups & carry-forward", "Follow-ups are scheduled automatically, and unfinished work carries forward so nothing silently drops off."),
        Capability("Team assignment & numbering", "Assign to people or teams, with category-based numbers such as HR-0042 for easy reference."),
        Capability("Reports & insights", "Completion rates, turnaround times, overdue trends and workload by employee or category, exportable."),
        Capability("Works offline", "Capture and update tasks without a connection. Changes sync automatically and conflicts are surfaced for review."),
        Capability("Multilingual", "Dictate in English, Hindi, Marathi, Gujarati, Tamil, Telugu, Bengali and more."),
        Capability("You stay in control", "Nothing the AI suggests is saved until you confirm it. Ambiguous dates always ask before saving."),
    )

    class Audience(val title: String, val body: String, val points: List<String>)

    val AUDIENCES = listOf(
        Audience(
            "Individuals",
            "Professionals, freelancers and anyone juggling commitments. Capture tasks by voice, get reminders, snooze sensibly and see your own productivity trends.",
            listOf("Personal categories & numbering", "Reminders, snooze and follow-ups", "Calendar sync (Google, Outlook)"),
        ),
        Audience(
            "Businesses",
            "Teams that need accountability. Administrators assign and track work, approve deadline extensions, configure escalation rules and report on performance.",
            listOf("Roles & permissions", "Bulk upload and exports", "Organisation branding and notification rules"),
        ),
    )

    const val COMPANY_BODY =
        "${Company.PRODUCT} is built by ${Company.NAME}, a software company based in ${Company.CITY}. We build practical AI products for small and growing businesses, with a focus on Indian languages, low-connectivity environments and privacy by design."
}

// ---------------------------------------------------------------------------------------------------------------------
// Contact
// ---------------------------------------------------------------------------------------------------------------------

object ContactContent {
    val SUBJECTS = listOf(
        "General question", "Technical support", "Billing & plans", "Voice / AI accuracy", "Business account & onboarding",
        "Privacy or data request", "Feedback or feature request", "Partnership",
    )
}

// ---------------------------------------------------------------------------------------------------------------------
// Support FAQ
// ---------------------------------------------------------------------------------------------------------------------

data class Faq(val topic: String, val q: String, val a: String)

object SupportContent {
    val FAQS = listOf(
        Faq(
            "Voice capture", "How do I add a task by voice?",
            "Open the Voice assistant, tap the microphone and speak naturally — for example “Remind me to send the GST invoice to Mehta Traders by Friday 5pm and follow up on Monday”. Tap stop when you’re done. The assistant transcribes your speech and suggests one or more tasks for you to review. Continuous mode lets you dictate several tasks in one recording.",
        ),
        Faq(
            "Voice capture", "Which languages can I speak in?",
            "English (India and US), Hindi, Marathi, Gujarati, Tamil, Telugu, Bengali, Spanish and French. Set your default in Settings → Preferences; you can switch language for a single recording on the capture screen.",
        ),
        Faq(
            "AI", "How accurate is the AI, and can it save something wrong?",
            "Each extracted field — action, deadline, category, priority, follow-up — shows a confidence score. Nothing is saved until you confirm it on the review screen, and ambiguous dates such as “next Friday” always ask you to pick the intended date. Your corrections are recorded (anonymously) to improve accuracy.",
        ),
        Faq(
            "Offline", "Does the app work offline?",
            "Yes. You can capture voice notes, create and update tasks without a connection. They’re queued on your device and sync automatically when you’re back online. If the same task was changed elsewhere in the meantime, it appears in Offline & sync as a conflict so you can choose which version to keep.",
        ),
        Faq(
            "Deadlines", "How do deadline extensions work?",
            "On a business account, if a task assigned to you can’t be finished in time, open it and choose “Request extension” with a new date and reason. Your manager or an approver can accept, reject or grant a different date. Individual users can simply edit their own deadlines.",
        ),
        Faq(
            "Deadlines", "What is snooze?",
            "Snooze pushes a reminder (or, for your own tasks, the deadline) to a later time — later today, tomorrow morning, next week or a custom time. Snoozes are logged in the task’s activity so managers can see history on assigned work.",
        ),
        Faq(
            "Follow-ups", "What is carry-forward?",
            "Unfinished tasks automatically roll over to the next day (or week, if your organisation prefers) instead of disappearing from view. Each task shows how many times it has been carried forward, and tasks that age past your organisation’s threshold are flagged on the admin dashboard.",
        ),
        Faq(
            "Follow-ups", "How are follow-ups created?",
            "If you say something like “and check back with them on Monday”, the AI suggests a follow-up with a date and urgency. You can also add one manually on any task. Due follow-ups appear on your dashboard and in Follow-ups, where you can mark them done or reschedule.",
        ),
        Faq(
            "Teams", "What can admins, managers and employees do?",
            "Administrators manage the organisation, employees, roles, categories, branding and notification rules. Managers typically assign tasks, approve extensions and view reports. Employees work on tasks assigned to them and their own tasks. Admins can create custom roles with exactly the permissions they need.",
        ),
        Faq(
            "Teams", "Can I upload many tasks at once?",
            "Yes. In the admin portal go to Tasks → Bulk upload and use the CSV/Excel template (title, description, category, priority, due date, assignee emails, tags). You’ll see a validation preview with row-level errors before anything is created.",
        ),
        Faq(
            "Reports", "How do I export reports?",
            "Open Reports in the admin portal, choose a date range and filters, then export to CSV or Excel. Exports include task numbers, assignees, status, due and completion dates. You need the “Export reports” permission.",
        ),
        Faq(
            "Integrations", "Can I sync with Google Calendar or Outlook?",
            "Calendar sync is configured in Settings → Integrations. Once connected, tasks with deadlines appear as calendar events and changes to the deadline update the event. You can disconnect at any time; existing events are removed.",
        ),
        Faq(
            "Account", "How are task numbers like HR-0042 generated?",
            "Each category has a 2–5 letter prefix and its own sequence. When you save a task in that category it gets the next number. Administrators can manage prefixes and, if needed, override a number on a task.",
        ),
        Faq(
            "Account", "I forgot my password. What now?",
            "On the sign-in page choose “Forgot password?”, enter your email and we’ll send a 6-digit code. Enter the code, then choose a new password. Codes expire after 10 minutes; you can request a new one after 30 seconds.",
        ),
    )

    const val ALL_TOPICS = "All"
    val TOPICS: List<String> = listOf(ALL_TOPICS) + FAQS.map { it.topic }.distinct()

    /** Every search term must appear in the question, answer or topic (web `SupportContent`). */
    fun filter(query: String, topic: String, faqs: List<Faq> = FAQS): List<Faq> {
        val terms = query.lowercase().split(Regex("\\s+")).filter { it.isNotEmpty() }
        return faqs.filter { f ->
            (topic == ALL_TOPICS || f.topic == topic) && terms.all { t -> "${f.q} ${f.a} ${f.topic}".lowercase().contains(t) }
        }
    }
}
