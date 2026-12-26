package fr.edtuca.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat

/** Affiche la notification "prochain cours" programmée par CourseReminderScheduler. */
class ReminderReceiver : BroadcastReceiver() {
    companion object {
        const val CHANNEL_ID = "uca_course_reminders"
    }

    override fun onReceive(context: Context, intent: Intent) {
        val title = intent.getStringExtra("title") ?: "Cours"
        val room = intent.getStringExtra("room") ?: ""
        val startH = intent.getIntExtra("startH", 0)
        val startM = intent.getIntExtra("startM", 0)

        // Le rappel ne vaut que juste avant le cours : si l'alarme arrive très en retard (ou l'heure a changé), on se tait.
        val startAt = intent.getLongExtra("startAt", 0L)
        val lead = PrefsStore.reminderLead(context)
        val minutes = if (startAt > 0) ((startAt - System.currentTimeMillis() + 30_000L) / 60_000L).toInt() else lead
        if (startAt > 0 && (minutes < 0 || minutes > lead + 5)) return

        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID, Lang.tr("Prochains cours"), NotificationManager.IMPORTANCE_DEFAULT
            ).apply { description = Lang.tr("Rappel avant chaque cours de ton emploi du temps UCA") }
            manager.createNotificationChannel(channel)
        }

        // Toucher le rappel : l'agenda s'ouvre sur ce cours, désigné par une flèche. Clé identique à celle de la page.
        val openAppIntent = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
        if (startAt > 0) {
            val day = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date(startAt))
            val key = "%s_%02d:%02d_%s".format(java.util.Locale.US, day, startH, startM, title)
            openAppIntent.putExtra(WidgetRenderer.EXTRA_OPEN, "agenda").putExtra(NotifStore.EXTRA_FOCUS, org.json.JSONArray().put(key).toString())
        }
        NavToken.sign(context, openAppIntent)
        val contentFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val contentPendingIntent = PendingIntent.getActivity(context, ("$title$startAt").hashCode(), openAppIntent, contentFlags)

        val startLabel = "%02d:%02d".format(startH, startM)
        val dans = if (minutes <= 0) "maintenant" else "dans $minutes min"
        val text = if (room.isNotBlank()) "$dans · $startLabel · $room" else "$dans · $startLabel"

        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_bell)
            .addAction(0, Lang.tr("Plan des lieux"), PendingIntent.getActivity(context, ("lieux$startAt").hashCode(),
                NavToken.sign(context, Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra(WidgetRenderer.EXTRA_OPEN, "lieux")),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
            .setContentTitle(Lang.tr(title))
            .setContentText(Lang.tr(text))
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .setContentIntent(contentPendingIntent)
            .build()

        manager.notify(("$title$startH$startM").hashCode(), notification)
    }
}
