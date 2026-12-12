package fr.edtuca.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * Détection des nouveautés, partagée entre l'écran Agenda et le contrôle en arrière-plan (NotifWorker) :
 * une seule référence « déjà vu » pour les deux, donc jamais deux fois la même notification.
 */
object NotifDetect {

    /** Notes absentes ou différentes dans le relevé précédent (clé « matière|évaluation » -> note). */
    fun freshGrades(now: Map<String, String>, previous: Map<String, String>): List<String> =
        now.keys.filter { previous[it] != now[it] }

    /** 14.0 -> « 14 », 12.5 -> « 12,5 » (écriture française). */
    fun formatGrade(v: Double): String =
        if (v.isNaN()) "—" else if (v % 1.0 == 0.0) v.toLong().toString()
        else "%.2f".format(java.util.Locale.FRANCE, v).trimEnd('0').trimEnd(',')

    /** Compare le relevé avec le précédent : chaque note nouvelle ou changée est annoncée et désignée d'une flèche. */
    @Synchronized
    fun notifyGrades(ctx: Context, releve: JSONObject) {
        if (Sessions.isFriend(ctx)) return
        try {
            val now = LinkedHashMap<String, String>()
            val labels = HashMap<String, String>()
            val ues = releve.optJSONArray("ue") ?: return
            for (i in 0 until ues.length()) {
                val mats = ues.getJSONObject(i).optJSONArray("matieres") ?: continue
                for (j in 0 until mats.length()) {
                    val m = mats.getJSONObject(j)
                    val evals = m.optJSONArray("evals") ?: continue
                    for (k in 0 until evals.length()) {
                        val e = evals.getJSONObject(k)
                        if (e.isNull("note")) continue
                        val key = m.optString("label") + "|" + e.optString("label")
                        if (now.containsKey(key)) continue
                        val value = formatGrade(e.optDouble("note"))
                        now[key] = value
                        labels[key] = e.optString("label") + " (" + m.optString("label") + ") : " + value
                    }
                }
            }
            if (now.isEmpty()) return   // page incomplète : on ne remplace pas la référence par du vide
            val previous = PrefsStore.gradeSeen(ctx)?.let { raw ->
                try { JSONObject(raw).let { o -> o.keys().asSequence().associateWith { o.getString(it) } } } catch (_: Exception) { null }
            }
            if (previous == null) {
                // Première fois avec le suivi par note : rien d'annoncé, sauf si le nombre de notes a augmenté (ancien suivi).
                val before = PrefsStore.gradeCount(ctx)
                if (before in 0 until now.size) {
                    val n = now.size - before
                    NotifStore.post(ctx, "note", if (n > 1) "$n nouvelles notes" else "Nouvelle note disponible", "Touche pour voir le relevé dans l'agenda")
                }
            } else {
                val fresh = freshGrades(now, previous)
                if (fresh.isNotEmpty()) {
                    val focus = JSONArray().apply { fresh.take(50).forEach { put(it) } }.toString()
                    if (fresh.size == 1) NotifStore.post(ctx, "note", "Nouvelle note", labels[fresh[0]] ?: "Touche pour la voir", focus)
                    else NotifStore.post(ctx, "note", "${fresh.size} nouvelles notes", fresh.take(3).joinToString(" · ") { labels[it] ?: it } + if (fresh.size > 3) " …" else "", focus)
                }
            }
            PrefsStore.setGradeSeen(ctx, JSONObject(now as Map<*, *>).toString())
            PrefsStore.setGradeCount(ctx, now.size)
        } catch (_: Exception) { }
    }
}
