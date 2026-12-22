package fr.edtuca.app

import java.util.Calendar

/** Données fictives pour les aperçus de la galerie de widgets : jamais celles de l'utilisateur, toujours datées autour de « maintenant ». */
object WidgetSample {
    private fun event(base: Long, off: Int, sh: Int, sm: Int, eh: Int, em: Int, title: String, subject: String, type: String, room: String): WEvent {
        val c = Calendar.getInstance().apply { timeInMillis = WidgetModel.dayStart(base, off) }
        val y = c.get(Calendar.YEAR); val m = c.get(Calendar.MONTH); val d = c.get(Calendar.DAY_OF_MONTH)
        return WEvent(title, subject, type, room, "", false, WidgetModel.at(y, m, d, sh, sm), WidgetModel.at(y, m, d, eh, em), sh, sm, eh, em)
    }

    /** Heure fixe de l'aperçu (aujourd'hui 10 h 40) : un cours est en cours, quel que soit le moment où l'on regarde. */
    fun now(): Long = WidgetModel.dayStart(System.currentTimeMillis()) + (10 * 60 + 40) * WidgetModel.MIN

    fun snapshot(now: Long): WSnapshot {
        val events = listOf(
            event(now, 0, 8, 0, 10, 0, "Développement CM", "R1.01", "CM", "A101"),
            event(now, 0, 10, 15, 12, 15, "Web TD", "R1.02", "TD", "B204"),
            event(now, 0, 14, 0, 16, 0, "Projet TP", "SAE1.01", "TP", "Labo 3"),
            event(now, 1, 8, 0, 10, 0, "Anglais", "R1.05", "TD", "D12"),
            event(now, 1, 10, 15, 12, 15, "Réseaux TD", "R1.03", "TD", "E5"),
            event(now, 2, 9, 0, 11, 0, "Mathématiques", "R1.06", "CM", "Amphi 1"),
            event(now, 3, 13, 30, 15, 30, "Système TP", "R1.04", "TP", "C002"),
        )
        val exam = event(now, 6, 9, 0, 11, 0, "Examen Web", "R1.02", "Examen", "Amphi 1")
        fun due(off: Int) = WidgetModel.dayStart(now, off)
        return WSnapshot(
            at = now, lastSync = now - 12 * WidgetModel.MIN, sessionExpired = false, hasData = true,
            events = events + exam, exams = listOf(exam), avg = 13.42,
            matieres = listOf(WMat("R1.01 Développement", 15.5, 11.0), WMat("R1.02 Web", 14.0, 10.5), WMat("R1.05 Anglais", 12.0, 12.0), WMat("R1.03 Réseaux", 9.5, 10.0), WMat("R1.06 Maths", 7.5, 9.0)),
            evals = listOf(WEval("QCM Réseaux", "R1.03", 11.0, 10.0), WEval("TP Développement", "R1.01", 17.0, 12.0), WEval("DS Web", "R1.02", 14.0, 11.0), WEval("Oral Anglais", "R1.05", 12.0, 12.5)),
            history = listOf(11.2, 11.9, 12.4, 12.1, 13.0, 13.42),
            tasks = listOf(WTask("Rendre le TP réseau", "R1.03", due(-1)), WTask("Réviser le DS Web", "R1.02", due(1)), WTask("Lire le chapitre 4", "R1.06", due(5))),
            absences = WAbs(3, 2, 1, 1),
        )
    }
}
