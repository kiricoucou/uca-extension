package fr.edtuca.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SecurityTest {
    private val salt = "00112233445566778899aabbccddeeff"
    private val hash = "0".repeat(64)
    private fun backup(enabled: Boolean, notes: Boolean) =
        """{"v":1,"store":"{\"uca_verrou\":{\"enabled\":$enabled,\"hash\":\"$hash\",\"salt\":\"$salt\",\"locks\":{\"notes\":$notes,\"tasks\":false}}}"}"""

    @Test fun lockIsReadFromTheBackup() = assertEquals(setOf("notes"), AppLock.read(backup(true, true))!!.rubrics)

    @Test fun disabledOrAbsentLockLeavesEverythingVisible() {
        assertNull(AppLock.read(backup(false, true)))
        assertNull(AppLock.read("""{"store":"{}"}"""))
        assertNull(AppLock.read(""))
    }

    /** Même condensat que WebCrypto / hashlib.pbkdf2_hmac('sha256', b'123456', salt, 100000). */
    @Test fun codeHashMatchesThePage() {
        val expected = javax.crypto.SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(
            javax.crypto.spec.PBEKeySpec("123456".toCharArray(), ByteArray(16) { salt.substring(it * 2, it * 2 + 2).toInt(16).toByte() }, 100_000, 256)
        ).encoded.joinToString("") { "%02x".format(it) }
        assertEquals(expected, AppLock.hashCode("123456", salt))
        assertTrue(AppLock.verify("123456", AppLock.Lock(expected, salt, emptySet())))
        assertFalse(AppLock.verify("123457", AppLock.Lock(expected, salt, emptySet())))
    }

    @Test fun wrongCodesAreSlowedDown() {
        assertEquals(0L, AppLock.waitAfter(4))
        assertEquals(30_000L, AppLock.waitAfter(5))
        assertEquals(900_000L, AppLock.waitAfter(40))
    }

    @Test fun lockedRubricsAreRemovedFromWidgets() {
        val s = WSnapshot(0L, null, false, true, emptyList(), emptyList(), 12.0, listOf(WMat("R1", 12.0, null)), listOf(WEval("DS", "R1", 8.0, null)),
            listOf(11.0, 12.0), listOf(WTask("Rendu", "R1", null)), WAbs(2, 1, 1, 1))
        val notes = WidgetModel.redact(s, setOf("notes"))
        assertNull(notes.avg); assertTrue(notes.matieres.isEmpty() && notes.evals.isEmpty() && notes.history.isEmpty())
        assertNotNull(notes.absences); assertEquals(1, notes.tasks.size)
        val rest = WidgetModel.redact(s, setOf("absences", "tasks"))
        assertNull(rest.absences); assertTrue(rest.tasks.isEmpty()); assertEquals(12.0, rest.avg!!, 0.0)
        assertEquals(s.copy(locked = emptySet()), WidgetModel.redact(s, emptySet()))
    }

    @Test fun unreadableIdentityIsRefusedWhenTheSessionHasAnOwner() =
        assertNotNull(AccountGuard.refusal(mapOf("session_main" to "moi@etu.uca.fr"), "session_main", null))

    @Test fun onlyOurIntentsAreObeyed() {
        assertTrue(NavToken.matches("abc", "abc"))
        assertFalse(NavToken.matches("abc", null))
        assertFalse(NavToken.matches("abc", "abd"))
        assertFalse(NavToken.matches("", ""))
    }

    @Test fun loginWindowStaysOnUniversitySites() {
        assertTrue(LoginActivity.allowedHost("ent.uca.fr"))
        assertTrue(LoginActivity.allowedHost("moodle2026.uca.fr"))
        assertTrue(LoginActivity.allowedHost("discovery.renater.fr"))
        assertFalse(LoginActivity.allowedHost("uca.fr.evil.com"))
        assertFalse(LoginActivity.allowedHost("eviluca.fr"))
        assertFalse(LoginActivity.allowedHost(null))
    }

    @Test fun forcedUpdateNeverGoesBack() {
        assertTrue(otaAcceptable(0, force = true))
        assertTrue(versionMessage("{}\r\n".toByteArray()).contentEquals(versionMessage("{}\n".toByteArray())))
        assertTrue(String(versionMessage(ByteArray(0))) == "UCA-VER-V1:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
        assertFalse(otaAcceptable(0, force = false))
        assertFalse(otaAcceptable(-1, force = true))
        assertTrue(otaAcceptable(1, force = false))
    }

    @Test fun hostOnlyCookieStaysHostOnly() {
        assertEquals("T=1; path=/cas/; secure; httponly", Sessions.restorableCookie("T=1; domain=ent.uca.fr; path=/cas/; secure; httponly"))
        assertEquals("T=1; domain=.uca.fr; path=/", Sessions.restorableCookie("T=1; domain=.uca.fr; path=/"))
    }
}
