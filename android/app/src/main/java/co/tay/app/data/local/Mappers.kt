package co.tay.app.data.local

import co.tay.app.domain.model.Expense
import co.tay.app.domain.model.Task
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

fun Task.toEntity(json: Json) = TaskEntity(
    id = id,
    json = json.encodeToString<Task>(this),
    updatedAt = updatedAt,
    dueAt = dueAt,
    status = status.wire,
    pendingSync = pendingSync,
)

fun TaskEntity.toTask(json: Json): Task? = runCatching { json.decodeFromString<Task>(this.json) }.getOrNull()

fun Expense.toEntity(json: Json) = ExpenseEntity(
    id = id,
    json = json.encodeToString<Expense>(this),
    spentOn = spentOn,
    userId = userId,
    pendingSync = pendingSync,
    type = type.wire,
)

fun ExpenseEntity.toExpense(json: Json): Expense? = runCatching { json.decodeFromString<Expense>(this.json) }.getOrNull()
