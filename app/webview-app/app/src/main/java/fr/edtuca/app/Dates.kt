package fr.edtuca.app

import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/** Une date dite comme une phrase : « jeudi 10 décembre 2026 à 7h54 » (même forme que UCA_when côté pages). */
object Dates {
    fun phrase(at: Long): String {
        val c = Calendar.getInstance().apply { timeInMillis = at }
        val day = SimpleDateFormat("EEEE d MMMM yyyy", Locale.FRANCE).format(Date(at)).replace(Regex(" 1 "), " 1er ")
        return "$day à ${c.get(Calendar.HOUR_OF_DAY)}h${c.get(Calendar.MINUTE).toString().padStart(2, '0')}"
    }
}
