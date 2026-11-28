package fr.edtuca.app

import fr.edtuca.app.PlaceHours.Slot
import fr.edtuca.app.PlaceHours.State
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar

class PlaceHoursTest {
    private val noon = listOf(Slot(11 * 60 + 15, 13 * 60 + 30))
    private fun day(y: Int, m: Int, d: Int): Calendar = Calendar.getInstance().apply { clear(); set(y, m - 1, d, 12, 0) }

    @Test fun ouvertPuisFermeBientot() {
        assertEquals("Ouvert · ferme à 13h30", PlaceHours.status(listOf(noon), 1, 12 * 60).label)
        assertEquals("Ouvert · ferme bientôt (13h30)", PlaceHours.status(listOf(noon), 1, 13 * 60 + 5).label)
    }

    @Test fun heureDeFermetureCompteFermee() {
        assertEquals(State.CLOSED, PlaceHours.status(listOf(noon, noon), 1, 13 * 60 + 30).state)
    }

    @Test fun fermeAvantOuverture() {
        assertEquals("Fermé · ouvre à 11h15", PlaceHours.status(listOf(noon), 1, 8 * 60).label)
    }

    @Test fun reouvertureApresLeWeekEnd() {
        // Samedi : samedi et dimanche fermés, réouverture lundi.
        val days = listOf(emptyList(), emptyList(), noon)
        assertEquals("Fermé · ouvre lundi à 11h15", PlaceHours.status(days, 6, 600).label)
        assertEquals("Fermé · ouvre demain à 11h15", PlaceHours.status(listOf(emptyList(), noon), 7, 600).label)
    }

    @Test fun horairesInconnusJamaisAnnoncesOuverts() {
        assertEquals(State.UNKNOWN, PlaceHours.status(listOf(null, noon), 1, 720).state)
        // Un jour inconnu arrête la recherche de réouverture : on ne saute pas par-dessus.
        assertEquals("Fermé actuellement", PlaceHours.status(listOf(emptyList(), null, noon), 1, 720).label)
    }

    @Test fun joursFeries() {
        assertTrue(PlaceHours.isPublicHoliday(day(2026, 11, 11)))
        assertTrue(PlaceHours.isPublicHoliday(day(2027, 3, 29)))   // lundi de Pâques 2027
        assertTrue(PlaceHours.isPublicHoliday(day(2027, 5, 6)))    // Ascension 2027
        assertTrue(PlaceHours.isPublicHoliday(day(2027, 5, 17)))   // lundi de Pentecôte 2027
        assertFalse(PlaceHours.isPublicHoliday(day(2026, 11, 30)))
        assertEquals(1, PlaceHours.isoDay(day(2026, 11, 30)))
    }

    @Test fun tableauDesBibliotheques() {
        fun row(name: String, body: String) = "<div class=\"d-flex schedule-row\">\n<div class=\"badge badge-info  col-4 nombu\">\n" +
            "<a href=\"x\" class=\"lien_interne\">$name</a>\n</div><div class=\"schedule-viewone\">$body</div></div>"
        val open = "<span class=\"hour_begin \">08h00</span>\n<span class=\"hour_end \">22h00</span>"
        val html = row("Kap", open) + row("Sciences", "<div class=\"buclosed\"><div> BU fermée </div></div>") +
            row("Illisible", "<span>?</span>")
        val parsed = PlaceHours.parseLibraryTable(html)
        assertEquals(listOf(Slot(480, 1320)), parsed["Kap"])
        assertEquals(emptyList<Slot>(), parsed["Sciences"])
        assertFalse(parsed.containsKey("Illisible"))
        assertTrue(PlaceHours.parseLibraryTable("<html>Maintenance</html>").isEmpty())
    }

    @Test fun texteDuCrousMasqueSeulementSIlNAjouteRien() {
        assertTrue(PlaceHours.isPlainWeekText("Ouverte du lundi au vendredi de 11h15 à 13h30"))
        assertTrue(PlaceHours.isPlainWeekText("Du lundi au vendredi 8h à 18h"))
        assertFalse(PlaceHours.isPlainWeekText("Resto U' : du lundi au vendredi de 11h30 à 13h30 Kiosque : de 8h à 15h45"))
        assertFalse(PlaceHours.isPlainWeekText("Du lundi au vendredi 8h à 18h + samedi de 8h30 à 14h"))
        assertFalse(PlaceHours.isPlainWeekText("Du lundi au vendredi de 7h45 à 11h et de 11h30 à 15h30"))
    }

    @Test fun texteDuCrousEtDistances() {
        assertEquals("Du lundi au vendredi de 11h15 à 13h30",
            PlaceHours.crousHoursText("Localisation x \nHoraires Du lundi au vendredi de 11h15 à 13h30  \nMoyen d'accès Ligne"))
        assertEquals("", PlaceHours.crousHoursText("Localisation seulement"))
        val d = PlaceHours.distance(45.7602, 3.1140, 45.76712, 3.08698)
        assertTrue(d in 2000.0..2500.0)
        assertEquals("150 m", PlaceHours.distanceText(160.0))
    }
}
