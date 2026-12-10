package fr.edtuca.app

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Chiffrement des données personnelles au repos (emploi du temps, notes, absences, groupes…), en deux niveaux.
 *
 * Les données sont chiffrées en AES-256-GCM (authentifié) avec une clé de données aléatoire propre au téléphone. Cette clé
 * n'est jamais écrite en clair : elle est elle-même chiffrée par une clé non exportable de l'Android Keystore, et n'est
 * déchiffrée qu'une fois par lancement. La puce de sécurité ne traite donc que 32 octets : lui faire chiffrer tout le
 * stockage prenait plusieurs secondes à chaque écriture (StrongBox du S24 : 12 s pour 400 Ko) et figeait l'application.
 *
 * Format : "uca1:2:" + base64(IV 12 octets + texte chiffré + balise GCM). L'ancien format "uca1:" + base64 (1.4.47 et
 * 1.4.48, chiffré directement par le Keystore) reste lisible et est converti en arrière-plan au démarrage.
 */
object SecureStore {
    const val PREFIX = "uca1:"
    private const val V2 = "uca1:2:"
    private const val LEGACY_ALIAS = "uca_store_key_v1"
    private const val WRAP_ALIAS = "uca_wrap_key_v2"
    private const val FILE = "uca_secure"
    private const val DK = "dk"
    private const val IV_LEN = 12
    private const val TAG_BITS = 128

    @Volatile private var appContext: Context? = null
    @Volatile private var dataKey: SecretKey? = null

    /** À appeler au démarrage de l'application, avant toute lecture. */
    fun init(context: Context) { appContext = context.applicationContext }

    private fun keystore() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    private fun wrapKey(): SecretKey {
        (keystore().getKey(WRAP_ALIAS, null) as? SecretKey)?.let { return it }
        val spec = KeyGenParameterSpec.Builder(WRAP_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .build()
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply { init(spec) }.generateKey()
    }

    private fun seal(key: SecretKey, plain: ByteArray): String {
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key) }
        return Base64.encodeToString(c.iv + c.doFinal(plain), Base64.NO_WRAP)
    }

    private fun open(key: SecretKey, b64: String): ByteArray? {
        val raw = Base64.decode(b64, Base64.NO_WRAP)
        if (raw.size <= IV_LEN) return null
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, raw, 0, IV_LEN)) }
        return c.doFinal(raw, IV_LEN, raw.size - IV_LEN)
    }

    @Synchronized
    private fun dataKey(): SecretKey? {
        dataKey?.let { return it }
        val prefs = appContext?.getSharedPreferences(FILE, Context.MODE_PRIVATE) ?: return null
        val wrapped = prefs.getString(DK, null)
        // Clé enveloppante absente (données restaurées sur un autre téléphone) : l'ancienne clé de données est perdue.
        val bytes = if (wrapped != null && keystore().containsAlias(WRAP_ALIAS)) {
            open(wrapKey(), wrapped) ?: return null
        } else {
            ByteArray(32).also { java.security.SecureRandom().nextBytes(it) }.also {
                if (!prefs.edit().putString(DK, seal(wrapKey(), it)).commit()) return null
            }
        }
        return SecretKeySpec(bytes, "AES").also { dataKey = it }
    }

    fun isEncrypted(s: String?) = s != null && s.startsWith(PREFIX)

    /** Texte chiffré, ou null si le chiffrement est impossible (l'appelant décide alors de ne rien écrire en clair de sensible). */
    fun encrypt(plain: String): String? = try {
        dataKey()?.let { V2 + seal(it, plain.toByteArray(Charsets.UTF_8)) }
    } catch (_: Exception) { null }

    /** Texte clair, ou null si le contenu est altéré, ou si la clé a disparu (restauration, réinitialisation). */
    fun decrypt(blob: String): String? = try {
        val bytes = if (blob.startsWith(V2)) dataKey()?.let { open(it, blob.removePrefix(V2)) }
        else (keystore().getKey(LEGACY_ALIAS, null) as? SecretKey)?.let { open(it, blob.removePrefix(PREFIX)) }
        bytes?.let { String(it, Charsets.UTF_8) }
    } catch (_: Exception) { null }

    /** Clair ou chiffré, selon le contenu : lit aussi les anciennes données non chiffrées. */
    fun readable(s: String?): String? = if (s == null) null else if (isEncrypted(s)) decrypt(s) else s

    /** Convertit les préférences encore à l'ancien format (lent) : une valeur modifiée entre-temps n'est pas touchée. */
    fun migrateLegacy(context: Context) {
        val files = java.io.File(context.applicationInfo.dataDir, "shared_prefs").list() ?: return
        for (file in files) {
            val prefs = context.getSharedPreferences(file.removeSuffix(".xml"), Context.MODE_PRIVATE)
            for ((name, value) in prefs.all) {
                if (value !is String || !value.startsWith(PREFIX) || value.startsWith(V2)) continue
                val next = decrypt(value)?.let { encrypt(it) } ?: continue
                if (prefs.getString(name, null) == value) prefs.edit().putString(name, next).apply()
            }
        }
    }
}
