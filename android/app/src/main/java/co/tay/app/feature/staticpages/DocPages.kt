package co.tay.app.feature.staticpages

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.CardHeader
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.SearchField
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayDropdown
import co.tay.app.core.designsystem.components.TayDivider
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.navigation.LocalCurrentUser
import co.tay.app.feature.auth.components.FormAlert
import com.composables.icons.lucide.Bot
import com.composables.icons.lucide.Building2
import com.composables.icons.lucide.CalendarClock
import com.composables.icons.lucide.CalendarDays
import com.composables.icons.lucide.ChartColumn
import com.composables.icons.lucide.ChevronDown
import com.composables.icons.lucide.CircleCheck
import com.composables.icons.lucide.Clock
import com.composables.icons.lucide.Compass
import com.composables.icons.lucide.Globe
import com.composables.icons.lucide.Hash
import com.composables.icons.lucide.Languages
import com.composables.icons.lucide.LifeBuoy
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Mail
import com.composables.icons.lucide.MapPin
import com.composables.icons.lucide.MessageSquare
import com.composables.icons.lucide.Mic
import com.composables.icons.lucide.Phone
import com.composables.icons.lucide.Search
import com.composables.icons.lucide.Send
import com.composables.icons.lucide.ShieldCheck
import com.composables.icons.lucide.TriangleAlert
import com.composables.icons.lucide.User
import com.composables.icons.lucide.WifiOff
import kotlinx.coroutines.launch
import co.tay.app.core.i18n.tr

private val CAPABILITY_ICONS: List<ImageVector>
    get() = listOf(Lucide.Mic, Lucide.Bot, Lucide.CalendarClock, Lucide.Hash, Lucide.ChartColumn, Lucide.WifiOff, Lucide.Languages, Lucide.ShieldCheck)

// ---------------------------------------------------------------------------------------------------------------------
// About
// ---------------------------------------------------------------------------------------------------------------------

fun aboutItems(scope: LazyListScope, columns: Int, onOpenDoc: (DocKey) -> Unit, onUri: (String) -> Unit) = with(scope) {
    item("mission") {
        TayCard(contentPadding = 20.dp) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(AboutContent.MISSION_EYEBROW.uppercase(), style = MaterialTheme.typography.labelSmall, color = TayTheme.colors.brandStrong)
                    Text(AboutContent.MISSION, style = MaterialTheme.typography.titleMedium, color = TayTheme.colors.fg)
                }
                Box(Modifier.size(56.dp).clip(RoundedCornerShape(16.dp)).background(TayTheme.colors.brandSoftOpaque), contentAlignment = Alignment.Center) {
                    Icon(Lucide.Compass, null, Modifier.size(28.dp), tint = TayTheme.colors.brandStrong)
                }
            }
        }
    }
    item("what-h") { SectionHeading(tr("What it does")) }
    gridRows(AboutContent.CAPABILITIES.withIndex().toList(), columns, "cap") { (i, cap) ->
        TayCard(Modifier.fillMaxWidth()) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Box(Modifier.clip(AppShapes.control).background(TayTheme.colors.brandSoftOpaque).padding(8.dp)) {
                    Icon(CAPABILITY_ICONS[i], null, Modifier.size(20.dp), tint = TayTheme.colors.brandStrong)
                }
                Text(cap.title, style = MaterialTheme.typography.titleSmall, color = TayTheme.colors.fg)
                Text(cap.body, style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.muted)
            }
        }
    }
    item("who-h") { SectionHeading(tr("Who it’s for")) }
    gridRows(AboutContent.AUDIENCES.withIndex().toList(), columns, "aud") { (i, a) ->
        TayCard(Modifier.fillMaxWidth(), contentPadding = 20.dp) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Box(Modifier.clip(AppShapes.control).background(TayTheme.colors.surface2).padding(8.dp)) {
                        Icon(if (i == 0) Lucide.User else Lucide.Building2, null, Modifier.size(20.dp), tint = TayTheme.colors.brandStrong)
                    }
                    Text(a.title, style = MaterialTheme.typography.titleSmall, color = TayTheme.colors.fg)
                }
                Text(a.body, style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.muted)
                BulletList(a.points, onOpenDoc, onUri)
            }
        }
    }
    item("company-h") { SectionHeading(tr("The company")) }
    item("company") {
        TayCard(contentPadding = 20.dp) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(Company.NAME, style = MaterialTheme.typography.titleSmall, color = TayTheme.colors.fg)
                Text(AboutContent.COMPANY_BODY, style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.muted)
                DetailRow(Lucide.MapPin, tr("Location"), Company.CITY)
                DetailRow(Lucide.Globe, tr("Website"), Company.WEBSITE) { onUri(Company.WEBSITE_URL) }
                DetailRow(Lucide.Mail, tr("Email"), Company.SUPPORT_EMAIL) { onUri("mailto:${Company.SUPPORT_EMAIL}") }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    TayButton(tr("Contact us"), { onOpenDoc(DocKey.Contact) }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, leadingIcon = Lucide.Mail)
                    TayButton(tr("Support center"), { onOpenDoc(DocKey.Support) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.LifeBuoy)
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// Contact
// ---------------------------------------------------------------------------------------------------------------------

fun contactItems(scope: LazyListScope, onOpenDoc: (DocKey) -> Unit, onUri: (String) -> Unit) = with(scope) {
    item("form") { ContactForm() }
    item("details") {
        TayCard(contentPadding = 0.dp) {
            Column {
                CardHeader(tr("Get in touch"), Modifier.padding(16.dp), subtitle = tr("We usually reply within one business day."))
                Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 8.dp)) {
                    DetailRow(Lucide.Mail, tr("Email"), Company.SUPPORT_EMAIL) { onUri("mailto:${Company.SUPPORT_EMAIL}") }
                    DetailRow(Lucide.Phone, tr("Phone"), Company.PHONE) { onUri(Company.PHONE_URI) }
                    DetailRow(Lucide.Clock, tr("Hours"), Company.HOURS)
                    DetailRow(Lucide.MapPin, tr("Office"), "${Company.NAME}\n${Company.CITY}")
                    DetailRow(Lucide.Globe, tr("Website"), Company.WEBSITE) { onUri(Company.WEBSITE_URL) }
                }
                TextButton(onClick = { onOpenDoc(DocKey.Support) }, Modifier.padding(horizontal = 8.dp, vertical = 4.dp)) {
                    Icon(Lucide.LifeBuoy, null, Modifier.size(16.dp), tint = TayTheme.colors.brandStrong)
                    Text(tr("Browse the support FAQ first"), Modifier.padding(start = 6.dp), style = MaterialTheme.typography.labelLarge, color = TayTheme.colors.brandStrong)
                }
            }
        }
    }
}

@Composable
private fun ContactForm(vm: ContactViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val user = LocalCurrentUser.current
    androidx.compose.runtime.LaunchedEffect(user?.id) { vm.prefill(user?.name, user?.email) }
    val c = TayTheme.colors
    val next = co.tay.app.feature.auth.components.rememberMoveFocusDown()
    val reference = state.reference
    if (reference != null) {
        TayCard(contentPadding = 24.dp) {
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(Modifier.clip(RoundedCornerShape(50)).background(c.successSoft).padding(12.dp)) { Icon(Lucide.CircleCheck, null, Modifier.size(28.dp), tint = c.success) }
                Text(tr("Thanks — we’ve got your message"), style = MaterialTheme.typography.titleMedium, color = c.fg)
                Text(
                    tr("A confirmation has been sent to {sentTo}. Quote this reference if you follow up:", "sentTo" to state.sentTo), style = MaterialTheme.typography.bodyMedium, color = c.muted,
                    textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                )
                Text(
                    reference, style = MaterialTheme.typography.titleMedium, color = c.fg,
                    modifier = Modifier.clip(AppShapes.control).background(c.surface2).border(BorderStroke(1.dp, c.borderStrong), AppShapes.control).padding(horizontal = 16.dp, vertical = 8.dp),
                )
                TayButton(tr("Send another message"), vm::sendAnother, variant = ButtonVariant.Secondary)
            }
        }
        return
    }
    TayCard(contentPadding = 0.dp) {
        Column {
            CardHeader(tr("Send us a message"), Modifier.padding(16.dp), subtitle = tr("All fields are required."))
            Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                state.error?.let { FormAlert(it) }
                TayTextField(state.name, vm::onName, label = tr("Name"), required = true, error = state.fields["name"], onImeAction = next, enabled = !state.busy)
                TayTextField(state.email, vm::onEmail, label = tr("Email"), required = true, error = state.fields["email"], keyboardType = KeyboardType.Email, onImeAction = next, enabled = !state.busy)
                TayDropdown(
                    ContactContent.SUBJECTS.map { Option(it, it) }, state.subject.ifEmpty { null }, vm::onSubject, label = tr("Subject"), required = true,
                    placeholder = tr("Choose a topic"), error = state.fields["subject"],
                )
                TayTextField(
                    state.message, vm::onMessage, label = tr("Message"), required = true, singleLine = false, minLines = 5, maxLines = 12, error = state.fields["message"],
                    hint = tr("Include steps to reproduce, task numbers or screenshot links if relevant."), imeAction = androidx.compose.ui.text.input.ImeAction.Default, enabled = !state.busy,
                )
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TayButton(tr("Send message"), vm::submit, loading = state.busy, leadingIcon = Lucide.Send)
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// Support
// ---------------------------------------------------------------------------------------------------------------------

fun supportItems(scope: LazyListScope, query: String, onQuery: (String) -> Unit, topic: String, onTopic: (String) -> Unit, onOpenDoc: (DocKey) -> Unit, onUri: (String) -> Unit) = with(scope) {
    item("faq-controls") {
        val count = SupportContent.filter(query, topic).size
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            SearchField(query, onQuery, placeholder = tr("Search questions — e.g. offline, snooze, export"))
            ChoiceChips(options = SupportContent.TOPICS.map { Option(it, it) }, selected = setOf(topic), onToggle = onTopic)
            Text(
                "$count ${if (count == 1) "question" else "questions"}", style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.subtle,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            )
        }
    }
    item("faq-list") { FaqResults(SupportContent.filter(query, topic), onOpenDoc) }
    item("channels") {
        TayCard(contentPadding = 20.dp) {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(tr("Support channels"), style = MaterialTheme.typography.titleSmall, color = TayTheme.colors.fg)
                DetailRow(Lucide.Mail, tr("Email"), Company.SUPPORT_EMAIL) { onUri("mailto:${Company.SUPPORT_EMAIL}") }
                DetailRow(Lucide.Phone, tr("Phone"), Company.PHONE) { onUri(Company.PHONE_URI) }
                DetailRow(Lucide.Clock, tr("Hours"), Company.HOURS)
            }
        }
    }
    item("help") {
        TayCard(contentPadding = 20.dp) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(Modifier.size(40.dp).clip(AppShapes.control).background(TayTheme.colors.brandSoftOpaque), contentAlignment = Alignment.Center) {
                    Icon(Lucide.MessageSquare, null, Modifier.size(22.dp), tint = TayTheme.colors.brandStrong)
                }
                Text(tr("Still need help?"), style = MaterialTheme.typography.titleSmall, color = TayTheme.colors.fg)
                Text(tr("Send a message and we’ll get back within one business day with a ticket reference."), style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.muted)
                TayButton(tr("Contact us"), { onOpenDoc(DocKey.Contact) }, Modifier.fillMaxWidth())
            }
        }
    }
}

@Composable
private fun FaqResults(results: List<Faq>, onOpenDoc: (DocKey) -> Unit) {
    var open by rememberSaveable { mutableStateOf<String?>(null) }
    val c = TayTheme.colors
    if (results.isEmpty()) {
        TayCard {
            EmptyState(
                tr("No matching questions"), body = tr("Try different words, or send us a message and we’ll help."), icon = Lucide.Search,
                action = { TayButton(tr("Contact support"), { onOpenDoc(DocKey.Contact) }, variant = ButtonVariant.Secondary) },
            )
        }
        return
    }
    TayCard(contentPadding = 0.dp) {
        Column {
            results.forEachIndexed { i, faq ->
                val isOpen = open == faq.q
                if (i > 0) TayDivider()
                Column(Modifier.fillMaxWidth().animateContentSize()) {
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 56.dp)
                            .clickable(role = Role.Button) { open = if (isOpen) null else faq.q }
                            .semantics { stateDescription = if (isOpen) tr("Expanded") else tr("Collapsed") }
                            .padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Text(faq.q, Modifier.weight(1f), style = MaterialTheme.typography.titleSmall, color = c.fg)
                        Icon(Lucide.ChevronDown, null, Modifier.size(18.dp).rotate(if (isOpen) 180f else 0f), tint = c.subtle)
                    }
                    if (isOpen) {
                        Column(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            TayBadge(faq.topic)
                            Text(faq.a, style = MaterialTheme.typography.bodyMedium, color = c.muted)
                        }
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// Terms / Privacy
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Header, collapsible table of contents and the numbered sections. [baseIndex] is the index of the first item this adds to
 * the list, so the contents entries can scroll to their section.
 */
fun legalItems(scope: LazyListScope, doc: LegalDocument, listState: LazyListState, baseIndex: Int, onOpenDoc: (DocKey) -> Unit, onUri: (String) -> Unit) = with(scope) {
    item("legal-head") {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Icon(Lucide.CalendarDays, null, Modifier.size(14.dp), tint = TayTheme.colors.subtle)
                Text(tr("Last updated: {lAST_UPDATED}", "lAST_UPDATED" to LegalContent.LAST_UPDATED), style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.subtle)
            }
            InfoBanner(RichText.plain(LegalContent.draftNotice(doc.kind)), tone = Tone.Warning, icon = Lucide.TriangleAlert)
            RichParagraph(doc.intro, onOpenDoc, onUri)
        }
    }
    item("legal-toc") { LegalToc(doc, listState, baseIndex + 2) }
    doc.sections.forEachIndexed { i, s ->
        item("legal-${s.id}") {
            Column(Modifier.fillMaxWidth().padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                TayDivider()
                Text("${i + 1}. ${s.title}", Modifier.padding(top = 8.dp), style = MaterialTheme.typography.titleSmall, color = TayTheme.colors.fg)
                s.blocks.forEach { b ->
                    when (b) {
                        is LegalBlock.Para -> RichParagraph(b.text, onOpenDoc, onUri)
                        is LegalBlock.Bullets -> BulletList(b.items, onOpenDoc, onUri)
                    }
                }
            }
        }
    }
}

@Composable
private fun LegalToc(doc: LegalDocument, listState: LazyListState, firstSectionIndex: Int) {
    var open by rememberSaveable { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val c = TayTheme.colors
    TayCard(contentPadding = 0.dp) {
        Column(Modifier.animateContentSize()) {
            Row(
                Modifier.fillMaxWidth().heightIn(min = 52.dp).clickable(role = Role.Button) { open = !open }
                    .semantics { stateDescription = if (open) tr("Expanded") else tr("Collapsed") }.padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(tr("On this page"), Modifier.weight(1f), style = MaterialTheme.typography.titleSmall, color = c.fg)
                Icon(Lucide.ChevronDown, null, Modifier.size(18.dp).rotate(if (open) 180f else 0f), tint = c.subtle)
            }
            if (open) {
                doc.sections.forEachIndexed { i, s ->
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(role = Role.Button) {
                            open = false
                            scope.launch { listState.animateScrollToItem(firstSectionIndex + i) }
                        }.padding(horizontal = 16.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text("${i + 1}.", style = MaterialTheme.typography.bodyMedium, color = c.subtle)
                        Text(s.title, style = MaterialTheme.typography.bodyMedium, color = c.muted)
                    }
                }
            }
        }
    }
}
