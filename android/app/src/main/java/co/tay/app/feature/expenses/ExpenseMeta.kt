package co.tay.app.feature.expenses

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.domain.model.ExpenseCategory
import co.tay.app.domain.model.ExpenseSource
import co.tay.app.domain.model.Ownership
import com.composables.icons.lucide.Banknote
import com.composables.icons.lucide.Briefcase
import com.composables.icons.lucide.Coins
import com.composables.icons.lucide.Gift
import com.composables.icons.lucide.Landmark
import com.composables.icons.lucide.Laptop
import com.composables.icons.lucide.Undo
import com.composables.icons.lucide.Car
import com.composables.icons.lucide.Fuel
import com.composables.icons.lucide.HeartPulse
import com.composables.icons.lucide.Lightbulb
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Paperclip
import com.composables.icons.lucide.Receipt
import com.composables.icons.lucide.ShoppingBag
import com.composables.icons.lucide.UtensilsCrossed
import co.tay.app.core.i18n.tr
import co.tay.app.core.i18n.trk

/** Category labels and icons from web `expenseMeta.tsx`. */
fun ExpenseCategory.fullLabel(): String = when (this) {
    ExpenseCategory.Travel -> tr("Travel")
    ExpenseCategory.Food -> tr("Food & meals")
    ExpenseCategory.Fuel -> tr("Fuel")
    ExpenseCategory.Office -> tr("Office supplies")
    ExpenseCategory.Utilities -> tr("Utilities & bills")
    ExpenseCategory.Client -> tr("Client & entertainment")
    ExpenseCategory.Medical -> tr("Medical")
    ExpenseCategory.Shopping -> tr("Shopping")
    ExpenseCategory.Other -> tr("Other")
    ExpenseCategory.Salary -> tr("Salary")
    ExpenseCategory.Business -> tr("Business")
    ExpenseCategory.Freelance -> tr("Freelance")
    ExpenseCategory.Investment -> tr("Investment")
    ExpenseCategory.Refund -> tr("Refund")
    ExpenseCategory.Gift -> tr("Gift")
}

fun ExpenseCategory.icon(): ImageVector = when (this) {
    ExpenseCategory.Travel -> Lucide.Car
    ExpenseCategory.Food -> Lucide.UtensilsCrossed
    ExpenseCategory.Fuel -> Lucide.Fuel
    ExpenseCategory.Office -> Lucide.Paperclip
    ExpenseCategory.Utilities -> Lucide.Lightbulb
    ExpenseCategory.Client -> Lucide.Briefcase
    ExpenseCategory.Medical -> Lucide.HeartPulse
    ExpenseCategory.Shopping -> Lucide.ShoppingBag
    ExpenseCategory.Other -> Lucide.Receipt
    ExpenseCategory.Salary -> Lucide.Banknote
    ExpenseCategory.Business -> Lucide.Landmark
    ExpenseCategory.Freelance -> Lucide.Laptop
    ExpenseCategory.Investment -> Lucide.Coins
    ExpenseCategory.Refund -> Lucide.Undo
    ExpenseCategory.Gift -> Lucide.Gift
}

@Composable
fun ExpenseCategory.color(): Color = TayTheme.colors.expense[wire] ?: TayTheme.colors.muted

/** "Personal" / "Organizational": the badge on every Accounts row and the choice in the add/edit form. */
fun Ownership.label(): String = when (this) { Ownership.Personal -> tr("Personal"); Ownership.Organizational -> tr("Organizational") }

fun ExpenseSource.label(): String = when (this) { ExpenseSource.Voice -> tr("Voice"); ExpenseSource.Text -> tr("Text"); ExpenseSource.Form -> tr("Form") }

/** English wire values (stored with the entry): show them with `tr(it)`. */
val PAYMENT_METHODS = listOf(trk("Cash"), "UPI", trk("Card"), trk("Bank transfer"), trk("Other"))
val EXPENSE_CURRENCIES = listOf("INR", "USD", "EUR", "GBP", "AED", "SGD", "AUD", "CAD", "JPY")

/** Round tinted icon for a category. Decorative: always pair it with the category label in text. */
@Composable
fun CategoryIcon(category: ExpenseCategory, modifier: Modifier = Modifier, size: Dp = 36.dp) {
    val color = category.color()
    Box(modifier.size(size).clip(CircleShape).background(color.copy(alpha = 0.14f)), contentAlignment = Alignment.Center) {
        Icon(category.icon(), contentDescription = null, tint = color, modifier = Modifier.size(size * 0.5f))
    }
}
