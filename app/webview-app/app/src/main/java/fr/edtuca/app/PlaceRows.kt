package fr.edtuca.app

import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.view.LayoutInflater
import android.view.View
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import com.google.android.material.bottomsheet.BottomSheetBehavior
import com.google.android.material.bottomsheet.BottomSheetDialog

/** Lignes de lieux (nom, état actuel, distance) et fiche détaillée, communes aux écrans Lieux et Bibliothèques. */
object PlaceRows {

    /** Distance à vol d'oiseau, précédée de « environ » quand la position n'est qu'approximative ; vide sans point de départ. */
    private fun away(p: Places.Place, from: Pair<Double, Double>?, rough: Boolean): String = from?.let {
        (if (rough) "environ " else "à ") + PlaceHours.distanceText(PlaceHours.distance(it.first, it.second, p.lat, p.lon))
    } ?: ""

    fun fill(activity: MainActivity, container: LinearLayout, places: List<Places.Place>, from: Pair<Double, Double>?, rough: Boolean = false) {
        container.removeAllViews()
        val inflater = LayoutInflater.from(activity)
        for (p in places) {
            val info = Places.info(activity, p)
            val row = inflater.inflate(R.layout.item_lieu, container, false)
            val icon = row.findViewById<ImageView>(R.id.lieuIcon)
            icon.setImageResource(if (p.kind == "resto") R.drawable.ic_restaurant else R.drawable.ic_library)
            icon.setBackgroundResource(R.drawable.bg_pin)
            row.findViewById<TextView>(R.id.lieuNom).text = p.name
            val status = row.findViewById<TextView>(R.id.lieuStatut)
            status.text = "● " + info.status.label
            status.setTextColor(color(activity, info.status.state))
            val distance = away(p, from, rough)
            row.findViewById<TextView>(R.id.lieuOcc).text = listOf(distance, p.area).filter { it.isNotEmpty() }.joinToString(" · ")
            row.contentDescription = listOf(p.name, info.status.label, distance).filter { it.isNotEmpty() }.joinToString(". ") +
                ". Voir les horaires et l'itinéraire."
            row.isClickable = true
            row.isFocusable = true
            row.setOnClickListener { details(activity, p, distance) }
            container.addView(row)
        }
    }

    private fun color(activity: MainActivity, state: PlaceHours.State): Int = when (state) {
        PlaceHours.State.OPEN -> if (isDark(activity)) 0xFF6EE7A0.toInt() else 0xFF137A43.toInt()
        PlaceHours.State.CLOSED -> if (isDark(activity)) 0xFFFF7B7B.toInt() else 0xFFB3261E.toInt()
        PlaceHours.State.UNKNOWN -> activity.resources.getColor(R.color.text_dim, null)
    }

    private fun isDark(activity: MainActivity): Boolean {
        val c = activity.resources.getColor(R.color.bg, null)
        return android.graphics.Color.luminance(c) < 0.4f
    }

    /** Fiche d'un lieu : panneau en bas d'écran avec l'état, la semaine en tableau et les actions. */
    private fun details(activity: MainActivity, p: Places.Place, distance: String) {
        val info = Places.info(activity, p)
        val sheet = BottomSheetDialog(activity)
        val view = LayoutInflater.from(activity).inflate(R.layout.sheet_lieu, null)
        fun text(id: Int, value: String) {
            val v = view.findViewById<TextView>(id)
            v.text = value
            v.visibility = if (value.isBlank()) View.GONE else View.VISIBLE
        }
        view.findViewById<ImageView>(R.id.ficheIcon).setImageResource(if (p.kind == "resto") R.drawable.ic_restaurant else R.drawable.ic_library)
        text(R.id.ficheNom, p.name)
        text(R.id.ficheZone, listOf(distance, p.area).filter { it.isNotEmpty() }.joinToString(" · "))

        // « Fermé · ouvre lundi à 11h15 » : le premier mot en grand, la suite dessous.
        val parts = info.status.label.split(" · ", limit = 2)
        val tint = color(activity, info.status.state)
        text(R.id.ficheEtat, parts[0])
        text(R.id.ficheEtatSuite, parts.getOrElse(1) { "" }.replaceFirstChar { it.uppercase() })
        view.findViewById<TextView>(R.id.ficheEtat).setTextColor(tint)
        view.findViewById<View>(R.id.ficheEtatBloc).background = rounded(activity, withAlpha(tint, 0x24), 14f)
        view.findViewById<View>(R.id.ficheEtatPoint).background = rounded(activity, tint, 6f)

        val table = view.findViewById<LinearLayout>(R.id.ficheJours)
        view.findViewById<View>(R.id.ficheSemaine).visibility = if (info.days.isEmpty()) View.GONE else View.VISIBLE
        for (day in info.days) table.addView(dayRow(activity, table, day))

        view.findViewById<View>(R.id.ficheTexteBloc).visibility = if (info.official.isBlank()) View.GONE else View.VISIBLE
        text(R.id.ficheTexte, info.official)
        text(R.id.ficheNote, info.note)
        text(R.id.ficheSource, info.source)

        view.findViewById<View>(R.id.ficheFermer).setOnClickListener { sheet.dismiss() }
        view.findViewById<View>(R.id.ficheItineraire).setOnClickListener { sheet.dismiss(); directions(activity, p) }
        val site = view.findViewById<TextView>(R.id.ficheSite)
        site.visibility = if (p.kind == "campus") View.GONE else View.VISIBLE
        site.text = if (p.kind == "bu") "Fiche officielle" else "Site du Crous"
        site.setOnClickListener {
            sheet.dismiss()
            if (p.kind == "bu") WebPageFragment.open(activity, p.page, p.name)
            else WebPageFragment.open(activity, Places.CROUS_PAGE, "le site du Crous")
        }

        sheet.setContentView(view)
        sheet.behavior.skipCollapsed = true
        sheet.behavior.state = BottomSheetBehavior.STATE_EXPANDED
        // Le fond par défaut du panneau est rectangulaire : on le retire pour garder les coins arrondis.
        (view.parent as View).setBackgroundColor(android.graphics.Color.TRANSPARENT)
        sheet.show()
    }

    private fun dayRow(activity: MainActivity, parent: LinearLayout, day: Places.Day): View {
        val row = LayoutInflater.from(activity).inflate(R.layout.item_jour, parent, false)
        val name = row.findViewById<TextView>(R.id.jourNom)
        val hours = row.findViewById<TextView>(R.id.jourHeures)
        val sub = row.findViewById<TextView>(R.id.jourDate)
        name.text = day.name
        val under = listOfNotNull(if (day.today) "Aujourd'hui" else null, day.date.ifBlank { null }).joinToString(" · ")
        sub.text = under
        sub.visibility = if (under.isEmpty()) View.GONE else View.VISIBLE
        val slots = day.slots
        hours.text = when {
            slots == null -> "Non lu"
            slots.isEmpty() -> "Fermé"
            else -> slots.joinToString("\n") { "${PlaceHours.clock(it.open)} – ${PlaceHours.clock(it.close)}" }
        }
        val dim = activity.resources.getColor(R.color.text_dim, null)
        if (slots.isNullOrEmpty()) {
            hours.setTextColor(dim)
            if (!day.today) name.setTextColor(dim)
        }
        if (day.today) {
            val accent = activity.resources.getColor(R.color.accent, null)
            row.background = rounded(activity, withAlpha(accent, 0x2E), 10f)
            name.setTypeface(name.typeface, Typeface.BOLD)
            hours.setTypeface(hours.typeface, Typeface.BOLD)
            sub.setTextColor(activity.resources.getColor(R.color.accent2, null))
        }
        row.contentDescription = "${day.name} $under : ${hours.text}"
        return row
    }

    private fun withAlpha(color: Int, alpha: Int): Int = (color and 0x00FFFFFF) or (alpha shl 24)

    private fun rounded(activity: MainActivity, color: Int, radiusDp: Float) = GradientDrawable().apply {
        setColor(color)
        cornerRadius = radiusDp * activity.resources.displayMetrics.density
    }

    /** Google Maps, Waze ou OpenStreetMap : le lien s'ouvre dans l'application correspondante (aucune clé d'API). */
    fun directions(activity: MainActivity, p: Places.Place) {
        androidx.appcompat.app.AlertDialog.Builder(activity)
            .setTitle("Itinéraire vers ${p.name}")
            .setItems(arrayOf("Google Maps", "Waze", "OpenStreetMap")) { _, which ->
                val url = when (which) {
                    0 -> "https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}&travelmode=walking"
                    1 -> "https://waze.com/ul?ll=${p.lat},${p.lon}&navigate=yes"
                    else -> "https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=17/${p.lat}/${p.lon}"
                }
                try { activity.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, Uri.parse(url))) }
                catch (_: Exception) { Toast.makeText(activity, "Aucune application pour ouvrir ce lien.", Toast.LENGTH_SHORT).show() }
            }
            .setNegativeButton("Annuler", null)
            .show()
    }
}
