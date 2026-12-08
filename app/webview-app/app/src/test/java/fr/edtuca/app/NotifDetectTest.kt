package fr.edtuca.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NotifDetectTest {
    private val before = mapOf("R1|DS1" to "14", "R1|TP" to "16")

    @Test fun nouvelleNote() = assertEquals(listOf("R2|Oral"), NotifDetect.freshGrades(before + ("R2|Oral" to "12"), before))

    @Test fun noteModifiee() = assertEquals(listOf("R1|DS1"), NotifDetect.freshGrades(before + ("R1|DS1" to "15"), before))

    @Test fun aucunDoublon() = assertTrue(NotifDetect.freshGrades(before, before).isEmpty())

    @Test fun noteRetireeSansAnnonce() = assertTrue(NotifDetect.freshGrades(mapOf("R1|DS1" to "14"), before).isEmpty())

    @Test fun ecritureFrancaise() {
        assertEquals("14", NotifDetect.formatGrade(14.0))
        assertEquals("12,5", NotifDetect.formatGrade(12.5))
    }

    @Test fun nuit() {
        assertTrue(NotifCheck.isNight(23)); assertTrue(NotifCheck.isNight(6))
        assertFalse(NotifCheck.isNight(7)); assertFalse(NotifCheck.isNight(21))
    }
}
