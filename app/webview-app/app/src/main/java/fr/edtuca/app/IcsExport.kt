package fr.edtuca.app

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** Fichier iCalendar (.ics) de l'emploi du temps : lu par Google Agenda, Calendrier iPhone, Outlook, Samsung… */
object IcsExport {
    private fun escape(s: String) = s.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\r", "").replace("\n", "\\n")

    /** Lignes repliées à 75 octets au plus (RFC 5545). */
    private fun fold(line: String): String {
        val out = StringBuilder()
        var size = 0
        var i = 0
        while (i < line.length) {
            val n = Character.charCount(line.codePointAt(i))
            val bytes = line.substring(i, i + n).toByteArray(Charsets.UTF_8).size
            if (size + bytes > 74) { out.append("\r\n "); size = 1 }
            out.append(line, i, i + n); size += bytes; i += n
        }
        return out.toString()
    }

    fun build(events: List<UcaEvent>, now: Long = System.currentTimeMillis()): String {
        val fmt = SimpleDateFormat("yyyyMMdd'T'HHmmss'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }
        val lines = mutableListOf("BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//EDT UCA (non officiel)//FR", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Emploi du temps UCA")
        for (ev in events) {
            lines += "BEGIN:VEVENT"
            lines += "UID:${ev.startMillis()}-${ev.endMillis()}-${Integer.toHexString((ev.title + "|" + ev.room).hashCode())}@myuca"
            lines += "DTSTAMP:${fmt.format(Date(now))}"
            lines += "DTSTART:${fmt.format(Date(ev.startMillis()))}"
            lines += "DTEND:${fmt.format(Date(ev.endMillis()))}"
            lines += "SUMMARY:${escape(ev.title)}"
            ev.room?.takeIf { it.isNotBlank() }?.let { lines += "LOCATION:${escape(it)}" }
            ev.teacher?.takeIf { it.isNotBlank() }?.let { lines += "DESCRIPTION:${escape("Enseignant : $it")}" }
            lines += "END:VEVENT"
        }
        lines += "END:VCALENDAR"
        return lines.joinToString("\r\n", postfix = "\r\n") { fold(it) }
    }
}
