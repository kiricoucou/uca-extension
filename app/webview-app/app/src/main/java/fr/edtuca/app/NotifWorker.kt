package fr.edtuca.app

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONObject
import java.util.Calendar
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Contrôle en arrière-plan, application fermée : emploi du temps, absences et notes, avec les pages et la session que
 * l'application utilise déjà. Aucun mot de passe enregistré, rien n'est envoyé ailleurs qu'aux sites de l'université.
 * Android peut retarder ces contrôles pour économiser la batterie.
 */
class NotifWorker(ctx: Context, params: WorkerParameters) : Worker(ctx, params) {

    override fun doWork(): Result {
        try { NotifCheck.runBlocking(applicationContext) } catch (_: Exception) { /* jamais de plantage en arrière-plan */ }
        return Result.success()
    }

    companion object {
        private const val NAME = "uca-notif-check"

        /** (Re)programme selon la fréquence choisie ; 0 = jamais. */
        fun schedule(context: Context) {
            val minutes = PrefsStore.notifEvery(context)
            val work = WorkManager.getInstance(context)
            if (minutes <= 0) { work.cancelUniqueWork(NAME); return }
            val req = PeriodicWorkRequestBuilder<NotifWorker>(minutes.toLong(), TimeUnit.MINUTES)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setInitialDelay(minutes.toLong(), TimeUnit.MINUTES)
                .build()
            work.enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.UPDATE, req)
        }
    }
}

object NotifCheck {
    /** Application à l'écran : elle se synchronise elle-même, l'arrière-plan ne touche à rien. */
    @Volatile var appVisible = false
    private val handler by lazy { Handler(Looper.getMainLooper()) }

    /** Nuit (22 h - 7 h) : pas de contrôle, pas de notification au réveil du téléphone. */
    fun isNight(hour: Int): Boolean = hour >= 22 || hour < 7

    fun runBlocking(ctx: Context) {
        if (!PrefsStore.isLoggedIn(ctx) || PrefsStore.qaDemo(ctx) || appVisible) return
        if (isNight(Calendar.getInstance().get(Calendar.HOUR_OF_DAY))) return
        if (PrefsStore.sessionExpired(ctx)) { sessionLost(ctx); return }

        var expired = false
        var text: String? = null
        await(80) { done -> UcaSync.resync(ctx) { t, e -> text = t; expired = e; done() } }
        if (expired) {
            PrefsStore.setSessionExpired(ctx, true)
            SessionDiag.log(ctx, "contrôle des nouveautés : session expirée")
            sessionLost(ctx)
            return
        }
        var absences: JSONObject? = null
        var releve: JSONObject? = null
        await(40) { done -> UcaSync.scrapeAbsences(ctx) { absences = it; done() } }
        await(40) { done -> UcaSync.scrapeNotes(ctx) { releve = it; done() } }
        val schedule = text?.takeIf { it != "MAINTENANCE_ERROR" && it.isNotBlank() && UcaSync.containsSchedule(it) }
        if (schedule == null && absences == null && releve == null) return   // site injoignable : rien n'est changé
        PrefsStore.setLastSessionOk(ctx, System.currentTimeMillis())
        await(30) { done -> apply(ctx, schedule, absences, releve, done) }
    }

    /** Range les données lues puis annonce les nouveautés. À appeler sur le thread principal. */
    fun apply(ctx: Context, schedule: String?, absences: JSONObject?, releve: JSONObject?, onDone: () -> Unit) {
        if (appVisible || !PrefsStore.isLoggedIn(ctx)) { onDone(); return }
        val messages = ArrayList<JSONObject>()
        schedule?.let { messages.add(JSONObject().put("type", "UCA_SYNC_RESULT").put("ok", true).put("silent", true).put("text", it)) }
        absences?.let { messages.add(JSONObject().put("type", "UCA_ABSENCES_RESULT").put("ok", true).put("absences", it)) }
        releve?.let { messages.add(JSONObject().put("type", "UCA_NOTES_RESULT").put("ok", true).put("releve", it)) }
        BackgroundPage.apply(ctx, messages) {
            releve?.let { NotifDetect.notifyGrades(ctx, it) }
            onDone()
        }
    }

    /** Session expirée : une seule notification, puis silence jusqu'à la reconnexion. */
    fun sessionLost(ctx: Context) {
        if (PrefsStore.sessionTold(ctx)) return
        PrefsStore.setSessionTold(ctx, true)
        NotifStore.post(ctx, "session", "Reconnecte-toi pour rester prévenu", "Ta session UCA a expiré : plus de notification de note ou de cours tant que tu n'es pas reconnecté.")
    }

    private fun await(seconds: Long, task: (done: () -> Unit) -> Unit) {
        val latch = CountDownLatch(1)
        handler.post { try { task { latch.countDown() } } catch (_: Exception) { latch.countDown() } }
        latch.await(seconds, TimeUnit.SECONDS)
    }
}
