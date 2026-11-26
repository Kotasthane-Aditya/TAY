package co.tay.app.core.notify

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import co.tay.app.core.i18n.tr

/**
 * System-notification plumbing shared by [NotificationPollWorker] and [ReminderWorker]: the "tasks" channel, the
 * POST_NOTIFICATIONS check and the tap target (an explicit VIEW intent into the app, so no manifest filter is needed:
 * the navigation graph resolves `tay://tasks/<id>` / `tay://notifications`).
 */
object TaskNotifications {
    const val CHANNEL_ID = "tasks"
    private const val APP_ACTIVITY = "co.tay.app.MainActivity"

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        // Re-submitting an existing channel only updates its name/description, so they follow the interface language.
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, tr("Tasks & reminders"), NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = tr("Task reminders, assignments, deadlines and follow-ups")
            },
        )
    }

    /** True when a notification can actually be shown (runtime permission on Android 13+, not blocked in settings). */
    fun canNotify(context: Context): Boolean {
        val permitted = Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        return permitted && NotificationManagerCompat.from(context).areNotificationsEnabled()
    }

    /** A PendingIntent that opens the app on [uri] (`DeepLinks.taskUri(id)` or `tay://notifications`). */
    fun openIntent(context: Context, uri: String): PendingIntent {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(uri))
            .setClassName(context.packageName, APP_ACTIVITY)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        return PendingIntent.getActivity(context, uri.hashCode(), intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    /** Shows one notification. Returns false when it could not be shown (permission missing / blocked). */
    @SuppressLint("MissingPermission") // guarded by canNotify()
    fun show(context: Context, notificationId: Int, title: String, body: String, uri: String): Boolean {
        if (!canNotify(context)) return false
        ensureChannel(context)
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            // No dedicated monochrome notification icon exists in the resources; the launcher mipmap is the fallback.
            .setSmallIcon(co.tay.app.R.drawable.ic_stat_tay)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(openIntent(context, uri))
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .build()
        return try {
            NotificationManagerCompat.from(context).notify(notificationId, notification)
            true
        } catch (_: SecurityException) {
            false
        }
    }

    fun cancel(context: Context, notificationId: Int) = NotificationManagerCompat.from(context).cancel(notificationId)
}
