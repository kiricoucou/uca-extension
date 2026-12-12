package fr.edtuca.app

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject

/**
 * Récupération de l'emploi du temps Odin en arrière-plan, dans une WebView
 * invisible. Portage direct de la logique de uca-extension/background.js :
 * mêmes URLs, même regex de détection, même stratégie de retry (la page
 * Odin affiche d'abord l'accueil puis remplace le contenu en AJAX).
 */
object UcaSync {
    const val EDT_URL = "https://odin.iut.uca.fr/etudiants/?p=edt"
    const val CAS_URL = "https://ent.uca.fr/cas/login?service=" +
        "https%3A%2F%2Fodin.iut.uca.fr%2Fportail%2F"
    const val NOTES_URL = "https://odin.iut.uca.fr/etudiants/?p=notes"
    const val ABSENCES_URL = "https://odin.iut.uca.fr/etudiants/?p=absences"
    // Messagerie Zimbra : service CAS différent d'Odin, mais même CAS (ent.uca.fr) donc
    // SSO — si la session CAS est encore valide (déjà connecté pour l'Agenda), ce login
    // passe sans re-demander identifiants/2FA. Confirmé en vrai (URL donnée par l'utilisateur).
    const val MAIL_CAS_URL = "https://ent.uca.fr/cas/login?service=" +
        "https%3A%2F%2Fmail.uca.fr%2Fzimbra%2Fpublic%2Fpreauthuca.jsp"
    const val MAIL_HOST = "mail.uca.fr"
    const val MAIL_URL = "https://mail.uca.fr/zimbra/mail"

    private val DATE_HEADER_RE = Regex(
        "\\d{1,2}\\s*(janvier|f[ée]vrier|fevrier|mars|avril|mai|juin|juillet|ao[uû]t|aout|" +
            "septembre|octobre|novembre|d[ée]cembre|decembre|janv?|f[ée]vr?|avr|juil?|sept?|oct|nov|d[ée]c)\\.?|" +
            "\\d{1,2}[/-]\\d{1,2}[/-]\\d{2,4}|" +
            "(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\\s+\\d{1,2}|" +
            "\\d{1,2}[:h]\\d{2}\\s*-\\s*\\d{1,2}[:h]\\d{2}",
        RegexOption.IGNORE_CASE
    )

    private val ABSENCE_LINE_RE = Regex(
        "Nombre d['’]absences?\\s*([a-zàéèâîôûäëïöüÿç]+(?:\\s[a-zàéèâîôûäëïöüÿç]+)*)\\s*:\\s*(\\d+)",
        RegexOption.IGNORE_CASE
    )

    private const val EXTRACT_JS = """
        (function() {
            function getDocText(doc) {
                if (!doc) return '';
                var res = doc.body ? doc.body.innerText : '';
                var frames = doc.querySelectorAll('iframe, frame');
                for (var i = 0; i < frames.length; i++) {
                    try {
                        var fdoc = frames[i].contentDocument || (frames[i].contentWindow && frames[i].contentWindow.document);
                        if (fdoc) res += '\n' + getDocText(fdoc);
                    } catch(e) {}
                }
                return res;
            }
            return getDocText(document);
        })()
    """

    // Format réel confirmé (tableau hiérarchique UE > matière > évaluation, colonnes
    // Coeff/Note/Moy/Maxi/Mini) — voir parseNotesText / background.js pour le détail.
    private val UE_RE = Regex("^UE\\s")
    private val MATIERE_RE = Regex("^(R|SAE)\\d+(\\.\\d+)*\\s*:")
    private val EVAL_RE = Regex("\\(sur\\s*[\\d.,]+\\)", RegexOption.IGNORE_CASE)

    private val handler = Handler(Looper.getMainLooper())

    /**
     * Ouvre une WebView cachée sur EDT_URL, attend le chargement AJAX réel
     * (jusqu'à 60 tentatives / 1s, comme navigateAndScrape côté extension),
     * puis renvoie le texte complet de la page ou null si la session a
     * expiré (redirection vers ent.uca.fr).
     */
    private fun isHost(url: String?, host: String): Boolean =
        url != null && android.net.Uri.parse(url).host == host

    /** Configure les cookies et UA d'une WebView invisible pour garantir la persistance de session */
    private fun setupHiddenWebView(hidden: WebView) {
        hidden.settings.javaScriptEnabled = true
        hidden.settings.domStorageEnabled = true
        hidden.settings.databaseEnabled = true
        android.webkit.CookieManager.getInstance().setAcceptCookie(true)
        android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(hidden, true)
        val ua = hidden.settings.userAgentString
        if (ua != null) {
            hidden.settings.userAgentString = ua.replace("; wv", "")
        }
    }

    /** onPageFinished peut tomber plusieurs fois : un seul polling, un seul résultat, puis destroy(). */
    fun resync(context: Context, onResult: (text: String?, sessionExpired: Boolean) -> Unit) {
        val hidden = WebView(context)
        if (!Sessions.bind(hidden, context)) { hidden.destroy(); onResult(null, false); return }
        setupHiddenWebView(hidden)
        var started = false
        var done = false
        val finish: (String?, Boolean) -> Unit = { text, expired ->
            if (!done) {
                done = true
                handler.removeCallbacksAndMessages(hidden)
                onResult(text, expired)
                handler.post { hidden.destroy() }
            }
        }

        hidden.webViewClient = object : WebViewClient() {
            override fun onReceivedError(view: WebView, request: android.webkit.WebResourceRequest, error: android.webkit.WebResourceError) {
                if (request.isForMainFrame) finish(null, false)
            }

            override fun onPageFinished(view: WebView, url: String?) {
                if (isHost(url, "ent.uca.fr")) {
                    // Page du CAS : « expirée » seulement si c'est bien le formulaire de connexion (champ mot de passe).
                    // Une page intermédiaire ou un message du CAS n'est pas une session expirée.
                    confirmLoginPage(view) { isLogin -> if (isLogin) finish(null, true) }
                    return
                }
                if (started) return
                started = true
                pollForSchedule(hidden, tries = 50, delayMs = 400, onResult = finish)
            }
        }
        // Les cookies de connexion sont ceux de la WebView de l'app (stockés par Android, jamais lus ni copiés ici).
        handler.postAtTime({ finish(null, false) }, hidden, android.os.SystemClock.uptimeMillis() + 30000)
        hidden.loadUrl(EDT_URL)
    }

    /** true si la page affichée est un formulaire de connexion (champ mot de passe), après quelques essais. */
    private fun confirmLoginPage(view: WebView, attempts: Int = 4, onResult: (Boolean) -> Unit) {
        view.evaluateJavascript("(function(){return !!document.querySelector('input[type=password]');})()") { r ->
            if (r == "true") onResult(true)
            else if (attempts <= 1) onResult(false)
            else handler.postDelayed({ confirmLoginPage(view, attempts - 1, onResult) }, 1000)
        }
    }

    /**
     * Vérifie en silence si la session CAS est encore valide : une session valide est redirigée tout de suite
     * vers Odin ; sinon la page reste sur ent.uca.fr (formulaire de connexion). Ne lit ni ne stocke aucun cookie
     * ni identifiant. onResult : true = expirée, false = valide, null = indéterminé (réseau coupé, lenteur) :
     * dans ce cas on ne bloque jamais l'utilisateur.
     */
    fun checkSession(context: Context, onResult: (expired: Boolean?) -> Unit) {
        val hidden = WebView(context)
        setupHiddenWebView(hidden)
        var done = false
        val finish: (Boolean?) -> Unit = { expired ->
            if (!done) {
                done = true
                handler.removeCallbacksAndMessages(hidden)
                onResult(expired)
                handler.post { hidden.destroy() }
            }
        }
        hidden.webViewClient = object : WebViewClient() {
            // Page non chargée (pas de réseau) : on ne sait rien. Sans cela, la page d'erreur à l'adresse d'Odin
            // passait pour une session valable.
            override fun onReceivedError(view: WebView, request: android.webkit.WebResourceRequest, error: android.webkit.WebResourceError) {
                if (request.isForMainFrame) finish(null)
            }

            override fun onPageFinished(view: WebView, url: String?) {
                if (isHost(url, "odin.iut.uca.fr")) finish(false)
                else if (isHost(url, "ent.uca.fr")) confirmLoginPage(view) { isLogin -> if (isLogin) finish(true) }
            }
        }
        handler.postAtTime({ finish(null) }, hidden, android.os.SystemClock.uptimeMillis() + 25000)
        // On charge la vraie page protégée : si Odin répond (session Odin ou CAS encore valide), la session est bonne.
        hidden.loadUrl(EDT_URL)
    }

    fun containsSchedule(text: String): Boolean = DATE_HEADER_RE.containsMatchIn(text)

    /**
     * Lit l'identité de la personne connectée dans une page Odin. Les pages d'emploi du temps, de notes et d'absences
     * contiennent aussi les noms et adresses des ENSEIGNANTS : on ne retient donc qu'une salutation explicite
     * (« Bonjour … », « Bienvenue … ») et une adresse d'étudiant (@etu.uca.fr). Jamais de nom deviné dans le texte,
     * jamais d'adresse fabriquée à partir du nom : mieux vaut ne rien afficher qu'afficher le profil de quelqu'un d'autre.
     */
    fun extractProfile(context: Context, text: String) {
        try {
            val nameMatch = Regex("(?:Bonjour|Bienvenue)\\s*[:,-]?\\s*([A-ZÀ-ÖØ-ß][A-Za-zà-öø-ÿ'\\-]+(?:[ \\t]+[A-ZÀ-ÖØ-ß][A-Za-zà-öø-ÿ'\\-]+){1,3})").find(text)
            val studentName = nameMatch?.groupValues?.get(1)?.trim()

            val idMatch = Regex("(?:N°|Numéro|No)\\s*(?:étudiant|etudiant)\\s*[:\\s]*(\\d{6,10})", RegexOption.IGNORE_CASE).find(text)
                ?: Regex("INE\\s*[:\\s]*([0-9A-Z]{9,12})", RegexOption.IGNORE_CASE).find(text)
            val studentId = idMatch?.groupValues?.get(1)?.trim()

            val grpMatch = Regex("(?:Groupe|Gpe)\\s*[:\\s]*([A-Za-z0-9\\-_ ]{2,20})", RegexOption.IGNORE_CASE).find(text)
            val studentGroup = grpMatch?.groupValues?.get(1)?.trim()

            val studentEmail = Regex("([a-zA-Z0-9._%+-]+@etu\\.uca\\.fr)", RegexOption.IGNORE_CASE).find(text)?.groupValues?.get(1)?.trim()

            if (!studentName.isNullOrBlank() || !studentId.isNullOrBlank() || !studentGroup.isNullOrBlank() || !studentEmail.isNullOrBlank()) {
                PrefsStore.setStudentProfile(
                    context = context,
                    name = studentName,
                    id = studentId,
                    email = studentEmail,
                    group = studentGroup
                )
            }
        } catch (_: Exception) {}
    }

    private fun pollForSchedule(
        webView: WebView,
        tries: Int,
        delayMs: Long,
        onResult: (String?, Boolean) -> Unit
    ) {
        webView.evaluateJavascript(EXTRACT_JS) { raw ->
            val text = unquoteJs(raw)
            if (text.contains("maintenance", ignoreCase = true) || text.contains("indisponible", ignoreCase = true) || text.contains("travaux", ignoreCase = true)) {
                onResult("MAINTENANCE_ERROR", false)
                return@evaluateJavascript
            }
            extractProfile(webView.context, text)
            if (DATE_HEADER_RE.containsMatchIn(text) || tries <= 1) {
                onResult(text, false)
                return@evaluateJavascript
            }
            handler.postAtTime({ pollForSchedule(webView, tries - 1, (delayMs + 100).coerceAtMost(900), onResult) }, webView, android.os.SystemClock.uptimeMillis() + delayMs)
        }
    }

    /**
     * Récupération des absences sur ABSENCES_URL.
     */
    fun scrapeAbsences(context: Context, onResult: (JSONObject?) -> Unit) {
        val hidden = WebView(context)
        if (!Sessions.bind(hidden, context)) { hidden.destroy(); onResult(null); return }
        setupHiddenWebView(hidden)
        var started = false
        var done = false
        val finish: (JSONObject?) -> Unit = { abs ->
            if (!done) {
                done = true
                handler.removeCallbacksAndMessages(hidden)
                onResult(abs)
                handler.post { hidden.destroy() }
            }
        }

        hidden.webViewClient = object : WebViewClient() {
            override fun onReceivedError(view: WebView, request: android.webkit.WebResourceRequest, error: android.webkit.WebResourceError) {
                if (request.isForMainFrame) finish(null)
            }

            override fun onPageFinished(view: WebView, url: String?) {
                if (isHost(url, "ent.uca.fr")) {
                    finish(null)
                    return
                }
                if (started) return
                started = true
                pollForAbsences(hidden, tries = 25, delayMs = 400, onResult = finish)
            }
        }
        handler.postAtTime({ finish(null) }, hidden, android.os.SystemClock.uptimeMillis() + 20000)
        hidden.loadUrl(ABSENCES_URL)
    }

    private fun pollForAbsences(webView: WebView, tries: Int, delayMs: Long, onResult: (JSONObject?) -> Unit) {
        webView.evaluateJavascript(EXTRACT_JS) { raw ->
            val text = unquoteJs(raw)
            extractProfile(webView.context, text)
            val loaded = ABSENCE_LINE_RE.containsMatchIn(text)
            if (loaded || tries <= 1) {
                // Aucune ligne « Nombre d'absences … » : page non chargée. On garde les données connues au lieu d'écrire des zéros.
                if (!loaded) { onResult(null); return@evaluateJavascript }
                val counts = parseAbsencesText(text)
                // Liste « Mes déclarations » (bloc caché d'Odin) : même lecture que l'extension.
                webView.evaluateJavascript(DECLARATIONS_JS) { rawDecl ->
                    parseDeclarations(unquoteJs(rawDecl))?.let { counts.put("declarations", it) }
                    onResult(counts)
                }
                return@evaluateJavascript
            }
            handler.postAtTime({ pollForAbsences(webView, tries - 1, delayMs, onResult) }, webView, android.os.SystemClock.uptimeMillis() + delayMs)
        }
    }

    /** Entrées brutes du bloc #id_liste_justifications : [{text, status}] (texte de la ligne, texte alternatif de l'icône de statut). */
    private const val DECLARATIONS_JS = """
        (function () {
          var box = document.getElementById('id_liste_justifications');
          if (!box) return null;
          var entries = [], cur = null;
          box.childNodes.forEach(function (n) {
            if (n.nodeType === 3 && n.textContent.indexOf('•') >= 0) { cur = { parts: [], status: '' }; entries.push(cur); }
            if (!cur) return;
            if (n.nodeType === 1 && n.tagName === 'IMG') cur.status = n.alt || n.title || '';
            else cur.parts.push(n.textContent);
          });
          return JSON.stringify(entries.map(function (e) { return { text: e.parts.join(' ').replace(/\s+/g, ' ').trim(), status: e.status }; }));
        })()
    """

    private val DECLARATION_RE = Regex(
        """Du\s+(\d{2}/\d{2}/\d{4})\s+à\s+(\d{1,2})h(\d{2})\s+au\s+(\d{2}/\d{2}/\d{4})\s+à\s+(\d{1,2})h(\d{2})\s*\(\s*Déposée le\s+(\d{2}/\d{2}/\d{4})\s+à\s+(\d{1,2})h(\d{2})\s*\)\s*(?:Motif\s*:\s*(.*))?""",
        RegexOption.IGNORE_CASE
    )

    private fun isoFromFr(date: String, h: String, m: String): String {
        val p = date.split("/")
        return "${p[2]}-${p[1]}-${p[0]}T${h.padStart(2, '0')}:$m"
    }

    private fun declarationStatus(label: String): String {
        val l = label.lowercase()
        return when {
            Regex("refus|rejet").containsMatchIn(l) -> "refusee"
            Regex("attente|cours d'examen|à traiter").containsMatchIn(l) -> "attente"
            Regex("justifi|valid").containsMatchIn(l) -> "justifiee"
            label.isNotEmpty() -> "autre"
            else -> "inconnu"
        }
    }

    /** Déclarations d'absence triées de la plus récente à la plus ancienne ; null si le bloc est absent de la page. */
    private fun parseDeclarations(json: String): org.json.JSONArray? {
        if (json.isBlank() || json == "null") return null
        val entries = try { org.json.JSONArray(json) } catch (e: Exception) { return null }
        val list = mutableListOf<JSONObject>()
        for (i in 0 until entries.length()) {
            val e = entries.optJSONObject(i) ?: continue
            val m = DECLARATION_RE.find(e.optString("text")) ?: continue
            val status = e.optString("status")
            list.add(JSONObject().apply {
                put("debut", isoFromFr(m.groupValues[1], m.groupValues[2], m.groupValues[3]))
                put("fin", isoFromFr(m.groupValues[4], m.groupValues[5], m.groupValues[6]))
                put("depose", isoFromFr(m.groupValues[7], m.groupValues[8], m.groupValues[9]))
                put("motif", m.groupValues[10].trim().take(300))
                put("statut", declarationStatus(status))
                put("statutLibelle", status.take(200))
            })
        }
        list.sortByDescending { it.getString("debut") }
        return org.json.JSONArray(list)
    }

    private fun parseAbsencesText(text: String): JSONObject {
        val out = JSONObject()
        var declarees: Int? = null
        var justifiees: Int? = null
        var nonJustifiees: Int? = null
        var avecMotifs: Int? = null
        var journeesNJ: Int? = null

        for (match in ABSENCE_LINE_RE.findAll(text)) {
            val label = match.groupValues[1].lowercase()
            val n = match.groupValues[2].toIntOrNull() ?: continue
            when {
                label.contains("déclar") || label.contains("declar") -> declarees = n
                label.contains("non justifi") && label.contains("journ") -> journeesNJ = n
                label.contains("non justifi") -> nonJustifiees = n
                label.contains("avec motif") -> avecMotifs = n
                label.contains("justifi") -> justifiees = n
            }
        }
        out.put("declarees", declarees ?: 0)
        out.put("justifiees", justifiees ?: 0)
        out.put("nonJustifiees", nonJustifiees ?: 0)
        out.put("avecMotifs", avecMotifs ?: 0)
        out.put("journeesNonJustifiees", journeesNJ ?: 0)
        return out
    }

    /** evaluateJavascript renvoie une chaîne JSON-encodée (avec guillemets) côté Android. */
    private fun unquoteJs(raw: String?): String {
        if (raw == null || raw == "null") return ""
        return try {
            JSONObject("{\"v\":$raw}").getString("v")
        } catch (e: Exception) {
            raw
        }
    }

    /**
     * Relevé de notes, même esprit que resync() mais sur NOTES_URL. Renvoie null
     * si la session a expiré ou si la page n'a pas fini de charger le tableau
     * (en-têtes "Coeff"/"Maxi" absents).
     */
    fun scrapeNotes(context: android.content.Context, onResult: (releve: JSONObject?) -> Unit) {
        val hidden = WebView(context)
        if (!Sessions.bind(hidden, context)) { hidden.destroy(); onResult(null); return }
        setupHiddenWebView(hidden)
        var started = false
        var done = false
        val finish: (JSONObject?) -> Unit = { releve ->
            if (!done) {
                done = true
                handler.removeCallbacksAndMessages(hidden)
                onResult(releve)
                handler.post { hidden.destroy() }
            }
        }

        hidden.webViewClient = object : WebViewClient() {
            override fun onReceivedError(view: WebView, request: android.webkit.WebResourceRequest, error: android.webkit.WebResourceError) {
                if (request.isForMainFrame) finish(null)
            }

            override fun onPageFinished(view: WebView, url: String?) {
                if (isHost(url, "ent.uca.fr")) {
                    finish(null)
                    return
                }
                if (started) return
                started = true
                pollForNotes(hidden, tries = 25, delayMs = 400, onResult = finish)
            }
        }
        handler.postAtTime({ finish(null) }, hidden, android.os.SystemClock.uptimeMillis() + 20000)
        hidden.loadUrl(NOTES_URL)
    }

    private fun pollForNotes(webView: WebView, tries: Int, delayMs: Long, onResult: (JSONObject?) -> Unit) {
        webView.evaluateJavascript(EXTRACT_JS) { raw ->
            val text = unquoteJs(raw)
            extractProfile(webView.context, text)
            if ((text.contains("Coeff") && text.contains("Maxi")) || tries <= 1) {
                readSemesters(webView, text, onResult)
                return@evaluateJavascript
            }
            handler.postAtTime({ pollForNotes(webView, tries - 1, delayMs, onResult) }, webView, android.os.SystemClock.uptimeMillis() + delayMs)
        }
    }

    private val SEM_HEAD = Regex("(?m)^\\s*Semestre\\s*(\\d+)\\s+Coeff\\b")
    private const val SEM_OPTIONS = "(function(){var s=document.getElementById('id_selecteur_semestre');return s?JSON.stringify([].map.call(s.options,function(o){return {v:o.value,t:o.text.trim(),s:o.selected}})):'[]'})()"

    private fun pickSemester(webView: WebView, value: String) {
        val v = JSONObject.quote(value)
        webView.evaluateJavascript("(function(){var s=document.getElementById('id_selecteur_semestre'),b=document.getElementById('bfmw_update_submit');if(s&&b){s.value=$v;s.dispatchEvent(new Event('change',{bubbles:true}));b.click();}})()", null)
    }

    private fun semesterUes(text: String): List<JSONObject> {
        val releve = parseNotesText(text) ?: return emptyList()
        val list = releve.getJSONArray("ue")
        val sem = SEM_HEAD.find(text)?.groupValues?.get(1)?.toIntOrNull()
        return (0 until list.length()).map { list.getJSONObject(it).apply { if (sem != null) put("sem", sem) } }
    }

    /** Odin n'affiche qu'un semestre à la fois : les autres sont choisis comme à la main, puis tout est réuni.
     *  Un semestre illisible : rien n'est renvoyé, l'ancien relevé (complet) est gardé. */
    private fun readSemesters(webView: WebView, firstText: String, onResult: (JSONObject?) -> Unit) {
        if (parseNotesText(firstText) == null) { onResult(null); return }
        webView.evaluateJavascript(SEM_OPTIONS) { raw ->
            val options = try { org.json.JSONArray(unquoteJs(raw)) } catch (_: Exception) { org.json.JSONArray() }
            val all = (0 until options.length()).map { options.getJSONObject(it) }
            val first = all.firstOrNull { it.optBoolean("s") }
            val others = all.filter { it !== first }.toMutableList()
            val ues = semesterUes(firstText).toMutableList()
            fun done() {
                if (first != null && all.size > 1) pickSemester(webView, first.getString("v"))
                ues.sortBy { it.optInt("sem") }
                onResult(JSONObject().put("ue", org.json.JSONArray(ues)))
            }
            fun next() {
                val option = others.removeFirstOrNull() ?: return done()
                pickSemester(webView, option.getString("v"))
                val wanted = Regex("(?m)^\\s*" + Regex.escape(option.getString("t")) + "\\s+Coeff\\b")
                fun wait(tries: Int) {
                    webView.evaluateJavascript(EXTRACT_JS) { r ->
                        val t = unquoteJs(r)
                        if (wanted.containsMatchIn(t)) {
                            semesterUes(t).forEach { u -> if (ues.none { it.optString("label") == u.optString("label") }) ues.add(u) }
                            next()
                        } else if (tries <= 1) onResult(null)
                        else handler.postAtTime({ wait(tries - 1) }, webView, android.os.SystemClock.uptimeMillis() + 500)
                    }
                }
                wait(14)
            }
            if (all.size < 2) done() else next()
        }
    }

    private fun cleanNoteNum(v: String?): Double? {
        if (v == null) return null
        val t = v.trim()
        if (t.isEmpty() || t == "-") return null
        return t.replace(",", ".").toDoubleOrNull()
    }

    /**
     * Port Kotlin de parseNotesText (extension/background.js) : même format réel confirmé.
     * Une même matière (R1.01, SAE1.02...) peut apparaître sous plusieurs UE à la fois
     * (elle compte pour le coefficient de chacune) — Odin répète alors la ligne telle
     * quelle. On ne veut l'afficher qu'une fois : dédup par titre exact, première
     * occurrence gardée, les évaluations des réapparitions suivantes lui sont rattachées.
     */
    private fun parseNotesText(text: String): JSONObject? {
        val ues = org.json.JSONArray()
        val ueByLabel = HashMap<String, JSONObject>()
        val matiereByLabel = HashMap<String, JSONObject>()
        val matiereEvalsByLabel = HashMap<String, org.json.JSONArray>()
        val seenEvalsByMatiere = HashMap<String, MutableSet<String>>()
        var currentUE: JSONObject? = null
        var currentMatiereLabel: String? = null

        for (raw in text.split(Regex("\r?\n"))) {
            if (raw.isBlank()) continue
            val cols = raw.trim().split(Regex("\t| {2,}"))
            val label = cols.getOrNull(0)?.trim().orEmpty()
            if (label.isEmpty() || cols.size < 2) continue
            val coeff = cleanNoteNum(cols.getOrNull(1))
            val note = cleanNoteNum(cols.getOrNull(2))
            val moy = cleanNoteNum(cols.getOrNull(3))
            val maxi = cleanNoteNum(cols.getOrNull(4))
            val mini = cleanNoteNum(cols.getOrNull(5))
            fun rowOf() = JSONObject().apply {
                put("label", label.take(200))
                put("coeff", coeff); put("note", note); put("moy", moy); put("maxi", maxi); put("mini", mini)
            }
            when {
                UE_RE.containsMatchIn(label) -> {
                    currentUE = ueByLabel.getOrPut(label) {
                        val matieres = org.json.JSONArray()
                        rowOf().apply { put("matieres", matieres) }.also { ues.put(it) }
                    }
                    currentMatiereLabel = null
                }
                MATIERE_RE.containsMatchIn(label) -> {
                    currentMatiereLabel = label
                    if (!matiereByLabel.containsKey(label)) {
                        val evals = org.json.JSONArray()
                        matiereEvalsByLabel[label] = evals
                        seenEvalsByMatiere[label] = mutableSetOf()
                        val matiere = rowOf().apply { put("evals", evals) }
                        matiereByLabel[label] = matiere
                        currentUE?.getJSONArray("matieres")?.put(matiere)
                    }
                }
                currentMatiereLabel != null && EVAL_RE.containsMatchIn(label) -> {
                    val seen = seenEvalsByMatiere.getValue(currentMatiereLabel!!)
                    if (seen.add(label)) {
                        matiereEvalsByLabel.getValue(currentMatiereLabel!!).put(rowOf())
                    }
                }
            }
        }
        if (ues.length() == 0) return null
        return JSONObject().apply { put("ue", ues) }
    }
}
