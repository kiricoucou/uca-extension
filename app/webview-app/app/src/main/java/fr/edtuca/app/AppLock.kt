package fr.edtuca.app

import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * Lecture côté natif du verrou par code réglé dans la page (core/verrou.js, clé « uca_verrou ») : les widgets, l'export des
 * données et la capture d'écran doivent le respecter. Fonctions pures (MiniJson), testées sur ordinateur.
 */
object AppLock {
    data class Lock(val hash: String, val salt: String, val rubrics: Set<String>)

    /** Verrou actif lu dans la copie des données ({ store: "…" }), ou null s'il n'y en a pas. Mêmes conditions que verrou.js. */
    fun read(backupJson: String): Lock? = try {
        val store = (MiniJson.parse(backupJson) as Map<*, *>)["store"] as String
        val v = (MiniJson.parse(store) as Map<*, *>)["uca_verrou"] as? Map<*, *>
        val hash = v?.get("hash") as? String ?: ""
        val salt = v?.get("salt") as? String ?: ""
        if (v == null || v["enabled"] != true || hash.length < 32 || salt.length < 16) null
        else Lock(hash, salt, (v["locks"] as? Map<*, *>).orEmpty().filterValues { it == true }.keys.map { it.toString() }.toSet())
    } catch (_: Exception) { null }

    /** PBKDF2-HMAC-SHA256, 100 000 tours, 32 octets (un seul bloc), comme la page. Écrit ici : absent d'Android 7. */
    fun hashCode(code: String, saltHex: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(code.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        val salt = ByteArray(saltHex.length / 2) { saltHex.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
        var u = mac.doFinal(salt + byteArrayOf(0, 0, 0, 1))
        val out = u.copyOf()
        repeat(99_999) {
            u = mac.doFinal(u)
            for (i in out.indices) out[i] = (out[i].toInt() xor u[i].toInt()).toByte()
        }
        return out.joinToString("") { "%02x".format(it) }
    }

    fun verify(code: String, lock: Lock): Boolean =
        code.isNotEmpty() && try { java.security.MessageDigest.isEqual(hashCode(code, lock.salt).toByteArray(), lock.hash.toByteArray()) } catch (_: Exception) { false }

    /** Attente après [fails] mauvais codes : rien avant 5, puis 30 s doublées, 15 min au plus (comme verrou.js). */
    fun waitAfter(fails: Int): Long = if (fails < 5) 0L else minOf(30_000L shl minOf(fails - 5, 10), 15 * 60_000L)
}
