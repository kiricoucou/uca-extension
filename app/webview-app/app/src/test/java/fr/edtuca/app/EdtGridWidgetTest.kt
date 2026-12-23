package fr.edtuca.app

import org.junit.Assert.assertEquals
import org.junit.Test

class EdtGridWidgetTest {
    private fun ev(start: Long, end: Long) = WEvent("t", "s", "", "", "", false, start, end, 0, 0, 0, 0)

    @Test fun un_chevauchement_ne_retrecit_que_son_groupe() {
        val out = EdtLanes.of(listOf(ev(1, 3), ev(2, 4), ev(5, 6)))
        assertEquals(listOf(0 to 2, 1 to 2, 0 to 1), out.map { it.second to it.third })
    }

    private val now = WidgetModel.at(2026, 11, 22, 12, 0)   // mardi 22 décembre 2026
    private fun course(m: Int, d: Int, y: Int = 2026, cancelled: Boolean = false) =
        WEvent("t", "s", "", "", "", cancelled, WidgetModel.at(y, m, d, 9, 0), WidgetModel.at(y, m, d, 11, 0), 9, 0, 11, 0)
    private fun first(e: List<WEvent>, n: Int) = EdtDays.visibleDays(e, now, n).first().first

    @Test fun vacances_la_grille_saute_a_la_reprise() {
        val e = listOf(course(0, 4, 2027), course(0, 5, 2027))
        for (n in listOf(1, 3, 5)) {
            val days = EdtDays.visibleDays(e, now, n)
            assertEquals(n, days.size)
            assertEquals(WidgetModel.at(2027, 0, 4, 0, 0), days.first().first)
            assertEquals("REPRISE DES COURS · LUN. 4 JANVIER", EdtDays.title(days, now, n))
        }
    }

    @Test fun un_cours_dans_la_periode_ne_change_rien() {
        assertEquals(WidgetModel.dayStart(now), first(listOf(course(11, 24)), 3))
        assertEquals("EMPLOI DU TEMPS · 3 JOURS", EdtDays.title(EdtDays.visibleDays(listOf(course(11, 24)), now, 3), now, 3))
    }

    @Test fun sans_cours_connu_ou_annules_la_grille_reste_a_aujourd_hui() {
        assertEquals(WidgetModel.dayStart(now), first(emptyList(), 5))
        assertEquals(WidgetModel.dayStart(now), first(listOf(course(0, 4, 2027, cancelled = true)), 5))
    }
}
