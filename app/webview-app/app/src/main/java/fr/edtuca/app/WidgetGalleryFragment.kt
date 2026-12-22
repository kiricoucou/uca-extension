package fr.edtuca.app

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.pm.ApplicationInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Build
import android.os.Bundle
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.fragment.app.Fragment
import java.io.File
import kotlin.math.roundToInt

/** Galerie des widgets : aperçu réel (même dessin que sur l'écran d'accueil, avec des données fictives) et ajout en un toucher. */
class WidgetGalleryFragment : Fragment() {

    private val previews = ArrayList<Pair<String, View>>()

    private fun dp(v: Int) = (v * resources.displayMetrics.density).roundToInt()

    /** Taille d'aperçu en dp : 2x2 pour les cartes, 4x2 pour les listes et graphiques. */
    private fun previewSize(id: String): Pair<Int, Int> = when (id) {
        "edt" -> 320 to 300
        "days3" -> 300 to 210
        "day", "tasks", "exams", "recent" -> 300 to 190
        "week", "trend", "notes" -> 300 to 170
        "next" -> 250 to 120
        "status", "sync", "shortcuts" -> 170 to 160
        else -> 170 to 140
    }

    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View {
        val root = inflater.inflate(R.layout.fragment_widgets, container, false)
        root.findViewById<TextView>(R.id.topbarTitle).text = "Widgets"
        root.findViewById<View>(R.id.backBtn).visibility = View.VISIBLE
        root.findViewById<View>(R.id.backBtn).setOnClickListener { requireActivity().supportFragmentManager.popBackStack() }
        val list = root.findViewById<LinearLayout>(R.id.widgetList)
        val now = WidgetSample.now()
        val sample = WidgetSample.snapshot(now)
        previews.clear()
        for (w in WidgetCatalog.ALL) list.addView(card(list, w, sample, now))
        if (requireContext().applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) list.post { exportPreviews() }
        return root
    }

    private fun card(parent: ViewGroup, w: WidgetDef, sample: WSnapshot, now: Long): View {
        val ctx = requireContext()
        val item = LayoutInflater.from(ctx).inflate(R.layout.item_widget, parent, false)
        item.findViewById<TextView>(R.id.wgName).text = w.name
        val holder = item.findViewById<FrameLayout>(R.id.wgPreview)
        val (wDp, hDp) = previewSize(w.id)
        val remote = if (w.id == "edt") EdtGridWidget.render(ctx, sample, now, AppWidgetManager.INVALID_APPWIDGET_ID, 3, wDp to hDp) else WidgetRenderer.render(ctx, w.id, now, sample)
        val view = remote.apply(ctx.applicationContext, holder)
        view.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        holder.addView(view, FrameLayout.LayoutParams(dp(wDp), dp(hDp), android.view.Gravity.CENTER_HORIZONTAL))
        // L'aperçu n'ouvre rien : ses boutons (réels sur l'écran d'accueil) sont neutralisés ici.
        holder.addView(object : View(ctx) { override fun onTouchEvent(e: MotionEvent) = true }, FrameLayout.LayoutParams(-1, dp(hDp)))
        previews.add(w.id to view)
        item.findViewById<Button>(R.id.wgAdd).apply {
            contentDescription = "Ajouter le widget ${w.name} à l'écran d'accueil"
            setOnClickListener { pin(w) }
        }
        return item
    }

    private fun pin(w: WidgetDef) {
        val ctx = requireContext()
        val manager = AppWidgetManager.getInstance(ctx)
        val asked = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.isRequestPinAppWidgetSupported &&
            manager.requestPinAppWidget(ComponentName(ctx, w.provider), null, if (w.id == "edt") afterPin(ctx) else null)
        if (!asked) Toast.makeText(ctx, "Ton écran d'accueil n'accepte pas l'ajout direct : appui long sur l'écran d'accueil, puis Widgets, puis My UCA.", Toast.LENGTH_LONG).show()
    }

    /** L'ajout direct n'ouvre pas l'écran de configuration : on le lance une fois le widget posé. */
    private fun afterPin(ctx: android.content.Context): android.app.PendingIntent {
        // Mutable (Android y ajoute l'identifiant du widget) mais explicite : seule notre activité peut le recevoir.
        val flags = android.app.PendingIntent.FLAG_UPDATE_CURRENT or
            (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) android.app.PendingIntent.FLAG_MUTABLE else 0)
        return android.app.PendingIntent.getActivity(ctx, 1, android.content.Intent(ctx, EdtWidgetConfigActivity::class.java)
            .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK), flags)
    }

    /** Variante de test seulement : enregistre chaque aperçu en PNG (source des images du sélecteur de widgets Android). */
    private fun exportPreviews() {
        val dir = File(context?.getExternalFilesDir(null) ?: return, "wp").apply { mkdirs() }
        previews.forEach { (id, v) ->
            if (v.width <= 0 || v.height <= 0) return@forEach
            val bmp = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888)
            v.draw(Canvas(bmp))
            File(dir, "wp_$id.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
    }
}
