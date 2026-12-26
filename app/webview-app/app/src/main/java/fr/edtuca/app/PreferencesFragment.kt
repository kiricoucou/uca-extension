package fr.edtuca.app

import android.Manifest
import android.os.Build
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.fragment.app.Fragment
import com.google.android.material.switchmaterial.SwitchMaterial

/**
 * Écran Préférences unique : synchronisation (calendrier téléphone réel,
 * demande la permission au moment où on active le switch), notifications
 * par catégorie (idem pour "Prochains cours"), langue, déconnexion. Un seul
 * endroit pour tous les réglages, comme dans l'app officielle.
 *
 * Pas de choix de thème ici : sombre/turquoise est LE thème du projet
 * (site, extension, app), pas une option — un mode clair casserait la
 * cohérence qu'on vient d'établir entre les écrans natifs et l'Agenda
 * embarqué (qui n'a plus de variante claire). Voir PrefsStore.applyThemeMode.
 */
class PreferencesFragment : Fragment() {

    private val calendarSheet = CalendarSheet(this)
    private lateinit var switchCours: SwitchMaterial

    private val notifPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        PrefsStore.setBool(requireContext(), PrefsStore.K_NOTIF_COURS, granted)
        switchCours.isChecked = granted
    }

    private var permissionButton: View? = null
    private val permissionOnly = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        refreshPermissionButton()
        if (!granted) openNotificationSettings()
    }

    private fun refreshPermissionButton() {
        val ctx = context ?: return
        permissionButton?.visibility = if (androidx.core.app.NotificationManagerCompat.from(ctx).areNotificationsEnabled()) View.GONE else View.VISIBLE
    }

    private fun openNotificationSettings() {
        val ctx = context ?: return
        val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
            android.content.Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, ctx.packageName)
        else android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.fromParts("package", ctx.packageName, null))
        try { startActivity(intent) } catch (_: Exception) { toast("Ouvre les réglages Android de l'application pour autoriser les notifications.") }
    }

    private var checkText: TextView? = null
    private var batteryButton: View? = null

    /** « Dernière vérification : 8 déc. 08:40, tout a été vérifié » et alerte si Android restreint la batterie. */
    private fun refreshCheckStatus() {
        val ctx = context ?: return
        val parts = PrefsStore.lastCheck(ctx).split("|", limit = 2)
        val at = parts[0].toLongOrNull()
        val restricted = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
            (ctx.getSystemService(android.content.Context.ACTIVITY_SERVICE) as android.app.ActivityManager).isBackgroundRestricted
        val last = if (at == null) "Aucune vérification en arrière-plan pour l'instant."
            else "Dernière vérification : " + Dates.phrase(at) + ", " + parts.getOrElse(1) { "" } + "."
        checkText?.text = if (restricted) "$last\nAndroid restreint la batterie de l'application : les notifications peuvent ne pas arriver." else last
        batteryButton?.visibility = if (restricted) View.VISIBLE else View.GONE
    }

    override fun onResume() {
        super.onResume()
        refreshPermissionButton()
        refreshCheckStatus()
    }

    private val exportData = registerForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri ->
        val ctx = context ?: return@registerForActivityResult
        if (uri == null) return@registerForActivityResult
        try {
            val text = UserBackup.exportText(ctx) ?: error("aucune donnée")
            ctx.contentResolver.openOutputStream(uri, "wt")!!.use { it.write(text.toByteArray(Charsets.UTF_8)) }
            toast("Sauvegarde enregistrée.")
        } catch (e: Exception) { toast("Enregistrement impossible.") }
    }

    private val importData = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        val ctx = context ?: return@registerForActivityResult
        if (uri == null) return@registerForActivityResult
        val text = try {
            ctx.contentResolver.openInputStream(uri)!!.use { input ->
                val reader = input.bufferedReader()
                val out = StringBuilder()
                val buffer = CharArray(8192)
                while (true) {
                    val n = reader.read(buffer)
                    if (n < 0 || out.length > UserBackup.MAX_CHARS) break
                    out.append(buffer, 0, n)
                }
                out.toString()
            }
        } catch (e: Exception) { "" }
        if (UserBackup.stageImport(ctx, text)) toast("Fichier reçu : ouvre l'onglet Agenda pour terminer la restauration.")
        else toast("Ce n'est pas un fichier de sauvegarde de l'application (.ucasync).")
    }

    /** Verrou par code actif : le code est demandé avant d'écrire les données en clair dans un fichier. */
    private fun withCode(run: () -> Unit) {
        val ctx = context ?: return
        val lock = AppLock.read(UserBackup.load(ctx)) ?: return run()
        val prefs = ctx.getSharedPreferences("uca_prefs", android.content.Context.MODE_PRIVATE)
        val wait = prefs.getLong("export_lock_until", 0L) - System.currentTimeMillis()
        if (wait > 0) { toast("Trop d'essais. Réessaie dans ${(wait + 999) / 1000} s."); return }
        UcaDialog.secret(ctx, "🔒 Code de sécurité", "Le fichier contiendra tes notes, absences et devoirs en clair.") { code ->
            if (AppLock.verify(code, lock)) {
                prefs.edit().remove("export_fails").remove("export_lock_until").apply()
                run()
            } else {
                val fails = prefs.getInt("export_fails", 0) + 1
                prefs.edit().putInt("export_fails", fails).putLong("export_lock_until", System.currentTimeMillis() + AppLock.waitAfter(fails)).apply()
                toast("Code incorrect.")
            }
        }
    }

    private fun toast(message: String) {
        context?.let { Lang.toast(it, message, android.widget.Toast.LENGTH_LONG).show() }
    }

    override fun onCreateView(
        inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?
    ): View {
        val root = inflater.inflate(R.layout.fragment_preferences, container, false)
        root.findViewById<TextView>(R.id.topbarTitle).text = "Préférences"
        root.findViewById<View>(R.id.backBtn).visibility = View.VISIBLE
        root.findViewById<View>(R.id.backBtn).setOnClickListener {
            requireActivity().supportFragmentManager.popBackStack()
        }
        root.findViewById<TextView>(R.id.btnLanguage).apply {
            text = "🌐 " + Lang.tr("Langue") + " : " + Lang.CHOICES.first { it.first == Lang.choice() }.second
            setOnClickListener {
                UcaDialog.choice(requireContext(), "Langue de l'application", Lang.CHOICES.map { it.second }, Lang.CHOICES.indexOfFirst { it.first == Lang.choice() }) { i ->
                    Lang.set(Lang.CHOICES[i].first)
                    WidgetRenderer.updateAll(requireContext().applicationContext)
                    // Écran principal rouvert à neuf : recreate() restaurerait les anciens onglets par-dessus les nouveaux.
                    startActivity(android.content.Intent(requireContext(), MainActivity::class.java)
                        .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK or android.content.Intent.FLAG_ACTIVITY_CLEAR_TASK))
                }
            }
        }
        root.findViewById<View>(R.id.btnWidgets).setOnClickListener { (activity as? MainActivity)?.openSubScreen(WidgetGalleryFragment()) }

        val ctx = requireContext()

        bindSwitch(root, R.id.switchSyncAuto, PrefsStore.syncAuto(ctx)) { v -> PrefsStore.setBool(ctx, PrefsStore.K_SYNC_AUTO, v) }

        root.findViewById<View>(R.id.btnCalendar)?.setOnClickListener { calendarSheet.open() }

        // Rappels "Prochains cours" : vraie notification locale programmée (CourseReminderScheduler),
        // besoin de POST_NOTIFICATIONS sur Android 13+ seulement.
        switchCours = root.findViewById(R.id.switchCours)
        switchCours.isChecked = PrefsStore.notifCours(ctx)
        switchCours.setOnCheckedChangeListener { _, checked ->
            if (checked && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            } else {
                PrefsStore.setBool(ctx, PrefsStore.K_NOTIF_COURS, checked)
            }
        }

        // Maintien de la session : l'app ne demande pas de se reconnecter à chaque ouverture ; un contrôle silencieux toutes les 30 min
        // garde la session CAS/Odin vivante tant que l'UCA l'accepte (aucun mot de passe n'est enregistré).
        val txtKeep = root.findViewById<TextView>(R.id.txtKeepAlive)
        fun keepText() { txtKeep?.text = SessionKeeper.statusText(ctx) }
        bindSwitch(root, R.id.switchKeepAlive, PrefsStore.keepAlive(ctx)) { v -> PrefsStore.setKeepAlive(ctx, v); keepText() }
        keepText()
        bindSwitch(root, R.id.switchMail, PrefsStore.notifMail(ctx)) { v -> PrefsStore.setNotifMail(ctx, v) }
        listOf(R.id.switchNote to "note", R.id.switchEdt to "edt", R.id.switchAbsence to "absence",
            R.id.switchDigest to "digest", R.id.switchExam to "exam", R.id.switchTask to "task").forEach { (id, type) ->
            bindSwitch(root, id, PrefsStore.notifOn(ctx, type)) { v -> PrefsStore.setNotifOn(ctx, type, v) }
        }
        // Autorisation Android : bouton visible tant que le téléphone bloque les notifications de l'application.
        root.findViewById<View>(R.id.btnNotifPermission)?.setOnClickListener {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && (shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS) || !PrefsStore.notifAsked(ctx))) {
                PrefsStore.setNotifAsked(ctx)
                permissionOnly.launch(Manifest.permission.POST_NOTIFICATIONS)
            } else openNotificationSettings()
        }
        permissionButton = root.findViewById(R.id.btnNotifPermission)
        refreshPermissionButton()
        bindSwitch(root, R.id.switchCoursLigne, PrefsStore.notifCoursLigne(ctx)) { v -> PrefsStore.setBool(ctx, PrefsStore.K_NOTIF_COURS_LIGNE, v) }
        bindSwitch(root, R.id.switchBiblio, PrefsStore.notifBiblio(ctx)) { v -> PrefsStore.setBool(ctx, PrefsStore.K_NOTIF_BIBLIO, v) }
        bindSwitch(root, R.id.switchResto, PrefsStore.notifResto(ctx)) { v -> PrefsStore.setBool(ctx, PrefsStore.K_NOTIF_RESTO, v) }
        // Aucune source fiable pour ces trois alertes (cours en ligne, bibliothèques, restaurants) : interrupteurs masqués plutôt qu'inopérants.
        listOf(R.id.switchCoursLigne, R.id.switchBiblio, R.id.switchResto).forEach { id ->
            val sw = root.findViewById<View>(id) ?: return@forEach
            ((sw.parent as? View)?.takeIf { it.id != R.id.fragmentContainer } ?: sw).visibility = View.GONE
        }

        bindSwitch(root, R.id.switchShowGrade, PrefsStore.showGrade(ctx)) { v -> PrefsStore.setFlag(ctx, "notif_show_grade", v) }
        bindSwitch(root, R.id.switchQuietBusy, PrefsStore.quietBusy(ctx)) { v -> PrefsStore.setFlag(ctx, "notif_quiet_busy", v) }
        bindSwitch(root, R.id.switchQuietFree, PrefsStore.quietFreeDays(ctx)) { v -> PrefsStore.setFlag(ctx, "notif_quiet_free", v) }
        val btnLead = root.findViewById<android.widget.Button>(R.id.btnReminderLead)
        val leads = listOf(5, 10, 15, 30)
        fun leadLabel() = "${PrefsStore.reminderLead(ctx)} min"
        btnLead?.text = leadLabel()
        btnLead?.setOnClickListener {
            UcaDialog.choice(ctx, "Me prévenir avant un cours", leads.map { "$it min avant" }, leads.indexOf(PrefsStore.reminderLead(ctx)).coerceAtLeast(0)) { which ->
                PrefsStore.setReminderLead(ctx, leads[which])
                if (PrefsStore.notifCours(ctx)) WidgetEventsStore.allEvents(ctx).takeIf { it.isNotEmpty() }?.let { CourseReminderScheduler.schedule(ctx.applicationContext, it) }
                btnLead.text = leadLabel()
            }
        }

        checkText = root.findViewById(R.id.txtNotifCheck)
        batteryButton = root.findViewById(R.id.btnNotifBattery)
        batteryButton?.setOnClickListener {
            try { startActivity(android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.fromParts("package", ctx.packageName, null))) }
            catch (_: Exception) { toast("Ouvre les réglages Android de l'application, rubrique Batterie.") }
        }
        root.findViewById<View>(R.id.btnNotifTest)?.setOnClickListener {
            if (!androidx.core.app.NotificationManagerCompat.from(ctx).areNotificationsEnabled()) toast("Android bloque les notifications : autorise-les d'abord.")
            else NotifStore.post(ctx, "test", "Notification d'essai", "Les notifications de l'application fonctionnent.")
        }
        refreshCheckStatus()

        // Fréquence du contrôle en arrière-plan (application fermée).
        val btnEvery = root.findViewById<android.widget.Button>(R.id.btnNotifEvery)
        val everyChoices = listOf(30 to "toutes les 30 min", 60 to "toutes les heures", 180 to "toutes les 3 heures", 0 to "jamais")
        fun everyLabel() = everyChoices.firstOrNull { it.first == PrefsStore.notifEvery(ctx) }?.second ?: "toutes les heures"
        btnEvery?.text = everyLabel()
        btnEvery?.setOnClickListener {
            UcaDialog.choice(ctx, "Vérifier les nouveautés", everyChoices.map { it.second }, everyChoices.indexOfFirst { it.first == PrefsStore.notifEvery(ctx) }.coerceAtLeast(0), "Pause de 22 h à 7 h.") { which ->
                PrefsStore.setNotifEvery(ctx, everyChoices[which].first)
                NotifWorker.schedule(ctx.applicationContext)
                btnEvery.text = everyLabel()
            }
        }

        // Durée de conservation des notifications (les « gardées » ne sont jamais supprimées).
        val btnKeep = root.findViewById<android.widget.Button>(R.id.btnNotifKeep)
        val keepChoices = listOf(7 to "7 jours", 14 to "14 jours", 30 to "30 jours", 90 to "90 jours", 0 to "Illimitée")
        fun keepLabel() = keepChoices.firstOrNull { it.first == PrefsStore.notifKeepDays(ctx) }?.second ?: "30 jours"
        btnKeep?.text = keepLabel()
        btnKeep?.setOnClickListener {
            UcaDialog.choice(ctx, "Conserver les notifications", keepChoices.map { it.second }, keepChoices.indexOfFirst { it.first == PrefsStore.notifKeepDays(ctx) }.coerceAtLeast(0), "Les notifications gardées (★) ne sont jamais supprimées.") { which ->
                PrefsStore.setNotifKeepDays(ctx, keepChoices[which].first)
                btnKeep.text = keepLabel()
                NotifStore.list(ctx)   // applique tout de suite la nouvelle durée
            }
        }

        root.findViewById<View>(R.id.btnDiag)?.setOnClickListener {
            val report = SessionDiag.report(ctx)
            UcaDialog.message(ctx, "Diagnostic de connexion", report,
                UcaDialog.Action("Copier", primary = true) {
                    val cm = ctx.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
                    cm.setPrimaryClip(android.content.ClipData.newPlainText("Diagnostic My UCA", report))
                    Lang.toast(ctx, "Diagnostic copié.", android.widget.Toast.LENGTH_SHORT).show()
                },
                UcaDialog.Action("Fermer"))
        }

        // Design de l'agenda : liste avec une image de chaque design.
        val btnDesign = root.findViewById<android.widget.Button>(R.id.btnDesign)
        val chosen = PrefsStore.design(ctx) ?: PrefsStore.DEFAULT_DESIGN
        btnDesign?.text = "Design : " + (PrefsStore.DESIGNS.firstOrNull { it.id == chosen }?.name ?: chosen)
        btnDesign?.setOnClickListener { (requireActivity() as MainActivity).openSubScreen(DesignPickerFragment()) }

        // Mes données : un fichier choisi par l'utilisateur est le seul moyen de les garder après une désinstallation.
        root.findViewById<View>(R.id.btnExportData)?.setOnClickListener {
            if (UserBackup.exportText(ctx) == null) {
                toast("Aucune donnée à enregistrer : ouvre d'abord l'agenda.")
            } else {
                withCode {
                    val day = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date())
                    exportData.launch("emploi-du-temps-uca-$day.ucasync")
                }
            }
        }
        root.findViewById<View>(R.id.btnImportData)?.setOnClickListener { importData.launch(arrayOf("*/*")) }

        root.findViewById<View>(R.id.btnLogout).setOnClickListener {
            (requireActivity() as MainActivity).logout()
        }

        val txtGithubStatus = root.findViewById<TextView>(R.id.txtGithubUpdateStatus)
        root.findViewById<View>(R.id.btnCheckGithubUpdate)?.setOnClickListener {
            txtGithubStatus?.text = "Vérification en cours sur GitHub (branche main)..."
            val act = requireActivity() as MainActivity
            act.checkGithubUpdate { updateAvailable ->
                if (!updateAvailable) {
                    act.checkLiveUpdate(manual = true) { message -> txtGithubStatus?.text = message }
                }
            }
        }

        root.findViewById<View>(R.id.btnForceUpdate)?.setOnClickListener {
            txtGithubStatus?.text = "Mise à jour forcée : téléchargement du paquet signé depuis GitHub..."
            val act = requireActivity() as MainActivity
            act.checkLiveUpdate(manual = true, force = true) { message -> txtGithubStatus?.text = message }
        }

        // Le test de l'écran de mise à jour bloquant n'existe que dans les versions de test (jamais publiées).
        if ((ctx.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) == 0) root.findViewById<View>(R.id.btnTestBlockingUpdate)?.visibility = View.GONE
        root.findViewById<View>(R.id.btnTestBlockingUpdate)?.setOnClickListener {
            (requireActivity() as MainActivity).triggerSimulatedUpdateTest()
        }

        try {
            val pkg = ctx.packageManager.getPackageInfo(ctx.packageName, 0)
            root.findViewById<TextView>(R.id.aboutVersion).text = "Version ${pkg.versionName}"
        } catch (e: Exception) { }

        return root
    }

    private fun bindSwitch(root: View, id: Int, initial: Boolean, onChange: (Boolean) -> Unit) {
        val switch = root.findViewById<SwitchMaterial>(id)
        switch.isChecked = initial
        switch.setOnCheckedChangeListener { _, checked -> onChange(checked) }
    }
}
