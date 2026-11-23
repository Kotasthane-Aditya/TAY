package co.tay.app.feature.staticpages

/**
 * Terms of Use and Privacy Policy text, ported verbatim from web `static/legal.tsx`. Inline markup (see [RichText]):
 * `**bold**`, `[[doc:privacy|label]]` (in-app link) and `[[mail:address]]`.
 */
sealed interface LegalBlock {
    data class Para(val text: String) : LegalBlock
    data class Bullets(val items: List<String>) : LegalBlock
}

data class LegalSection(val id: String, val title: String, val blocks: List<LegalBlock>)

data class LegalDocument(val kind: String, val intro: String, val sections: List<LegalSection>)

object LegalContent {
    const val LAST_UPDATED = "1 October 2026"

    /** Shown above both documents, exactly as on the web. */
    fun draftNotice(kind: String) =
        "**Template — pending legal review.** This ${kind.lowercase()} is a working draft provided for product development and is not yet legally binding. Final wording will be published after review by counsel."

    private fun p(text: String) = LegalBlock.Para(text)
    private fun ul(vararg items: String) = LegalBlock.Bullets(items.toList())

    val TERMS = LegalDocument(
        kind = "Terms of Use",
        intro = "These Terms of Use govern your access to and use of ${Company.PRODUCT}, including the web app, mobile apps and related services.",
        sections = listOf(
            LegalSection(
                "acceptance", "Acceptance of terms",
                listOf(
                    p(
                        "By creating an account or using ${Company.PRODUCT} (the “Service”), you agree to these Terms of Use and to our [[doc:privacy|Privacy Policy]]. If you use the Service on behalf of an organisation, you confirm you are authorised to accept these terms for it, and “you” includes that organisation.",
                    ),
                ),
            ),
            LegalSection(
                "service", "The Service",
                listOf(
                    p(
                        "The Service is provided by ${Company.NAME}, ${Company.CITY} (“Tablabs”, “we”, “us”). It lets you capture tasks by voice or form, uses artificial intelligence to suggest task details, and helps you and your team track, assign, follow up on and report on work.",
                    ),
                    p("We may add, change or remove features over time. Where a change materially reduces functionality you rely on, we will give reasonable notice."),
                ),
            ),
            LegalSection(
                "accounts", "Accounts and security",
                listOf(
                    ul(
                        "You must provide accurate registration details and verify your email or phone with a one-time code.",
                        "You are responsible for keeping your password confidential and for all activity under your account.",
                        "Tell us immediately at ${Company.SUPPORT_EMAIL} if you suspect unauthorised access.",
                        "You must be at least 18 years old, or the age of majority where you live, to create an account.",
                    ),
                ),
            ),
            LegalSection(
                "business", "Business accounts and roles",
                listOf(
                    p(
                        "The person who creates a business organisation becomes its first administrator. Administrators control who can join, which roles and permissions they hold, organisation branding, notification and escalation rules, and may deactivate employee accounts.",
                    ),
                    p("Task data created within an organisation belongs to that organisation. When an employee is deactivated, their organisation tasks remain available to the organisation’s administrators."),
                ),
            ),
            LegalSection(
                "voice-ai", "Voice capture and AI suggestions",
                listOf(
                    p(
                        "Voice recordings you make are converted to text and analysed to suggest an action item, deadline, category, priority and follow-up. **AI suggestions can be wrong.** You must review each suggestion before saving it; the Service requires explicit confirmation of ambiguous dates.",
                    ),
                    p("You are responsible for the tasks you save, including their deadlines and assignees. Do not rely on the Service as the sole record for safety-critical, legal or medical deadlines."),
                ),
            ),
            LegalSection(
                "acceptable-use", "Acceptable use",
                listOf(
                    p("You agree not to:"),
                    ul(
                        "record other people without any consent required by applicable law;",
                        "upload unlawful, infringing or malicious content, including malware in attachments;",
                        "attempt to access another user’s or organisation’s data, or probe, scan or disrupt the Service;",
                        "reverse-engineer the Service or use it to build a competing product;",
                        "use automated means to create accounts or send excessive requests.",
                    ),
                ),
            ),
            LegalSection(
                "content", "Your content",
                listOf(
                    p(
                        "You retain ownership of the tasks, recordings, transcripts and attachments you submit (“Your Content”). You grant us a limited licence to host, process and display Your Content only to operate, secure and improve the Service as described in the Privacy Policy. We do not sell Your Content.",
                    ),
                ),
            ),
            LegalSection(
                "integrations", "Third-party integrations",
                listOf(
                    p(
                        "If you connect Google Calendar, Microsoft Outlook or another service, your use of that service is governed by its own terms. You authorise us to exchange the data needed for the integration (such as task titles and deadlines) and can disconnect at any time from Settings.",
                    ),
                ),
            ),
            LegalSection(
                "availability", "Availability and offline use",
                listOf(
                    p(
                        "We aim for high availability but do not guarantee uninterrupted service. Tasks captured offline are stored on your device until they sync; data that never syncs (for example, if you clear your browser storage) cannot be recovered by us.",
                    ),
                ),
            ),
            LegalSection(
                "fees", "Plans and fees",
                listOf(p("Some features may require a paid plan. Prices, billing cycles and taxes (including GST) will be shown before you subscribe. Fees are non-refundable except where required by law or stated otherwise.")),
            ),
            LegalSection(
                "termination", "Suspension and termination",
                listOf(
                    p(
                        "You may stop using the Service and request deletion of your account at any time. We may suspend or terminate access for material breach of these terms, non-payment, or where required by law. On termination you may export your data for 30 days, after which it is deleted per our retention schedule.",
                    ),
                ),
            ),
            LegalSection(
                "liability", "Disclaimers and limitation of liability",
                listOf(
                    p(
                        "The Service is provided “as is”. To the maximum extent permitted by law, Tablabs is not liable for indirect or consequential losses, or for missed deadlines arising from inaccurate AI suggestions you confirmed. Our total liability for any claim is limited to the fees you paid in the 12 months before the claim.",
                    ),
                ),
            ),
            LegalSection(
                "law", "Governing law",
                listOf(p("These terms are governed by the laws of India. Courts at Ahmednagar, Maharashtra have exclusive jurisdiction, subject to any mandatory consumer protections where you live.")),
            ),
            LegalSection(
                "contact", "Changes and contact",
                listOf(
                    p(
                        "We will post updates here and change the “Last updated” date; material changes will be notified in-app or by email. Questions about these terms: [[mail:${Company.LEGAL_EMAIL}]], ${Company.NAME}, ${Company.CITY}.",
                    ),
                ),
            ),
        ),
    )

    val PRIVACY = LegalDocument(
        kind = "Privacy Policy",
        intro = "This Privacy Policy explains how ${Company.PRODUCT} collects, uses, protects and shares personal data, including voice recordings, and the choices you have.",
        sections = listOf(
            LegalSection(
                "scope", "Who we are and scope",
                listOf(
                    p(
                        "${Company.NAME} (“Tablabs”) operates ${Company.PRODUCT}. For individual accounts we are the data fiduciary / controller of your personal data. For business accounts the organisation is the controller of its workspace data and we process it on the organisation’s instructions. This policy is intended to align with India’s Digital Personal Data Protection Act, 2023 and, where applicable, the GDPR.",
                    ),
                ),
            ),
            LegalSection(
                "collect", "Information we collect",
                listOf(
                    ul(
                        "**Account data:** name, email, optional phone number, password (stored only as a salted hash), language and time-zone preferences.",
                        "**Task data:** titles, descriptions, deadlines, categories, tags, follow-ups, comments, attachments and completion proofs.",
                        "**Voice data:** audio you record for task capture and the resulting transcripts.",
                        "**Organisation data:** organisation name, industry, size, branding, roles, teams and notification rules.",
                        "**Usage & device data:** log events, approximate location derived from IP, browser and device type, crash reports.",
                    ),
                ),
            ),
            LegalSection(
                "voice", "Voice data handling",
                listOf(
                    ul(
                        "Recording only starts when you press the microphone button and stops when you press stop; we never listen in the background.",
                        "Audio is sent over an encrypted connection for speech-to-text. By default the raw audio is deleted within 24 hours of a successful transcription; the transcript is kept with the task.",
                        "If you choose to attach a voice note to a task, that recording is stored as an attachment until you or your organisation delete it.",
                        "Voice recordings are not used to identify you biometrically.",
                    ),
                    p("Recordings made while offline stay on your device until they are uploaded, and are removed from the device after successful sync."),
                    p("When you allow voice transcription, your recordings are sent to Google's Gemini service to be transcribed; the app does not store them, and you can withdraw your consent at any time in Settings."),
                ),
            ),
            LegalSection(
                "ai", "AI processing",
                listOf(
                    p(
                        "Transcripts and typed text are analysed by language models to suggest action items, deadlines, categories, priorities and follow-ups. Suggestions are never saved without your confirmation. We record which suggested fields you corrected so we can measure and improve accuracy.",
                    ),
                    p(
                        "We may use trusted AI sub-processors under contracts that prohibit them from using your content to train their general models. We do not use your content to train models made available to other customers without your explicit opt-in.",
                    ),
                ),
            ),
            LegalSection(
                "use", "How we use information",
                listOf(
                    ul(
                        "to provide the Service: storing tasks, sending reminders and notifications, syncing calendars and generating reports;",
                        "to secure accounts: one-time codes, fraud and abuse detection, audit logs;",
                        "to support you when you contact us;",
                        "to improve the Service using aggregated and de-identified analytics;",
                        "to comply with legal obligations.",
                    ),
                ),
            ),
            LegalSection(
                "sharing", "Sharing",
                listOf(
                    p(
                        "We do not sell personal data. We share it only with your organisation (for business accounts), with sub-processors that host, transcribe, send email/SMS or provide support tooling for us, with integrations you connect, or when required by law. A current list of sub-processors is available on request.",
                    ),
                ),
            ),
            LegalSection(
                "retention", "Data retention",
                listOf(
                    ul(
                        "Raw voice audio: up to 24 hours after transcription, unless saved as an attachment.",
                        "Tasks, transcripts and attachments: for the life of your account or as configured by your organisation.",
                        "Deleted tasks: purged from backups within 35 days.",
                        "Closed accounts: data deleted within 30 days after the export window, except records we must keep by law (e.g. invoices for 8 years).",
                        "Security logs: 12 months.",
                    ),
                ),
            ),
            LegalSection(
                "security", "Encryption and security",
                listOf(
                    p(
                        "Data is encrypted in transit with TLS 1.2+ and at rest with AES-256. Access to production systems is restricted, logged and protected with multi-factor authentication. Offline data on your device is stored in your browser’s storage; protect your device with a screen lock. No system is perfectly secure — if we become aware of a breach affecting you, we will notify you and the relevant authority as required by law.",
                    ),
                ),
            ),
            LegalSection(
                "rights", "Your rights",
                listOf(
                    p("Depending on where you live, you may have the right to:"),
                    ul(
                        "access a copy of your personal data and export your tasks;",
                        "correct inaccurate data (most fields are editable in Settings);",
                        "erase your data or close your account;",
                        "withdraw consent, for example disconnecting integrations or disabling SMS and email notifications;",
                        "nominate another person to exercise your rights in case of death or incapacity (DPDP Act);",
                        "lodge a complaint with the Data Protection Board of India or your local authority.",
                    ),
                    p("Employees of a business organisation should first contact their administrator, who controls workspace data."),
                ),
            ),
            LegalSection(
                "children", "Children",
                listOf(p("The Service is not intended for anyone under 18, and we do not knowingly collect their personal data.")),
            ),
            LegalSection(
                "contact", "Grievance officer and contact",
                listOf(
                    p(
                        "Questions, requests or complaints: [[mail:${Company.PRIVACY_EMAIL}]] — Grievance Officer, ${Company.NAME}, ${Company.CITY}. We respond within 30 days. You can also use our [[doc:contact|contact form]] and choose “Privacy or data request”.",
                    ),
                ),
            ),
        ),
    )
}

/** One piece of an inline-marked-up string. */
sealed interface RichSegment {
    data class Plain(val text: String) : RichSegment
    data class Bold(val text: String) : RichSegment
    data class DocLink(val doc: DocKey, val label: String) : RichSegment
    data class MailLink(val address: String) : RichSegment
}

object RichText {
    private val TOKEN = Regex("""\*\*(.+?)\*\*|\[\[doc:([a-z]+)\|(.+?)]]|\[\[mail:([^\]]+)]]""")

    fun parse(text: String): List<RichSegment> {
        val out = mutableListOf<RichSegment>()
        var last = 0
        for (m in TOKEN.findAll(text)) {
            if (m.range.first > last) out += RichSegment.Plain(text.substring(last, m.range.first))
            val (bold, docKey, docLabel, mail) = m.destructured
            out += when {
                bold.isNotEmpty() -> RichSegment.Bold(bold)
                docKey.isNotEmpty() -> DocKey.fromKey(docKey)?.let { RichSegment.DocLink(it, docLabel) } ?: RichSegment.Plain(docLabel)
                else -> RichSegment.MailLink(mail)
            }
            last = m.range.last + 1
        }
        if (last < text.length) out += RichSegment.Plain(text.substring(last))
        return out
    }

    /** Plain-text rendering (markup removed), e.g. for tests and accessibility labels. */
    fun plain(text: String): String = parse(text).joinToString("") {
        when (it) {
            is RichSegment.Plain -> it.text
            is RichSegment.Bold -> it.text
            is RichSegment.DocLink -> it.label
            is RichSegment.MailLink -> it.address
        }
    }
}
