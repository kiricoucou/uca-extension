package fr.edtuca.app

import android.app.Activity
import android.webkit.JavascriptInterface

/**
 * Pont exposé à la page web (window.AndroidUCA depuis android-bridge.js).
 * Équivalent natif de chrome.runtime.sendMessage côté extension.
 */
interface UcaSyncRequestListener {
    fun handleSyncRequest(mode: String)
    fun onEventsUpdated(json: String)
    fun onDesignChanged(id: String)
    fun handleClassRequest()
    fun handleClassUrl(url: String)
    fun handleClassQuick()
    fun handleClassForce()
    fun onWidgetData(json: String)
    fun handleMoodleRequest(manual: Boolean)
    fun handleMoodleLogin()
    fun onMoodlePending(count: Int)
    fun onMoodleCheckpoint(json: String)
    fun onKeepScreenOn(keep: Boolean)
}

class UcaBridge(private val host: Activity, private val listener: UcaSyncRequestListener) {
    /** core/sessions.js : compte affiché. Écrit tout de suite (pas de runOnUiThread) pour précéder les messages suivants de la page. */
    @JavascriptInterface
    fun setActiveSession(id: String) { Sessions.setActive(host.applicationContext, id) }

    /** core/sessions.js : sessions existantes au démarrage (JSON : liste d'identifiants). Les profils des autres sont supprimés. */
    @JavascriptInterface
    fun syncSessionIds(json: String) {
        val ids = try { org.json.JSONArray(json).let { a -> (0 until a.length()).map { a.getString(it) } } } catch (_: Exception) { return }
        // ProfileStore (liste, suppression) ne s'utilise que depuis le thread principal.
        host.runOnUiThread { Sessions.purgeOrphans(host.applicationContext, ids) }
    }

    /** core/sessions.js : false = « Android System WebView » trop ancien pour une session d'ami (message avant la création). */
    /** Langue de l'agenda embarqué (core/lang.js) : la même que celle des écrans natifs. */
    @JavascriptInterface
    fun language(): String = Lang.choice().let { if (it == "auto") Lang.current() else it }

    @JavascriptInterface
    fun sessionsSupported(): Boolean = Sessions.sessionsSupported()

    /** Session d'ami supprimée : sa connexion (profil WebView) et le compte retenu pour elle sont effacés. */
    @JavascriptInterface
    fun forgetSession(id: String) { host.runOnUiThread { Sessions.forget(host.applicationContext, id) } }

    /** core/verrou.js, « Tout supprimer » avec un verrou actif : efface tout, connexions UCA comprises. false si impossible ici. */
    @JavascriptInterface
    fun wipeEverything(): Boolean {
        val main = host as? MainActivity ?: return false
        main.runOnUiThread { main.wipeEverything() }
        return true
    }

    @JavascriptInterface
    fun promoteSession(id: String) { host.runOnUiThread { Sessions.promote(host.applicationContext, id) } }

    /** État de connexion de chaque session (profils WebView) au format JSON { id: "connected" | "expired" | "never" }. */
    @JavascriptInterface
    fun sessionCookieStatuses(idsJson: String): String {
        val ids = try {
            val arr = org.json.JSONArray(idsJson)
            (0 until minOf(arr.length(), 40)).mapNotNull { arr.optString(it).takeIf { s -> s.isNotBlank() } }
        } catch (_: Exception) { return "{}" }
        if (ids.isEmpty()) return "{}"
        val latch = java.util.concurrent.CountDownLatch(1)
        var result = "{}"
        host.runOnUiThread {
            try {
                result = org.json.JSONObject(Sessions.cookieStatuses(host.applicationContext, ids)).toString()
            } catch (_: Exception) { result = "{}" }
            finally { latch.countDown() }
        }
        try { latch.await(2, java.util.concurrent.TimeUnit.SECONDS) } catch (_: Exception) {}
        return result
    }

    @JavascriptInterface
    fun requestSync(mode: String) {
        host.runOnUiThread { listener.handleSyncRequest(mode) }
    }

    @JavascriptInterface
    fun setKeepScreenOn(keep: Boolean) {
        host.runOnUiThread { listener.onKeepScreenOn(keep) }
    }

    /** Le filtre « Emploi du temps personnel » est décoché sans données de classe : la page demande à les récupérer. */
    /** Lien iCalendar saisi à la main (Filtres > classe) : refusé s'il n'est pas un export edt.uca.fr. */
    @JavascriptInterface
    fun setClassUrl(url: String) {
        host.runOnUiThread { listener.handleClassUrl(url) }
    }

    /** Numéro de projet ADE saisi à la main (année universitaire). */
    @JavascriptInterface
    fun setAdeProject(project: Int) {
        if (project in 1..999) PrefsStore.setAdeProject(host.applicationContext, project)
    }

    /** « Synchroniser » : requête directe au lien ICS déjà gardé, sans connexion à ADE. */
    @JavascriptInterface
    fun syncClassQuick() { host.runOnUiThread { listener.handleClassQuick() } }

    /** « Forcer la resynchronisation via ADE » : oublie le lien gardé, repasse par la connexion ADE. */
    @JavascriptInterface
    fun forceClassResync() { host.runOnUiThread { listener.handleClassForce() } }

    @JavascriptInterface
    fun requestClass() {
        host.runOnUiThread { listener.handleClassRequest() }
    }

    /** Formation choisie dans la liste : l'adresse d'export est déjà construite. */
    /** Lecture d'un export ADE pour la détection de la formation (la page ne peut pas le lire elle-même : CORS). */
    @JavascriptInterface
    fun onDesignChanged(id: String) {
        host.runOnUiThread { listener.onDesignChanged(id) }
    }

    /** Résumé des données pour les widgets de l'écran d'accueil (core/widgets.js, snapshot). */
    @JavascriptInterface
    fun onWidgetData(json: String) {
        host.runOnUiThread { listener.onWidgetData(json) }
    }

    /** Recherche des notes sur Moodle (UcaMoodle.kt) ; le résultat revient par un message UCA_MOODLE_RESULT. */
    @JavascriptInterface
    fun requestMoodle(manual: Boolean) {
        host.runOnUiThread { listener.handleMoodleRequest(manual) }
    }

    /** Point de reprise d'une recherche interrompue (taille bornée), donné avant requestMoodle. */
    @JavascriptInterface
    fun setMoodleCheckpoint(json: String) {
        if (json.length <= 2_000_000) host.runOnUiThread { listener.onMoodleCheckpoint(json) }
    }

    @JavascriptInterface
    fun requestMoodleLogin() {
        host.runOnUiThread { listener.handleMoodleLogin() }
    }

    /** La page a trouvé de nouvelles notes à valider : notification de l'application. */
    @JavascriptInterface
    fun notifyMoodle(count: Int) {
        if (count in 1..400 && !Sessions.isFriend(host)) host.runOnUiThread { listener.onMoodlePending(count) }
    }

    /** Chiffrement du stockage de la page (SecureStore.kt) : clé dans le Keystore, jamais lisible par la page. */
    @JavascriptInterface
    fun secureEncrypt(plain: String): String = SecureStore.encrypt(plain) ?: ""

    @JavascriptInterface
    fun secureDecrypt(blob: String): String = SecureStore.decrypt(blob) ?: ""

    /** Garde des données (UserBackup.kt). Appels synchrones : la restauration doit finir avant que la page lise ses données. */
    @JavascriptInterface
    fun saveBackup(json: String) {
        UserBackup.save(host.applicationContext, json)
    }

    @JavascriptInterface
    fun loadBackup(): String = UserBackup.load(host.applicationContext)

    /** Fichier de sauvegarde choisi dans les Préférences, à fusionner par la page. */
    @JavascriptInterface
    fun pendingImport(): String = UserBackup.pendingImport(host.applicationContext)

    @JavascriptInterface
    fun finishImport(ok: Boolean, message: String) {
        UserBackup.finishImport(host.applicationContext)
        host.runOnUiThread {
            val text = if (ok) "Sauvegarde restaurée." else "Restauration impossible : ${message.take(160)}"
            Lang.toast(host, text, android.widget.Toast.LENGTH_LONG).show()
        }
    }

    /** Changements repérés par la page (emploi du temps, absences) : liste de { type, title, text }. */
    @JavascriptInterface
    fun notifyChanges(json: String) {
        if (!Sessions.isFriend(host)) host.runOnUiThread { NotifStore.postChanges(host.applicationContext, json) }
    }

    @JavascriptInterface
    fun unreadCount(): Int = NotifStore.unread(host.applicationContext)

    @JavascriptInterface
    fun openNotifications() {
        host.runOnUiThread { (host as? MainActivity)?.openSubScreen(NotificationsFragment()) }
    }

    @JavascriptInterface
    fun onEventsUpdated(json: String) {
        host.runOnUiThread { listener.onEventsUpdated(json) }
    }
}
