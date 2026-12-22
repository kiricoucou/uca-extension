package fr.edtuca.app

import org.junit.Assert.assertEquals
import org.junit.Test

class EdtGridWidgetTest {
    private fun ev(start: Long, end: Long) = WEvent("t", "s", "", "", "", false, start, end, 0, 0, 0, 0)

    @Test fun un_chevauchement_ne_retrecit_que_son_groupe() {
        val out = EdtLanes.of(listOf(ev(1, 3), ev(2, 4), ev(5, 6)))
        assertEquals(listOf(0 to 2, 1 to 2, 0 to 1), out.map { it.second to it.third })
    }
}
