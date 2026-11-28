package fr.edtuca.app

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.LocationManager
import android.net.Uri
import android.provider.Settings
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import androidx.fragment.app.Fragment

/**
 * Position de l'utilisateur, pour les distances des écrans Lieux et Bibliothèques.
 * Demandée seulement après son accord, gardée en mémoire le temps que l'application tourne : ni enregistrée ni envoyée.
 */
object UserPosition {
    /** [precise] faux : l'utilisateur n'a accordé que la position approximative (écart possible de plus d'un kilomètre). */
    data class Here(val lat: Double, val lon: Double, val precise: Boolean)

    var here: Here? = null
        private set

    /** Les deux ensemble : Android laisse l'utilisateur choisir « précise » ou « approximative ». */
    val PERMISSIONS = arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)

    private fun granted(ctx: Context, permission: String) = ContextCompat.checkSelfPermission(ctx, permission) == PackageManager.PERMISSION_GRANTED

    fun allowed(ctx: Context) = PERMISSIONS.any { granted(ctx, it) }

    private fun precise(ctx: Context) = granted(ctx, Manifest.permission.ACCESS_FINE_LOCATION)

    /** Autorisation retirée depuis les réglages : on oublie la position. */
    fun forgetIfRevoked(ctx: Context) { if (!allowed(ctx)) here = null }

    /** [done] reçoit null en cas de succès, sinon la raison à afficher. Rien n'est demandé sans autorisation. */
    @Suppress("MissingPermission")
    fun locate(ctx: Context, done: (String?) -> Unit) {
        if (!allowed(ctx)) { done("Position non autorisée."); return }
        val manager = ctx.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val provider = listOf("fused", LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER)
            .firstOrNull { p -> try { manager.allProviders.contains(p) && manager.isProviderEnabled(p) } catch (_: Exception) { false } }
        if (provider == null) { done("Active la localisation du téléphone."); return }
        val exact = precise(ctx)
        try {
            LocationManagerCompat.getCurrentLocation(manager, provider, null as androidx.core.os.CancellationSignal?, ContextCompat.getMainExecutor(ctx)) { found ->
                val position = found ?: try { manager.getLastKnownLocation(provider) } catch (_: SecurityException) { null }
                if (position == null) done("Position introuvable pour le moment.")
                else { here = Here(position.latitude, position.longitude, exact); done(null) }
            }
        } catch (_: Exception) { done("Position introuvable pour le moment.") }
    }

    /** Après un refus définitif, Android n'affiche plus la question : seuls les réglages permettent de revenir dessus. */
    fun explainRefusal(fragment: Fragment) {
        val activity = fragment.activity ?: return
        if (PERMISSIONS.any { fragment.shouldShowRequestPermissionRationale(it) }) {
            android.widget.Toast.makeText(activity, "Position refusée : les distances ne sont pas affichées depuis ta position.", android.widget.Toast.LENGTH_LONG).show()
            return
        }
        androidx.appcompat.app.AlertDialog.Builder(activity)
            .setTitle("Position non autorisée")
            .setMessage("Pour voir les distances, autorise la position de My UCA dans les réglages du téléphone (Autorisations, puis Position).")
            .setPositiveButton("Ouvrir les réglages") { _, _ ->
                try { activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + activity.packageName))) }
                catch (_: Exception) { }
            }
            .setNegativeButton("Fermer", null)
            .show()
    }
}
