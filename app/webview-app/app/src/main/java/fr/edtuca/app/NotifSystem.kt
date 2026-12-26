package fr.edtuca.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import java.util.Calendar

/**
 * Barre de notifications Android : un canal par type (son et importance réglables dans Android), une icône par type,
 * regroupement, bouton « Marquer lu », discrétion pendant les cours et la nuit.
 */
object NotifSystem {
    private const val GROUP = "uca_news_group"
    private const val SUMMARY_ID = 1
    private const val ACTION_READ = "fr.edtuca.app.NOTIF_READ"

    private data class Channel(val id: String, val name: String, val icon: Int)

    private fun channelOf(type: String): Channel = when (type) {
        "note" -> Channel("uca_note", "Notes", R.drawable.ic_graduation)
        "edt", "digest", "exam" -> Channel("uca_edt", "Cours et examens", R.drawable.ic_agenda)
        "absence" -> Channel("uca_absence", "Absences", R.drawable.ic_update_alert)
        "task" -> Channel("uca_task", "Devoirs", R.drawable.ic_briefcase)
        "mail" -> Channel("uca_mail", "Mails", R.drawable.ic_mail)
        "session" -> Channel("uca_session", "Connexion", R.drawable.ic_session_lock)
        else -> Channel("uca_other", "Autres", R.drawable.ic_bell)
    }

    /** Identifiant propre à chaque notification : deux « Nouvelle note » ne s'écrasent plus. */
    @Synchronized
    private fun nextId(ctx: Context): Int {
        val prefs = ctx.getSharedPreferences("uca_notif_ids", Context.MODE_PRIVATE)
        val id = (prefs.getInt("last", 1000) % 1_000_000) + 1
        prefs.edit().putInt("last", id).apply()
        return id
    }

    /** Discret = affichée sans son ni vibration. [events] : les cours connus (vide = pas de règle liée aux cours). */
    fun isQuiet(now: Long, events: List<UcaEvent>, quietBusy: Boolean, quietFreeDays: Boolean): Boolean {
        val hour = Calendar.getInstance().apply { timeInMillis = now }.get(Calendar.HOUR_OF_DAY)
        if (quietBusy && (NotifCheck.isNight(hour) || events.any { now >= it.startMillis() && now < it.endMillis() })) return true
        if (quietFreeDays && events.isNotEmpty()) {
            val today = Calendar.getInstance().apply { timeInMillis = now }
            val busy = events.any { it.year == today.get(Calendar.YEAR) && it.month == today.get(Calendar.MONTH) && it.day == today.get(Calendar.DAY_OF_MONTH) }
            if (!busy) return true
        }
        return false
    }

    fun show(ctx: Context, type: String, title: String, text: String, intent: Intent, at: Long) {
        try {
            val mgr = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val channel = channelOf(type)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                mgr.createNotificationChannel(NotificationChannel(channel.id, Lang.tr(channel.name), NotificationManager.IMPORTANCE_DEFAULT))
                mgr.deleteNotificationChannel("uca_news")   // ancien canal unique
            }
            val id = nextId(ctx)
            val open = PendingIntent.getActivity(ctx, id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            val read = PendingIntent.getBroadcast(ctx, id,
                Intent(ctx, NotifActionReceiver::class.java).setAction(ACTION_READ).putExtra("id", id).putExtra("at", at).putExtra("title", title),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            val quiet = isQuiet(System.currentTimeMillis(), WidgetEventsStore.allEvents(ctx), PrefsStore.quietBusy(ctx), PrefsStore.quietFreeDays(ctx))
            mgr.notify(id, NotificationCompat.Builder(ctx, channel.id)
                .setSmallIcon(channel.icon).setContentTitle(Lang.tr(title)).setContentText(Lang.tr(text))
                .setStyle(NotificationCompat.BigTextStyle().bigText(Lang.tr(text)))
                .setGroup(GROUP).setSilent(quiet)
                .setAutoCancel(true).setContentIntent(open)
                .addAction(0, Lang.tr("Marquer lu"), read)
                .build())
            group(ctx, mgr, id, title, quiet)
        } catch (_: SecurityException) { /* notifications refusées : la liste de l'app reste à jour */ }
    }

    /** À partir de deux notifications : un en-tête « N nouveautés UCA » qui se déplie. */
    private fun group(ctx: Context, mgr: NotificationManager, newId: Int, newTitle: String, quiet: Boolean) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        val others = mgr.activeNotifications.filter { it.notification.group == GROUP && it.id != SUMMARY_ID && it.id != newId }
        if (others.isEmpty()) return
        val titles = listOf(newTitle) + others.mapNotNull { it.notification.extras.getCharSequence("android.title")?.toString() }
        val style = NotificationCompat.InboxStyle()
        titles.take(6).forEach { style.addLine(Lang.tr(it)) }
        // Toucher le groupe replié : la liste des notifications de l'application, où chacune mène à son élément.
        val open = PendingIntent.getActivity(ctx, SUMMARY_ID,
            NavToken.sign(ctx, Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra(WidgetRenderer.EXTRA_OPEN, "notifications")),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        mgr.notify(SUMMARY_ID, NotificationCompat.Builder(ctx, "uca_other".also {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) mgr.createNotificationChannel(NotificationChannel(it, Lang.tr("Autres"), NotificationManager.IMPORTANCE_DEFAULT))
        })
            .setSmallIcon(R.drawable.ic_bell).setContentTitle(Lang.tr("${titles.size} nouveautés UCA")).setStyle(style)
            .setGroup(GROUP).setGroupSummary(true).setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN)
            .setSilent(quiet).setAutoCancel(false).setContentIntent(open)   // false : sinon tout le groupe serait effacé
            .build())
    }
}

/** Bouton « Marquer lu » d'une notification : marquée lue dans la liste de l'application et retirée de la barre. */
class NotifActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val at = intent.getLongExtra("at", 0L)
        val title = intent.getStringExtra("title") ?: return
        NotifStore.markRead(context, NotifStore.Item("", title, "", at, false))
        (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(intent.getIntExtra("id", -1))
    }
}

/** Les alarmes sont perdues au redémarrage du téléphone : les rappels de cours sont reprogrammés. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        if (!PrefsStore.isLoggedIn(context) || !PrefsStore.notifCours(context)) return
        val events = WidgetEventsStore.allEvents(context)
        if (events.isNotEmpty()) CourseReminderScheduler.schedule(context, events)
    }
}
