package fr.edtuca.app

import java.util.Calendar
import java.util.Locale

/** Jours montrés par le widget « Emploi du temps » (calcul pur, testé sans Android). */
object EdtDays {
    /**
     * Les `count` jours à montrer, à partir d'aujourd'hui (les week-ends seulement s'ils ont des cours). S'ils sont tous
     * vides (vacances), la grille commence au prochain jour de cours connu.
     */
    fun visibleDays(events: List<WEvent>, now: Long, count: Int): List<Pair<Long, List<WEvent>>> {
        val near = daysFrom(events, now, count, 0)
        if (near.any { it.second.isNotEmpty() }) return near
        val next = (0 until HORIZON).firstOrNull { off -> hasCourse(events, WidgetModel.dayStart(now, off), WidgetModel.dayStart(now, off + 1)) } ?: return near
        return daysFrom(events, now, count, next)
    }

    private const val HORIZON = 22
    private fun hasCourse(events: List<WEvent>, a: Long, b: Long) = events.any { !it.cancelled && it.start >= a && it.start < b }

    /** Titre du widget ; pendant les vacances, la date de reprise remplace le nombre de jours. */
    fun title(days: List<Pair<Long, List<WEvent>>>, now: Long, count: Int): String {
        val first = days.firstOrNull()
        if (first == null || first.first <= WidgetModel.dayStart(now) || first.second.isEmpty()) return if (count == 1) "EMPLOI DU TEMPS · 1 JOUR" else "EMPLOI DU TEMPS · $count JOURS"
        val c = Calendar.getInstance().apply { timeInMillis = first.first }
        return "REPRISE DES COURS · ${WidgetModel.SHORT_DAYS[c.get(Calendar.DAY_OF_WEEK) - 1]} ${c.get(Calendar.DAY_OF_MONTH)} ${WidgetModel.MONTHS[c.get(Calendar.MONTH)]}".uppercase(Locale.FRENCH)
    }

    private fun daysFrom(events: List<WEvent>, now: Long, count: Int, from: Int): List<Pair<Long, List<WEvent>>> {
        val out = ArrayList<Pair<Long, List<WEvent>>>()
        var off = from
        while (out.size < count && off < from + 21) {
            val a = WidgetModel.dayStart(now, off); val b = WidgetModel.dayStart(now, off + 1)
            val list = events.filter { !it.cancelled && it.start >= a && it.start < b }.sortedBy { it.start }
            val wd = Calendar.getInstance().apply { timeInMillis = a }.get(Calendar.DAY_OF_WEEK)
            if (list.isNotEmpty() || (wd != Calendar.SATURDAY && wd != Calendar.SUNDAY)) out.add(a to list)
            off++
        }
        return out
    }
}
