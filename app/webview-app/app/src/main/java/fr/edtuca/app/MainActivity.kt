package fr.edtuca.app

import android.os.Bundle
import android.view.View
import android.widget.Button
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.fragment.app.Fragment
import com.google.android.material.bottomnavigation.BottomNavigationView

/**
 * Hôte unique de l'app My UCA.
 * Gère la navigation principale, la connexion CAS Odin, ainsi que la vérification
 * stricte des mises à jour GitHub avec écran bloquant infranchissable (Hard-Block).
 */
class MainActivity : AppCompatActivity() {

    private lateinit var bottomNav: BottomNavigationView

    // Composants de l'écran de blocage de mise à jour GitHub
    private lateinit var updateBlockerOverlay: View
    private lateinit var txtUpdateBadge: TextView
    private lateinit var txtUpdateSubtitle: TextView
    private lateinit var txtVersionsComparison: TextView
    private lateinit var txtCommitDetails: TextView
    private lateinit var txtPublishedDate: TextView
    private lateinit var txtChangelog: TextView
    private lateinit var layoutDownloadProgress: View
    private lateinit var progressBarDownload: ProgressBar
    private lateinit var txtDownloadStatus: TextView
    private lateinit var btnForceUpdate: Button
    private lateinit var btnOpenGithub: Button
    private lateinit var btnDevBypassTest: View

    private var apkInstallPending = false   // APK téléchargé, installation demandée à Android : le bouton devient « Relancer la demande »
    @Volatile var isAppBlockedForUpdate: Boolean = false   // écran de mise à jour affiché : rien d'autre ne doit passer au-dessus

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        ClassSync.progressListener = { pct, msg -> showClassProgress(pct, msg) }
        PrefsStore.migrateProfileOnce(this)

        bottomNav = findViewById(R.id.bottomNav)
        hideNavWithKeyboard()

        // Initialisation de l'overlay bloquant
        initUpdateBlocker()

        findViewById<View>(R.id.sessionBanner)?.setOnClickListener { startLogin() }
        showSessionBanner(PrefsStore.isLoggedIn(this) && PrefsStore.sessionExpired(this))

        // Le petit bonhomme de la barre du haut mène à « Mon compte », sur tous les écrans qui l'affichent.
        supportFragmentManager.registerFragmentLifecycleCallbacks(object : androidx.fragment.app.FragmentManager.FragmentLifecycleCallbacks() {
            override fun onFragmentViewCreated(fm: androidx.fragment.app.FragmentManager, f: Fragment, v: View, savedInstanceState: Bundle?) {
                v.findViewById<View>(R.id.topbarPerson)?.setOnClickListener { openAccount() }
                // La cloche mène aux notifications depuis tous les écrans (sauf celui des notifications).
                v.findViewById<View>(R.id.topbarBell)?.setOnClickListener { if (f !is NotificationsFragment) openSubScreen(NotificationsFragment()) }
                paintBadge(v)
            }

            override fun onFragmentResumed(fm: androidx.fragment.app.FragmentManager, f: Fragment) {
                refreshBadge()
            }
        }, false)

        supportFragmentManager.registerFragmentLifecycleCallbacks(object : androidx.fragment.app.FragmentManager.FragmentLifecycleCallbacks() {
            override fun onFragmentResumed(fm: androidx.fragment.app.FragmentManager, f: androidx.fragment.app.Fragment) = placeSessionBanner()
        }, false)
        supportFragmentManager.addOnBackStackChangedListener {
            if (!isAppBlockedForUpdate && PrefsStore.isLoggedIn(this)) {
                bottomNav.visibility =
                    if (supportFragmentManager.backStackEntryCount == 0) View.VISIBLE
                    else View.GONE
            }
        }

        bottomNav.setOnItemSelectedListener { item ->
            if (isAppBlockedForUpdate) return@setOnItemSelectedListener false
            val tag = "tab_${item.itemId}"
            val factory: () -> Fragment = when (item.itemId) {
                R.id.nav_home -> ({ HomeFragment() })
                R.id.nav_etudes -> ({ EtudesFragment() })
                R.id.nav_agenda -> ({ AgendaFragment() })
                R.id.nav_lieux -> ({ LieuxFragment() })
                R.id.nav_compte -> ({ CompteFragment() })
                else -> return@setOnItemSelectedListener false
            }
            showTab(tag, factory)
            true
        }

        if (savedInstanceState == null) {
            if (PrefsStore.isLoggedIn(this)) {
                enterApp()
            } else {
                showGate()
            }
        }

        // Vérification automatique des mises à jour GitHub dès le lancement
        checkGithubUpdate()
        // Un widget de l'écran d'accueil ou une notification a lancé l'app : ouvrir l'écran demandé.
        if (savedInstanceState == null) { postTestNotification(intent); handleWidgetIntent(intent) }
    }

    private fun paintBadge(root: View) {
        val badge = root.findViewById<TextView>(R.id.topbarBadge) ?: return
        val unread = if (PrefsStore.isLoggedIn(this)) NotifStore.unread(this) else 0
        badge.visibility = if (unread > 0) View.VISIBLE else View.GONE
        badge.text = if (unread > 99) "99+" else unread.toString()
        root.findViewById<View>(R.id.topbarBell)?.contentDescription =
            if (unread > 0) "Notifications : $unread non lue(s)" else "Notifications"
    }

    private fun activeFragment(): Fragment? =
        supportFragmentManager.fragments.lastOrNull { it.isAdded && !it.isHidden }
            ?: supportFragmentManager.findFragmentById(R.id.fragmentContainer)

    private fun agendaTab(): AgendaFragment? =
        supportFragmentManager.findFragmentByTag("tab_${R.id.nav_agenda}") as? AgendaFragment

    /** Remet la pastille à jour sur l'écran affiché (barre native, ou cloche de la page de l'agenda). */
    fun refreshBadge() {
        val current = activeFragment() ?: return
        current.view?.let { paintBadge(it) }
        agendaTab()?.showUnread(NotifStore.unread(this))
    }

    /** Un widget de l'écran d'accueil a été touché : ouvrir l'écran demandé, se reconnecter ou resynchroniser. */
    private fun handleWidgetIntent(i: android.content.Intent?) {
        if (i == null || isAppBlockedForUpdate) return
        val open = i.getStringExtra(WidgetRenderer.EXTRA_OPEN)
        val action = i.getStringExtra(WidgetRenderer.EXTRA_ACTION)
        if (open == null && action == null) return
        // Demande venue d'une autre application (l'activité est exportée) : ignorée.
        if (!NavToken.isOurs(this, i)) { i.removeExtra(WidgetRenderer.EXTRA_OPEN); i.removeExtra(WidgetRenderer.EXTRA_ACTION); i.removeExtra(NotifStore.EXTRA_FOCUS); return }
        i.removeExtra(WidgetRenderer.EXTRA_OPEN); i.removeExtra(WidgetRenderer.EXTRA_ACTION)   // pas rejoué si l'écran est recréé
        if (!PrefsStore.isLoggedIn(this)) return   // l'écran de connexion est déjà affiché
        if (action == "login") { startLogin(); return }
        if (open != null && (open in WidgetRenderer.PANELS || open == "agenda")) {
            AgendaFragment.pendingOpen = open
            AgendaFragment.pendingFocus = i.getStringExtra(NotifStore.EXTRA_FOCUS)
        }
        i.removeExtra(NotifStore.EXTRA_FOCUS)
        enterApp()
        if (open == "mail") openSubScreen(MailFragment())
        if (open == "notifications") openSubScreen(NotificationsFragment())
        if (open == "lieux") bottomNav.selectedItemId = R.id.nav_lieux   // l'agenda se rouvre, et resynchronise tout seul au lancement (action « sync » comprise)
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        postTestNotification(intent)
        handleWidgetIntent(intent)
    }

    /** Version de TEST (.qa) seulement : « --es uca_test_notif {type,title,text,focus} » publie une vraie notification. */
    private fun postTestNotification(i: android.content.Intent?) {
        if (!packageName.endsWith(".qa")) return
        // « --es uca_bg {schedule,absences,releve} » : joue le contrôle en arrière-plan avec ces données, sans réseau.
        i?.getStringExtra("uca_bg")?.let { raw ->
            i.removeExtra("uca_bg")
            moveTaskToBack(true)
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                try {
                    val o = org.json.JSONObject(raw)
                    if (o.has("check")) Thread { NotifCheck.runBlocking(applicationContext) }.start()
                    else if (o.has("digest")) BackgroundPage.apply(applicationContext, listOf(org.json.JSONObject().put("type", "UCA_DIGEST").put("now", o.getLong("digest")))) { }
                    else NotifCheck.apply(applicationContext, o.optString("schedule").ifBlank { null }, o.optJSONObject("absences"), o.optJSONObject("releve")) { }
                } catch (_: Exception) { }
            }, 3000)
        }
        val raw = i?.getStringExtra("uca_test_notif") ?: return
        i.removeExtra("uca_test_notif")
        try {
            val o = org.json.JSONObject(raw)
            NotifStore.post(this, o.getString("type"), o.getString("title"), o.optString("text"), NotifStore.cleanFocus(o.optJSONArray("focus")?.toString()))
        } catch (_: Exception) { }
    }

    private val askNotifications = registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) { granted ->
        if (!granted) android.widget.Toast.makeText(this, "Notifications refusées : tu peux les activer dans Préférences.", android.widget.Toast.LENGTH_LONG).show()
    }

    /** Android 13+ : explique à quoi servent les notifications puis demande l'autorisation, une seule fois. */
    private fun offerNotifications() {
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.TIRAMISU) return
        if (isAppBlockedForUpdate || !PrefsStore.isLoggedIn(this) || PrefsStore.notifAsked(this)) return
        if (androidx.core.app.NotificationManagerCompat.from(this).areNotificationsEnabled()) return
        PrefsStore.setNotifAsked(this)
        UcaDialog.message(this, "Activer les notifications ?",
            "Pour être prévenu d'une nouvelle note, d'un changement de cours, d'une absence, d'un mail ou du prochain cours.\n\nChaque type se règle ensuite dans Préférences.",
            UcaDialog.Action("Activer", primary = true) { askNotifications.launch(android.Manifest.permission.POST_NOTIFICATIONS) },
            UcaDialog.Action("Plus tard"))
    }

    /** Verrou par code actif : ni capture d'écran, ni miniature dans les applications récentes. */
    private fun applyScreenProtection() {
        val app = applicationContext
        Thread {
            val locked = UserBackup.lockedRubrics(app).isNotEmpty()
            runOnUiThread {
                if (locked) window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
                else window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
            }
        }.start()
    }

    override fun onResume() {
        super.onResume()
        UserBackup.onLockChange = { applyScreenProtection() }
        applyScreenProtection()
        // L'APK téléchargé ne sert plus une fois installé : on le supprime (celui de moins de 10 min peut encore être en cours d'installation).
        GithubUpdateManager.cleanupDownloadedApks(this, 10 * 60 * 1000L)
        if (!isAppBlockedForUpdate) {
            checkGithubUpdate()
        } else if (apkInstallPending) {
            showRelaunchInstall()   // retour de l'installateur (annulé ou refusé) : le bouton est de nouveau disponible
        }
        NotifCheck.appVisible = true
        NotifStore.onChange = { refreshBadge() }
        refreshBadge()
        offerNotifications()
        checkSessionIfNeeded()
        checkLiveUpdate()
        MailWatcher.check(this)
        periodicHandler.postDelayed(periodicCheck, PERIOD_MS)
    }

    override fun onDestroy() {
        UserBackup.onLockChange = null
        NotifStore.onChange = null
        super.onDestroy()
    }

    private fun initUpdateBlocker() {
        updateBlockerOverlay = findViewById(R.id.updateBlockerOverlay)
        txtUpdateBadge = updateBlockerOverlay.findViewById(R.id.txtUpdateBadge)
        txtUpdateSubtitle = updateBlockerOverlay.findViewById(R.id.txtUpdateSubtitle)
        txtVersionsComparison = updateBlockerOverlay.findViewById(R.id.txtVersionsComparison)
        txtCommitDetails = updateBlockerOverlay.findViewById(R.id.txtCommitDetails)
        txtPublishedDate = updateBlockerOverlay.findViewById(R.id.txtPublishedDate)
        txtChangelog = updateBlockerOverlay.findViewById(R.id.txtChangelog)
        layoutDownloadProgress = updateBlockerOverlay.findViewById(R.id.layoutDownloadProgress)
        progressBarDownload = updateBlockerOverlay.findViewById(R.id.progressBarDownload)
        txtDownloadStatus = updateBlockerOverlay.findViewById(R.id.txtDownloadStatus)
        btnForceUpdate = updateBlockerOverlay.findViewById(R.id.btnForceUpdate)
        btnOpenGithub = updateBlockerOverlay.findViewById(R.id.btnOpenGithub)
        btnDevBypassTest = updateBlockerOverlay.findViewById(R.id.btnDevBypassTest)

        btnDevBypassTest.setOnClickListener {
            // Permet aux développeurs et testeurs de masquer l'écran lors d'une session de test
            isAppBlockedForUpdate = false
            updateBlockerOverlay.visibility = View.GONE
            if (PrefsStore.isLoggedIn(this)) {
                bottomNav.visibility = View.VISIBLE
            }
            Toast.makeText(this, "Mode test : contournement temporaire activé", Toast.LENGTH_SHORT).show()
        }
    }

    private var lastGithubCheck = 0L

    /**
     * Interroge GitHub pour détecter si une nouvelle version a été pushée sur main.
     */
    fun checkGithubUpdate(onChecked: ((Boolean) -> Unit)? = null) {
        val now = System.currentTimeMillis()
        val pretend = intent?.getStringExtra("uca_pretend_apk")?.split(":")?.takeIf { packageName.endsWith(".qa") && it.size == 2 }
            ?.let { (n, c) -> c.toIntOrNull()?.let { n to it } }
        if (onChecked == null && pretend == null && now - lastGithubCheck < 2 * 60 * 1000L) return
        lastGithubCheck = now
        GithubUpdateManager.checkForUpdate(this, pretend) { updateInfo ->
            if (updateInfo != null && updateInfo.isUpdateAvailable) {
                showBlockingUpdateScreen(updateInfo)
                onChecked?.invoke(true)
            } else {
                onChecked?.invoke(false)
            }
        }
    }

    /** « 2026-12-04T08:10:00Z » -> « 4 décembre 2026 » ; une date déjà lisible (ex. « 25/10/2026 ») est gardée telle quelle. */
    private fun readableDate(raw: String): String {
        val m = Regex("^(\\d{4})-(\\d{2})-(\\d{2})").find(raw) ?: return raw
        val mois = listOf("janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre")
        val (y, mo, d) = m.destructured
        val idx = mo.toInt() - 1
        return if (idx in 0..11) "${d.toInt()} ${mois[idx]} $y" else raw
    }

    /**
     * Affiche l'écran bloquant infranchissable forçant l'installation de la mise à jour.
     * Si seul le code web/cours a changé : applique l'OTA ultra-rapide (2 secondes, ~390 Ko) sans réinstaller l'APK !
     */
    fun showBlockingUpdateScreen(updateInfo: GithubUpdateManager.UpdateInfo) {
        isAppBlockedForUpdate = true
        bottomNav.visibility = View.GONE
        updateBlockerOverlay.visibility = View.VISIBLE

        txtVersionsComparison.text = "Version installée : v${updateInfo.currentVersion} ➔ Nouvelle : v${updateInfo.latestVersion}"
        // « Commit : main » ne dit rien à personne : la ligne n'apparaît que si version.json donne un vrai commit.
        val realCommit = updateInfo.commitSha.matches(Regex("[0-9a-f]{7}"))
        txtCommitDetails.text = "Commit ${updateInfo.commitSha}"
        txtCommitDetails.visibility = if (realCommit) View.VISIBLE else View.GONE
        txtPublishedDate.text = "Publiée le ${readableDate(updateInfo.publishedAt)}"
        txtChangelog.text = formatChangelog(updateInfo.changelog)
        showSessionBanner(false)   // d'abord la mise à jour, ensuite la reconnexion

        layoutDownloadProgress.visibility = View.GONE
        btnForceUpdate.isEnabled = true

        if (updateInfo.isOtaUpdateAvailable && !updateInfo.isNativeApkRequired) {
            // Mode OTA Ultra-Rapide (2 secondes, pas de réinstallation APK)
            txtUpdateBadge.text = "MISE À JOUR RAPIDE"
            txtUpdateBadge.setTextColor(getColor(R.color.accent))
            txtUpdateBadge.setBackgroundResource(R.drawable.bg_card)
            txtUpdateSubtitle.text = "Une mise à jour rapide est disponible : elle s'installe en quelques secondes, sans rien réinstaller."
            btnForceUpdate.text = "Mettre à jour"

            btnForceUpdate.setOnClickListener {
                layoutDownloadProgress.visibility = View.VISIBLE
                progressBarDownload.progress = 0
                txtDownloadStatus.text = "Téléchargement des fichiers modifiés..."
                btnForceUpdate.isEnabled = false

                GithubUpdateManager.downloadAndApplyOtaUpdate(
                    activity = this,
                    updateInfo = updateInfo,
                    onProgress = { pct ->
                        progressBarDownload.progress = pct
                        txtDownloadStatus.text = "Application des composants... $pct%"
                    },
                    onComplete = {
                        isAppBlockedForUpdate = false
                        updateBlockerOverlay.visibility = View.GONE
                        if (PrefsStore.isLoggedIn(this)) {
                            bottomNav.visibility = View.VISIBLE
                        }
                        showSessionBanner(PrefsStore.isLoggedIn(this) && PrefsStore.sessionExpired(this))
                        Toast.makeText(this, "✅ My UCA est à jour (v${updateInfo.latestVersion}) !", Toast.LENGTH_SHORT).show()
                        agendaTab()?.reloadWebView()
                    },
                    onError = { err ->
                        layoutDownloadProgress.visibility = View.GONE
                        btnForceUpdate.isEnabled = true
                        btnForceUpdate.text = "Réessayer la mise à jour OTA"
                        Toast.makeText(this, err, Toast.LENGTH_LONG).show()
                    }
                )
            }
        } else {
            // Mode APK Complet (uniquement si le code natif Android ou le Manifeste a évolué)
            txtUpdateBadge.text = "MISE À JOUR OBLIGATOIRE"
            txtUpdateBadge.setTextColor(getColor(R.color.danger))
            txtUpdateBadge.setBackgroundResource(R.drawable.bg_btn_logout)
            txtUpdateSubtitle.text = "Une nouvelle version de l'application est disponible. Installe-la pour continuer : ton emploi du temps, tes notes et tes réglages sont gardés."
            btnForceUpdate.text = "Télécharger et installer"

            apkInstallPending = false
            btnForceUpdate.setOnClickListener {
                // Installation déjà demandée puis annulée : on relance tout de suite la demande avec l'APK déjà téléchargé (rapide, sans retélécharger).
                if (apkInstallPending && GithubUpdateManager.relaunchInstall(this)) {
                    txtDownloadStatus.text = "Demande d'installation relancée…"
                    return@setOnClickListener
                }
                apkInstallPending = false
                layoutDownloadProgress.visibility = View.VISIBLE
                progressBarDownload.progress = 0
                txtDownloadStatus.text = "Connexion à GitHub..."
                btnForceUpdate.isEnabled = false

                GithubUpdateManager.downloadAndInstallApk(
                    activity = this,
                    apkUrl = updateInfo.apkDownloadUrl,
                    onProgress = { pct ->
                        progressBarDownload.progress = pct
                        txtDownloadStatus.text = "Téléchargement de l'APK... $pct%"
                    },
                    onError = { err ->
                        layoutDownloadProgress.visibility = View.GONE
                        btnForceUpdate.isEnabled = true
                        btnForceUpdate.text = "Réessayer le téléchargement"
                        Toast.makeText(this, err, Toast.LENGTH_LONG).show()
                        GithubUpdateManager.openGithubDownload(this, updateInfo.githubRepoUrl)
                    },
                    onInstallLaunched = {
                        apkInstallPending = true
                        showRelaunchInstall()
                    }
                )
            }
        }

        btnOpenGithub.setOnClickListener {
            GithubUpdateManager.openGithubDownload(this, updateInfo.githubRepoUrl)
        }

        val debuggable = (applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0
        val canPostpone = debuggable || PrefsStore.isLoggedIn(this)
        btnDevBypassTest.visibility = if (canPostpone) View.VISIBLE else View.GONE
        if (!debuggable && canPostpone) {
            (btnDevBypassTest as? android.widget.TextView)?.text = "Plus tard (continuer avec mes données)"
        }
    }

    /** APK prêt, installation demandée : si l'utilisateur annule (« Ouvrir avec… », écran d'installation), un bouton permet de relancer la demande tout de suite. */
    private fun showRelaunchInstall() {
        layoutDownloadProgress.visibility = View.VISIBLE
        progressBarDownload.progress = 100
        txtDownloadStatus.text = "APK téléchargé. Si tu as annulé l'installation, appuie sur « Relancer la demande »."
        btnForceUpdate.isEnabled = true
        btnForceUpdate.text = "↻ Relancer la demande d'installation"
    }

    /** Lignes « ##v1.4.11 · titre » = en-tête de version (en gras), les autres = puces. */
    private fun formatChangelog(lines: List<String>): CharSequence {
        val sb = android.text.SpannableStringBuilder()
        lines.forEach { line ->
            if (sb.isNotEmpty()) sb.append("\n")
            if (line.startsWith("##")) {
                if (sb.isNotEmpty()) sb.append("\n")
                val start = sb.length
                sb.append(line.removePrefix("##"))
                sb.setSpan(android.text.style.StyleSpan(android.graphics.Typeface.BOLD), start, sb.length, android.text.Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
                sb.setSpan(android.text.style.ForegroundColorSpan(getColor(R.color.text)), start, sb.length, android.text.Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
            } else {
                sb.append("• ").append(line)
            }
        }
        return sb
    }

    /**
     * Déclenche une simulation de mise à jour rapide OTA (2 sec).
     */
    fun triggerSimulatedOtaTest() {
        val simulated = GithubUpdateManager.createSimulatedOtaUpdate(this)
        showBlockingUpdateScreen(simulated)
    }

    /**
     * Déclenche une simulation de mise à jour native complète (APK).
     */
    fun triggerSimulatedNativeTest() {
        val simulated = GithubUpdateManager.createSimulatedNativeUpdate(this)
        showBlockingUpdateScreen(simulated)
    }

    fun triggerSimulatedUpdateTest() {
        triggerSimulatedOtaTest()
    }

    private fun showGate(expired: Boolean = false) {
        if (isAppBlockedForUpdate) return
        bottomNav.visibility = View.GONE
        supportFragmentManager.beginTransaction()
            .replace(R.id.fragmentContainer, if (expired) GateFragment.expired() else GateFragment())
            .commitAllowingStateLoss()
    }

    /** Va à l'onglet Mon compte, quel que soit l'écran affiché. */
    fun openAccount() {
        if (isAppBlockedForUpdate || !PrefsStore.isLoggedIn(this)) return
        if (supportFragmentManager.backStackEntryCount > 0) {
            supportFragmentManager.popBackStack(null, androidx.fragment.app.FragmentManager.POP_BACK_STACK_INCLUSIVE)
            bottomNav.visibility = View.VISIBLE
        }
        if (bottomNav.selectedItemId != R.id.nav_compte) bottomNav.selectedItemId = R.id.nav_compte
    }

    // Contrôle régulier des mises à jour sur GitHub tant que l'app est ouverte (en plus du contrôle horaire en arrière-plan).
    private val periodicHandler = android.os.Handler(android.os.Looper.getMainLooper())
    private val periodicCheck = object : Runnable {
        override fun run() {
            if (!isAppBlockedForUpdate) { checkGithubUpdate(); checkLiveUpdate(); MailWatcher.check(this@MainActivity) }
            periodicHandler.postDelayed(this, PERIOD_MS)
        }
    }
    private val PERIOD_MS = 15 * 60 * 1000L

    /** Clavier ouvert (cahier, recherche…) : la barre du bas s'efface pour laisser la place au texte. */
    private var navHiddenByKeyboard = false
    private fun hideNavWithKeyboard() {
        val root = findViewById<View>(android.R.id.content)
        root.viewTreeObserver.addOnGlobalLayoutListener {
            val ime = androidx.core.view.ViewCompat.getRootWindowInsets(root)?.isVisible(androidx.core.view.WindowInsetsCompat.Type.ime()) == true
            if (ime && bottomNav.visibility == View.VISIBLE) { navHiddenByKeyboard = true; bottomNav.visibility = View.GONE }
            else if (!ime && navHiddenByKeyboard) { navHiddenByKeyboard = false; bottomNav.visibility = View.VISIBLE }
        }
    }

    override fun onStop() {
        // La session (cookies de la WebView) doit survivre à la fermeture de l'app : écriture sur le disque aussi à l'arrêt.
        android.webkit.CookieManager.getInstance().flush()
        super.onStop()
    }

    override fun onPause() {
        // La session CAS (cookies de la WebView) doit survivre à la fermeture de l'app : on force l'écriture sur le disque.
        android.webkit.CookieManager.getInstance().flush()
        periodicHandler.removeCallbacks(periodicCheck)
        sessionPulse?.cancel(); sessionPulse = null
        super.onPause()
        NotifCheck.appVisible = false
    }

    private var lastSessionCheck = 0L
    private var lastLiveCheck = 0L

    /**
     * Mise à jour automatique des pages depuis GitHub (paquet signé, voir LiveUpdate), au plus toutes les 30 minutes
     * sauf demande manuelle. Une version qui change le code natif passe par l'écran d'installation de l'APK.
     */
    fun checkLiveUpdate(manual: Boolean = false, force: Boolean = false, onDone: ((String) -> Unit)? = null) {
        val now = System.currentTimeMillis()
        if (!manual && now - lastLiveCheck < 10 * 60 * 1000) return
        lastLiveCheck = now
        LiveUpdate.checkAndApply(this, force) { result ->
            if (isFinishing || isDestroyed) return@checkAndApply
            when (result) {
                is LiveUpdate.Result.Applied -> {
                    Toast.makeText(this, "Application mise à jour (${result.version})", Toast.LENGTH_LONG).show()
                    agendaTab()?.reloadWebView()
                    onDone?.invoke("Mise à jour ${result.version} installée.")
                }
                is LiveUpdate.Result.UpToDate -> onDone?.invoke("Application à jour.")
                is LiveUpdate.Result.NeedsApk -> onDone?.invoke("Une nouvelle version complète de l'application est disponible.")
                is LiveUpdate.Result.Failed -> onDone?.invoke("Mise à jour impossible (${result.reason}). L'application continue de fonctionner.")
            }
        }
    }

    private val loginLauncher = registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode == RESULT_OK) {
            PrefsStore.setLoggedIn(this, true)
            SessionDiag.log(this, "connexion réussie")
            clearSessionExpired()
            agendaTab()?.resyncNow()
        }
    }

    /** Ouvre la page de connexion officielle du CAS (l'utilisateur tape lui-même ses codes). */
    fun startLogin() {
        if (isAppBlockedForUpdate) return   // d'abord la mise à jour
        loginLauncher.launch(android.content.Intent(this, LoginActivity::class.java))
    }


    private var syncPulse: android.animation.Animator? = null
    private val syncHide = Runnable { showClassProgress(-1, null) }

    /**
     * Récupération de l'emploi du temps de la classe : halo bleu dégradé qui pulse sur les bords de l'écran et carte « en direct »
     * en bas avec une barre 0-100 %. [pct] < 0 masque tout ; 100 affiche « terminé » puis masque après un court instant.
     */
    fun showClassProgress(pct: Int, msg: String?) {
        val overlay = findViewById<View>(R.id.classSyncOverlay) ?: return
        overlay.removeCallbacks(syncHide)
        if (pct in 0..99) overlay.postDelayed(syncHide, 90_000)   // garde-fou : jamais d'overlay bloqué si une étape n'annonce rien
        if (pct < 0) {
            ClassSync.userRequested = false
            syncPulse?.cancel(); syncPulse = null
            overlay.visibility = View.GONE
            return
        }
        if (overlay.visibility != View.VISIBLE) {
            overlay.visibility = View.VISIBLE
            val glow = listOf(R.id.syncGlowTop, R.id.syncGlowBottom, R.id.syncBorder).mapNotNull { findViewById<View>(it) }
            val live = findViewById<View>(R.id.syncLive)
            syncPulse?.cancel()
            val anims = glow.map { v ->
                android.animation.ObjectAnimator.ofFloat(v, View.ALPHA, 0.45f, 1f).apply { duration = 1100; repeatCount = android.animation.ValueAnimator.INFINITE; repeatMode = android.animation.ValueAnimator.REVERSE }
            } + listOfNotNull(live?.let { v ->
                android.animation.ObjectAnimator.ofFloat(v, View.ALPHA, 1f, 0.45f).apply { duration = 650; repeatCount = android.animation.ValueAnimator.INFINITE; repeatMode = android.animation.ValueAnimator.REVERSE }
            })
            syncPulse = android.animation.AnimatorSet().apply { playTogether(anims); start() }
        }
        val p = pct.coerceIn(0, 100)
        findViewById<android.widget.ProgressBar>(R.id.syncBar)?.let { bar -> android.animation.ObjectAnimator.ofInt(bar, "progress", bar.progress, p).setDuration(350).start() }
        findViewById<android.widget.TextView>(R.id.syncPct)?.text = "$p %"
        if (msg != null) findViewById<android.widget.TextView>(R.id.syncMsg)?.text = msg
        if (p >= 100) overlay.postDelayed(syncHide, 1100)
    }

    private var sessionPulse: android.animation.ObjectAnimator? = null

    /** L'agenda a ses onglets Agenda / Notes / Devoirs / Cahier en bas (et Lumen sa barre de vues en plus) : le bandeau se place au-dessus. */
    fun placeSessionBanner() {
        val banner = findViewById<View>(R.id.sessionBanner) ?: return
        val onAgenda = activeFragment() is AgendaFragment
        val params = banner.layoutParams as? android.view.ViewGroup.MarginLayoutParams ?: return
        val bottom = ((if (!onAgenda) 76 else if (PrefsStore.design(this) == "lumen") 220 else 140) * resources.displayMetrics.density).toInt()
        if (params.bottomMargin != bottom) { params.bottomMargin = bottom; banner.layoutParams = params }
    }

    /** Rouge, fixe en bas à gauche, il clignote doucement (cadenas animé) pour attirer l'attention. */
    private fun showSessionBanner(show: Boolean) {
        val banner = findViewById<View>(R.id.sessionBanner) ?: return
        val show = show && !isAppBlockedForUpdate
        banner.visibility = if (show) View.VISIBLE else View.GONE
        placeSessionBanner()
        sessionPulse?.cancel(); sessionPulse = null
        banner.alpha = 1f; banner.scaleX = 1f; banner.scaleY = 1f
        if (show) {
            sessionPulse = android.animation.ObjectAnimator.ofPropertyValuesHolder(
                banner,
                android.animation.PropertyValuesHolder.ofFloat(View.ALPHA, 1f, 0.6f),
                android.animation.PropertyValuesHolder.ofFloat(View.SCALE_X, 1f, 1.05f),
                android.animation.PropertyValuesHolder.ofFloat(View.SCALE_Y, 1f, 1.05f)
            ).apply {
                duration = 700; repeatCount = android.animation.ValueAnimator.INFINITE; repeatMode = android.animation.ValueAnimator.REVERSE
                start()
            }
        }
    }

    /**
     * Session CAS expirée : l'app reste consultable (emploi du temps, notes, absences déjà synchronisés).
     * Un bandeau rouge propose de se reconnecter ; le menu de l'agenda et l'écran Compte ont aussi un bouton « Se connecter ».
     */
    fun requireLogin() {
        if (!PrefsStore.isLoggedIn(this)) return
        SessionDiag.log(this, "session déclarée expirée (bandeau affiché)")
        PrefsStore.setSessionExpired(this, true)
        showSessionBanner(true)   // sans effet tant que l'écran de mise à jour est affiché
        agendaTab()?.notifySessionExpired(true)
    }

    fun clearSessionExpired() {
        if (!PrefsStore.sessionExpired(this)) return
        PrefsStore.setSessionExpired(this, false)
        showSessionBanner(false)
        agendaTab()?.notifySessionExpired(false)
    }

    /** Vérifie la session au retour dans l'app (au plus toutes les 5 minutes). */
    private fun checkSessionIfNeeded() {
        if (isAppBlockedForUpdate || !PrefsStore.isLoggedIn(this) || PrefsStore.qaDemo(this)) return
        val now = System.currentTimeMillis()
        if (now - lastSessionCheck < 5 * 60 * 1000) return
        lastSessionCheck = now
        UcaSync.checkSession(applicationContext) { expired ->
            SessionDiag.log(applicationContext, "contrôle de session à la reprise : " + when (expired) { true -> "formulaire de connexion affiché"; false -> "session valable"; null -> "indéterminé (réseau lent ou coupé)" })
            if (expired == false) PrefsStore.setLastSessionOk(applicationContext, System.currentTimeMillis())
            if (expired == false && !isFinishing && !isDestroyed) clearSessionExpired()
            if (expired != true || isFinishing || isDestroyed) return@checkSession
            // Un seul contrôle négatif ne suffit pas : on revérifie avant de verrouiller l'app.
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                UcaSync.checkSession(applicationContext) { again ->
                    SessionDiag.log(applicationContext, "second contrôle : " + when (again) { true -> "formulaire de connexion affiché"; false -> "session valable"; null -> "indéterminé" })
                    if (again == true && !isFinishing && !isDestroyed) requireLogin()
                }
            }, 3000)
        }
    }

    /** Appelé par GateFragment juste après un login CAS réussi. */
    fun onLoggedIn() {
        // Données gardées à la déconnexion : elles ne sont montrées qu'au même compte.
        if (PrefsStore.accountOwners(this)[Sessions.MAIN] == null) { finishLogin(); return }
        Toast.makeText(this, "Vérification du compte…", Toast.LENGTH_SHORT).show()
        AccountGuard.check(this) check@{ refusal ->
            if (isFinishing || isDestroyed) return@check
            if (refusal == null) { finishLogin(); return@check }
            UcaDialog.message(this, "Données d'un autre compte",
                "Ce téléphone garde les données d'un compte, et le compte connecté n'a pas pu être reconnu comme le même.\n\n$refusal",
                UcaDialog.Action("Réessayer", primary = true) { onLoggedIn() },
                UcaDialog.Action("Tout effacer", danger = true) { confirmWipe() },
                UcaDialog.Action("Se déconnecter") { performLogout(wipe = false) })
        }
    }

    private fun finishLogin() {
        PrefsStore.setLoggedIn(this, true)
        enterApp()
        offerNotifications()
    }

    /** Appelé depuis Préférences et Compte : rien n'est effacé sans un choix explicite. */
    fun logout() {
        UcaDialog.message(this, "Se déconnecter",
            "Garder mes données : la connexion est oubliée (identifiant, mot de passe et code seront redemandés) ; notes, évolution de la moyenne, commentaires, devoirs et réglages restent sur ce téléphone.\n\nTout effacer : à choisir si quelqu'un d'autre va utiliser ce téléphone.",
            UcaDialog.Action("Garder mes données", primary = true) { performLogout(wipe = false) },
            UcaDialog.Action("Tout effacer", danger = true) { confirmWipe() },
            UcaDialog.Action("Annuler"))
    }

    private fun confirmWipe() {
        UcaDialog.message(this, "Tout effacer ?",
            "Notes, évolution de la moyenne, commentaires, devoirs et réglages seront supprimés de ce téléphone. Cette action est définitive. Pour les garder : Annuler, puis Préférences > Mes données > Enregistrer une sauvegarde.",
            UcaDialog.Action("Effacer définitivement", danger = true) { performLogout(wipe = true) },
            UcaDialog.Action("Annuler"))
    }

    /**
     * Ferme la session et revient à l'écran de connexion unique ; [wipe] efface aussi les données. La connexion à l'ENT est
     * toujours oubliée : gardée, elle reconnectait toute seule au même compte.
     */
    /** « Tout supprimer » demandé par le verrou de la page (UcaBridge.wipeEverything). */
    fun wipeEverything() = performLogout(wipe = true)

    private fun performLogout(wipe: Boolean) {
        PrefsStore.setLoggedIn(this, false)
        PrefsStore.setSessionExpired(this, false)
        showSessionBanner(false)
        PrefsStore.clearStudentProfile(this)
        ProfilePhoto.delete(this)
        val cookies = android.webkit.CookieManager.getInstance()
        cookies.removeAllCookies { cookies.flush() }
        // Le propriétaire des données reste retenu tant qu'elles restent : un autre compte ne les reprend pas.
        UcaMoodle.reset()
        MailWatcher.stop()
        // Écrans (dont la page de l'agenda) détruits avant l'effacement : rien ne doit réécrire les données ensuite.
        supportFragmentManager.popBackStackImmediate(null, androidx.fragment.app.FragmentManager.POP_BACK_STACK_INCLUSIVE)
        supportFragmentManager.beginTransaction().apply { supportFragmentManager.fragments.forEach { remove(it) } }.commitNowAllowingStateLoss()
        Sessions.forgetFriends()
        PrefsStore.clearAccountTraces(this, wipe)
        java.io.File(cacheDir, "partage").deleteRecursively()
        // Cours, notes, absences stockés en localStorage par la page (et leur copie de sécurité) : seulement si demandé.
        if (wipe) {
            android.webkit.WebStorage.getInstance().deleteAllData()
            UserBackup.clear(applicationContext)
            PrefsStore.clearAccountOwners(applicationContext)
            NotifStore.clear(applicationContext)
        }
        android.webkit.WebView(this).apply { clearCache(true); destroy() }
        // Un autre utilisateur du téléphone ne doit plus voir l'EDT dans le calendrier système.
        val appCtx = applicationContext
        AgendaFragment.nativeSyncExecutor.execute {
            AgendaFragment.lastSyncedHash = 0
            PhoneCalendarSync.clear(appCtx)
            CourseReminderScheduler.cancelAll(appCtx)
            WidgetEventsStore.clear(appCtx)
            WidgetDataStore.clear(appCtx)
            AgendaWidgetProvider.requestUpdate(appCtx)
            androidx.core.app.NotificationManagerCompat.from(appCtx).cancelAll()
        }
        showGate()
    }

    private fun enterApp() {
        if (isAppBlockedForUpdate) return
        UserBackup.allowSaves()
        bottomNav.visibility = View.VISIBLE
        if (bottomNav.selectedItemId != R.id.nav_agenda) bottomNav.selectedItemId = R.id.nav_agenda
        else showTab("tab_${R.id.nav_agenda}") { AgendaFragment() }
    }

    /** Revient à l'onglet Agenda, rechargé (après un changement de design, par exemple). */
    fun showAgenda() {
        if (supportFragmentManager.backStackEntryCount > 0) {
            supportFragmentManager.popBackStack(null, androidx.fragment.app.FragmentManager.POP_BACK_STACK_INCLUSIVE)
            bottomNav.visibility = View.VISIBLE
        }
        if (bottomNav.selectedItemId != R.id.nav_agenda) {
            bottomNav.selectedItemId = R.id.nav_agenda
        }
        agendaTab()?.reloadWebView()
    }

    private fun showTab(tag: String, factory: () -> Fragment) {
        if (isAppBlockedForUpdate) return
        if (supportFragmentManager.backStackEntryCount > 0) {
            supportFragmentManager.popBackStack(null, androidx.fragment.app.FragmentManager.POP_BACK_STACK_INCLUSIVE)
        }
        val tx = supportFragmentManager.beginTransaction()
        supportFragmentManager.fragments.forEach { f ->
            if (f.isAdded && f.tag != tag && !f.isHidden) {
                tx.hide(f)
            }
        }
        val existing = supportFragmentManager.findFragmentByTag(tag)
        if (existing != null) {
            tx.show(existing)
        } else {
            tx.add(R.id.fragmentContainer, factory(), tag)
        }
        tx.commit()
    }

    /** Ouvre un écran secondaire (Messagerie, Notifications, Préférences...) par-dessus l'onglet courant sans détruire la WebView. */
    fun openSubScreen(fragment: Fragment) {
        // État déjà enregistré (écran en arrière-plan) : ouvrir un écran à ce moment ferme l'application.
        if (isAppBlockedForUpdate || supportFragmentManager.isStateSaved) return
        val tx = supportFragmentManager.beginTransaction()
        supportFragmentManager.fragments.forEach { f ->
            if (f.isAdded && !f.isHidden) tx.hide(f)
        }
        tx.add(R.id.fragmentContainer, fragment)
            .addToBackStack(null)
            .commit()
    }

    override fun onBackPressed() {
        if (isAppBlockedForUpdate) {
            Toast.makeText(this, "Mise à jour requise pour continuer.", Toast.LENGTH_SHORT).show()
            return
        }
        if (supportFragmentManager.backStackEntryCount > 0) {
            val site = activeFragment() as? WebPageFragment
            if (site != null && site.goBackInPage()) return
            supportFragmentManager.popBackStack()
            return
        }
        val page = activeFragment() as? AgendaFragment
        if (page != null) page.handleBackInPage { leaveApp() } else leaveApp()
    }

    private fun leaveApp() {
        @Suppress("DEPRECATION")
        super.onBackPressed()
    }
}
