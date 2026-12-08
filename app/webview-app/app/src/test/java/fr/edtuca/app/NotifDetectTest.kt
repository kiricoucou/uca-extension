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

class NotifQuietTest {
    private fun at(day: Int, hour: Int) = java.util.Calendar.getInstance().apply { set(2026, 11, day, hour, 30, 0); set(java.util.Calendar.MILLISECOND, 0) }.timeInMillis
    private val cours = listOf(UcaEvent(2026, 11, 8, 10, 0, 12, 0, "R1", null, null))

    @Test fun pendantUnCours() = org.junit.Assert.assertTrue(NotifSystem.isQuiet(at(8, 10), cours, true, false))
    @Test fun horsCours() = org.junit.Assert.assertFalse(NotifSystem.isQuiet(at(8, 13), cours, true, false))
    @Test fun laNuit() = org.junit.Assert.assertTrue(NotifSystem.isQuiet(at(8, 23), cours, true, false))
    @Test fun jourSansCours() = org.junit.Assert.assertTrue(NotifSystem.isQuiet(at(9, 13), cours, false, true))
    @Test fun rienDeCoche() = org.junit.Assert.assertFalse(NotifSystem.isQuiet(at(8, 23), cours, false, false))
}
