package fr.edtuca.app

import android.content.ContentProviderOperation
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.provider.CalendarContract
import java.util.TimeZone

/**
 * Cours écrits dans les agendas choisis par l'utilisateur (Préférences > Mon emploi du temps dans mon agenda) : le calendrier
 * local « Emploi du temps UCA » et/ou des agendas du téléphone (Google, Samsung, Exchange…).
 *
 * Dans un agenda qui n'est pas à nous, seuls les évènements marqués par l'application (paquet de l'app, ou mention en fin de
 * description si l'agenda perd le marqueur) sont remplacés ou supprimés : les évènements personnels ne sont jamais touchés.
 */
object PhoneCalendarSync {
    const val LOCAL = "local"
    private const val CALENDAR_NAME = "EdtUcaLocalCalendar"
    private const val CALENDAR_DISPLAY_NAME = "Emploi du temps UCA"
    private const val ACCOUNT_NAME = "Emploi du temps UCA"
    const val MARK = "Ajouté par My UCA"

    class Target(val id: String, val name: String, val account: String)

    /** Agendas du téléphone où l'application peut écrire (le sien non compris). Demande l'accès au calendrier. */
    fun writableCalendars(context: Context): List<Target> {
        val out = ArrayList<Target>()
        try {
            context.contentResolver.query(
                CalendarContract.Calendars.CONTENT_URI,
                arrayOf(CalendarContract.Calendars._ID, CalendarContract.Calendars.CALENDAR_DISPLAY_NAME, CalendarContract.Calendars.ACCOUNT_NAME, CalendarContract.Calendars.NAME),
                "${CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL} >= ${CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR}", null, null
            )?.use { c ->
                while (c.moveToNext()) {
                    if (c.getString(3) == CALENDAR_NAME) continue
                    out.add(Target(c.getLong(0).toString(), c.getString(1) ?: "Agenda", c.getString(2) ?: ""))
                }
            }
        } catch (_: SecurityException) { }
        return out
    }

    fun sync(context: Context, events: List<UcaEvent>) {
        val targets = PrefsStore.calendarTargets(context)
        if (targets.isEmpty()) return
        try {
            if (LOCAL in targets) findOrCreateCalendar(context)?.let { write(context, it, events, own = true) }
            targets.mapNotNull { it.toLongOrNull() }.forEach { write(context, it, events, own = false) }
        } catch (_: SecurityException) {
            // Accès retiré entre-temps : le choix reste, sans effet jusqu'à ce que l'accès soit redonné.
        } catch (_: Exception) { /* un agenda indisponible n'empêche pas l'application de fonctionner */ }
    }

    /** Applique un nouveau choix : retire les cours des agendas décochés puis écrit dans les autres. */
    fun apply(context: Context, previous: Set<String>) {
        val now = PrefsStore.calendarTargets(context)
        try {
            if (LOCAL in previous && LOCAL !in now) removeLocal(context)
            previous.filter { it !in now }.mapNotNull { it.toLongOrNull() }.forEach { removeOwn(context, it, 0L) }
        } catch (_: Exception) { }
        val events = WidgetEventsStore.allEvents(context)
        if (events.isNotEmpty()) sync(context, events)
    }

    /** Déconnexion : tout ce que l'application a écrit est retiré. */
    fun clear(context: Context) {
        try {
            PrefsStore.calendarTargets(context).mapNotNull { it.toLongOrNull() }.forEach { removeOwn(context, it, 0L) }
            removeLocal(context)
        } catch (_: Exception) { }
    }

    /** Filtre qui ne désigne que nos propres évènements. */
    private val OWN = "(${CalendarContract.Events.CUSTOM_APP_PACKAGE} = ? OR ${CalendarContract.Events.DESCRIPTION} LIKE ?)"

    private fun removeOwn(context: Context, calId: Long, from: Long) {
        context.contentResolver.delete(
            CalendarContract.Events.CONTENT_URI,
            "${CalendarContract.Events.CALENDAR_ID} = ? AND ${CalendarContract.Events.DTSTART} >= ? AND $OWN",
            arrayOf(calId.toString(), from.toString(), context.packageName, "%$MARK")
        )
    }

    private fun write(context: Context, calId: Long, events: List<UcaEvent>, own: Boolean) {
        // Agenda personnel : on ne réécrit que depuis la semaine passée, pour ne pas faire tourner la synchronisation du compte.
        val from = if (own) 0L else System.currentTimeMillis() - 7L * 24 * 3600 * 1000
        if (own) context.contentResolver.delete(CalendarContract.Events.CONTENT_URI, "${CalendarContract.Events.CALENDAR_ID} = ?", arrayOf(calId.toString()))
        else removeOwn(context, calId, from)
        val tz = TimeZone.getDefault().id
        val ops = ArrayList<ContentProviderOperation>()
        for (ev in events) {
            if (ev.startMillis() < from) continue
            val values = ContentValues().apply {
                put(CalendarContract.Events.CALENDAR_ID, calId)
                put(CalendarContract.Events.TITLE, ev.title)
                put(CalendarContract.Events.EVENT_LOCATION, ev.room ?: "")
                put(CalendarContract.Events.DESCRIPTION, listOfNotNull(ev.teacher?.takeIf { it.isNotBlank() }?.let { "Enseignant : $it" }, MARK).joinToString("\n"))
                put(CalendarContract.Events.DTSTART, ev.startMillis())
                put(CalendarContract.Events.DTEND, ev.endMillis())
                put(CalendarContract.Events.EVENT_TIMEZONE, tz)
                put(CalendarContract.Events.CUSTOM_APP_PACKAGE, context.packageName)
                put(CalendarContract.Events.CUSTOM_APP_URI, "myuca://cours")
            }
            ops.add(ContentProviderOperation.newInsert(CalendarContract.Events.CONTENT_URI).withValues(values).build())
        }
        ops.chunked(200).forEach { context.contentResolver.applyBatch(CalendarContract.AUTHORITY, ArrayList(it)) }
    }

    private fun removeLocal(context: Context) {
        context.contentResolver.delete(
            CalendarContract.Calendars.CONTENT_URI.buildUpon()
                .appendQueryParameter(CalendarContract.CALLER_IS_SYNCADAPTER, "true")
                .appendQueryParameter(CalendarContract.Calendars.ACCOUNT_NAME, ACCOUNT_NAME)
                .appendQueryParameter(CalendarContract.Calendars.ACCOUNT_TYPE, CalendarContract.ACCOUNT_TYPE_LOCAL)
                .build(),
            "${CalendarContract.Calendars.ACCOUNT_NAME} = ? AND ${CalendarContract.Calendars.NAME} = ?",
            arrayOf(ACCOUNT_NAME, CALENDAR_NAME)
        )
    }

    private fun findOrCreateCalendar(context: Context): Long? {
        val projection = arrayOf(CalendarContract.Calendars._ID)
        val selection = "${CalendarContract.Calendars.ACCOUNT_NAME} = ? AND ${CalendarContract.Calendars.NAME} = ?"
        val args = arrayOf(ACCOUNT_NAME, CALENDAR_NAME)
        context.contentResolver.query(CalendarContract.Calendars.CONTENT_URI, projection, selection, args, null)?.use { c ->
            if (c.moveToFirst()) return c.getLong(0)
        }

        val values = ContentValues().apply {
            put(CalendarContract.Calendars.ACCOUNT_NAME, ACCOUNT_NAME)
            put(CalendarContract.Calendars.ACCOUNT_TYPE, CalendarContract.ACCOUNT_TYPE_LOCAL)
            put(CalendarContract.Calendars.NAME, CALENDAR_NAME)
            put(CalendarContract.Calendars.CALENDAR_DISPLAY_NAME, CALENDAR_DISPLAY_NAME)
            put(CalendarContract.Calendars.CALENDAR_COLOR, 0x18B7B0)
            put(CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL, CalendarContract.Calendars.CAL_ACCESS_OWNER)
            put(CalendarContract.Calendars.OWNER_ACCOUNT, ACCOUNT_NAME)
            put(CalendarContract.Calendars.VISIBLE, 1)
            put(CalendarContract.Calendars.SYNC_EVENTS, 1)
        }
        val uri = context.contentResolver.insert(
            CalendarContract.Calendars.CONTENT_URI.buildUpon()
                .appendQueryParameter(CalendarContract.CALLER_IS_SYNCADAPTER, "true")
                .appendQueryParameter(CalendarContract.Calendars.ACCOUNT_NAME, ACCOUNT_NAME)
                .appendQueryParameter(CalendarContract.Calendars.ACCOUNT_TYPE, CalendarContract.ACCOUNT_TYPE_LOCAL)
                .build(),
            values
        ) ?: return null
        return ContentUris.parseId(uri)
    }
}
