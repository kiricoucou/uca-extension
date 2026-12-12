package fr.edtuca.app

import android.app.Dialog
import android.graphics.BitmapFactory
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.fragment.app.Fragment
import androidx.recyclerview.widget.RecyclerView
import androidx.viewpager2.widget.ViewPager2

/** Liste des designs de l'agenda, chacun avec son image : « Choisir » l'applique, « Garder » conserve l'actuel. */
class DesignPickerFragment : Fragment() {

    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View {
        val root = inflater.inflate(R.layout.fragment_design, container, false)
        root.findViewById<TextView>(R.id.topbarTitle).text = "Design de l'agenda"
        root.findViewById<View>(R.id.backBtn).visibility = View.VISIBLE
        root.findViewById<View>(R.id.backBtn).setOnClickListener { requireActivity().supportFragmentManager.popBackStack() }

        val list = root.findViewById<LinearLayout>(R.id.designList)
        val current = PrefsStore.design(requireContext()) ?: PrefsStore.DEFAULT_DESIGN
        for (design in PrefsStore.DESIGNS) {
            val card = inflater.inflate(R.layout.item_design, list, false)
            val inUse = design.id == current
            card.findViewById<TextView>(R.id.designNom).text = design.name
            card.findViewById<TextView>(R.id.designDescription).text = design.description
            card.findViewById<View>(R.id.designActuel).visibility = if (inUse) View.VISIBLE else View.GONE
            if (inUse) card.setBackgroundResource(R.drawable.bg_card_selected)
            val image = card.findViewById<ImageView>(R.id.designImage)
            image.setImageBitmap(preview(design.id))
            image.contentDescription = "Aperçu du design ${design.name}. Toucher pour parcourir les photos."
            image.setOnClickListener { enlarge(design, inUse) }
            val button = card.findViewById<Button>(R.id.designBouton)
            button.text = if (inUse) "Garder" else "Choisir"
            button.contentDescription = "${button.text} le design ${design.name}"
            button.setOnClickListener { pick(design, inUse) }
            list.addView(card)
        }
        return root
    }

    private fun preview(id: String) = try {
        requireContext().assets.open("design-previews/$id.jpg").use { BitmapFactory.decodeStream(it) }
    } catch (_: java.io.IOException) { null }

    private class Photo(val file: String, val label: String)

    /** Photos d'un design, la capture sur téléphone en premier. */
    private val photos = listOf(
        Photo("4-mobile.jpg", "Sur téléphone"), Photo("1-semaine.jpg", "Semaine"), Photo("5-mois.jpg", "Mois"),
        Photo("6-detail.jpg", "Détail d'un cours"), Photo("2-notes.jpg", "Notes"), Photo("3-popup.jpg", "Fenêtre de l'extension")
    )

    private fun asset(path: String) = try {
        requireContext().assets.open(path).use { BitmapFactory.decodeStream(it) }
    } catch (_: java.io.IOException) { null }

    private class Page(val image: ImageView) : RecyclerView.ViewHolder(image)

    private fun gallery(design: PrefsStore.Design) = object : RecyclerView.Adapter<Page>() {
        override fun getItemCount() = photos.size
        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int) = Page(ImageView(parent.context).apply {
            layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            scaleType = ImageView.ScaleType.FIT_CENTER
        })
        override fun onBindViewHolder(holder: Page, position: Int) {
            holder.image.setImageBitmap(asset("legacy-site/designs/${design.id}/previews/${photos[position].file}"))
            holder.image.contentDescription = "${design.name}, ${photos[position].label}"
        }
    }

    /** Galerie en plein écran (glisser de droite à gauche), avec le même bouton en bas. */
    private fun enlarge(design: PrefsStore.Design, inUse: Boolean) {
        val dialog = Dialog(requireContext(), android.R.style.Theme_Black_NoTitleBar)
        val view = LayoutInflater.from(requireContext()).inflate(R.layout.dialog_design, null)
        val caption = view.findViewById<TextView>(R.id.galerieLegende)
        fun show(i: Int) { caption.text = "${design.name} · ${photos[i].label} · ${i + 1} / ${photos.size}" }
        view.findViewById<ViewPager2>(R.id.galerie).apply {
            adapter = gallery(design)
            registerOnPageChangeCallback(object : ViewPager2.OnPageChangeCallback() {
                override fun onPageSelected(position: Int) = show(position)
            })
        }
        show(0)
        view.findViewById<Button>(R.id.grandBouton).apply {
            text = if (inUse) "Garder ${design.name}" else "Choisir ${design.name}"
            setOnClickListener { dialog.dismiss(); pick(design, inUse) }
        }
        view.findViewById<View>(R.id.grandFermer).setOnClickListener { dialog.dismiss() }
        dialog.setContentView(view)
        dialog.show()
    }

    private fun pick(design: PrefsStore.Design, inUse: Boolean) {
        val activity = activity as? MainActivity ?: return
        if (inUse) {
            activity.supportFragmentManager.popBackStack()
            return
        }
        PrefsStore.setDesign(activity, design.id)
        Toast.makeText(activity, "Design ${design.name} appliqué à l'agenda.", Toast.LENGTH_SHORT).show()
        activity.showAgenda()
    }
}
