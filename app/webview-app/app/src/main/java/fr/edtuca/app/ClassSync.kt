package fr.edtuca.app

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.Calendar
import java.util.concurrent.Executors

/**
 * Emploi du temps de toute la classe (ADE, edt.uca.fr), comme dans l'extension : le planning de l'utilisateur
 * (/direct/myplanning.jsp?projectId=N) montre déjà toute la classe, et ADE y génère le lien iCalendar (« Exporter » > « Générer
 * URL »). Une WebView invisible ouvre la page avec la session de l'app et lit ce lien ; il est gardé (aucun jeton : seulement des
 * numéros de ressources), puis chaque synchro télécharge l'export en HTTPS, sans connexion ni cookie. L'app ne lit ni ne copie
 * aucun cookie, et ne garde aucune liste de formations.
 */
object ClassSync {
    const val NEED_LOGIN = "Connexion à ADE requise"
    const val ADE_CAS = "https://ent.uca.fr/cas/login?service=http%3A%2F%2Fedt.uca.fr%2Fdirect%2Fmyplanning.jsp"
    const val DESKTOP_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
    /** Projet ADE de l'année (2026-2027) ; les deux suivants sont essayés si l'année a changé. À passer à 5 pour 2027-2028. */
    const val ADE_PROJECT_ID = 4
    private const val ADE_HOST = "edt.uca.fr"
    private const val ADE_PATH = "/jsp/custom/modules/plannings/anonymous_cal.jsp"
    private val handler = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()
    @Volatile private var running = false

    /** Progression affichée par l'app (halo bleu + carte « en direct ») : pct 0-100, -1 = masquer. */
    @Volatile var progressListener: ((Int, String?) -> Unit)? = null
    /** Vrai seulement quand l'utilisateur vient de demander l'emploi du temps de la classe : les rafraîchissements automatiques restent invisibles. */
    @Volatile var userRequested = false
    fun report(pct: Int, msg: String? = null) {
        if (!userRequested) return
        if (pct < 0 || pct >= 100) userRequested = false
        handler.post { progressListener?.invoke(pct, msg) }
    }

    /** Garde seulement ressources / projet / configuration ; refuse toute autre adresse (même règle que core/ade.js). */
    fun normalize(raw: String?): String? {
        val u = try { android.net.Uri.parse(raw?.trim() ?: return null) } catch (_: Exception) { return null }
        if (u.scheme != "https" || u.host != ADE_HOST || u.path != ADE_PATH) return null
        val resources = u.getQueryParameter("resources") ?: return null
        val project = u.getQueryParameter("projectId") ?: return null
        val cfg = u.getQueryParameter("displayConfigId")
        if (!Regex("\\d+(,\\d+){0,30}").matches(resources) || !Regex("\\d{1,6}").matches(project)) return null
        if (cfg != null && !Regex("\\d{1,6}").matches(cfg)) return null
        return "https://$ADE_HOST$ADE_PATH?resources=$resources&projectId=$project&calType=ical" + (if (cfg != null) "&displayConfigId=$cfg" else "")
    }

    // Exécuté DANS la page ADE (même logique que adePageDiscover de background.js) ; le résultat est lu ensuite dans window.__ucaAde.
    // La barre d'outils (imprimer, exporter, flux, config) est repérée par sa forme (un groupe de boutons-icônes proches,
    // l'export étant le deuxième), pas par sa position : elle change selon la page (myplanning.jsp vs index.jsp).
    const val DISCOVER_JS = """
        (function () {
          if (window.__ucaAdeStarted) return; window.__ucaAdeStarted = true; window.__ucaAde = null;
          (async function () {
            var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
            var until = async function (fn, ms) { var end = Date.now() + ms; while (Date.now() < end) { var v = fn(); if (v) return v; await sleep(250); } return null; };
            var visible = function (e) { return !!e && !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length); };
            var byText = function (re) { return [].slice.call(document.querySelectorAll('button')).filter(function (b) { return re.test(b.textContent || '') && visible(b); })[0]; };
            var close = async function () { var b = byText(/^(Fermer|Annuler|Ok)${'$'}/i); if (b) { b.click(); await sleep(300); } };
            var noResource = function () { return /sélectionner une ressource/i.test(document.body.innerText || ''); };
            var toolbarGroup = function () {
              var icons = [].slice.call(document.querySelectorAll('table.x-btn.x-btn-icon')).filter(visible)
                .map(function (t) { return { t: t, r: t.getBoundingClientRect() }; })
                .sort(function (a, b) { return a.r.left - b.r.left || a.r.top - b.r.top; });
              for (var i = 0; i < icons.length; i++) {
                var groupe = [icons[i]];
                for (var j = i + 1; j < icons.length; j++) {
                  var prev = groupe[groupe.length - 1].r, cur = icons[j].r;
                  if (Math.abs(cur.top - prev.top) < 10 && cur.left - prev.left < 60) groupe.push(icons[j]); else break;
                }
                if (groupe.length >= 2) return groupe.map(function (g) { return g.t; });
              }
              return null;
            };
            var bar = await until(toolbarGroup, 25000);
            if (!bar) { window.__ucaAde = { error: 'barre introuvable' }; return; }
            var failed = function () { return /call failed on the server/i.test(document.body.innerText || ''); };
            var findLink = function () {
              var a = [].slice.call(document.querySelectorAll('a')).filter(function (x) { return /anonymous_cal/.test(x.href); })[0];
              var raw = a ? a.href : null;
              if (!raw) { var i = [].slice.call(document.querySelectorAll('input,textarea')).filter(function (x) { return /anonymous_cal/.test(x.value || ''); })[0]; raw = i ? i.value : null; }
              if (!raw) { var m = /(?:https?|webcals?):\/\/[^\s"'<>]*anonymous_cal\.jsp[^\s"'<>]*/.exec(document.body.innerText || ''); raw = m ? m[0] : null; }
              return raw ? raw.trim().replace(/^webcals?:/i, 'https:') : null;
            };
            var rssLink = async function () {
              var t = bar[2]; var btn = t && t.querySelector('button'); if (!btn) return null;
              var captured = null; var realOpen = window.open;
              window.open = function (u) { captured = String(u); return null; };
              try {
                btn.click();
                var ok = await until(function () { return (/Flux RSS/i.test(document.body.innerText || '') && byText(/^Ok${'$'}/i)) || (noResource() ? 'x' : null) || (failed() ? 'e' : null); }, 4000);
                if (ok === 'x' || ok === 'e') { await close(); return ok; }
                if (!ok) return null;
                ok.click();
                var got = await until(function () { return captured || (noResource() ? 'x' : null) || (failed() ? 'e' : null); }, 8000);
                if (got === 'x' || got === 'e') { await close(); return got; }
                if (!got) { var cancel = byText(/^Annuler${'$'}/i); if (cancel) cancel.click(); return null; }
                var u = new URL(got, 'https://edt.uca.fr/'), res = u.searchParams.get('resources'), pid = u.searchParams.get('projectId');
                if (!/^\d+(,\d+){0,30}${'$'}/.test(res || '') || !/^\d{1,6}${'$'}/.test(pid || '')) return null;
                return 'https://edt.uca.fr/jsp/custom/modules/plannings/anonymous_cal.jsp?resources=' + res + '&projectId=' + pid + '&calType=ical';
              } finally { window.open = realOpen; }
            };
            var order = [bar[1], bar[3]].filter(function (x) { return !!x; });
            for (var essai = 1; essai <= 3; essai++) {
              var viaRss = await rssLink();
              if (viaRss === 'x') { window.__ucaAde = { error: 'ressource' }; return; }
              if (typeof viaRss === 'string' && viaRss.indexOf('https://') === 0) { window.__ucaAde = { href: viaRss }; return; }
              for (var i = 0; i < order.length; i++) {
                var btn = order[i].querySelector('button'); if (!btn) continue;
                btn.click();
                var gen = await until(function () { return findLink() || byText(/Générer URL/i) || (noResource() ? 'x' : null) || (failed() ? 'e' : null); }, 2500);
                if (gen === 'x') { await close(); window.__ucaAde = { error: 'ressource' }; return; }
                if (gen === 'e') { await close(); break; }
                if (!gen) { await close(); continue; }
                if (typeof gen === 'string') { await close(); window.__ucaAde = { href: gen }; return; }
                gen.click();
                var a = await until(function () { return findLink() || (noResource() ? 'x' : null) || (failed() ? 'e' : null); }, 8000);
                if (a === 'x') { await close(); window.__ucaAde = { error: 'ressource' }; return; }
                if (a === 'e') { await close(); break; }
                await close();
                if (a) { window.__ucaAde = { href: a }; return; }
              }
              await sleep(1500 * essai);
            }
            window.__ucaAde = { error: 'export introuvable' };
          })();
        })();
    """

    /** Le CAS renvoie vers http://edt.uca.fr/… : Android refuse le trafic non chiffré, on passe la même adresse en https. */
    fun upgradeHttp(view: WebView, request: android.webkit.WebResourceRequest): Boolean {
        val u = request.url
        if (u.scheme == "http" && u.host == ADE_HOST) { view.loadUrl(u.buildUpon().scheme("https").build().toString()); return true }
        return false
    }

    /**
     * Télécharge un export ADE de façon stricte : https seul vers edt.uca.fr (certificat vérifié par le système), aucune
     * redirection suivie, ni cookie, ni cache, ni Referer ; lecture bornée à 6 Mo ; contenu vérifié. Lève une exception sinon.
     */
    private fun secureGet(address: String): String {
        var last: java.io.IOException? = null
        for (essai in 1..3) {   // ADE renvoie parfois une erreur 5xx passagère : 3 essais, puis on abandonne
            try { return secureGetOnce(address) } catch (e: ServerBusy) { last = e; if (essai < 3) Thread.sleep(1500L * essai) }
        }
        throw last ?: java.io.IOException("ADE injoignable")
    }

    private class ServerBusy(message: String) : java.io.IOException(message)

    private fun secureGetOnce(address: String): String {
        val u = URL(address)
        require(u.protocol == "https" && u.host == ADE_HOST && u.path == ADE_PATH && u.port == -1 && u.userInfo == null) { "adresse refusée" }
        val conn = (u.openConnection() as javax.net.ssl.HttpsURLConnection).apply {
            connectTimeout = 10000; readTimeout = 30000
            instanceFollowRedirects = false; useCaches = false
            setRequestProperty("User-Agent", "MyUCA-App"); setRequestProperty("Cache-Control", "no-cache")
        }
        try {
            if (conn.responseCode >= 500) throw ServerBusy("ADE a répondu ${conn.responseCode}")
            if (conn.responseCode !in 200..299) throw java.io.IOException("ADE a répondu ${conn.responseCode}")
            val max = 6_000_000
            val out = StringBuilder()
            conn.inputStream.bufferedReader().use { r ->
                val buf = CharArray(8192)
                while (true) { val n = r.read(buf); if (n < 0) break; out.append(buf, 0, n); if (out.length > max) throw java.io.IOException("Réponse ADE trop grande") }
            }
            val body = out.toString()
            if (!body.contains("BEGIN:VCALENDAR")) throw java.io.IOException("Réponse ADE inattendue")
            return body
        } finally { conn.disconnect() }
    }

    private fun pad(n: Int) = n.toString().padStart(2, '0')

    private fun rangeUrl(base: String): String {
        val now = Calendar.getInstance()
        val year = if (now.get(Calendar.MONTH) >= Calendar.SEPTEMBER) now.get(Calendar.YEAR) else now.get(Calendar.YEAR) - 1
        val last = Calendar.getInstance().apply { add(Calendar.DAY_OF_YEAR, 150) }
        val lastDate = "${last.get(Calendar.YEAR)}-${pad(last.get(Calendar.MONTH) + 1)}-${pad(last.get(Calendar.DAY_OF_MONTH))}"
        return "$base&firstDate=$year-09-01&lastDate=$lastDate"
    }

    /** Télécharge l'export iCalendar (sans cookie) ; [onDone] rappelé sur le thread principal avec le texte ou une erreur. */
    private fun download(base: String, onDone: (text: String?, error: String?) -> Unit) {
        report(85, "Téléchargement de l'emploi du temps de la classe…")
        io.execute {
            var text: String? = null
            var error: String? = null
            try {
                text = secureGet(rangeUrl(base))
            } catch (e: java.io.IOException) { error = if (e.message?.startsWith("ADE a") == true || e.message?.startsWith("Réponse") == true) e.message else "ADE injoignable"
            } catch (e: Exception) { error = "ADE injoignable" }
            if (text != null) report(100, "Emploi du temps de la classe récupéré") else report(-1)
            handler.post { onDone(text, error) }
        }
    }

    /**
     * Relit l'export de la classe. Sans adresse enregistrée, [discover] = true ouvre ton planning ADE avec la session de l'app
     * pour y lire le lien (sinon on ne tente rien). [onResult] : (texte iCalendar, null) ou (null, message d'erreur) ;
     * (null, null) = rien à faire.
     */
    fun run(context: Context, discover: Boolean, onResult: (text: String?, error: String?) -> Unit) {
        val ctx = context.applicationContext
        if (running) { onResult(null, null); return }   // une récupération est déjà en cours : elle pilote l'affichage
        val known = normalize(PrefsStore.adeUrl(ctx))
        if (known != null) {
            running = true
            report(20, "Lecture de l'export ADE…")
            download(known) { text, error -> running = false; onResult(text, error) }   // export public : aucune connexion
            return
        }
        if (!PrefsStore.isLoggedIn(ctx) || PrefsStore.qaDemo(ctx)) { report(-1); onResult(null, null); return }
        val session = Sessions.active(ctx)
        if (!discover || (session == Sessions.MAIN && PrefsStore.sessionExpired(ctx))) { report(-1); onResult(null, if (discover) "Session expirée : reconnecte-toi puis réessaie." else null); return }
        running = true
        report(5, "Ouverture de ton planning ADE…")
        discoverLink(ctx) { url, error ->
            if (url == null || Sessions.active(ctx) != session) { running = false; report(-1); onResult(null, error); return@discoverLink }
            PrefsStore.setAdeUrl(ctx, url)
            report(75, "Lien de la classe trouvé")
            download(url) { text, err -> running = false; onResult(text, err) }
        }
    }

    /** Ouvre myplanning.jsp?projectId=N (un projet après l'autre) et lit le lien iCalendar généré par la page. */
    private fun discoverLink(ctx: Context, onDone: (url: String?, error: String?) -> Unit) {
        val first = PrefsStore.adeProject(ctx)
        val projects = listOf(first, first + 1, first + 2)
        val web = WebView(ctx)
        if (!Sessions.bind(web, ctx)) { web.destroy(); onDone(null, Sessions.UNSUPPORTED); return }
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        android.webkit.CookieManager.getInstance().setAcceptCookie(true)
        // ADE détecte le mobile : on se présente comme un navigateur de bureau, avec une vraie taille d'écran (la barre d'outils
        // d'ADE est cherchée en haut à droite de la page ; sans dimensions la WebView invisible ne la dessine pas).
        web.settings.userAgentString = DESKTOP_UA
        web.settings.useWideViewPort = true
        web.settings.loadWithOverviewMode = true
        web.measure(android.view.View.MeasureSpec.makeMeasureSpec(1400, android.view.View.MeasureSpec.EXACTLY), android.view.View.MeasureSpec.makeMeasureSpec(900, android.view.View.MeasureSpec.EXACTLY))
        web.layout(0, 0, 1400, 900)
        var finished = false
        var index = 0
        var started = 0L
        val finish = { url: String?, error: String? ->
            if (!finished) {
                finished = true
                handler.removeCallbacksAndMessages(web); handler.post { web.destroy() }
                onDone(url, error)
            }
        }
        fun loadProject() { started = android.os.SystemClock.uptimeMillis(); web.evaluateJavascript("window.__ucaAde=null;window.__ucaAdeStarted=false", null); web.loadUrl("https://edt.uca.fr/direct/myplanning.jsp?projectId=${projects[index]}") }
        fun nextProject(reason: String) {
            if (index + 1 < projects.size) { index++; report(30 + index * 15, "Projet suivant…"); loadProject() }
            else finish(null, reason)
        }
        fun poll() {
            if (finished) return
            web.evaluateJavascript("(function(){return window.__ucaAde ? JSON.stringify(window.__ucaAde) : '';})()") { raw ->
                val s = try { JSONObject("{\"v\":$raw}").getString("v") } catch (_: Exception) { "" }
                val res = try { if (s.isNotEmpty()) JSONObject(s) else null } catch (_: Exception) { null }
                val url = normalize(res?.optString("href"))
                val elapsed = android.os.SystemClock.uptimeMillis() - started
                when {
                    url != null -> { finish(url, null); return@evaluateJavascript }
                    res != null -> { nextProject(res.optString("error").ifBlank { "Lien de la classe introuvable dans ton planning ADE" }); if (finished) return@evaluateJavascript }
                    elapsed > 60000 -> { nextProject("Lecture du planning ADE : délai dépassé"); if (finished) return@evaluateJavascript }
                }
                if (res == null || !finished) handler.postDelayed({ poll() }, 1000)
            }
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: android.webkit.WebResourceRequest) = upgradeHttp(view, request)
            override fun onPageFinished(view: WebView, url: String?) {
                val u = android.net.Uri.parse(url ?: return)
                if (u.host == "ent.uca.fr") {
                    // Formulaire de connexion affiché : la session de l'app ne couvre pas ADE ; l'utilisateur se connecte lui-même.
                    view.evaluateJavascript("(function(){return !!document.querySelector('input[type=password]');})()") { r -> if (r == "true") finish(null, NEED_LOGIN) }
                } else if (u.host == ADE_HOST && (u.path ?: "").contains("myplanning.jsp")) {
                    if (u.getQueryParameter("projectId") == null) { loadProject(); return }   // arrivée par le CAS (ticket) : on ouvre le projet voulu
                    report(20 + index * 15, "Lecture du lien dans ton planning ADE…")
                    view.evaluateJavascript("window.__ucaAdeStarted=false;window.__ucaAde=null;" + DISCOVER_JS, null)
                    started = android.os.SystemClock.uptimeMillis()
                    handler.postDelayed({ poll() }, 1500)
                }
            }
        }
        handler.postAtTime({ finish(null, "Lecture du planning ADE : délai dépassé") }, web, android.os.SystemClock.uptimeMillis() + 200000)
        web.loadUrl(ADE_CAS)
    }
}
