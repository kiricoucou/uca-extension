package fr.edtuca.app

import org.junit.Assert.assertEquals
import org.junit.Test

/** Profils WebView des sessions d'amis : lesquels sont à supprimer (jamais le principal, jamais un nom inconnu du format). */
class SessionsProfilesTest {
    @Test fun orphanProfilesKeepsKnownSessions() {
        val names = listOf("session_a1", "session_b2", "Default")
        assertEquals(listOf("session_b2"), Sessions.orphanProfiles(names, listOf(Sessions.MAIN, "session_a1")))
    }

    @Test fun orphanProfilesIgnoresForeignNames() {
        assertEquals(emptyList<String>(), Sessions.orphanProfiles(listOf("Default", "autre", "x y"), listOf(Sessions.MAIN)))
    }

    @Test fun orphanProfilesNeverTouchesMain() {
        assertEquals(emptyList<String>(), Sessions.orphanProfiles(listOf(Sessions.MAIN), emptyList()))
    }

    @Test fun orphanProfilesWithEmptyListRemovesAllFriends() {
        assertEquals(listOf("session_a1", "session_b2"), Sessions.orphanProfiles(listOf("session_a1", "session_b2"), emptyList()))
    }

    @Test fun classifyCookieStateReflectsConnectionAndHistory() {
        assertEquals("connected", Sessions.classifyCookieState(hasCookie = true, knownBefore = false))
        assertEquals("connected", Sessions.classifyCookieState(hasCookie = true, knownBefore = true))
        assertEquals("expired", Sessions.classifyCookieState(hasCookie = false, knownBefore = true))
        assertEquals("never", Sessions.classifyCookieState(hasCookie = false, knownBefore = false))
    }
}
