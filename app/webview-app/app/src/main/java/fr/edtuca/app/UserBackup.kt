package fr.edtuca.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Garde des données de l'utilisateur, en dehors du stockage de la WebView.
 *
 * La page recopie ses données ici à chaque changement (core/env.js). Le fichier est dans filesDir : il reste en place
 * quand une nouvelle version de l'APK est installée par-dessus l'ancienne, et la page le reprend si son propre stockage
 * est vide ou illisible. Une désinstallation efface tout, ce fichier compris : seul un fichier enregistré par
 * l'utilisateur (Préférences > Mes données) y survit. Rien n'est envoyé hors du téléphone.
 */
object UserBackup {
    private const val DIR = "user-backup"
    private const val CURRENT = "donnees.json"
    private const val PENDING = "import-en-attente.json"
    private const val DAILY_PREFIX = "jour-"
    private const val DAILY_KEPT = 7
    const val MAX_CHARS = 8 * 1024 * 1024

    private val DATA_KEYS = listOf(
        "uca_events", "uca_releve_notes", "uca_notes_history", "uca_notes",
        "uca_grade_notes", "uca_tasks", "uca_moodle", "uca_settings"
    )

    private fun dir(ctx: Context) = File(ctx.filesDir, DIR).apply { mkdirs() }

    /** Le « store » d'une copie valide et contenant des données, sinon null. */
    private fun storeOf(json: String?): JSONObject? = try {
        val store = JSONObject(JSONObject(json!!).getString("store"))
        if (DATA_KEYS.any { store.has(it) && !store.isNull(it) }) store else null
    } catch (_: Exception) { null }

    /** Lit un fichier de copie : déchiffré s'il l'est, tel quel s'il date d'avant le chiffrement. */
    private fun readPlain(f: File): String? = try { if (f.isFile) SecureStore.readable(f.readText()) else null } catch (_: Exception) { null }

    private fun writeAtomically(target: File, text: String) {
        val tmp = File(target.parentFile, target.name + ".tmp")
        FileOutputStream(tmp).use { it.write(text.toByteArray(Charsets.UTF_8)); it.fd.sync() }
        if (!tmp.renameTo(target)) { target.delete(); tmp.renameTo(target) }
    }

    private fun dailyFiles(ctx: Context): List<File> =
        dir(ctx).listFiles { f -> f.name.startsWith(DAILY_PREFIX) && f.name.endsWith(".json") }?.sortedByDescending { it.name } ?: emptyList()

    private val saveExecutor = java.util.concurrent.Executors.newSingleThreadExecutor()
    private val stateLock = Any()
    @Volatile private var latestInMemory: String? = null
    private var generation = 0                        // augmente à chaque effacement : une écriture plus ancienne est abandonnée
    @Volatile private var frozen = false              // effacé : plus aucune copie acceptée avant la prochaine entrée dans l'app
    @Volatile private var lockCache: Set<String>? = null

    /** Appelé (hors thread principal) quand le verrou par code change. */
    @Volatile var onLockChange: (() -> Unit)? = null

    /** Rubriques protégées par le verrou par code (vide si le verrou est coupé). */
    fun lockedRubrics(ctx: Context): Set<String> =
        lockCache ?: (AppLock.read(load(ctx))?.rubrics ?: emptySet()).also { lockCache = it }

    fun allowSaves() { frozen = false }

    /** Une copie vide ou illisible ne remplace jamais une copie qui contient des données. */
    fun save(ctx: Context, json: String) {
        if (json.length > MAX_CHARS || storeOf(json) == null) return
        val mine: Int
        synchronized(stateLock) {
            if (frozen) return
            latestInMemory = json
            mine = generation
        }
        val appCtx = ctx.applicationContext
        saveExecutor.execute {
            saveSync(appCtx, json, mine)
            val lock = AppLock.read(json)
            val rubrics = lock?.rubrics ?: emptySet()
            if (synchronized(stateLock) { mine == generation } && rubrics != lockCache) {
                lockCache = rubrics
                try { WidgetRenderer.updateAll(appCtx) } catch (_: Exception) { }
                onLockChange?.invoke()
            }
        }
    }

    @Synchronized
    private fun saveSync(ctx: Context, json: String, mine: Int) {
        try {
            if (synchronized(stateLock) { mine != generation }) return
            val current = File(dir(ctx), CURRENT)
            val prev = File(dir(ctx), "donnees.prev.json")
            // Avant la première écriture du jour, l'état précédent est mis de côté.
            val today = File(dir(ctx), DAILY_PREFIX + SimpleDateFormat("yyyyMMdd", Locale.US).format(Date()) + ".json")
            if (!today.exists() && current.isFile && storeOf(readPlain(current)) != null) current.copyTo(today)
            if (current.isFile && storeOf(readPlain(current)) != null) current.copyTo(prev, overwrite = true)
            // Chiffrement impossible : rien n'est écrit en clair.
            writeAtomically(current, SecureStore.encrypt(json) ?: return)
            dailyFiles(ctx).drop(DAILY_KEPT).forEach { it.delete() }
        } catch (_: Exception) { }
    }

    /** Anciennes versions : copies écrites en clair (jour-*.json, précédente, import en attente). Chiffrées sur place. */
    @Synchronized
    fun sealLegacy(ctx: Context) {
        dir(ctx).listFiles()?.forEach { f ->
            try {
                if (f.name.endsWith(".tmp")) { f.delete(); return@forEach }
                if (!f.isFile || !f.name.endsWith(".json")) return@forEach
                val text = f.readText()
                if (!SecureStore.isEncrypted(text)) SecureStore.encrypt(text)?.let { writeAtomically(f, it) }
            } catch (_: Exception) { }
        }
    }

    /** La copie la plus récente qui contient des données, ou une chaîne vide. */
    @Synchronized
    fun load(ctx: Context): String {
        latestInMemory?.let { if (storeOf(it) != null) return it }
        for (f in listOf(File(dir(ctx), CURRENT), File(dir(ctx), "donnees.prev.json")) + dailyFiles(ctx)) {
            val text = readPlain(f)
            if (storeOf(text) != null) return text!!
        }
        return ""
    }

    /** Effacement demandé par l'utilisateur : sans cela la copie ramènerait les données au démarrage suivant. */
    @Synchronized
    fun clear(ctx: Context) {
        synchronized(stateLock) { generation++; frozen = true; latestInMemory = null; lockCache = null }
        File(ctx.filesDir, DIR).deleteRecursively()
    }

    /** Contenu d'un fichier .ucasync (même format que l'extension), ou null s'il n'y a rien à enregistrer. */
    fun exportText(ctx: Context): String? {
        val store = storeOf(load(ctx)) ?: return null
        store.remove("uca_share_code")
        store.remove("uca_verrou")   // condensat et sel du code : attaquables hors ligne
        if (store.optJSONArray("uca_events") == null) store.put("uca_events", JSONArray())
        val now = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.US).format(Date())
        return JSONObject().put("format", "uca-sync").put("version", 1).put("exportedAt", now).put("data", store).toString()
    }

    /** Garde un fichier choisi par l'utilisateur jusqu'à ce que la page l'ait fusionné. */
    fun stageImport(ctx: Context, text: String): Boolean = try {
        val snap = JSONObject(text)
        if (text.length > MAX_CHARS || snap.optString("format") != "uca-sync" || snap.optJSONObject("data")?.optJSONArray("uca_events") == null) false
        else { val sealed = SecureStore.encrypt(text); if (sealed != null) writeAtomically(File(dir(ctx), PENDING), sealed); sealed != null }
    } catch (_: Exception) { false }

    fun pendingImport(ctx: Context): String = readPlain(File(dir(ctx), PENDING)) ?: ""

    fun finishImport(ctx: Context) { File(dir(ctx), PENDING).delete() }
}
