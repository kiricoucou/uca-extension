package fr.edtuca.app

import java.util.Calendar

/**
 * Calculs sur les horaires des lieux, sans dépendance Android (testés dans src/test).
 * Règle : l'application ne dit « ouvert » ou « fermé » que d'après des horaires lus à une source officielle.
 */
object PlaceHours {

    /** Créneau en minutes depuis minuit. */
    data class Slot(val open: Int, val close: Int)

    enum class State { OPEN, CLOSED, UNKNOWN }

    data class Status(val state: State, val label: String)

    private val DAYS = listOf("lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche")

    /** 1 = lundi ... 7 = dimanche. */
    fun isoDay(c: Calendar): Int = (c.get(Calendar.DAY_OF_WEEK) + 5) % 7 + 1

    fun dayName(isoDay: Int): String = DAYS[isoDay - 1]

    fun minutes(text: String): Int? {
        val m = Regex("^(\\d{1,2})[h:](\\d{2})?$").find(text.trim()) ?: return null
        val h = m.groupValues[1].toInt()
        val min = m.groupValues[2].ifEmpty { "0" }.toInt()
        return if (h <= 24 && min < 60) h * 60 + min else null
    }

    fun clock(m: Int): String = "%dh%02d".format(m / 60, m % 60)

    fun slotsText(slots: List<Slot>): String =
        if (slots.isEmpty()) "fermé" else slots.joinToString(" puis ") { "${clock(it.open)} – ${clock(it.close)}" }

    /**
     * État à l'instant [nowMinutes]. [days] : horaires d'aujourd'hui (indice 0) et des jours suivants ;
     * null = horaires de ce jour inconnus. [todayIso] sert à nommer le jour de réouverture.
     */
    fun status(days: List<List<Slot>?>, todayIso: Int, nowMinutes: Int): Status {
        val today = days.firstOrNull() ?: return Status(State.UNKNOWN, "Horaires non disponibles")
        today.firstOrNull { nowMinutes >= it.open && nowMinutes < it.close }?.let {
            val soon = it.close - nowMinutes <= 30
            return Status(State.OPEN, if (soon) "Ouvert · ferme bientôt (${clock(it.close)})" else "Ouvert · ferme à ${clock(it.close)}")
        }
        today.firstOrNull { it.open > nowMinutes }?.let { return Status(State.CLOSED, "Fermé · ouvre à ${clock(it.open)}") }
        for (offset in 1 until days.size) {
            val slots = days[offset] ?: break
            val first = slots.firstOrNull() ?: continue
            val day = if (offset == 1) "demain" else dayName((todayIso - 1 + offset) % 7 + 1)
            return Status(State.CLOSED, "Fermé · ouvre $day à ${clock(first.open)}")
        }
        return Status(State.CLOSED, "Fermé actuellement")
    }

    /** Jour férié en France métropolitaine (les horaires « habituels » du Crous n'en tiennent pas compte). */
    fun isPublicHoliday(c: Calendar): Boolean {
        val year = c.get(Calendar.YEAR)
        val key = (c.get(Calendar.MONTH) + 1) * 100 + c.get(Calendar.DAY_OF_MONTH)
        if (key in setOf(101, 501, 508, 714, 815, 1101, 1111, 1225)) return true
        // Pâques (algorithme grégorien), puis lundi de Pâques, Ascension et lundi de Pentecôte.
        val a = year % 19; val b = year / 100; val k = year % 100
        val h = (19 * a + b - b / 4 - (b - (b + 8) / 25 + 1) / 3 + 15) % 30
        val l = (32 + 2 * (b % 4) + 2 * (k / 4) - h - k % 4) % 7
        val m = (a + 11 * h + 22 * l) / 451
        val month = (h + l - 7 * m + 114) / 31
        val day = (h + l - 7 * m + 114) % 31 + 1
        return listOf(1, 39, 50).any { offset ->
            val x = Calendar.getInstance().apply { clear(); set(year, month - 1, day); add(Calendar.DAY_OF_MONTH, offset) }
            (x.get(Calendar.MONTH) + 1) * 100 + x.get(Calendar.DAY_OF_MONTH) == key
        }
    }

    /**
     * Tableau officiel des bibliothèques (admin-tools.bu.uca.fr) pour une date : nom de la bibliothèque et créneaux
     * (liste vide = « BU fermée »). Une ligne qu'on ne comprend pas est ignorée : ses horaires restent « inconnus ».
     */
    fun parseLibraryTable(html: String): Map<String, List<Slot>> {
        val out = LinkedHashMap<String, List<Slot>>()
        for (row in html.split("schedule-row").drop(1)) {
            val name = Regex("class=\"badge[^\"]*nombu\"[^>]*>\\s*<a[^>]*>(.*?)</a>", RegexOption.DOT_MATCHES_ALL).find(row)
                ?.groupValues?.get(1)?.replace(Regex("<[^>]+>"), "")?.let { unescape(it).trim() } ?: continue
            val begins = Regex("class=\"hour_begin[^\"]*\"[^>]*>\\s*([0-9h:]+)").findAll(row).map { minutes(it.groupValues[1]) }.toList()
            val ends = Regex("class=\"hour_end[^\"]*\"[^>]*>\\s*([0-9h:]+)").findAll(row).map { minutes(it.groupValues[1]) }.toList()
            if (begins.isNotEmpty() && begins.size == ends.size && begins.all { it != null } && ends.all { it != null }) {
                out[name] = begins.indices.map { Slot(begins[it]!!, ends[it]!!) }.filter { it.close > it.open }.sortedBy { it.open }
            } else if (begins.isEmpty() && ends.isEmpty() && row.contains("BU ferm")) {
                out[name] = emptyList()
            }
        }
        return out
    }

    private fun unescape(s: String): String = s.replace("&amp;", "&").replace("&#039;", "'").replace("&#39;", "'")
        .replace("&eacute;", "é").replace("&egrave;", "è").replace("&quot;", "\"")

    /** Texte des horaires dans une fiche Crous des données ouvertes (même découpage qu'à la génération de places.json). */
    fun crousHoursText(infos: String): String {
        val m = Regex("Horaires(.*?)(Moyen d.accès|Pratique|Paiements|$)", RegexOption.DOT_MATCHES_ALL).find(infos) ?: return ""
        return normalize(m.groupValues[1])
    }

    /** Vrai si le texte du Crous ne dit rien de plus qu'un seul créneau du lundi au vendredi (déjà dans le tableau). */
    fun isPlainWeekText(s: String): Boolean =
        Regex("^(ouverte? )?du lundi au vendredi (de )?\\d{1,2}h(\\d{2})? à \\d{1,2}h(\\d{2})?\\.?$", RegexOption.IGNORE_CASE)
            .matches(normalize(s))

    fun normalize(s: String): String = s.replace(Regex("[\\s\\u00A0]+"), " ").trim()

    /** Distance à vol d'oiseau, en mètres. */
    fun distance(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
        val dLat = Math.toRadians(lat2 - lat1)
        val dLon = Math.toRadians(lon2 - lon1)
        val a = Math.sin(dLat / 2).let { it * it } +
            Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) * Math.sin(dLon / 2).let { it * it }
        return 6_371_000.0 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
    }

    fun distanceText(m: Double): String =
        if (m < 950) "${(Math.round(m / 50) * 50).coerceAtLeast(50)} m" else "%.1f km".format(java.util.Locale.FRANCE, m / 1000)
}
