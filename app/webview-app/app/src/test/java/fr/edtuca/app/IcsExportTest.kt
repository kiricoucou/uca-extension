package fr.edtuca.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class IcsExportTest {
    private val event = UcaEvent(2026, 11, 10, 7, 54, 9, 0, "Maths, TD; salle", "Mme Leroy", "B104\nbis")

    @Test fun echappeEtEncadre() {
        val ics = IcsExport.build(listOf(event), 0L)
        assertTrue(ics.startsWith("BEGIN:VCALENDAR\r\n"))
        assertTrue(ics.endsWith("END:VCALENDAR\r\n"))
        assertTrue(ics.contains("SUMMARY:Maths\\, TD\\; salle\r\n"))
        assertTrue(ics.contains("LOCATION:B104\\nbis\r\n"))
        assertEquals(1, Regex("BEGIN:VEVENT").findAll(ics).count())
    }

    @Test fun replieLesLignesLongues() {
        val ics = IcsExport.build(listOf(event.copy(title = "é".repeat(200))), 0L)
        assertTrue(ics.split("\r\n").all { it.toByteArray(Charsets.UTF_8).size <= 75 })
        assertTrue(ics.replace("\r\n ", "").contains("é".repeat(200)))
    }
}
