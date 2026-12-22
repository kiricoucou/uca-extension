package fr.edtuca.app

import android.content.Context
import android.content.Intent

/**
 * MainActivity est exportée (icône de l'application) : elle n'obéit aux demandes « ouvre tel écran » ou « connecte-toi »
 * que si l'intent porte le jeton privé, que seuls nos widgets et nos notifications connaissent.
 */
object NavToken {
    private const val EXTRA = "uca_nav"
    private const val KEY = "nav_token"

    @Synchronized
    private fun token(ctx: Context): String {
        val prefs = ctx.getSharedPreferences("uca_prefs", Context.MODE_PRIVATE)
        prefs.getString(KEY, null)?.let { return it }
        val bytes = ByteArray(24).also { java.security.SecureRandom().nextBytes(it) }
        val t = bytes.joinToString("") { "%02x".format(it) }
        prefs.edit().putString(KEY, t).apply()
        return t
    }

    fun sign(ctx: Context, intent: Intent): Intent = intent.putExtra(EXTRA, token(ctx))

    fun isOurs(ctx: Context, intent: Intent): Boolean = matches(token(ctx), intent.getStringExtra(EXTRA))

    fun matches(expected: String, got: String?): Boolean =
        got != null && expected.isNotEmpty() && java.security.MessageDigest.isEqual(expected.toByteArray(), got.toByteArray())
}
