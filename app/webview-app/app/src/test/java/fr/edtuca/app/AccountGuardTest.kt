package fr.edtuca.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class AccountGuardTest {
    private val owners = mapOf("session_main" to "moi@etu.uca.fr", "session_ami" to "ami@etu.uca.fr")

    @Test fun readsTheStudentAddress() = assertEquals("jean.dupont@etu.uca.fr", AccountGuard.identity("DUPONT Jean\nAdresse mail : Jean.Dupont@etu.uca.fr"))

    @Test fun friendLoginNeverFillsTheMainSession() = assertNotNull(AccountGuard.refusal(owners, "session_main", "ami@etu.uca.fr"))

    @Test fun mainAccountNeverFillsAFriendSession() = assertNotNull(AccountGuard.refusal(mapOf("session_main" to "moi@etu.uca.fr"), "session_ami", "moi@etu.uca.fr"))

    @Test fun contaminatedMainWithoutOwnerIsRefused() =
        assertNotNull(AccountGuard.refusal(mapOf("session_ami" to "ami@etu.uca.fr"), "session_main", "ami@etu.uca.fr"))

    @Test fun rightAccountPasses() {
        assertNull(AccountGuard.refusal(owners, "session_main", "moi@etu.uca.fr"))
        assertNull(AccountGuard.refusal(owners, "session_ami", "ami@etu.uca.fr"))
    }

    @Test fun unreadableIdentityIsRefusedWithSeveralAccounts() {
        assertNotNull(AccountGuard.refusal(owners, "session_main", null))
        assertNull(AccountGuard.refusal(emptyMap(), "session_main", null))
    }
}
