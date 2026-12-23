package fr.edtuca.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Gestionnaire autonome de mise à jour via GitHub.
 * Supporte :
 * 1. Mise à jour à chaud OTA (Over-The-Air) ultra-rapide (2 secondes, ~390 Ko) sans réinstaller l'APK.
 * 2. Téléchargement de l'APK complet (uniquement si le code natif Android / Manifeste évolue).
 */
object GithubUpdateManager {

    const val GITHUB_REPO_URL = "https://github.com/kiricoucou/uca-extension"
    const val GITHUB_VERSION_RAW_URL = "https://raw.githubusercontent.com/kiricoucou/uca-extension/main/version.json"
    const val GITHUB_COMMITS_API_URL = "https://api.github.com/repos/kiricoucou/uca-extension/commits/main"
    const val GITHUB_RAW_APK_URL = "https://raw.githubusercontent.com/kiricoucou/uca-extension/main/EdtUca.apk"
    const val GITHUB_OTA_BUNDLE_URL = "https://raw.githubusercontent.com/kiricoucou/uca-extension/main/core-bundle.zip"
    const val GITHUB_RAW_BASE_URL = "https://raw.githubusercontent.com/kiricoucou/uca-extension/main/"

    private val executor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())

    data class UpdateInfo(
        val isUpdateAvailable: Boolean,
        val isNativeApkRequired: Boolean,
        val isOtaUpdateAvailable: Boolean,
        val currentVersion: String,
        val latestVersion: String,
        val currentVersionCode: Int,
        val latestVersionCode: Int,
        val minApkVersionCode: Int,
        val commitSha: String,
        val branch: String,
        val publishedAt: String,
        val changelog: List<String>,
        val otaBundleUrl: String,
        val rawBaseUrl: String,
        val apkDownloadUrl: String,
        val githubRepoUrl: String,
        val isMandatory: Boolean = true
    )

    fun compareSemver(a: String, b: String): Int {
        val pa = a.split(".").map { it.toIntOrNull() ?: 0 }
        val pb = b.split(".").map { it.toIntOrNull() ?: 0 }
        val len = maxOf(pa.size, pb.size)
        for (i in 0 until len) {
            val va = pa.getOrElse(i) { 0 }
            val vb = pb.getOrElse(i) { 0 }
            if (va != vb) return va.compareTo(vb)
        }
        return 0
    }

    /**
     * Vérifie en arrière-plan sur GitHub (branche main) si une nouvelle version existe.
     */
    fun checkForUpdate(context: Context, callback: (UpdateInfo?) -> Unit) = checkForUpdate(context, null, callback)

    /** [pretend] (version de TEST .qa uniquement, voir MainActivity) : se faire passer pour un APK plus ancien, avec le vrai version.json. */
    fun checkForUpdate(context: Context, pretend: Pair<String, Int>?, callback: (UpdateInfo?) -> Unit) {
        val appContext = context.applicationContext
        val (localVersionName, localVersionCode) = if (pretend != null && appContext.packageName.endsWith(".qa")) pretend else try {
            val pkg = appContext.packageManager.getPackageInfo(appContext.packageName, 0)
            val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                pkg.longVersionCode.toInt()
            } else {
                @Suppress("DEPRECATION")
                pkg.versionCode
            }
            Pair(pkg.versionName ?: "1.1.0", code)
        } catch (e: Exception) {
            Pair("1.1.0", 2)
        }

        val installedCommit = PrefsStore.installedCommit(appContext)
        val installedBundleVer = PrefsStore.installedBundleVersion(appContext)
        val effectiveVersionName = if (compareSemver(installedBundleVer, localVersionName) > 0) {
            installedBundleVer
        } else {
            localVersionName
        }

        executor.execute {
            var updateInfo: UpdateInfo? = null
            try {
                val url = URL("$GITHUB_VERSION_RAW_URL?t=${System.currentTimeMillis()}")
                val conn = (url.openConnection() as HttpURLConnection).apply {
                    connectTimeout = 6000
                    readTimeout = 6000
                    setRequestProperty("User-Agent", "MyUCA-App")
                    setRequestProperty("Cache-Control", "no-cache")
                }

                if (conn.responseCode in 200..299) {
                    val raw = conn.inputStream.use { it.readBytes() }
                    // Un version.json falsifié ne doit bloquer personne : sans signature du projet, il est ignoré.
                    if (!LiveUpdate.versionInfoTrusted(appContext, raw)) throw SecurityException("version.json non signé")
                    val json = JSONObject(String(raw, Charsets.UTF_8))

                    // Version annoncée : celle des pages (bundle_version) quand elle est plus récente que l'APK, car l'APK
                    // installé reçoit ensuite ces pages (OTA) : la personne voit le même numéro que dans les nouveautés.
                    val apkVersion = json.optString("version", localVersionName)
                    val bundleVersion = json.optString("bundle_version", apkVersion)
                    val remoteVersion = if (compareSemver(bundleVersion, apkVersion) > 0) bundleVersion else apkVersion
                    val remoteVersionCodeRaw = json.optInt("version_code", localVersionCode)
                    // Deuxième barrière : un code absurde (ex. 9999) bloquerait l'app pour tous. Écart borné, sinon ignoré.
                    val remoteVersionCode = if (remoteVersionCodeRaw in 0..(localVersionCode + 50)) remoteVersionCodeRaw else localVersionCode
                    val minApkRaw = json.optInt("min_apk_version_code", 2)
                    val minApkVersionCode = if (minApkRaw in 0..(localVersionCode + 50)) minApkRaw else localVersionCode
                    val commitSha = json.optString("commit_sha", "main").take(7)
                    val branch = json.optString("branch", "main")
                    val publishedAt = json.optString("published_at", "25/10/2026")
                    val forceUpdate = json.optBoolean("force_update", false)
                    val apkUrl = GITHUB_RAW_APK_URL // en dur : jamais d'adresse venue de version.json
                    val otaUrl = GITHUB_OTA_BUNDLE_URL
                    val rawBase = GITHUB_RAW_BASE_URL
                    val repoUrl = GITHUB_REPO_URL // en dur : jamais d'adresse venue de version.json (sinon bouton menant à une page tierce)

                    val changelogList = mutableListOf<String>()
                    // Toutes les versions de l'app publiées depuis celle installée (pas seulement la dernière).
                    val history = json.optJSONArray("history")
                    if (history != null) {
                        for (i in 0 until history.length()) {
                            val h = history.optJSONObject(i) ?: continue
                            val app = h.optString("app")
                            if (app.isEmpty() || compareSemver(app, localVersionName) <= 0) continue
                            changelogList.add("##v$app · ${h.optString("title")}")
                            val items = h.optJSONArray("items") ?: continue
                            for (j in 0 until items.length()) changelogList.add(items.getString(j))
                        }
                    }
                    val changelogArr = json.optJSONArray("changelog")
                    if (changelogList.isEmpty() && changelogArr != null) {
                        for (i in 0 until changelogArr.length()) {
                            changelogList.add(changelogArr.getString(i))
                        }
                    } else if (changelogList.isEmpty()) {
                        changelogList.add("Mise à jour rapide des composants et synchronisation")
                    }

                    // On a besoin de retélécharger l'APK uniquement si le code natif a changé
                    // Nouvel APK publié (versionCode plus grand) ou APK trop ancien : proposer l'installation.
                    val isNativeApkRequired = remoteVersionCode > localVersionCode || minApkVersionCode > localVersionCode
                    val isOtaNeeded = false // voir downloadAndApplyOtaUpdate
                    val isNewer = isNativeApkRequired || isOtaNeeded
                    val isOtaAvailable = isOtaNeeded && !isNativeApkRequired

                    updateInfo = UpdateInfo(
                        isUpdateAvailable = isNewer,
                        isNativeApkRequired = isNativeApkRequired,
                        isOtaUpdateAvailable = isOtaAvailable,
                        currentVersion = effectiveVersionName,
                        latestVersion = remoteVersion,
                        currentVersionCode = localVersionCode,
                        latestVersionCode = remoteVersionCode,
                        minApkVersionCode = minApkVersionCode,
                        commitSha = commitSha,
                        branch = branch,
                        publishedAt = publishedAt,
                        changelog = changelogList,
                        otaBundleUrl = otaUrl,
                        rawBaseUrl = rawBase,
                        apkDownloadUrl = apkUrl,
                        githubRepoUrl = repoUrl,
                        isMandatory = isNativeApkRequired || forceUpdate
                    )
                }
            } catch (_: Exception) {
                // Hors-ligne ou GitHub temporairement inaccessible
            }

            mainHandler.post {
                callback(updateInfo)
            }
        }
    }

    /**
     * Applique la mise à jour à chaud OTA (Over-The-Air) :
     * Télécharge le bundle zippé (ou les fichiers modifiés) dans filesDir/live-site/,
     * sans jamais toucher à l'APK ni demander d'installation Android.
     */
    fun downloadAndApplyOtaUpdate(
        activity: Activity,
        updateInfo: UpdateInfo,
        onProgress: (Int) -> Unit,
        onComplete: () -> Unit,
        onError: (String) -> Unit
    ) {
        // Paquet signé avec la clé de l'APK et vérifié par LiveUpdate : un simple push sur le dépôt ne suffit pas à
        // faire exécuter du code dans l'app. Pas d'installation d'APK, pas de redémarrage.
        mainHandler.post { onProgress(15) }
        LiveUpdate.checkAndApply(activity) { result ->
            when (result) {
                is LiveUpdate.Result.Applied -> { onProgress(100); onComplete() }
                is LiveUpdate.Result.UpToDate -> { onProgress(100); onComplete() }
                is LiveUpdate.Result.NeedsApk -> onError("Cette version demande d'installer le nouvel APK.")
                is LiveUpdate.Result.Failed -> onError("Mise à jour impossible (${result.reason}).")
            }
        }
    }

    /**
     * Télécharge le fichier APK directement depuis GitHub avec suivi de progression,
     * puis déclenche l'installation Android standard (uniquement si le code natif change).
     */
    /**
     * Supprime l'APK téléchargé pour la mise à jour (il n'a plus d'utilité une fois installé et prend de la place).
     * Appelé au démarrage de l'app : après l'installation, c'est la nouvelle version qui se lance et fait le ménage.
     */
    fun cleanupDownloadedApks(context: Context, minAgeMs: Long = 0L) {
        executor.execute {
            try {
                val now = System.currentTimeMillis()
                listOfNotNull(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), context.cacheDir).forEach { dir ->
                    dir.listFiles { f -> f.isFile && f.name.endsWith(".apk", ignoreCase = true) && now - f.lastModified() >= minAgeMs }?.forEach { it.delete() }
                }
            } catch (_: Exception) { }
        }
    }

    /**
     * Un APK n'est proposé à l'installation que s'il est bien cette application (même nom de paquet), signé par le même
     * certificat et plus récent que la version installée : un fichier remplacé par une autre application est refusé.
     */
    @Suppress("DEPRECATION")
    fun apkIsTrusted(context: Context, apk: File): Boolean {
        return try {
            val pm = context.packageManager
            val flags = if (Build.VERSION.SDK_INT >= 28) android.content.pm.PackageManager.GET_SIGNING_CERTIFICATES else android.content.pm.PackageManager.GET_SIGNATURES
            val info = pm.getPackageArchiveInfo(apk.absolutePath, flags) ?: return false
            if (info.packageName != context.packageName) return false
            val mine = pm.getPackageInfo(context.packageName, flags)
            fun certs(p: android.content.pm.PackageInfo): Set<String> {
                val sigs = if (Build.VERSION.SDK_INT >= 28) p.signingInfo?.apkContentsSigners?.toList().orEmpty() else p.signatures?.toList().orEmpty()
                return sigs.map { java.security.MessageDigest.getInstance("SHA-256").digest(it.toByteArray()).joinToString("") { b -> "%02x".format(b) } }.toSet()
            }
            val theirs = certs(info); val ours = certs(mine)
            val newer = if (Build.VERSION.SDK_INT >= 28) info.longVersionCode > mine.longVersionCode else info.versionCode > mine.versionCode
            theirs.isNotEmpty() && theirs == ours && newer
        } catch (_: Exception) { false }
    }

    /** Dossier privé de l'application : aucune autre application ne peut y remplacer l'APK. */
    private fun apkDir(context: Context): File = File(context.cacheDir, "apk").apply { mkdirs() }

    /** APK déjà téléchargé en entier (le fichier n'a son nom définitif qu'une fois complet) : permet de relancer l'installation sans retélécharger. */
    fun pendingApk(context: Context): File? {
        val f = File(apkDir(context), "MyUCA-latest.apk")
        return if (f.isFile && f.length() > 0 && apkIsTrusted(context, f)) f else null
    }

    /**
     * Relance la demande d'installation Android avec l'APK déjà téléchargé (après un refus de l'utilisateur dans « Ouvrir avec… »
     * ou dans l'écran d'installation). Renvoie false s'il n'y a plus de fichier : il faut alors retélécharger.
     */
    fun relaunchInstall(activity: Activity): Boolean {
        val f = pendingApk(activity) ?: return false
        installApk(activity, f)
        return true
    }

    fun downloadAndInstallApk(
        activity: Activity,
        apkUrl: String,
        onProgress: (Int) -> Unit,
        onError: (String) -> Unit,
        onInstallLaunched: () -> Unit = {}
    ) {
        executor.execute {
            try {
                val targetDir = apkDir(activity)
                // Ancien emplacement (stockage partagé) : plus jamais utilisé, l'ancien fichier est supprimé.
                activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)?.let { File(it, "MyUCA-latest.apk").delete() }
                val apkFile = File(targetDir, "MyUCA-latest.apk")
                val partFile = File(targetDir, "MyUCA-latest.apk.part")   // renommé en .apk seulement quand le téléchargement est complet
                if (apkFile.exists()) apkFile.delete()
                if (partFile.exists()) partFile.delete()

                val url = URL(apkUrl)
                val conn = (url.openConnection() as HttpURLConnection).apply {
                    connectTimeout = 10000
                    readTimeout = 30000
                    setRequestProperty("User-Agent", "MyUCA-App")
                }

                if (conn.responseCode !in 200..299) {
                    mainHandler.post { onError("Erreur HTTP ${conn.responseCode} lors du téléchargement de l'APK.") }
                    return@execute
                }

                val totalLength = conn.contentLength
                var downloaded = 0L

                conn.inputStream.use { input ->
                    FileOutputStream(partFile).use { output ->
                        val buffer = ByteArray(8192)
                        var bytesRead: Int
                        while (input.read(buffer).also { bytesRead = it } != -1) {
                            output.write(buffer, 0, bytesRead)
                            downloaded += bytesRead
                            if (totalLength > 0) {
                                val progress = ((downloaded * 100) / totalLength).toInt()
                                mainHandler.post { onProgress(progress) }
                            }
                        }
                    }
                }

                if (!partFile.renameTo(apkFile)) {
                    mainHandler.post { onError("Impossible d'enregistrer l'APK téléchargé.") }
                    return@execute
                }
                if (!apkIsTrusted(activity, apkFile)) {
                    apkFile.delete()
                    mainHandler.post { onError("APK refusé : ce n'est pas une version plus récente de cette application, signée par le projet.") }
                    return@execute
                }
                mainHandler.post {
                    onProgress(100)
                    installApk(activity, apkFile)
                    onInstallLaunched()
                }
            } catch (e: Exception) {
                mainHandler.post {
                    onError("Échec du téléchargement : ${e.localizedMessage ?: "erreur réseau"}")
                }
            }
        }
    }

    fun installApk(activity: Activity, apkFile: File) {
        if (!apkIsTrusted(activity, apkFile)) { apkFile.delete(); return }
        try {
            val uri = FileProvider.getUriForFile(
                activity,
                "${activity.packageName}.fileprovider",
                apkFile
            )
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION
            }
            activity.startActivity(intent)
        } catch (e: Exception) {
            openGithubDownload(activity, GITHUB_REPO_URL)
        }
    }

    fun openGithubDownload(activity: Activity, url: String) {
        try {
            // Uniquement le dépôt du projet : jamais un autre hôte ou schéma.
            if (!url.startsWith("https://github.com/kiricoucou/")) return
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
            activity.startActivity(intent)
        } catch (_: Exception) {}
    }

    /**
     * Génère une simulation réaliste d'une mise à jour OTA ultra-rapide (2 sec)
     * pour tester le hot-reload sans réinstaller l'APK.
     */
    fun createSimulatedOtaUpdate(context: Context): UpdateInfo {
        val (localVersionName, localVersionCode) = try {
            val pkg = context.packageManager.getPackageInfo(context.packageName, 0)
            Pair(pkg.versionName ?: "1.1.0", 2)
        } catch (_: Exception) {
            Pair("1.1.0", 2)
        }

        return UpdateInfo(
            isUpdateAvailable = true,
            isNativeApkRequired = false,
            isOtaUpdateAvailable = true,
            currentVersion = localVersionName,
            latestVersion = "1.1.1",
            currentVersionCode = localVersionCode,
            latestVersionCode = localVersionCode,
            minApkVersionCode = localVersionCode,
            commitSha = "c49b81e",
            branch = "main",
            publishedAt = "25/10/2026 à 17:15",
            changelog = listOf(
                "⚡ Mise à jour à chaud OTA (Over-The-Air) sans réinstaller l'APK",
                "Synchronisation temps réel des cours et des notes d'Odin",
                "Correctif de vitesse et amélioration du cache"
            ),
            otaBundleUrl = GITHUB_OTA_BUNDLE_URL,
            rawBaseUrl = GITHUB_RAW_BASE_URL,
            apkDownloadUrl = GITHUB_RAW_APK_URL,
            githubRepoUrl = GITHUB_REPO_URL,
            isMandatory = true
        )
    }

    /**
     * Simulation d'une mise à jour native complète (changement du code Kotlin / Manifeste).
     */
    fun createSimulatedNativeUpdate(context: Context): UpdateInfo {
        val (localVersionName, localVersionCode) = try {
            val pkg = context.packageManager.getPackageInfo(context.packageName, 0)
            Pair(pkg.versionName ?: "1.1.0", 2)
        } catch (_: Exception) {
            Pair("1.1.0", 2)
        }

        return UpdateInfo(
            isUpdateAvailable = true,
            isNativeApkRequired = true,
            isOtaUpdateAvailable = false,
            currentVersion = localVersionName,
            latestVersion = "2.0.0",
            currentVersionCode = localVersionCode,
            latestVersionCode = localVersionCode + 1,
            minApkVersionCode = localVersionCode + 1,
            commitSha = "f8a12bc",
            branch = "main",
            publishedAt = "25/10/2026 à 17:15",
            changelog = listOf(
                "📦 Refonte native Android : nouveau moteur de notifications et widget système",
                "Nouveau socle Android SDK 35",
                "Réinstallation de l'APK requise pour cette version majeure"
            ),
            otaBundleUrl = GITHUB_OTA_BUNDLE_URL,
            rawBaseUrl = GITHUB_RAW_BASE_URL,
            apkDownloadUrl = GITHUB_RAW_APK_URL,
            githubRepoUrl = GITHUB_REPO_URL,
            isMandatory = true
        )
    }
}
