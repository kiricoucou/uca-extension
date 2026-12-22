package fr.edtuca.app

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject

/**
 * Verrou « un compte par session » : avant d'enregistrer quoi que ce soit, on lit sur Odin à qui appartient la connexion
 * (adresse @etu.uca.fr, sinon numéro étudiant). Un compte différent de celui de la session est refusé, rien n'est écrit.
 */
object AccountGuard {
    private val handler by lazy { Handler(Looper.getMainLooper()) }

    fun identity(text: String): String? =
        Regex("([A-Za-z0-9._%+-]+@etu\\.uca\\.fr)", RegexOption.IGNORE_CASE).find(text)?.value?.lowercase()
            ?: Regex("(?:N°\\s*(?:d['’])?[ée]tudiant|Num[ée]ro\\s*[ée]tudiant)\\s*:?\\s*(\\d{6,10})", RegexOption.IGNORE_CASE)
                .find(text)?.groupValues?.get(1)

    /** Message de refus, ou null si [id] peut être enregistré dans la session [session]. [owners] : session -> compte. */
    fun refusal(owners: Map<String, String>, session: String, id: String?): String? {
        val main = session == Sessions.MAIN
        if (id == null) {
            return if (!main || owners[session] != null || owners.keys.any { it != session }) "Impossible de vérifier à qui appartient ce compte : rien n'a été modifié. Réessaie." else null
        }
        val own = owners[session]
        if (own != null && own != id) return "Ce n'est pas le compte de cette session ($own attendu, $id connecté) : rien n'a été modifié. Déconnecte-toi puis reconnecte-toi avec le bon compte."
        val taken = if (main) owners.any { it.key != session && it.value == id } else owners[Sessions.MAIN] == id
        if (taken) return "Le compte connecté ($id) est celui d'une autre session : rien n'a été modifié. Déconnecte-toi puis reconnecte-toi avec le bon compte."
        return null
    }

    /** À appeler depuis le thread principal. [onDone] reçoit le message de refus, ou null si tout va bien. */
    fun check(context: Context, onDone: (String?) -> Unit) {
        val ctx = context.applicationContext
        val session = Sessions.active(ctx)
        val web = WebView(ctx)
        if (!Sessions.bind(web, ctx)) { web.destroy(); onDone(Sessions.UNSUPPORTED); return }
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        var finished = false
        fun finish(id: String?) {
            if (finished) return
            finished = true
            handler.removeCallbacksAndMessages(web)
            handler.post { web.destroy() }
            val refusal = refusal(PrefsStore.accountOwners(ctx), session, id)
            if (refusal == null && id != null) PrefsStore.setAccountOwner(ctx, session, id)
            onDone(refusal)
        }
        fun read(tries: Int) {
            if (finished) return
            web.evaluateJavascript("document.body ? document.body.innerText : ''") { raw ->
                val id = identity(try { JSONObject("{\"v\":$raw}").getString("v") } catch (_: Exception) { "" })
                if (id != null || tries <= 1) finish(id) else handler.postAtTime({ read(tries - 1) }, web, SystemClock.uptimeMillis() + 500)
            }
        }
        var started = false
        web.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView, url: String?) {
                val host = Uri.parse(url ?: return).host
                if (host == "ent.uca.fr") finish(null)
                else if (host == "odin.iut.uca.fr" && !started) { started = true; read(12) }
            }
        }
        handler.postAtTime({ finish(null) }, web, SystemClock.uptimeMillis() + 20000)
        web.loadUrl(ProfileSync.ODIN_HOME)
    }
}
