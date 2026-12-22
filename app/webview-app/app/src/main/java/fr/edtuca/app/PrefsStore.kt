package fr.edtuca.app

import android.content.Context
import androidx.appcompat.app.AppCompatDelegate

/**
 * Préférences persistées : état de connexion global (un seul login CAS pour
 * toute l'app, pas un login par fonctionnalité) + mode d'affichage (sombre/
 * clair/système) + réglages de notifications par catégorie.
 */
object PrefsStore {
    private const val FILE = "uca_prefs"
    private const val KEY_LOGGED_IN = "logged_in"
    private const val KEY_THEME = "theme_mode" // "dark" | "light" | "system"
    private const val KEY_NOTIF_COURS = "notif_cours"
    private const val KEY_NOTIF_COURS_LIGNE = "notif_cours_ligne"
    private const val KEY_NOTIF_BIBLIO = "notif_biblio"
    private const val KEY_NOTIF_RESTO = "notif_resto"
    private const val KEY_SYNC_AUTO = "sync_auto"
    private const val KEY_SYNC_TEL = "sync_tel"

    private fun prefs(context: Context) =
        context.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    fun isLoggedIn(context: Context): Boolean =
        prefs(context).getBoolean(KEY_LOGGED_IN, false)

    fun setLoggedIn(context: Context, value: Boolean) {
        prefs(context).edit().putBoolean(KEY_LOGGED_IN, value).apply()
    }

    fun themeMode(context: Context): String =
        prefs(context).getString(KEY_THEME, "dark") ?: "dark"

    fun setThemeMode(context: Context, mode: String) {
        prefs(context).edit().putString(KEY_THEME, mode).apply()
        applyThemeMode(mode)
    }

    /** À appeler avant toute Activity (Application.onCreate) pour que le thème soit déjà posé au premier rendu. */
    fun applyThemeMode(mode: String) {
        AppCompatDelegate.setDefaultNightMode(
            when (mode) {
                "dark" -> AppCompatDelegate.MODE_NIGHT_YES
                "light" -> AppCompatDelegate.MODE_NIGHT_NO
                else -> AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM
            }
        )
    }

    fun notifCours(context: Context) = prefs(context).getBoolean(KEY_NOTIF_COURS, true)
    fun notifCoursLigne(context: Context) = prefs(context).getBoolean(KEY_NOTIF_COURS_LIGNE, true)
    fun notifBiblio(context: Context) = prefs(context).getBoolean(KEY_NOTIF_BIBLIO, false)
    fun notifResto(context: Context) = prefs(context).getBoolean(KEY_NOTIF_RESTO, false)
    fun syncAuto(context: Context) = prefs(context).getBoolean(KEY_SYNC_AUTO, true)
    fun syncTel(context: Context) = calendarTargets(context).isNotEmpty()

    /** Agendas où écrire les cours (PhoneCalendarSync). Ancien interrupteur activé = le calendrier à part. */
    fun calendarTargets(context: Context): Set<String> =
        prefs(context).getStringSet("calendar_targets", null)?.toSet()
            ?: if (prefs(context).getBoolean(KEY_SYNC_TEL, false)) setOf(PhoneCalendarSync.LOCAL) else emptySet()

    fun setCalendarTargets(context: Context, ids: Set<String>) { prefs(context).edit().putStringSet("calendar_targets", ids).apply() }

    fun setBool(context: Context, key: String, value: Boolean) {
        prefs(context).edit().putBoolean(key, value).apply()
    }

    const val K_NOTIF_COURS = KEY_NOTIF_COURS
    const val K_NOTIF_COURS_LIGNE = KEY_NOTIF_COURS_LIGNE
    const val K_NOTIF_BIBLIO = KEY_NOTIF_BIBLIO
    const val K_NOTIF_RESTO = KEY_NOTIF_RESTO
    const val K_SYNC_AUTO = KEY_SYNC_AUTO
    const val K_SYNC_TEL = KEY_SYNC_TEL

    const val KEY_INSTALLED_COMMIT = "installed_commit"
    const val KEY_INSTALLED_BUNDLE_VER = "installed_bundle_ver"

    fun installedCommit(context: Context): String =
        prefs(context).getString(KEY_INSTALLED_COMMIT, "dcf1390") ?: "dcf1390"

    fun setInstalledCommit(context: Context, sha: String) {
        prefs(context).edit().putString(KEY_INSTALLED_COMMIT, sha).apply()
    }

    fun installedBundleVersion(context: Context): String =
        prefs(context).getString(KEY_INSTALLED_BUNDLE_VER, "1.1.0") ?: "1.1.0"

    fun setInstalledBundleVersion(context: Context, ver: String) {
        prefs(context).edit().putString(KEY_INSTALLED_BUNDLE_VER, ver).apply()
    }

    private val secureCache = java.util.concurrent.ConcurrentHashMap<String, String>()
    private const val MISSING_SENTINEL = "\u0000__MISSING__"

    /** Identité de l'étudiant et formation : chiffrées au repos (SecureStore) ; les anciennes valeurs en clair sont encore lues. */
    private fun secureGet(context: Context, key: String): String? {
        secureCache[key]?.let { return if (it == MISSING_SENTINEL) null else it }
        val dec = prefs(context).getString(key, null)?.let { SecureStore.readable(it) }
        secureCache[key] = dec ?: MISSING_SENTINEL
        return dec
    }

    private const val KEY_STUDENT_NAME = "student_name"
    private const val KEY_STUDENT_ID = "student_id"
    private const val KEY_STUDENT_EMAIL = "student_email"
    private const val KEY_STUDENT_FORMATION = "student_formation"
    private const val KEY_STUDENT_BIRTH = "student_birth"
    private const val KEY_STUDENT_GROUP = "student_group"

    fun studentName(context: Context): String =
        secureGet(context, KEY_STUDENT_NAME) ?: ""

    fun studentId(context: Context): String =
        secureGet(context, KEY_STUDENT_ID) ?: ""

    fun studentEmail(context: Context): String =
        secureGet(context, KEY_STUDENT_EMAIL) ?: ""

    fun studentFormation(context: Context): String =
        secureGet(context, KEY_STUDENT_FORMATION) ?: ""

    fun studentBirth(context: Context): String =
        secureGet(context, KEY_STUDENT_BIRTH) ?: ""

    fun studentGroup(context: Context): String =
        secureGet(context, KEY_STUDENT_GROUP) ?: ""

    fun setStudentProfile(
        context: Context,
        name: String? = null,
        id: String? = null,
        email: String? = null,
        formation: String? = null,
        birth: String? = null,
        group: String? = null
    ) {
        if (Sessions.isFriend(context)) return   // le profil affiché reste celui du compte principal
        val editor = prefs(context).edit()
        name?.let { secureCache[KEY_STUDENT_NAME] = it; putSecure(editor, KEY_STUDENT_NAME, it) }
        id?.let { secureCache[KEY_STUDENT_ID] = it; putSecure(editor, KEY_STUDENT_ID, it) }
        email?.let { secureCache[KEY_STUDENT_EMAIL] = it; putSecure(editor, KEY_STUDENT_EMAIL, it) }
        formation?.let { secureCache[KEY_STUDENT_FORMATION] = it; putSecure(editor, KEY_STUDENT_FORMATION, it) }
        birth?.let { secureCache[KEY_STUDENT_BIRTH] = it; putSecure(editor, KEY_STUDENT_BIRTH, it) }
        group?.let { secureCache[KEY_STUDENT_GROUP] = it; putSecure(editor, KEY_STUDENT_GROUP, it) }
        editor.apply()
    }

    /** Une seule fois : efface les profils enregistrés par d'anciennes versions (qui pouvaient contenir un enseignant). */
    fun migrateProfileOnce(context: Context) {
        val p = prefs(context)
        if (p.getInt("profile_schema", 0) >= 2) return
        clearStudentProfile(context)
        p.edit().putInt("profile_schema", 2).apply()
    }

    /** Designs de l'agenda embarqués dans l'app : chacun a ses pages (legacy-site/designs) et son image (design-previews). */
    data class Design(val id: String, val name: String, val description: String)

    /** Celui qu'affiche index.html tant que rien n'a été choisi. */
    const val DEFAULT_DESIGN = "anime"

    val DESIGNS = listOf(
        Design("anime", "Animé", "Sombre, touches turquoise"),
        Design("studio", "Studio", "Gris sombre, boutons arrondis. Très proche de Professionnel dans l'application."),
        Design("professionnel", "Professionnel", "Gris sombre et sobre. Très proche de Studio dans l'application."),
        Design("lumen", "Lumen", "Effet verre, barre de vues en bas"),
        Design("carnet", "Carnet", "Papier, écriture manuscrite, post-it"),
        Design("quai", "Quai", "Tableau de départs : graphite, ambre, angles droits")
    )

    /** Design choisi (agenda de l'app), ou null s'il n'a jamais été choisi. */
    fun design(context: Context): String? =
        prefs(context).getString("design", null)?.let { id -> if (id == "bulletin") "lumen" else id } // « bulletin » est devenu « lumen »
            ?.takeIf { id -> DESIGNS.any { it.id == id } }

    fun setDesign(context: Context, id: String) {
        if (DESIGNS.none { it.id == id }) return
        prefs(context).edit().putString("design", id).apply()
    }

    /** Test seulement (APK débogable) : agenda en mode démonstration, aucune connexion à Odin. Ignoré dans l'app publiée. */
    fun qaDemo(context: Context): Boolean =
        (context.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0 &&
            prefs(context).getBoolean("qa_demo", false)

    /** Session CAS expirée : l'app reste consultable (données déjà synchronisées), un bandeau propose de se reconnecter. */
    fun sessionExpired(context: Context): Boolean = prefs(context).getBoolean("session_expired", false)
    fun setSessionExpired(context: Context, value: Boolean) {
        val changed = sessionExpired(context) != value
        prefs(context).edit().putBoolean("session_expired", value).apply()
        if (changed) try { WidgetRenderer.updateAll(context.applicationContext) } catch (_: Exception) { /* un widget en retard n'est pas grave */ }
        if (!value) setSessionTold(context, false)   // reconnecté : la prochaine expiration sera annoncée
    }

    /** Maintien de la session : contrôle silencieux toutes les 30 min (WorkManager), avec les cookies que la WebView garde déjà.
     *  Aucun mot de passe n'est stocké ; la durée réelle reste décidée par le CAS de l'UCA et par la confiance 2FA choisie à la connexion. */
    fun keepAlive(context: Context): Boolean = prefs(context).getBoolean("session_keepalive", true)
    fun setKeepAlive(context: Context, v: Boolean) { prefs(context).edit().putBoolean("session_keepalive", v).apply() }
    /** Dernier contrôle de session réussi (millisecondes), 0 = jamais. */
    fun lastSessionOk(context: Context): Long = prefs(context).getLong("session_last_ok", 0L)
    fun setLastSessionOk(context: Context, t: Long) { prefs(context).edit().putLong("session_last_ok", t).apply() }

    /** Durée de conservation des notifications non gardées, en jours (0 = illimité). */
    fun notifKeepDays(context: Context): Int = prefs(context).getInt("notif_keep_days", 30)
    fun setNotifKeepDays(context: Context, days: Int) { prefs(context).edit().putInt("notif_keep_days", days).apply() }

    /** Interrupteurs d'affichage par catégorie (la liste dans l'application garde tout). */
    fun notifOn(context: Context, type: String): Boolean = when (type) {
        "note", "edt", "absence", "digest", "exam", "task" -> prefs(context).getBoolean("notif_$type", true)
        "mail" -> notifMail(context)
        else -> true
    }
    fun setNotifOn(context: Context, type: String, v: Boolean) { prefs(context).edit().putBoolean("notif_$type", v).apply() }
    /** Fréquence du contrôle en arrière-plan, en minutes (0 = jamais). */
    fun notifEvery(context: Context): Int = prefs(context).getInt("notif_every", 60)
    fun setNotifEvery(context: Context, minutes: Int) { prefs(context).edit().putInt("notif_every", minutes).apply() }
    /** « Reconnecte-toi » déjà annoncé pour la session expirée en cours. */
    fun sessionTold(context: Context): Boolean = prefs(context).getBoolean("session_told", false)
    fun setSessionTold(context: Context, v: Boolean) { prefs(context).edit().putBoolean("session_told", v).apply() }

    private fun flag(context: Context, key: String, def: Boolean) = prefs(context).getBoolean(key, def)
    fun showGrade(context: Context) = flag(context, "notif_show_grade", false)
    fun quietBusy(context: Context) = flag(context, "notif_quiet_busy", true)
    fun quietFreeDays(context: Context) = flag(context, "notif_quiet_free", false)
    /** Délai du rappel avant un cours, en minutes. */
    fun reminderLead(context: Context): Int = prefs(context).getInt("reminder_lead", 15)
    fun setReminderLead(context: Context, v: Int) { prefs(context).edit().putInt("reminder_lead", v).apply() }
    fun setFlag(context: Context, key: String, v: Boolean) { prefs(context).edit().putBoolean(key, v).apply() }

    /** Dernier contrôle en arrière-plan : « instant|résultat », affiché dans les Préférences. */
    fun lastCheck(context: Context): String = prefs(context).getString("notif_last_check", "") ?: ""
    fun setLastCheck(context: Context, result: String) { prefs(context).edit().putString("notif_last_check", "${System.currentTimeMillis()}|$result").apply() }

    /** La demande d'autorisation des notifications n'est proposée qu'une fois d'elle-même. */
    fun notifAsked(context: Context): Boolean = prefs(context).getBoolean("notif_asked", false)
    fun setNotifAsked(context: Context) { prefs(context).edit().putBoolean("notif_asked", true).apply() }

    fun notifMail(context: Context): Boolean = prefs(context).getBoolean("notif_mail", true)
    fun setNotifMail(context: Context, v: Boolean) { prefs(context).edit().putBoolean("notif_mail", v).apply() }
    /** Dernier nombre de mails non lus vu (-1 = jamais relevé : la première fois on ne notifie pas). */
    fun mailUnread(context: Context): Int = prefs(context).getInt("mail_unread", -1)
    fun setMailUnread(context: Context, n: Int) { prefs(context).edit().putInt("mail_unread", n).apply() }
    fun gradeCount(context: Context): Int = prefs(context).getInt("grade_count", -1)
    fun setGradeCount(context: Context, n: Int) { prefs(context).edit().putInt("grade_count", n).apply() }
    /** Notes déjà vues (« matière|évaluation » -> note), pour savoir lesquelles sont nouvelles. null = jamais relevé. */
    fun gradeSeen(context: Context): String? = prefs(context).getString("grade_seen", null)?.let { SecureStore.readable(it) }
    fun setGradeSeen(context: Context, json: String) { prefs(context).edit().apply { putSecure(this, "grade_seen", json) }.apply() }

    /** Valeur chiffrée, ou rien : jamais de repli en clair. */
    private fun putSecure(editor: android.content.SharedPreferences.Editor, key: String, value: String) {
        val sealed = SecureStore.encrypt(value)
        if (sealed == null) editor.remove(key) else editor.putString(key, sealed)
    }

    /** Anciennes versions : « grade_seen » (toutes les notes) était écrit en clair. */
    fun sealLegacyGradeSeen(context: Context) {
        val raw = prefs(context).getString("grade_seen", null) ?: return
        if (!SecureStore.isEncrypted(raw)) setGradeSeen(context, raw)
    }

    /** Traces d'un compte à la déconnexion ; [wipe] : « Tout effacer », les notes déjà vues et le journal partent aussi. */
    fun clearAccountTraces(context: Context, wipe: Boolean) {
        prefs(context).edit().apply {
            remove("mail_unread")
            if (wipe) { remove("grade_seen"); remove("grade_count"); remove("diag_session_log"); remove("notif_last_check") }
        }.apply()
    }

    /** Adresse de l'export iCalendar d'ADE (classe entière) : seulement des numéros de ressources, aucun jeton. */
    /** Un lien par session (compte principal ou ami) : jamais le planning de l'un affiché chez l'autre. */
    private fun adeKey(context: Context): String = activeSession(context).let { if (it == Sessions.MAIN) "ade_url" else "ade_url_$it" }
    fun adeUrl(context: Context): String? = secureGet(context, adeKey(context))
    fun setAdeUrl(context: Context, url: String?) {
        val key = adeKey(context)
        secureCache[key] = url ?: MISSING_SENTINEL
        prefs(context).edit().apply { if (url == null) remove(key) else putString(key, SecureStore.encrypt(url) ?: url) }.apply()
    }

    fun activeSession(context: Context): String = prefs(context).getString("active_session", null) ?: Sessions.MAIN
    fun setActiveSession(context: Context, id: String) { prefs(context).edit().putString("active_session", id).apply() }

    /** Compte UCA auquel appartient chaque session (voir AccountGuard). */
    fun accountOwners(context: Context): Map<String, String> =
        prefs(context).all.filterKeys { it.startsWith("owner_") }.entries.associate { it.key.removePrefix("owner_") to it.value.toString() }
    fun setAccountOwner(context: Context, session: String, id: String?) { prefs(context).edit().apply { if (id == null) remove("owner_$session") else putString("owner_$session", id) }.apply() }
    fun clearAccountOwners(context: Context) {
        prefs(context).edit().apply { prefs(context).all.keys.filter { it.startsWith("owner_") }.forEach { remove(it) } }.apply()
    }

    /** Déconnexion : les liens ADE de toutes les sessions sont oubliés. */
    fun clearSessionData(context: Context) {
        val keys = prefs(context).all.keys.filter { it.startsWith("ade_url") }
        keys.forEach { secureCache[it] = MISSING_SENTINEL }
        prefs(context).edit().apply { keys.forEach { remove(it) }; remove("active_session") }.apply()
    }

    /** Projet ADE de l'année : réglable à la main (Filtres > classe), sinon celui du code (ClassSync.ADE_PROJECT_ID). */
    fun adeProject(context: Context): Int = prefs(context).getInt("ade_project", ClassSync.ADE_PROJECT_ID).takeIf { it in 1..999 } ?: ClassSync.ADE_PROJECT_ID
    fun setAdeProject(context: Context, project: Int) { if (project in 1..999) prefs(context).edit().putInt("ade_project", project).apply() }

    fun clearStudentProfile(context: Context) {
        clearSessionData(context)
        listOf(KEY_STUDENT_NAME, KEY_STUDENT_ID, KEY_STUDENT_EMAIL, KEY_STUDENT_FORMATION, KEY_STUDENT_BIRTH, KEY_STUDENT_GROUP)
            .forEach { secureCache[it] = MISSING_SENTINEL }
        prefs(context).edit()
            .remove(KEY_STUDENT_NAME).remove(KEY_STUDENT_ID).remove(KEY_STUDENT_EMAIL)
            .remove(KEY_STUDENT_FORMATION).remove(KEY_STUDENT_BIRTH).remove(KEY_STUDENT_GROUP)
            .apply()
    }
}
