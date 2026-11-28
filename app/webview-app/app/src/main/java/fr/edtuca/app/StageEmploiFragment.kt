package fr.edtuca.app

import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.widget.Toast
import android.view.ViewGroup
import android.widget.ImageButton
import android.widget.TextView
import androidx.fragment.app.Fragment

/** Écran Stage et Emploi : offres locales partenaires UCA et informations de conventionnement. */
class StageEmploiFragment : Fragment() {

    override fun onCreateView(
        inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?
    ): View {
        val root = inflater.inflate(R.layout.fragment_stage_emploi, container, false)
        root.findViewById<TextView>(R.id.topbarTitle).text = "Stage & Emploi"

        val back = root.findViewById<ImageButton>(R.id.backBtn)
        back.visibility = View.VISIBLE
        back.setOnClickListener {
            parentFragmentManager.popBackStack()
        }

        root.findViewById<View>(R.id.btnPstage)?.setOnClickListener { WebPageFragment.open(requireActivity() as MainActivity, "https://ent.uca.fr/", "ENT") }
        root.findViewById<View>(R.id.btnOffresUca)?.setOnClickListener { WebPageFragment.open(requireActivity() as MainActivity, "https://www.uca.fr/formation/orientation-et-insertion-professionnelle", "Insertion UCA") }
        root.findViewById<View>(R.id.btn1j1s)?.setOnClickListener { WebPageFragment.open(requireActivity() as MainActivity, "https://www.1jeune1solution.gouv.fr/", "1 jeune 1 solution") }
        return root
    }
}
