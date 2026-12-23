package fr.edtuca.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import androidx.activity.result.ActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.fragment.app.Fragment
import org.json.JSONObject

/**
 * Écran Agenda = notre calendrier existant (site/index.html, copié tel
 * quel dans assets/legacy-site/), chargé dans une WebView. Le pont JS
 * (android-bridge.js + UcaBridge) reproduit exactement les messages que
 * content-bridge.js envoie dans l'extension Chrome, donc index.html n'a
 * besoin d'AUCUNE modification : même code, même logique de connexion et
 * de récupération des données, juste un transport différent (JS natif
 * Android au lieu de chrome.runtime).
 */
class AgendaFragment : Fragment(), UcaSyncRequestListener {

    companion object {
        private val DESIGN_PATH = Regex("/designs/([a-z]+)/")
        private const val ASSET_HOST = "appassets.androidplatform.net"
        private const val ASSET_PREFIX = "/assets/legacy-site/"
        private val ALLOWED_SYNC_MODES = setOf("resync", "login")
        // Partagés entre instances du fragment (recréé à chaque changement d'onglet).
        val nativeSyncExecutor: java.util.concurrent.ExecutorService =
            java.util.concurrent.Executors.newSingleThreadExecutor()
        @Volatile var lastSyncedHash: Int = 0
        @Volatile var lastAutoResyncAt: Long = 0L
        /** Panneau à ouvrir au prochain affichage de l'agenda (demandé en touchant un widget) : notes, absences, tasks. */
        @Volatile var pendingOpen: String? = null
        /** Notes à désigner d'une flèche dans le panneau Notes (notification « Nouvelle note »), tableau JSON. */
        @Volatile var pendingFocus: String? = null
    }

    private lateinit var webView: WebView

    /** Bouton « retour » : la page ferme d'abord sa fenêtre ouverte (détail d'une note) ; sinon [otherwise] est appelé. */
    fun handleBackInPage(otherwise: () -> Unit) {
        if (!::webView.isInitialized) { otherwise(); return }
        webView.evaluateJavascript("!!(window.ucaHandleBack && window.ucaHandleBack())") { handled ->
            if (handled != "true" && isAdded) otherwise()
        }
    }
    private var bridgeScript: String = ""

    private val loginLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result: ActivityResult ->
        if (result.resultCode == android.app.Activity.RESULT_OK) {
            doResync(silent = false)
        } else {
            deliver(mapOf("type" to "UCA_SYNC_RESULT", "ok" to false, "error" to "Connexion annulée"))
        }
    }

    private val moodleLoginLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result: ActivityResult ->
        // Connecté : la page relance la recherche. Fenêtre fermée avant : rien à faire.
        if (result.resultCode == android.app.Activity.RESULT_OK) deliver(mapOf("type" to "UCA_MOODLE_LOGIN_DONE"))
    }

    override fun handleMoodleRequest(manual: Boolean) {
        val ctx = context ?: return
        attachMoodle()
        // Ami : sa connexion CAS ouvre Moodle toute seule, même sans session Moodle préalable.
        UcaMoodle.scrape(ctx, manual || Sessions.isFriend(ctx), onProgress = { p ->
            deliver(mapOf("type" to "UCA_MOODLE_PROGRESS", "done" to p.optInt("done"), "total" to p.optInt("total"), "label" to p.optString("label")))
        })
    }

    private fun attachMoodle() {
        val ctx = context ?: return
        UcaMoodle.attach(ctx) { r ->
            val payload = HashMap<String, Any?>()
            for (key in r.keys()) if (!r.isNull(key)) payload[key] = r.get(key)
            payload["type"] = "UCA_MOODLE_RESULT"
            deliver(payload)
        }
    }

    override fun onMoodleCheckpoint(json: String) { UcaMoodle.checkpoint = json }

    override fun onKeepScreenOn(keep: Boolean) {
        val win = activity?.window ?: return
        if (keep) win.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else win.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    override fun handleMoodleLogin() {
        if (!isAdded) return
        val url = UcaMoodle.loginUrl()
        moodleLoginLauncher.launch(Intent(requireContext(), LoginActivity::class.java)
            .putExtra(LoginActivity.EXTRA_CAS_URL, url)
            .putExtra(LoginActivity.EXTRA_SUCCESS_HOST, Uri.parse(url).host)
            .putExtra(LoginActivity.EXTRA_SKIP_LOGIN_PAGES, true))
    }

    /** Pastille de la cloche affichée dans la page de l'agenda. */
    fun showUnread(count: Int) {
        if (isAdded && view != null) webView.evaluateJavascript("window.UCA_setUnread && window.UCA_setUnread($count)", null)
    }

    override fun onMoodlePending(count: Int) {
        val ctx = context?.applicationContext ?: return
        NotifStore.post(ctx, "note", if (count > 1) "$count notes Moodle à valider" else "1 note Moodle à valider",
            "Ouvre la fenêtre Notes de l'agenda pour la valider ou la refuser", org.json.JSONArray().put("moodle").toString())
    }

    override fun onCreateView(
        inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?
    ): View {
        val root = inflater.inflate(R.layout.fragment_agenda, container, false)
        webView = root.findViewById(R.id.webView)

        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.allowFileAccess = false
        webView.settings.allowContentAccess = false
        CookieManager.getInstance().setAcceptCookie(true)
        // addJavascriptInterface s'injecte dans toutes les frames et origines.
        // shouldOverrideUrlLoading empêche la page principale de quitter les assets ;
        // il ne couvre PAS les iframes : c'est la CSP de chaque page (default-src 'self', frame-src 'self')
        // qui empêche un iframe tiers d'être chargé. Ne pas affaiblir cette CSP.
        val bridge = UcaBridge(requireActivity(), this)
        webView.addJavascriptInterface(bridge, "AndroidUCA")

        bridgeScript = requireContext().assets.open("android-bridge.js").bufferedReader().use { it.readText() }

        // Pages mises à jour depuis GitHub (LiveUpdate : paquet signé, vérifié) : prioritaires sur celles de l'APK.
        val appCtx = requireContext().applicationContext

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(requireContext()))
            .build()

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val url = request.url
                val path = url.path ?: ""
                // Aucune page étrangère ici, même par un formulaire (POST, que shouldOverrideUrlLoading ne voit pas) ou un cadre :
                // elle recevrait le pont AndroidUCA.
                if (url.host != ASSET_HOST && (request.isForMainFrame || acceptsHtml(request))) return blockedPage()
                if (request.method == "GET" && url.host == ASSET_HOST && path.startsWith(ASSET_PREFIX)) {
                    val live = LiveUpdate.liveFile(appCtx, path.removePrefix(ASSET_PREFIX))
                    if (live != null) {
                        try { return WebResourceResponse(getMimeType(path), "UTF-8", live.inputStream()) } catch (_: Exception) {}
                    }
                }
                return assetLoader.shouldInterceptRequest(url)
            }

            // Deuxième barrière : si une autre page s'affichait quand même, le pont est retiré, puis l'agenda revient avec lui.
            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                if (url != null && url != "about:blank" && Uri.parse(url).host != ASSET_HOST) {
                    view.removeJavascriptInterface("AndroidUCA"); view.stopLoading()
                    view.post {
                        if (!isAdded) return@post
                        view.addJavascriptInterface(bridge, "AndroidUCA")
                        view.loadUrl("https://$ASSET_HOST${ASSET_PREFIX}index.html")
                    }
                }
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                // « Changer de design » dans le menu de l'agenda : même liste illustrée que dans les Préférences.
                if (request.url.host == ASSET_HOST && request.url.path == ASSET_PREFIX + "choose.html") {
                    (activity as? MainActivity)?.openSubScreen(DesignPickerFragment())
                    return true
                }
                if (request.url.scheme == "https" && request.url.host == ASSET_HOST &&
                    (request.url.path ?: "").startsWith(ASSET_PREFIX)) return false
                // Messagerie : le même écran que le bouton de l'accueil, pas le navigateur.
                if (request.url.scheme == "https" && request.url.host == UcaSync.MAIL_HOST) {
                    (activity as? MainActivity)?.openSubScreen(MailFragment())
                    return true
                }
                // Session d'un ami : Moodle, ENT, Odin... dans l'application avec SES cookies. Le navigateur du téléphone
                // ouvrirait le compte de son propriétaire.
                val ctx = context
                if (ctx != null && Sessions.isFriend(ctx) && WebPageFragment.isUca(request.url)) {
                    (activity as? MainActivity)?.openSubScreen(WebPageFragment.of(request.url.toString(), "UCA"))
                    return true
                }
                // Liens externes (Odin, etc.) : navigateur du téléphone, jamais dans cette WebView, et seulement sur un toucher.
                if (request.hasGesture() && request.url.scheme in setOf("https", "mailto", "tel")) {
                    try { startActivity(Intent(Intent.ACTION_VIEW, request.url)) } catch (_: Exception) { }
                }
                return true
            }

            // Page d'un design introuvable ou illisible : on revient au design par défaut au lieu de rester bloqué.
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: android.webkit.WebResourceError) {
                if (!request.isForMainFrame || request.url.host != ASSET_HOST) return
                val broken = DESIGN_PATH.find(request.url.path ?: "")?.groupValues?.get(1) ?: return
                if (broken == PrefsStore.DEFAULT_DESIGN) return
                val ctx = context ?: return
                PrefsStore.setDesign(ctx, PrefsStore.DEFAULT_DESIGN)
                android.widget.Toast.makeText(ctx, "Ce design ne s'ouvre pas : retour au design par défaut.", android.widget.Toast.LENGTH_LONG).show()
                view.post { if (isAdded) view.loadUrl("https://$ASSET_HOST${ASSET_PREFIX}designs/${PrefsStore.DEFAULT_DESIGN}/agenda.html") }
            }

            override fun onPageFinished(view: WebView, url: String?) {
                if (url != null && Uri.parse(url).host == ASSET_HOST) {
                    view.evaluateJavascript(bridgeScript, null)
                    if (DESIGN_PATH.containsMatchIn(url)) { pendingOpen = null; pendingFocus = null }
                    // Résultat d'une recherche terminée pendant que l'agenda était fermé : livré maintenant.
                    view.postDelayed({ if (isAdded) attachMoodle() }, 1500)
                    applyChosenDesign(view, url)
                }
            }
        }

        val demo = PrefsStore.qaDemo(requireContext())
        // Pas vidé ici : au lancement l'écran est recréé plusieurs fois de suite, et seul le dernier reste affiché.
        // La demande est oubliée quand la page de l'agenda a réellement chargé (onPageFinished).
        val open = pendingOpen?.takeIf { it in WidgetRenderer.PANELS || it == "agenda" }
        val focus = NotifStore.cleanFocus(pendingFocus).takeIf { open != null && it.isNotEmpty() }
        val query = listOfNotNull(if (demo) "demo=1" else null, open?.let { "open=$it" }, focus?.let { "focus=" + Uri.encode(it) })
            .joinToString("&").let { if (it.isEmpty()) "" else "?$it" }
        val chosen = PrefsStore.design(requireContext())?.takeIf { d -> PrefsStore.DESIGNS.any { it.id == d } }
        val startPage = if (chosen != null) "designs/$chosen/agenda.html" else "index.html"
        webView.loadUrl("https://$ASSET_HOST/assets/legacy-site/$startPage" + query)

        // Au lancement de l'écran : resync silencieuse avec cooldown de 3 min pour éviter les appels répétés.
        val now = System.currentTimeMillis()
        if (!demo && now - lastAutoResyncAt > 3 * 60 * 1000L) {
            lastAutoResyncAt = now
            doResync(silent = true)
        }

        return root
    }

    /** Si le design choisi dans les Préférences n'est pas celui affiché, on bascule l'agenda dessus (identifiant vérifié). */
    private fun applyChosenDesign(view: WebView, url: String) {
        val wanted = PrefsStore.design(requireContext()) ?: return
        val shown = DESIGN_PATH.find(url)?.groupValues?.get(1) ?: return
        if (shown == wanted) return
        view.evaluateJavascript(
            "(function(){try{var A=window.AndroidUCA,r=localStorage.getItem('uca_store')||'{}';" +
                "if(r.indexOf('uca1:')===0)r=(A&&A.secureDecrypt?A.secureDecrypt(r):'')||'';" +
                "if(r){var s=JSON.parse(r);s.uca_design='" + wanted + "';var o=JSON.stringify(s);" +
                "var e=A&&A.secureEncrypt?A.secureEncrypt(o):'';" +
                "localStorage.setItem('uca_store',e||o);}}catch(e){}" +
                "location.replace('/assets/legacy-site/designs/" + wanted + "/agenda.html'+location.search+location.hash);})()", null)
    }

    /** Appelé depuis UcaBridge quand la page demande une synchro. */
    override fun handleSyncRequest(mode: String) {
        if (mode !in ALLOWED_SYNC_MODES) return
        if (mode == "login") {
            loginLauncher.launch(Intent(requireContext(), LoginActivity::class.java))
        } else {
            doResync(silent = true, userAsked = true)
        }
    }

    private fun doResync(silent: Boolean, userAsked: Boolean = !silent) {
        if (!silent) {
            deliver(mapOf("type" to "UCA_SYNC_PROGRESS", "stage" to "resync"))
        }
        val ctx = requireContext()
        val session = Sessions.active(ctx)
        val friend = session != Sessions.MAIN
        if (friend && Sessions.cookies(ctx) == null) {
            deliver(mapOf("type" to "UCA_SYNC_RESULT", "ok" to false, "error" to Sessions.UNSUPPORTED))
            return
        }
        UcaSync.resync(ctx) { text, sessionExpired ->
            if (!isAdded || Sessions.active(ctx) != session) return@resync
            when {
                sessionExpired && friend -> {
                    // L'ami se connecte lui-même, dans son profil séparé. Jamais de repli sur le compte principal.
                    deliver(mapOf("type" to "UCA_SYNC_RESULT", "ok" to false, "silent" to silent, "error" to "Session d'un ami : cette personne doit se connecter avec son compte."))
                    if (userAsked) loginLauncher.launch(Intent(requireContext(), LoginActivity::class.java))
                }
                sessionExpired -> {
                    deliver(mapOf("type" to "UCA_SESSION_STATE", "expired" to true))
                    (requireActivity() as MainActivity).requireLogin()
                }
                text == "MAINTENANCE_ERROR" -> {
                    deliver(mapOf("type" to "UCA_SYNC_RESULT", "ok" to false, "error" to "Site Odin en maintenance. Réessayez plus tard."))
                }
                text.isNullOrBlank() || !UcaSync.containsSchedule(text) -> {
                    deliver(mapOf("type" to "UCA_SYNC_RESULT", "ok" to false, "error" to "Site Odin temporairement indisponible ou aucun emploi du temps disponible pour votre groupe."))
                    // Tenter quand même la synchronisation des notes et absences
                    syncAbsencesAndNotes(ctx)
                }
                else -> AccountGuard.check(ctx) check@{ refusal ->
                    if (!isAdded || Sessions.active(ctx) != session) return@check
                    if (refusal != null) {
                        deliver(mapOf("type" to "UCA_SYNC_RESULT", "ok" to false, "error" to refusal))
                        return@check
                    }
                    Sessions.cookies(ctx)?.flush()
                    if (!friend) {
                        PrefsStore.setLoggedIn(requireContext(), true)
                        (requireActivity() as MainActivity).clearSessionExpired()
                    }
                    deliver(mapOf("type" to "UCA_SESSION_STATE", "expired" to false))
                    deliver(mapOf("type" to "UCA_SYNC_RESULT", "ok" to true, "text" to text, "silent" to silent))
                    // Synchro complète en une seule fois : Notes + Absences + Profil étudiant
                    fetchAbsencesAndNotes(ctx)
                    if (PrefsStore.adeUrl(ctx) != null) syncClass(discover = false)
                    else if (friend && userAsked) syncClass(discover = true)
                }
            }
        }
    }

    /** Synchronise les absences, le relevé de notes et le profil étudiant en une seule opération */
    private fun syncAbsencesAndNotes(ctx: Context) {
        val session = Sessions.active(ctx)
        AccountGuard.check(ctx) { refusal ->
            if (refusal == null && isAdded && Sessions.active(ctx) == session) fetchAbsencesAndNotes(ctx)
        }
    }

    private fun fetchAbsencesAndNotes(ctx: Context) {
        val session = Sessions.active(ctx)
        // 1. Absences
        UcaSync.scrapeAbsences(ctx) { absences ->
            if (isAdded && absences != null && Sessions.active(ctx) == session) {
                deliver(mapOf("type" to "UCA_ABSENCES_RESULT", "ok" to true, "absences" to absences))
            }
        }
        // 2. Relevé de notes
        UcaSync.scrapeNotes(ctx) { releve ->
            if (isAdded && releve != null && Sessions.active(ctx) == session) {
                deliver(mapOf("type" to "UCA_NOTES_RESULT", "ok" to true, "releve" to releve))
                NotifDetect.notifyGrades(ctx, releve)
            }
        }
        // 3. Profil étudiant
        val sName = PrefsStore.studentName(ctx)
        val sId = PrefsStore.studentId(ctx)
        val sEmail = PrefsStore.studentEmail(ctx)
        val sGroup = PrefsStore.studentGroup(ctx)
        if (session == Sessions.MAIN && (sName.isNotBlank() || sId.isNotBlank())) {
            deliver(mapOf(
                "type" to "UCA_PROFILE_RESULT",
                "ok" to true,
                "name" to sName,
                "id" to sId,
                "email" to sEmail,
                "group" to sGroup
            ))
        }
    }

    /** Relevé de notes silencieux */
    private fun syncNotesQuietly() {
        val ctx = context ?: return
        syncAbsencesAndNotes(ctx)
    }

    /** Récupère l'emploi du temps de la classe (ADE) et le livre à la page, qui le lit et l'enregistre. */
    private fun syncClass(discover: Boolean) {
        val ctx = context?.applicationContext ?: return
        val session = Sessions.active(ctx)
        ClassSync.run(ctx, discover) { text, error ->
            if (!isAdded || Sessions.active(ctx) != session) return@run
            when {
                text != null -> deliver(mapOf("type" to "UCA_CLASS_ICS", "ok" to true, "text" to text))
                error == ClassSync.NEED_LOGIN -> {
                    // Session CAS perdue : fenêtre de connexion officielle visible, l'utilisateur tape ses codes lui-même.
                    deliver(mapOf("type" to "UCA_CLASS_ICS", "ok" to false, "error" to "Connecte-toi à ADE dans la fenêtre qui s'ouvre."))
                    (requireActivity() as MainActivity).openSubScreen(AdeConnectFragment())
                }
                error != null -> deliver(mapOf("type" to "UCA_CLASS_ICS", "ok" to false, "error" to error))
                else -> deliver(mapOf("type" to "UCA_CLASS_ICS", "ok" to false, "error" to "Aucun lien d'emploi du temps enregistré : utilise « Forcer la resynchronisation via ADE »."))
            }
        }
    }

    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        super.onCreate(savedInstanceState)
        parentFragmentManager.setFragmentResultListener(AdeConnectFragment.RESULT, this) { _, b -> if (b.getBoolean("ok")) { ClassSync.userRequested = true; syncClass(discover = true) } }
    }

    override fun handleClassRequest() { if (isAdded) { ClassSync.userRequested = true; syncClass(discover = true) } }

    override fun handleClassQuick() {
        if (!isAdded) return
        ClassSync.userRequested = true
        syncClass(discover = false)
    }

    override fun handleClassForce() {
        val ctx = context?.applicationContext ?: return
        PrefsStore.setAdeUrl(ctx, null)   // on oublie le lien gardé : la connexion ADE en lit un nouveau
        ClassSync.userRequested = true
        syncClass(discover = true)
    }

    override fun handleClassUrl(url: String) {
        val ctx = context?.applicationContext ?: return
        val clean = ClassSync.normalize(url) ?: return deliver(mapOf("type" to "UCA_CLASS_ICS", "ok" to false, "error" to "Adresse ADE refusée"))
        PrefsStore.setAdeUrl(ctx, clean)
        ClassSync.userRequested = true
        syncClass(discover = false)
    }

    /** Resynchronise tout de suite (après une reconnexion). */
    fun resyncNow() { if (isAdded) doResync(silent = false) }

    /** Prévient la page que la session est (ou n'est plus) expirée. */
    fun notifySessionExpired(expired: Boolean) {
        if (isAdded) deliver(mapOf("type" to "UCA_SESSION_STATE", "expired" to expired))
    }

    /** La page vient de changer de design (menu « Changer de design ») : on s'en souvient pour toute l'app. */
    override fun onDesignChanged(id: String) {
        if (isAdded) PrefsStore.setDesign(requireContext(), id)
        activity?.runOnUiThread { (activity as? MainActivity)?.placeSessionBanner() }
    }

    /** Appelé depuis UcaBridge (window.__ucaOnEvents côté JS) à chaque rendu du calendrier. */
    /** Groupes de TD / TP repérés dans les intitulés d'Odin (« Math1 : TDA », « Anglais1 : TP2 ») : les plus fréquents. */
    private fun detectGroups(ctx: android.content.Context, json: String) {
        try {
            val arr = org.json.JSONArray(json)
            val re = Regex("\\b(TD|TP)\\s?([A-Z0-9]{1,2})\\b")
            val count = HashMap<String, Int>()
            for (i in 0 until arr.length()) {
                val title = arr.optJSONObject(i)?.optString("title").orEmpty()
                for (m in re.findAll(title)) { val k = m.groupValues[1] + m.groupValues[2]; count[k] = (count[k] ?: 0) + 1 }
            }
            val td = count.filterKeys { it.startsWith("TD") }.maxByOrNull { it.value }?.key
            val tp = count.filterKeys { it.startsWith("TP") }.maxByOrNull { it.value }?.key
            val groups = listOfNotNull(td, tp)
            if (groups.isNotEmpty()) PrefsStore.setStudentProfile(ctx, group = groups.joinToString(" · "))
        } catch (_: Exception) { }
    }

    /** Résumé des données pour les widgets : gardé tel quel (JSON) puis tous les widgets posés sont redessinés. */
    override fun onWidgetData(json: String) {
        if (!isAdded || Sessions.isFriend(requireContext())) return
        val ctx = requireContext().applicationContext
        nativeSyncExecutor.execute {
            try { WidgetDataStore.save(ctx, json); WidgetRenderer.updateAll(ctx) } catch (e: Exception) { /* un widget en retard n'est pas grave */ }
        }
    }

    override fun onEventsUpdated(json: String) {
        // Les cours d'un ami n'alimentent ni le calendrier du téléphone, ni les rappels, ni les widgets.
        if (!isAdded || Sessions.isFriend(requireContext())) return
        val ctx = requireContext().applicationContext
        // render() tourne à chaque swipe et toutes les 60 s : un seul thread sérialisé
        // (sinon deux delete/insert concurrents dupliquent les cours) et rien si la liste
        // n'a pas changé.
        nativeSyncExecutor.execute {
            val events = try { UcaEvent.parseList(json) } catch (e: Exception) { return@execute }
            // Liste vide = page pas encore chargée / pas de consentement : ne jamais
            // vider le calendrier du téléphone pour ça.
            if (events.isEmpty()) return@execute
            detectGroups(ctx, json)
            val hash = events.hashCode()
            if (hash == lastSyncedHash) return@execute
            lastSyncedHash = hash
            try {
                if (PrefsStore.syncTel(ctx)) PhoneCalendarSync.sync(ctx, events)
                if (PrefsStore.notifCours(ctx)) CourseReminderScheduler.schedule(ctx, events)
                WidgetEventsStore.save(ctx, json)
                AgendaWidgetProvider.requestUpdate(ctx)
            } catch (e: Exception) { }
        }
    }

    override fun onHiddenChanged(hidden: Boolean) {
        super.onHiddenChanged(hidden)
        if (::webView.isInitialized) {
            if (hidden) webView.onPause() else webView.onResume()
        }
    }

    override fun onDestroyView() {
        activity?.window?.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        UcaMoodle.detach()
        webView.destroy()
        super.onDestroyView()
    }

    /** Livre un message JS à la page, format identique à UCA_SYNC_RESULT côté extension. */
    private fun deliver(payload: Map<String, Any?>) {
        val json = JSONObject(payload).toString()
        val escaped = JSONObject.quote(json)
        if (!isAdded) return
        requireActivity().runOnUiThread {
            if (isAdded) webView.evaluateJavascript("window.__ucaDeliver && window.__ucaDeliver($escaped)", null)
        }
    }

    fun reloadWebView() {
        if (!isAdded) return
        requireActivity().runOnUiThread {
            if (isAdded && ::webView.isInitialized) {
                webView.clearCache(false)
                val chosen = PrefsStore.design(requireContext())?.takeIf { d -> PrefsStore.DESIGNS.any { it.id == d } }
                if (chosen != null) webView.loadUrl("https://$ASSET_HOST/assets/legacy-site/designs/$chosen/agenda.html")
                else webView.reload()
            }
        }
    }

    private fun getMimeType(path: String): String {
        return when {
            path.endsWith(".html") -> "text/html"
            path.endsWith(".js") -> "application/javascript"
            path.endsWith(".css") -> "text/css"
            path.endsWith(".json") -> "application/json"
            path.endsWith(".png") -> "image/png"
            path.endsWith(".jpg") || path.endsWith(".jpeg") -> "image/jpeg"
            path.endsWith(".gif") -> "image/gif"
            path.endsWith(".svg") -> "image/svg+xml"
            path.endsWith(".webp") -> "image/webp"
            else -> "application/octet-stream"
        }
    }
}
