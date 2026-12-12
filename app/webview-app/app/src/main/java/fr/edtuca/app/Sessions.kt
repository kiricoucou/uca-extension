package fr.edtuca.app

import android.content.Context
import android.webkit.CookieManager
import android.webkit.WebView
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

/**
 * Session affichée par l'agenda (compte principal ou ami, core/sessions.js). Chaque ami a son propre profil WebView : ses
 * cookies de connexion sont séparés de ceux du compte principal. Sans cette prise en charge par le téléphone, rien n'est
 * chargé pour un ami : jamais de synchronisation avec le compte principal à sa place.
 */
object Sessions {
    const val MAIN = "session_main"
    const val UNSUPPORTED = "Compte d'un ami : mets à jour « Android System WebView » (Play Store)."
    private val ID = Regex("session_[A-Za-z0-9_]{1,40}")

    fun active(context: Context): String = PrefsStore.activeSession(context)
    fun isFriend(context: Context): Boolean = active(context) != MAIN

    fun setActive(context: Context, id: String) {
        if (ID.matches(id)) PrefsStore.setActiveSession(context, id)
    }

    private fun supported(): Boolean = WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)

    /** À appeler avant tout chargement. false = session d'ami impossible à isoler : ne rien charger. */
    fun bind(web: WebView, context: Context): Boolean {
        val id = active(context)
        if (id == MAIN) return true
        if (!supported()) return false
        return try {
            ProfileStore.getInstance().getOrCreateProfile(id)
            WebViewCompat.setProfile(web, id)
            true
        } catch (_: Exception) { false }
    }

    /** Cookies de la session affichée (null si un ami ne peut pas être isolé). */
    fun cookies(context: Context): CookieManager? {
        val id = active(context)
        if (id == MAIN) return CookieManager.getInstance()
        if (!supported()) return null
        return try { ProfileStore.getInstance().getOrCreateProfile(id).cookieManager } catch (_: Exception) { null }
    }

    /** Une session d'ami supprimée : cookies effacés, profil supprimé quand c'est possible, compte retenu oublié. Jamais le compte principal ni la session affichée. */
    fun forget(context: Context, id: String) {
        if (id == MAIN || id == active(context) || !ID.matches(id)) return
        PrefsStore.setAccountOwner(context, id, null)
        if (!supported()) return
        val store = try { ProfileStore.getInstance() } catch (_: Exception) { return }
        dropProfile(store, id)
    }

    /** Supprime le profil (cookies compris). Supprimer d'abord, sans toucher au profil : y accéder (cookies…) le déclare « en cours d'utilisation ».
     *  Si Android refuse quand même, au moins ses cookies sont effacés et la suppression est retentée au prochain démarrage. */
    private fun dropProfile(store: ProfileStore, name: String) {
        try { store.deleteProfile(name); return } catch (e: Exception) { android.util.Log.w("UcaSessions", "profil non supprimé : ${e.message}") }
        try { store.getProfile(name)?.cookieManager?.removeAllCookies(null) } catch (e: Exception) { android.util.Log.w("UcaSessions", "cookies non effacés : ${e.message}") }
    }

    /** Profils d'amis qui n'ont plus de session (suppression refusée plus tôt car le profil était encore ouvert). Fonction pure, testée. */
    fun orphanProfiles(profileNames: Collection<String>, sessionIds: Collection<String>): List<String> =
        profileNames.filter { ID.matches(it) && it != MAIN && it !in sessionIds }

    /** Liste des sessions envoyée par la page au démarrage : profils et comptes retenus des sessions disparues sont effacés. */
    fun purgeOrphans(context: Context, sessionIds: Collection<String>) {
        if (sessionIds.isEmpty() || MAIN !in sessionIds) return   // liste incomplète ou inconnue : on ne supprime rien
        val shown = active(context)
        PrefsStore.accountOwners(context).keys.filter { it != MAIN && it !in sessionIds && it != shown && !it.contains("|") }
            .forEach { PrefsStore.setAccountOwner(context, it, null) }
        if (!supported()) return
        val store = try { ProfileStore.getInstance() } catch (_: Exception) { return }
        android.util.Log.i("UcaSessions", "profils : ${store.allProfileNames} ; sessions : $sessionIds")
        orphanProfiles(store.allProfileNames, sessionIds).filter { it != shown }.forEach { name ->
            dropProfile(store, name)
        }
    }

    fun classifyCookieState(hasCookie: Boolean, knownBefore: Boolean): String = when {
        hasCookie -> "connected"
        knownBefore -> "expired"
        else -> "never"
    }

    /** État de connexion de chaque session ("connected", "expired", "never") lu sans créer de profil inutile. */
    fun cookieStatuses(context: Context, ids: List<String>): Map<String, String> {
        val owners = PrefsStore.accountOwners(context).keys
        val existingProfiles = if (supported()) {
            try { ProfileStore.getInstance().allProfileNames.toSet() } catch (_: Exception) { emptySet() }
        } else emptySet()
        val authUrls = listOf("https://ent.uca.fr/", "https://odin.iut.uca.fr/")
        val out = LinkedHashMap<String, String>()
        for (id in ids) {
            if (!ID.matches(id)) continue
            val known = owners.any { it == id || it.startsWith("$id|") }
            val cm = when {
                id == MAIN -> try { CookieManager.getInstance() } catch (_: Exception) { null }
                id in existingProfiles -> try { ProfileStore.getInstance().getProfile(id)?.cookieManager } catch (_: Exception) { null }
                else -> null
            }
            val hasCookie = cm != null && authUrls.any { u -> !cm.getCookie(u).isNullOrBlank() }
            out[id] = classifyCookieState(hasCookie, known)
        }
        return out
    }

    /** Le téléphone sait-il séparer les connexions (WebView récent) ? Demandé par la page avant de créer une session d'ami. */
    fun sessionsSupported(): Boolean = supported()

    /** Déconnexion : les connexions des amis sont fermées et leurs profils supprimés quand c'est possible. */
    fun forgetFriends() {
        if (!supported()) return
        val store = try { ProfileStore.getInstance() } catch (_: Exception) { return }
        store.allProfileNames.filter { ID.matches(it) }.forEach { name -> dropProfile(store, name) }
    }
}
