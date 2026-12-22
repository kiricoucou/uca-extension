package fr.edtuca.app

import android.content.Context
import android.webkit.CookieManager
import android.webkit.WebView
import androidx.webkit.CookieManagerCompat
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
        if (!ID.matches(id) || id == active(context)) return
        PrefsStore.setActiveSession(context, id)
        UcaMoodle.reset()   // une recherche en cours appartient à l'ancien compte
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

    /** Échange le compte principal et une session d'ami (propriétaire retenu + cookies UCA, attributs compris). */
    fun promote(context: Context, id: String) {
        if (id == MAIN || !ID.matches(id)) return
        val owners = PrefsStore.accountOwners(context)
        val oldMainOwner = owners[MAIN]
        val oldFriendOwner = owners[id]
        PrefsStore.setAccountOwner(context, MAIN, oldFriendOwner)
        PrefsStore.setAccountOwner(context, id, oldMainOwner)
        PrefsStore.setActiveSession(context, MAIN)
        UcaMoodle.reset()
        if (!supported()) return
        val mainCm = try { CookieManager.getInstance() } catch (_: Exception) { return }
        val friendCm = try { ProfileStore.getInstance().getOrCreateProfile(id).cookieManager } catch (_: Exception) { return }
        val urls = listOf(
            "https://ent.uca.fr/",
            "https://ent.uca.fr/cas/",
            "https://odin.iut.uca.fr/",
            "https://moodle.uca.fr/",
            "https://mail.uca.fr/",
            "https://edt.uca.fr/",
            "https://uca.fr/"
        ) + UcaMoodle.bases().map { "$it/" }
        // Sans le détail des cookies (vieux WebView), on ne les recopie pas : ils perdraient HttpOnly et leur chemin.
        // Les deux connexions sont alors fermées, chaque compte se reconnecte.
        fun read(cm: CookieManager): List<Pair<String, String>> =
            if (!WebViewFeature.isFeatureSupported(WebViewFeature.GET_COOKIE_INFO)) emptyList()
            else try { urls.flatMap { u -> CookieManagerCompat.getCookieInfo(cm, u).map { u to restorableCookie(it) } } } catch (_: Exception) { emptyList() }
        val fromMain = read(mainCm)
        val fromFriend = read(friendCm)
        fun replace(cm: CookieManager, cookies: List<Pair<String, String>>) {
            // Tout est effacé d'abord : aucun cookie de l'ancien compte ne reste, quel que soit son chemin.
            cm.removeAllCookies {
                cookies.forEach { (u, c) -> cm.setCookie(u, c) }
                cm.flush()
            }
        }
        replace(mainCm, fromFriend)
        replace(friendCm, fromMain)
    }

    /** Ligne « Set-Cookie » à réécrire : un cookie d'hôte reste un cookie d'hôte (Domain sans point retiré). Pure, testée. */
    fun restorableCookie(info: String): String = info.split(";").map { it.trim() }.filterIndexed { i, part ->
        i == 0 || !(part.startsWith("domain=", ignoreCase = true) && !part.substringAfter("=").startsWith("."))
    }.joinToString("; ")

    /** Déconnexion : les connexions des amis sont fermées et leurs profils supprimés quand c'est possible. */
    fun forgetFriends() {
        if (!supported()) return
        val store = try { ProfileStore.getInstance() } catch (_: Exception) { return }
        store.allProfileNames.filter { ID.matches(it) }.forEach { name -> dropProfile(store, name) }
    }
}
