package fr.edtuca.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Traducteur natif (LangEngine) : mêmes résultats que core/lang.js, données de l'étudiant laissées telles quelles. */
class LangEngineTest {
    private fun engine(lang: String): LangEngine {
        val text = File("src/main/assets/lang/$lang.json").readText()
        val pair = Regex("\"((?:[^\"\\\\]|\\\\.)*)\":\"((?:[^\"\\\\]|\\\\.)*)\"")
        fun un(s: String) = s.replace("\\\"", "\"").replace("\\n", "\n").replace("\\\\", "\\")
        val dict = pair.findAll(text).associate { un(it.groupValues[1]) to un(it.groupValues[2]) }
        assertTrue("dictionnaire $lang", dict.size > 2500)
        return LangEngine(lang, dict)
    }

    @Test fun textesSimplesEtPluriels() {
        val en = engine("en"); val es = engine("es"); val uk = engine("uk")
        assertEquals("Settings", en.tr("Paramètres")); assertEquals("Ajustes", es.tr("Paramètres")); assertEquals("Налаштування", uk.tr("Paramètres"))
        assertEquals("1 day ago", en.tr("il y a 1 jour")); assertEquals("3 days ago", en.tr("il y a 3 jours"))
        assertEquals("1 день тому", uk.tr("il y a 1 jour")); assertEquals("3 дні тому", uk.tr("il y a 3 jours")); assertEquals("12 днів тому", uk.tr("il y a 12 jours"))
        assertEquals("ABSENCES", en.tr("ABSENCES")); assertEquals("PRÓXIMA CLASE", es.tr("PROCHAIN COURS"))
    }

    @Test fun datesEtHeures() {
        assertEquals("Monday 9 November", engine("en").tr("lundi 9 novembre"))
        assertEquals("lunes 9 de noviembre", engine("es").tr("lundi 9 novembre"))
        assertEquals("понеділок, 9 листопада", engine("uk").tr("lundi 9 novembre"))
        assertEquals("Today at 10:15", engine("en").tr("Aujourd'hui à 10:15"))
    }

    @Test fun lesDonneesNeChangentPas() {
        for (l in listOf("en", "es", "uk")) for (s in listOf("R1.03 Mathématiques discrètes", "Réviser avec Paul", "M. Dupont", "R1.01 Développement CM"))
            assertEquals("$l : $s", s, engine(l).tr(s))
    }

    /** Fichier facultatif (tests/langues_parite.js) : chaque phrase traduite par core/lang.js, à retrouver à l'identique. */
    @Test fun memeResultatQueLaPage() {
        val f = File(System.getProperty("java.io.tmpdir"), "uca-lang-parite.tsv")
        if (!f.exists()) return
        val engines = listOf("en", "es", "uk").associateWith { engine(it) }
        val bad = f.readLines().map { it.split('\t') }.filter { it.size == 3 && engines[it[0]]!!.tr(it[1]) != it[2] }
        assertTrue("${bad.size} écarts : " + bad.take(12).joinToString("\n") { "${it[0]} | ${it[1]} | page : ${it[2]} | natif : ${engines[it[0]]!!.tr(it[1])}" }, bad.isEmpty())
    }
}
