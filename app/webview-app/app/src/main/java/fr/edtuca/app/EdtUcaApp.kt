package fr.edtuca.app

import android.app.Application

/** Applique le mode sombre/clair choisi par l'utilisateur avant la première Activity. */
class EdtUcaApp : Application() {
    override fun onCreate() {
        super.onCreate()
        PrefsStore.applyThemeMode(PrefsStore.themeMode(this))
        val appCtx = applicationContext
        java.util.concurrent.Executors.newSingleThreadExecutor().execute {
            UpdateWorker.schedule(appCtx)
            GithubUpdateManager.cleanupDownloadedApks(appCtx)
        }
    }
}
