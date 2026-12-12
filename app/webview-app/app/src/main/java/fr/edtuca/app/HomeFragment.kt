package fr.edtuca.app

import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.TextView
import androidx.fragment.app.Fragment

/** Écran Accueil : statut des services UCA, raccourcis, notifications, actualités. */
class HomeFragment : Fragment() {

    override fun onCreateView(
        inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?
    ): View {
        val root = inflater.inflate(R.layout.fragment_home, container, false)
        root.findViewById<TextView>(R.id.topbarTitle).text = "Accueil"

        val act = requireActivity() as MainActivity
        val bottomNav = act.findViewById<com.google.android.material.bottomnavigation.BottomNavigationView>(R.id.bottomNav)

        root.findViewById<ImageView>(R.id.topbarBell)?.setOnClickListener {
            act.openSubScreen(NotificationsFragment())
        }
        root.findViewById<ImageView>(R.id.topbarPerson)?.setOnClickListener {
            bottomNav.selectedItemId = R.id.nav_compte
        }

        root.findViewById<View>(R.id.bannerNotification)?.setOnClickListener {
            act.openSubScreen(NotificationsFragment())
        }

        root.findViewById<View>(R.id.rowMessagerie)?.setOnClickListener {
            act.openSubScreen(MailFragment())
        }
        root.findViewById<View>(R.id.rowLivres)?.setOnClickListener {
            act.openSubScreen(LivresFragment())
        }
        root.findViewById<View>(R.id.rowLieux)?.setOnClickListener {
            bottomNav.selectedItemId = R.id.nav_lieux
        }
        root.findViewById<View>(R.id.rowTransport)?.setOnClickListener {
            act.openSubScreen(TransportFragment())
        }

        showNext(root, bottomNav)

        val unread = NotifStore.unread(requireContext())
        root.findViewById<TextView>(R.id.bannerNotifText)?.text =
            if (unread > 0) "$unread nouvelle${if (unread > 1) "s" else ""} notification${if (unread > 1) "s" else ""}" else "Aucune nouvelle notification"
        checkStatus(root)
        return root
    }

    /** Le prochain cours (ou celui en cours), lu dans les cours gardés sur le téléphone ; toucher ouvre l'agenda. */
    private fun showNext(root: View, bottomNav: com.google.android.material.bottomnavigation.BottomNavigationView) {
        val now = System.currentTimeMillis()
        val next = WidgetEventsStore.allEvents(requireContext()).filter { it.endMillis() > now }.minByOrNull { it.startMillis() }
        val whenView = root.findViewById<TextView>(R.id.nextWhen)
        val title = root.findViewById<TextView>(R.id.nextTitle)
        val where = root.findViewById<TextView>(R.id.nextWhere)
        if (next == null) {
            whenView.text = "Ton prochain cours"
            title.text = "Rien à afficher pour l'instant"
            where.text = "Ouvre l'agenda pour synchroniser ton emploi du temps."
        } else {
            val hour = { h: Int, m: Int -> "${h}h${m.toString().padStart(2, '0')}" }
            val today = java.util.Calendar.getInstance()
            val sameDay = today.get(java.util.Calendar.YEAR) == next.year && today.get(java.util.Calendar.MONTH) == next.month && today.get(java.util.Calendar.DAY_OF_MONTH) == next.day
            whenView.text = when {
                next.startMillis() <= now -> "En cours, jusqu'à ${hour(next.endH, next.endM)}"
                sameDay -> "Aujourd'hui à ${hour(next.startH, next.startM)}"
                else -> Dates.phrase(next.startMillis()).replaceFirstChar { it.uppercase() }
            }
            title.text = next.title
            where.text = listOfNotNull(next.room?.let { "Salle $it" }, next.teacher).joinToString(" · ").ifBlank { "Salle non indiquée" }
        }
        root.findViewById<View>(R.id.cardNext).setOnClickListener { bottomNav.selectedItemId = R.id.nav_agenda }
    }

    companion object {
        private val statusExecutor = java.util.concurrent.Executors.newFixedThreadPool(3)
        @Volatile private var lastStatusAt = 0L
    }

    /** Statut réel des services, vérifié depuis le téléphone (mêmes sites et mêmes seuils que core/status.js de l'app web). */
    private fun checkStatus(root: View) {
        val now = System.currentTimeMillis()
        if (now - lastStatusAt < 60_000L) return
        lastStatusAt = now
        val sites = listOf(
            R.id.statusOdin to "https://odin.iut.uca.fr/", R.id.statusCas to "https://ent.uca.fr/",
            R.id.statusMoodle to "https://moodle.uca.fr/", R.id.statusMail to "https://mail.uca.fr/zimbra/",
            R.id.statusSite to "https://kiricoucou.github.io/uca-extension/"
        )
        val main = android.os.Handler(android.os.Looper.getMainLooper())
        sites.forEach { (id, url) ->
            val tv = root.findViewById<TextView>(id) ?: return@forEach
            tv.text = "● Vérification…"; tv.setTextColor(0xFF60A5FA.toInt())
            statusExecutor.execute {
                val t0 = System.currentTimeMillis()
                val state = try {
                    val c = java.net.URL(url).openConnection() as java.net.HttpURLConnection
                    c.connectTimeout = 8000; c.readTimeout = 8000; c.instanceFollowRedirects = true; c.requestMethod = "GET"
                    val code = c.responseCode; c.disconnect()
                    val ms = System.currentTimeMillis() - t0
                    if (code >= 500 || code == 404) "down" else if (ms > 2500) "slow" else "ok"
                } catch (_: Exception) { "down" }
                main.post {
                    if (!isAdded) return@post
                    tv.text = when (state) { "ok" -> "● Répond"; "slow" -> "● Lent"; else -> "● Injoignable" }
                    tv.setTextColor(when (state) { "ok" -> 0xFF6EE7A0.toInt(); "slow" -> 0xFFFFB454.toInt(); else -> 0xFFFF6B6B.toInt() })
                }
            }
        }
    }
}
