package fr.edtuca.app

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.fragment.app.Fragment
import java.io.File

/**
 * « Mon emploi du temps dans mon agenda » : agendas du téléphone à cocher, fichier .ics à partager ou enregistrer, lien ADE.
 * Aucun serveur : le fichier ne part que là où l'utilisateur l'envoie. À créer comme propriété du fragment.
 */
class CalendarSheet(private val fragment: Fragment) {
    private val permission = fragment.registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
        if (granted.values.all { it }) pick() else toast("Sans l'accès au calendrier, utilise « Partager le fichier » : aucun accès n'est nécessaire.")
    }
    private val save = fragment.registerForActivityResult(ActivityResultContracts.CreateDocument("text/calendar")) { uri ->
        val ctx = fragment.context ?: return@registerForActivityResult
        if (uri == null) return@registerForActivityResult
        try {
            ctx.contentResolver.openOutputStream(uri, "wt")!!.use { it.write(IcsExport.build(WidgetEventsStore.allEvents(ctx)).toByteArray(Charsets.UTF_8)) }
            toast("Fichier enregistré.")
        } catch (e: Exception) { toast("Enregistrement impossible.") }
    }

    private fun toast(message: String) { fragment.context?.let { Toast.makeText(it, message, Toast.LENGTH_LONG).show() } }

    fun open() {
        val ctx = fragment.context ?: return
        val count = PrefsStore.calendarTargets(ctx).size
        UcaDialog.list(ctx, "Mon emploi du temps dans mon agenda", listOf(
            "Agendas de ce téléphone" + if (count > 0) " ($count coché${if (count > 1) "s" else ""})" else "",
            "Partager le fichier (iPhone, Outlook, mail…)",
            "Enregistrer le fichier .ics",
            "Copier le lien d'abonnement (classe)"
        )) { which ->
            when (which) {
                0 -> choose()
                1 -> share(ctx)
                2 -> if (hasEvents(ctx)) save.launch("emploi-du-temps-uca.ics")
                3 -> copyLink(ctx)
            }
        }
    }

    private fun choose() {
        val ctx = fragment.context ?: return
        val needed = arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)
        if (needed.all { ContextCompat.checkSelfPermission(ctx, it) == PackageManager.PERMISSION_GRANTED }) pick() else permission.launch(needed)
    }

    private fun pick() {
        val ctx = fragment.context ?: return
        val targets = listOf(PhoneCalendarSync.Target(PhoneCalendarSync.LOCAL, "Emploi du temps UCA (calendrier à part)", "Sur ce téléphone seulement")) +
            PhoneCalendarSync.writableCalendars(ctx)
        val before = PrefsStore.calendarTargets(ctx)
        UcaDialog.checklist(ctx, "Dans quels agendas ?",
            "Les cours sont ajoutés et tenus à jour dans les agendas cochés. Tes autres évènements ne sont jamais touchés.",
            targets.map { it.name to it.account }, targets.map { it.id in before }) { checked ->
            PrefsStore.setCalendarTargets(ctx, targets.filterIndexed { i, _ -> checked[i] }.map { it.id }.toSet())
            val app = ctx.applicationContext
            AgendaFragment.nativeSyncExecutor.execute { PhoneCalendarSync.apply(app, before) }
            toast(if (checked.any { it }) "Emploi du temps ajouté aux agendas cochés." else "Cours retirés des agendas.")
        }
    }

    private fun hasEvents(ctx: Context): Boolean {
        if (WidgetEventsStore.allEvents(ctx).isNotEmpty()) return true
        toast("Aucun cours à exporter : synchronise d'abord l'agenda.")
        return false
    }

    private fun share(ctx: Context) {
        if (!hasEvents(ctx)) return
        try {
            val file = File(File(ctx.cacheDir, "partage").apply { mkdirs() }, "emploi-du-temps-uca.ics")
            file.writeText(IcsExport.build(WidgetEventsStore.allEvents(ctx)), Charsets.UTF_8)
            val uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".fileprovider", file)
            val send = Intent(Intent.ACTION_SEND).setType("text/calendar").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            send.clipData = ClipData.newRawUri("Emploi du temps", uri)
            fragment.startActivity(Intent.createChooser(send, "Partager l'emploi du temps"))
        } catch (e: Exception) { toast("Partage impossible.") }
    }

    private fun copyLink(ctx: Context) {
        val url = PrefsStore.adeUrl(ctx) ?: return toast("Pas encore de lien : dans l'agenda, Filtres puis récupère l'emploi du temps de la classe.")
        UcaDialog.message(ctx, "Lien d'abonnement",
            "Dans Google Agenda (ordinateur) : Autres agendas > À partir de l'URL. Sur iPhone : Calendrier > Calendriers > Ajouter un abonnement.\n\nC'est l'emploi du temps de toute la classe. Toute personne qui a ce lien peut le lire : ne le publie pas.",
            UcaDialog.Action("Copier le lien", primary = true) {
                (ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("Lien ADE", url))
                toast("Lien copié.")
            },
            UcaDialog.Action("Annuler"))
    }
}
