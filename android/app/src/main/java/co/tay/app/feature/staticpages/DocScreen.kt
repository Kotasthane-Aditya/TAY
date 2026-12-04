package co.tay.app.feature.staticpages

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.adaptiveColumns
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.navigation.LocalCurrentUser
import com.composables.icons.lucide.CircleAlert
import com.composables.icons.lucide.Lucide
import java.time.LocalDate
import co.tay.app.core.i18n.tr

/**
 * One of About / Support / Contact / Terms / Privacy. [inApp] = the signed-in "Help & legal" version (document tabs, no
 * sign-in button); otherwise the public version that also works signed out.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun DocScreen(
    doc: DocKey,
    inApp: Boolean,
    onBack: () -> Unit,
    onOpenDoc: (DocKey) -> Unit,
    onSignIn: () -> Unit,
    onOpenApp: () -> Unit,
) {
    val c = TayTheme.colors
    val user = LocalCurrentUser.current
    val openUri = rememberUriOpener()
    val listState = rememberLazyListState()
    val columns = adaptiveColumns(compact = 1, medium = 2, expanded = 2)
    var query by rememberSaveable { mutableStateOf("") }
    var topic by rememberSaveable { mutableStateOf(SupportContent.ALL_TOPICS) }

    ScreenScaffold(
        title = doc.title, onBack = onBack,
        actions = {
            if (!inApp) {
                if (user == null) TextButton(onClick = onSignIn) { Text(tr("Sign in"), style = MaterialTheme.typography.labelLarge, color = c.brandStrong) }
                else TextButton(onClick = onOpenApp) { Text(tr("Open app"), style = MaterialTheme.typography.labelLarge, color = c.brandStrong) }
            }
        },
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.TopCenter) {
            LazyColumn(
                Modifier.widthIn(max = AppDimensions.ContentMaxWidth).fillMaxSize().imePadding(), state = listState,
                contentPadding = PaddingValues(horizontal = AppDimensions.gutter, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                item("subtitle") { Text(doc.subtitle, style = MaterialTheme.typography.bodyLarge, color = c.muted) }
                if (inApp) {
                    item("tabs") {
                        ChoiceChips(
                            options = DocKey.ORDER.map { Option(it, it.tabLabel) }, selected = setOf(doc), onToggle = { if (it != doc) onOpenDoc(it) }, scrollable = true,
                        )
                    }
                }
                val base = 1 + if (inApp) 1 else 0
                when (doc) {
                    DocKey.About -> aboutItems(this, columns, onOpenDoc, openUri)
                    DocKey.Contact -> contactItems(this, onOpenDoc, openUri)
                    DocKey.Support -> supportItems(this, query, { query = it }, topic, { topic = it }, onOpenDoc, openUri)
                    DocKey.Terms -> legalItems(this, LegalContent.TERMS, listState, base, onOpenDoc, openUri)
                    DocKey.Privacy -> legalItems(this, LegalContent.PRIVACY, listState, base, onOpenDoc, openUri)
                }
                if (!inApp) item("footer") { PublicFooter(doc, onOpenDoc) }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PublicFooter(current: DocKey, onOpenDoc: (DocKey) -> Unit) {
    val c = TayTheme.colors
    Column(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        FlowRow(horizontalArrangement = Arrangement.Center) {
            listOf(DocKey.About, DocKey.Contact, DocKey.Support, DocKey.Terms, DocKey.Privacy).filter { it != current }.forEach { d ->
                TextButton(onClick = { onOpenDoc(d) }) { Text(d.tabLabel.replace(" us", ""), style = MaterialTheme.typography.labelMedium, color = c.subtle) }
            }
        }
        Text(
            "© ${LocalDate.now().year} ${Company.NAME} · ${Company.PRODUCT}", style = MaterialTheme.typography.bodySmall, color = c.subtle, textAlign = TextAlign.Center,
            modifier = Modifier.padding(vertical = 8.dp),
        )
    }
}

/** Shown for a `HelpDoc` route with an unknown document name (web `NotFoundContent`). */
@Composable
fun DocNotFoundScreen(onBack: () -> Unit, onGetHelp: () -> Unit) {
    ScreenScaffold(title = tr("Not found"), onBack = onBack) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            EmptyState(
                title = tr("We couldn’t find that page"),
                body = tr("The link may be broken, or the page may have moved. Check the address, or head back to somewhere familiar."),
                icon = Lucide.CircleAlert,
                action = {
                    androidx.compose.foundation.layout.Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TayButton(tr("Go back"), onBack)
                        TayButton(tr("Get help"), onGetHelp, variant = co.tay.app.core.designsystem.components.ButtonVariant.Ghost)
                    }
                },
            )
        }
    }
}
