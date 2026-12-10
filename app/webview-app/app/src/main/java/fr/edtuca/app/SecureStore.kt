package fr.edtuca.app

import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Chiffrement des données personnelles au repos (emploi du temps, notes, absences, groupes…).
 *
 * AES-256-GCM (chiffrement authentifié : une donnée modifiée est refusée). La clé est créée dans l'Android Keystore
 * (puce de sécurité StrongBox quand le téléphone en a une), marquée non exportable : ni l'app ni un attaquant qui copie
 * les fichiers ne peut la lire, et elle ne quitte jamais le téléphone. Un vecteur d'initialisation aléatoire neuf à chaque
 * écriture. Format : "uca1:" + base64(IV 12 octets + texte chiffré + balise GCM).
 */
object SecureStore {
    const val PREFIX = "uca1:"
    private const val ALIAS = "uca_store_key_v1"
    private const val IV_LEN = 12
    private const val TAG_BITS = 128

    @Volatile
    private var cachedKey: SecretKey? = null

    @Synchronized
    private fun key(): SecretKey {
        cachedKey?.let { return it }
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { cachedKey = it; return it }
        fun spec(strongBox: Boolean) = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .apply { if (strongBox && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) setIsStrongBoxBacked(true) }
            .build()
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        return try { gen.init(spec(true)); gen.generateKey() } catch (_: Exception) { gen.init(spec(false)); gen.generateKey() }.also { cachedKey = it }
    }

    fun isEncrypted(s: String?) = s != null && s.startsWith(PREFIX)

    /** Texte chiffré, ou null si le chiffrement est impossible (l'appelant décide alors de ne rien écrire en clair de sensible). */
    fun encrypt(plain: String): String? = try {
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        PREFIX + Base64.encodeToString(c.iv + c.doFinal(plain.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP)
    } catch (_: Exception) { null }

    /** Texte clair, ou null si le contenu est altéré, ou si la clé a disparu (restauration, réinitialisation). */
    fun decrypt(blob: String): String? = try {
        val raw = Base64.decode(blob.removePrefix(PREFIX), Base64.NO_WRAP)
        if (raw.size <= IV_LEN) null else {
            val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(TAG_BITS, raw, 0, IV_LEN)) }
            String(c.doFinal(raw, IV_LEN, raw.size - IV_LEN), Charsets.UTF_8)
        }
    } catch (_: Exception) { null }

    /** Clair ou chiffré, selon le contenu : lit aussi les anciennes données non chiffrées. */
    fun readable(s: String?): String? = if (s == null) null else if (isEncrypted(s)) decrypt(s) else s
}
