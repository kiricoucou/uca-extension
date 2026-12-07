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
    fun onWidgetData(json: String)
    fun handleMoodleRequest(manual: Boolean)
    fun handleMoodleLogin()
    fun onMoodlePending(count: Int)
    fun onMoodleCheckpoint(json: String)
    fun onKeepScreenOn(keep: Boolean)
}

class UcaBridge(private val host: Activity, private val listener: UcaSyncRequestListener) {
    @JavascriptInterface
    fun requestSync(mode: String) {
        host.runOnUiThread { listener.handleSyncRequest(mode) }
    }

    @JavascriptInterface
    fun setKeepScreenOn(keep: Boolean) {
        host.runOnUiThread { listener.onKeepScreenOn(keep) }
    }

    /** Le filtre « Emploi du temps personnel » est décoché sans données de classe : la page demande à les récupérer. */
    @JavascriptInterface
    fun requestClass() {
        host.runOnUiThread { listener.handleClassRequest() }
    }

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
        if (count in 1..400) host.runOnUiThread { listener.onMoodlePending(count) }
    }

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
            android.widget.Toast.makeText(host, text, android.widget.Toast.LENGTH_LONG).show()
        }
    }

    /** Changements repérés par la page (emploi du temps, absences) : liste de { type, title, text }. */
    @JavascriptInterface
    fun notifyChanges(json: String) {
        host.runOnUiThread { NotifStore.postChanges(host.applicationContext, json) }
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
