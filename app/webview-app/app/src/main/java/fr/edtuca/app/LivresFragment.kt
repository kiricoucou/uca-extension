package fr.edtuca.app

import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.fragment.app.Fragment

/** Écran Bibliothèques : compte lecteur, et bibliothèques de la plus proche à la plus éloignée avec leurs horaires. */
class LivresFragment : Fragment() {

    private companion object {
        /** Point de départ tant que l'utilisateur n'a pas demandé le tri depuis sa position. */
        val CEZEAUX = 45.7600 to 3.1120
    }

    override fun onCreateView(
        inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?
    ): View {
        val root = inflater.inflate(R.layout.fragment_livres, container, false)
        root.findViewById<TextView>(R.id.topbarTitle).text = "Bibliothèques"
        root.findViewById<View>(R.id.backBtn).visibility = View.VISIBLE
        root.findViewById<View>(R.id.backBtn).setOnClickListener {
            requireActivity().supportFragmentManager.popBackStack()
        }
        root.findViewById<View>(R.id.btnBuSite)?.setOnClickListener {
            WebPageFragment.open(requireActivity() as MainActivity, "https://bu.uca.fr/", "Bibliothèques UCA")
        }
        root.findViewById<View>(R.id.btnBuLieux)?.setOnClickListener {
            requireActivity().supportFragmentManager.popBackStack()
            requireActivity().findViewById<com.google.android.material.bottomnavigation.BottomNavigationView>(R.id.bottomNav).selectedItemId = R.id.nav_lieux
        }
        root.findViewById<View>(R.id.btnBuPosition)?.setOnClickListener {
            if (UserPosition.allowed(requireContext())) locate(announce = true) else askLocation.launch(UserPosition.PERMISSIONS)
        }
        UserPosition.forgetIfRevoked(requireContext())
        render(root)
        if (UserPosition.allowed(requireContext())) root.post { locate(announce = false) }
        Places.refresh(requireContext()) { view?.let { render(it) } }
        return root
    }

    private fun render(root: View) {
        val act = activity as? MainActivity ?: return
        val here = UserPosition.here
        val from = here?.let { it.lat to it.lon } ?: CEZEAUX
        val sorted = Places.all(act).filter { it.kind == "bu" }.sortedBy { PlaceHours.distance(from.first, from.second, it.lat, it.lon) }
        PlaceRows.fill(act, root.findViewById<LinearLayout>(R.id.buContainer), sorted, from, here?.precise == false)
        root.findViewById<TextView>(R.id.buOrigin).text = when {
            here == null -> "Les plus proches du campus des Cézeaux (distances à vol d'oiseau depuis le campus)."
            here.precise -> "Les plus proches de ta position (distances à vol d'oiseau)."
            else -> "Les plus proches de ta position approximative (écart possible de plus d'un kilomètre)."
        }
        root.findViewById<Button>(R.id.btnBuPosition).text = if (here != null) "Actualiser ma position" else "Trier depuis ma position"
    }

    private val askLocation = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        if (context?.let { UserPosition.allowed(it) } == true) locate(announce = true) else UserPosition.explainRefusal(this)
    }

    private fun locate(announce: Boolean) {
        val ctx = context ?: return
        UserPosition.locate(ctx) { problem ->
            if (problem == null) view?.let { render(it) }
            else if (announce) context?.let { Toast.makeText(it, problem, Toast.LENGTH_LONG).show() }
        }
    }
}
