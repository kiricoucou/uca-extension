package fr.edtuca.app

import android.os.Bundle
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.fragment.app.Fragment

/**
 * Écran Notifications UCA : liste des actualités (mail, notes), avec gestion par l'utilisateur :
 * filtres (toutes, non lues, gardées), lue / non lue, garder, supprimer, tout supprimer sauf les gardées.
 * La durée de conservation se règle dans Préférences.
 */
class NotificationsFragment : Fragment() {

    private var filter = "all"   // all | unread | kept

    override fun onCreateView(
        inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?
    ): View {
        val root = inflater.inflate(R.layout.fragment_notifications, container, false)
        root.findViewById<TextView>(R.id.topbarTitle).text = "Notifications"

        val back = root.findViewById<ImageButton>(R.id.backBtn)
        back.visibility = View.VISIBLE
        back.setOnClickListener {
            parentFragmentManager.popBackStack()
        }

        val act = requireActivity() as MainActivity
        val bottomNav = act.findViewById<com.google.android.material.bottomnavigation.BottomNavigationView>(R.id.bottomNav)

        // Rendre chaque notification cliquable vers son détail exact
        root.findViewById<View>(R.id.rowNotifNotes)?.setOnClickListener {
            parentFragmentManager.popBackStack()
            AgendaFragment.pendingOpen = "notes"
            act.showAgenda()
        }

        root.findViewById<View>(R.id.rowNotifEdt)?.setOnClickListener {
            parentFragmentManager.popBackStack()
            bottomNav.selectedItemId = R.id.nav_agenda
        }

        root.findViewById<View>(R.id.rowNotifAbsences)?.setOnClickListener {
            act.openSubScreen(WebPageFragment.of("https://odin.iut.uca.fr/etudiants/?p=absences", "Odin"))
        }

        root.findViewById<View>(R.id.rowNotifZimbra)?.setOnClickListener {
            parentFragmentManager.popBackStack()
            act.openSubScreen(MailFragment())
        }

        val emptyState = root.findViewById<View>(R.id.notifEmptyState)
        val containerNotifs = root.findViewById<LinearLayout>(R.id.notifContainer)
        val ctx = requireContext()
        val dp = resources.displayMetrics.density
        fun px(v: Int) = (v * dp).toInt()

        /** Petit bouton texte (zone tactile d'au moins 40 dp). */
        fun action(label: String, danger: Boolean = false, selected: Boolean = false, onClick: () -> Unit) = TextView(ctx).apply {
            text = label; textSize = 12.5f; gravity = Gravity.CENTER
            setTypeface(typeface, if (selected) android.graphics.Typeface.BOLD else android.graphics.Typeface.NORMAL)
            setTextColor(resources.getColor(if (danger) R.color.danger else R.color.accent2, null))
            minHeight = px(40); setPadding(px(10), px(6), px(10), px(6))
            isClickable = true; isFocusable = true
            contentDescription = label
            setOnClickListener { onClick() }
        }

        // Lecture automatique : une carte restée à l'écran passe en « lue ». Elle garde son aspect « nouvelle » jusqu'à la
        // sortie de l'écran (la liste ne saute pas) ; « Non lue » choisi à la main est respecté pendant la visite.
        fun keyOf(i: NotifStore.Item) = "${i.at}|${i.title}"
        val seenNow = HashSet<String>()    // passées en lu pendant cette visite
        val handled = HashSet<String>()    // remises en « non lue » à la main
        val cards = ArrayList<Triple<View, NotifStore.Item, TextView>>()
        var unreadChip: TextView? = null
        val markVisible = Runnable {
            if (view == null) return@Runnable
            var changed = false
            val r = android.graphics.Rect()
            cards.forEach { (card, item, readButton) ->
                val k = keyOf(item)
                if (!item.read && k !in seenNow && k !in handled && card.isShown && card.getGlobalVisibleRect(r) && r.height() >= minOf(card.height / 2, px(60))) {
                    NotifStore.markRead(ctx, item)
                    seenNow.add(k)
                    readButton.text = "Non lue"
                    readButton.contentDescription = "Non lue"
                    changed = true
                }
            }
            if (changed) {
                val n = NotifStore.list(ctx).count { !it.read }
                unreadChip?.text = "Non lues" + if (n > 0) " ($n)" else ""
            }
        }
        fun scheduleMark() { containerNotifs.removeCallbacks(markVisible); containerNotifs.postDelayed(markVisible, 900) }
        containerNotifs.viewTreeObserver.addOnScrollChangedListener { scheduleMark() }

        fun render() {
            containerNotifs.removeAllViews()
            cards.clear()
            val all = NotifStore.list(ctx)
            if (!PrefsStore.isLoggedIn(ctx) || all.isEmpty()) {
                emptyState?.visibility = View.VISIBLE
                containerNotifs.visibility = View.GONE
                (emptyState as? ViewGroup)?.let { g ->
                    for (n in 0 until g.childCount) (g.getChildAt(n) as? TextView)?.let { t ->
                        if (n == 1) t.text = if (PrefsStore.isLoggedIn(ctx)) "Aucune notification pour l'instant. Un nouveau mail, une nouvelle note, un changement de cours ou une absence apparaîtra ici." else t.text
                    }
                }
                return
            }
            emptyState?.visibility = View.GONE
            containerNotifs.visibility = View.VISIBLE

            // Filtres
            val unread = all.count { !it.read }; val kept = all.count { it.kept }
            val chips = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; layoutParams = LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = px(4) } }
            listOf("all" to "Toutes", "unread" to "Non lues" + if (unread > 0) " ($unread)" else "", "kept" to "Gardées" + if (kept > 0) " ($kept)" else "").forEach { (id, label) ->
                val chip = action(label, selected = filter == id) { filter = id; render() }
                if (id == "unread") unreadChip = chip
                chips.addView(chip)
            }
            containerNotifs.addView(chips)
            // Outils
            val tools = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; layoutParams = LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = px(8) } }
            tools.addView(action("Supprimer tout sauf les gardées", danger = true) {
                NotifStore.clearExceptKept(ctx)
                Toast.makeText(ctx, "Notifications supprimées (les gardées restent)", Toast.LENGTH_SHORT).show()
                render()
            })
            containerNotifs.addView(tools)

            val items = all.filter { if (filter == "unread") !it.read else if (filter == "kept") it.kept else true }
            if (items.isEmpty()) {
                containerNotifs.addView(TextView(ctx).apply { text = "Rien dans cette catégorie."; setTextColor(resources.getColor(R.color.text_dim, null)); textSize = 13f; setPadding(px(4), px(12), px(4), px(12)) })
            }
            items.forEach { it0 ->
                val fresh = !it0.read || keyOf(it0) in seenNow
                val row = LinearLayout(ctx).apply {
                    orientation = LinearLayout.VERTICAL
                    setBackgroundResource(R.drawable.bg_card)
                    setPadding(px(14), px(12), px(14), px(8))
                    layoutParams = LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = px(10) }
                    isClickable = true
                    setOnClickListener {
                        NotifStore.markRead(ctx, it0)
                        parentFragmentManager.popBackStack()
                        if (it0.type == "mail") act.openSubScreen(MailFragment())
                        else if (it0.type == "session") act.startLogin()
                        else {
                            // Toujours l'agenda (données gardées sur le téléphone) : marche aussi quand la session est expirée.
                            AgendaFragment.pendingOpen = NotifStore.targetOf(it0.type)
                            AgendaFragment.pendingFocus = it0.focus
                            act.showAgenda()
                        }
                    }
                }
                row.addView(TextView(ctx).apply {
                    text = (if (it0.kept) "★ " else "") + (when (it0.type) { "mail" -> "✉️ "; "edt" -> "📅 "; "absence" -> "⚠️ "; else -> "🎓 " }) + it0.title
                    setTextColor(resources.getColor(if (fresh) R.color.text else R.color.text_dim, null)); textSize = 15f; setTypeface(typeface, android.graphics.Typeface.BOLD)
                })
                row.addView(TextView(ctx).apply { text = it0.text; setTextColor(resources.getColor(R.color.text_dim, null)); textSize = 13f })
                row.addView(TextView(ctx).apply { text = Dates.phrase(it0.at).replaceFirstChar { it.uppercase() }; setTextColor(resources.getColor(R.color.text_dim, null)); textSize = 11.5f })
                val acts = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL }
                val readButton = action(if (it0.read) "Non lue" else "Lue") {
                    val now = NotifStore.list(ctx).firstOrNull { keyOf(it) == keyOf(it0) } ?: it0
                    if (now.read) { handled.add(keyOf(it0)); seenNow.remove(keyOf(it0)) }
                    NotifStore.toggleRead(ctx, now); render()
                }
                acts.addView(readButton)
                cards.add(Triple(row, it0, readButton))
                acts.addView(action(if (it0.kept) "★ Gardée" else "☆ Garder", selected = it0.kept) { NotifStore.toggleKeep(ctx, it0); render() })
                acts.addView(action("Supprimer", danger = true) { NotifStore.delete(ctx, it0); render() })
                row.addView(acts)
                containerNotifs.addView(row)
            }
            scheduleMark()
        }
        render()

        root.findViewById<View>(R.id.btnMarkAllRead)?.setOnClickListener {
            NotifStore.markAllRead(ctx)
            Toast.makeText(ctx, "Toutes les notifications sont marquées comme lues", Toast.LENGTH_SHORT).show()
            render()
        }

        return root
    }
}
