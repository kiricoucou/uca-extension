package fr.edtuca.app

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors

/**
 * Lieux universitaires et leurs horaires.
 * - Bibliothèques : tableau officiel de bu.uca.fr, lu date par date (vacances et fermetures comprises).
 * - Restaurants du Crous : données ouvertes officielles (horaires habituels), dont une copie est dans l'application.
 * Les demandes ne portent aucune donnée personnelle ; les réponses sont gardées sur le téléphone.
 */
object Places {
    const val LIBRARY_SOURCE = "https://bu.uca.fr/infos-pratiques/horaires"
    private const val LIBRARY_DAY = "https://admin-tools.bu.uca.fr/schedule/ksup/view/all/%s/ajax"
    private const val CROUS_SOURCE = "https://data.enseignementsup-recherche.gouv.fr/api/explore/v2.1/catalog/datasets/" +
        "fr_crous_restauration_france_entiere/records?where=search(%22Clermont%22)&limit=100"
    const val CROUS_PAGE = "https://www.crous-clermont.fr/se-restaurer/"
    private const val LIBRARY_MAX_AGE = 6 * 3_600_000L
    private const val CROUS_MAX_AGE = 24 * 3_600_000L
    private const val DAYS = 7

    data class Place(
        val id: String, val kind: String, val name: String, val area: String, val lat: Double, val lon: Double,
        val bu: String = "", val page: String = "", val week: Map<Int, List<PlaceHours.Slot>>? = null,
        val hoursText: String = "", val closed: Boolean = false
    )

    /** Une ligne du tableau de la fiche ; [slots] null = horaires de ce jour non lus, liste vide = fermé. */
    data class Day(val name: String, val date: String, val slots: List<PlaceHours.Slot>?, val today: Boolean)

    /**
     * Ce que l'écran affiche pour un lieu : état actuel, tableau des jours, réserve à connaître, texte de la source
     * (seulement quand il apporte quelque chose) et provenance.
     */
    data class Info(
        val status: PlaceHours.Status, val days: List<Day>, val note: String, val official: String, val source: String
    )

    private val executor = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private var cached: List<Place>? = null
    private var checkedAt = ""

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("uca_places", Context.MODE_PRIVATE)

    fun all(ctx: Context): List<Place> = cached ?: run {
        val root = JSONObject(ctx.assets.open("places.json").bufferedReader().use { it.readText() })
        checkedAt = root.optString("checkedAt")
        val arr = root.getJSONArray("places")
        (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            val week = o.optJSONObject("week")?.let { w ->
                (1..7).associateWith { day -> slots(w.optJSONArray(day.toString())) }
            }
            Place(o.getString("id"), o.getString("kind"), o.getString("name"), o.getString("area"), o.getDouble("lat"), o.getDouble("lon"),
                o.optString("bu"), o.optString("page"), week, o.optString("hoursText"), o.optBoolean("closed"))
        }.also { cached = it }
    }

    private fun slots(arr: JSONArray?): List<PlaceHours.Slot> = (0 until (arr?.length() ?: 0)).mapNotNull { i ->
        val pair = arr!!.getJSONArray(i)
        val open = PlaceHours.minutes(pair.getString(0))
        val close = PlaceHours.minutes(pair.getString(1))
        if (open != null && close != null) PlaceHours.Slot(open, close) else null
    }

    private fun dateKey(c: Calendar): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(c.time)

    private fun dayAhead(offset: Int): Calendar = Calendar.getInstance().apply { add(Calendar.DAY_OF_MONTH, offset) }

    private fun capital(s: String): String = s.replaceFirstChar { it.uppercase() }

    private fun datedDay(offset: Int, slots: List<PlaceHours.Slot>?): Day {
        val c = dayAhead(offset)
        return Day(capital(PlaceHours.dayName(PlaceHours.isoDay(c))), SimpleDateFormat("d MMM", Locale.FRANCE).format(c.time), slots, offset == 0)
    }

    /** Horaires d'une bibliothèque pour une date, tels que gardés sur le téléphone ; null s'ils n'ont jamais été lus. */
    private fun libraryDay(ctx: Context, date: String, bu: String): List<PlaceHours.Slot>? {
        val day = try { JSONObject(prefs(ctx).getString("bu_$date", "") ?: "") } catch (_: Exception) { return null }
        val rows = day.optJSONObject("rows")?.optJSONArray(bu) ?: return null
        return (0 until rows.length()).map { val p = rows.getJSONArray(it); PlaceHours.Slot(p.getInt(0), p.getInt(1)) }
    }

    fun info(ctx: Context, p: Place): Info {
        val now = Calendar.getInstance()
        val minutes = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE)
        val today = PlaceHours.isoDay(now)
        return when (p.kind) {
            "bu" -> {
                val days = (0 until DAYS).map { libraryDay(ctx, dateKey(dayAhead(it)), p.bu) }
                val read = prefs(ctx).getLong("bu_read", 0L)
                val source = if (read > 0) "bu.uca.fr · lu le ${stamp(read)}" else "bu.uca.fr · pas encore lu"
                val note = if (read > 0) "" else "Connecte-toi à Internet pour lire les horaires."
                Info(PlaceHours.status(days, today, minutes), days.mapIndexed { i, s -> datedDay(i, s) }, note, "", source)
            }
            "resto" -> crousInfo(ctx, p, today, minutes)
            else -> Info(PlaceHours.Status(PlaceHours.State.UNKNOWN, "Horaires non publiés"), emptyList(),
                "L'application n'a pas de source officielle d'horaires pour ce lieu.", "", "")
        }
    }

    private fun crousInfo(ctx: Context, p: Place, today: Int, minutes: Int): Info {
        val fresh = try { JSONObject(prefs(ctx).getString("crous", "") ?: "").optJSONObject(p.id) } catch (_: Exception) { null }
        val text = fresh?.optString("hoursText")?.takeIf { it.isNotBlank() } ?: p.hoursText
        val closed = fresh?.optBoolean("closed") ?: p.closed
        val read = prefs(ctx).getLong("crous_read", 0L)
        val source = "Données ouvertes du Crous · " + if (read > 0) "lues le ${stamp(read)}" else "relevées le $checkedAt"
        val note = "Horaires habituels : vacances et fermetures exceptionnelles non comprises."
        val official = text.ifBlank { "Aucun horaire publié." }
        fun textOnly(state: PlaceHours.State, label: String) = Info(PlaceHours.Status(state, label), emptyList(), note, official, source)
        if (closed) return textOnly(PlaceHours.State.CLOSED, "Signalé fermé par le Crous")
        // Le Crous a changé son texte depuis la copie de l'application : on le montre, sans calculer avec l'ancien.
        if (PlaceHours.normalize(text) != PlaceHours.normalize(p.hoursText)) {
            return textOnly(PlaceHours.State.UNKNOWN, "Horaires modifiés : voir le détail")
        }
        val week = p.week ?: return textOnly(PlaceHours.State.UNKNOWN, "Jours d'ouverture non précisés")
        val days = (0 until DAYS).map { week[(today - 1 + it) % 7 + 1].orEmpty() }
        var status = PlaceHours.status(days, today, minutes)
        if (PlaceHours.isPublicHoliday(Calendar.getInstance())) status = PlaceHours.Status(PlaceHours.State.UNKNOWN, "Jour férié : probablement fermé")
        val table = (1..7).map { Day(capital(PlaceHours.dayName(it)), "", week[it].orEmpty(), it == today) }
        return Info(status, table, note, if (PlaceHours.isPlainWeekText(text)) "" else official, source)
    }

    private fun stamp(at: Long): String = SimpleDateFormat("d MMM à HH:mm", Locale.FRANCE).format(Date(at))

    /** Relit les sources si la copie est ancienne ; [done] est rappelé sur le thread principal quand quelque chose a changé. */
    fun refresh(context: Context, done: () -> Unit) {
        val ctx = context.applicationContext
        executor.execute {
            var changed = false
            try { changed = refreshLibraries(ctx) } catch (_: Exception) { }
            if (changed) main.post(done)
            try { if (refreshCrous(ctx)) main.post(done) } catch (_: Exception) { }
        }
    }

    private fun refreshLibraries(ctx: Context): Boolean {
        val now = System.currentTimeMillis()
        val wanted = (0 until DAYS).map { dateKey(dayAhead(it)) }
        if (now - prefs(ctx).getLong("bu_read", 0L) < LIBRARY_MAX_AGE && wanted.all { prefs(ctx).contains("bu_$it") }) return false
        val edit = prefs(ctx).edit()
        var read = 0
        for (date in wanted) {
            val rows = PlaceHours.parseLibraryTable(request(String.format(LIBRARY_DAY, date), "POST"))
            if (rows.isEmpty()) continue
            val json = JSONObject()
            rows.forEach { (name, list) -> json.put(name, JSONArray(list.map { JSONArray(listOf(it.open, it.close)) })) }
            edit.putString("bu_$date", JSONObject().put("rows", json).toString())
            read++
        }
        if (read == 0) return false
        prefs(ctx).all.keys.filter { it.startsWith("bu_2") && it.removePrefix("bu_") < wanted.first() }.forEach { edit.remove(it) }
        edit.putLong("bu_read", now).apply()
        return true
    }

    private fun refreshCrous(ctx: Context): Boolean {
        val now = System.currentTimeMillis()
        if (now - prefs(ctx).getLong("crous_read", 0L) < CROUS_MAX_AGE) return false
        val results = JSONObject(request(CROUS_SOURCE, "GET")).getJSONArray("results")
        val out = JSONObject()
        for (i in 0 until results.length()) {
            val r = results.getJSONObject(i)
            out.put(r.optString("id"), JSONObject().put("hoursText", PlaceHours.crousHoursText(r.optString("infos"))).put("closed", r.optInt("closing") == 1))
        }
        if (out.length() == 0) return false
        prefs(ctx).edit().putString("crous", out.toString()).putLong("crous_read", now).apply()
        return true
    }

    private fun request(url: String, method: String): String {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.requestMethod = method
            c.connectTimeout = 10000
            c.readTimeout = 15000
            c.setRequestProperty("User-Agent", "MyUCA")
            if (method == "POST") { c.doOutput = true; c.outputStream.close() }
            check(c.responseCode == 200 && Uri.parse(c.url.toString()).scheme == "https") { "HTTP ${c.responseCode}" }
            val text = c.inputStream.bufferedReader().use { it.readText() }
            check(text.length < 3_000_000) { "réponse trop grosse" }
            return text
        } finally { c.disconnect() }
    }
}
