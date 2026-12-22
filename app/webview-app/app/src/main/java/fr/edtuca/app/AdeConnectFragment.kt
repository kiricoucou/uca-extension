package fr.edtuca.app

import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.core.os.bundleOf
import androidx.fragment.app.Fragment
import org.json.JSONObject

/**
 * Connexion visible à ADE (edt.uca.fr) : la session CAS de l'app ne survit pas toujours à un redémarrage, et la découverte de
 * lecture du planning (myplanning.jsp) a besoin d'une session. L'utilisateur tape lui-même ses codes sur la page officielle du
 * CAS ; dès que la page ADE est affichée, l'écran se ferme et la lecture du planning reprend en arrière-plan.
 */
class AdeConnectFragment : Fragment() {
    companion object { const val RESULT = "ade_connect" }

    private val handler = Handler(Looper.getMainLooper())
    private var web: WebView? = null
    private var started = false
    private var done = false
    
    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View {
        val root = inflater.inflate(R.layout.fragment_mail, container, false)
        root.findViewById<TextView>(R.id.topbarTitle).text = "Connexion à ADE"
        root.findViewById<View>(R.id.backBtn).visibility = View.VISIBLE
        root.findViewById<View>(R.id.backBtn).setOnClickListener { finish(false) }
        ClassSync.userRequested = true   // cet écran ne s'ouvre que sur demande de l'utilisateur
        val view = root.findViewById<WebView>(R.id.webView)
        val loading = root.findViewById<ProgressBar>(R.id.loading)
        web = view
        if (!Sessions.bind(view, requireContext())) {
            Toast.makeText(requireContext(), Sessions.UNSUPPORTED, Toast.LENGTH_LONG).show()
            view.post { finish(false) }
            return root
        }
        view.settings.javaScriptEnabled = true
        view.settings.domStorageEnabled = true
        view.settings.allowFileAccess = false
        view.settings.allowContentAccess = false
        CookieManager.getInstance().setAcceptCookie(true)
        // ADE sert une mise en page mobile sans sa barre d'outils : on se présente comme un navigateur de bureau.
        view.settings.userAgentString = ClassSync.DESKTOP_UA
        view.settings.useWideViewPort = true
        view.settings.loadWithOverviewMode = true
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean {
                if (ClassSync.upgradeHttp(v, request)) return true
                val ok = request.url.host in setOf("ent.uca.fr", "edt.uca.fr") && request.url.scheme in setOf("https", "http")
                if (!ok && request.hasGesture() && request.url.scheme in setOf("https", "mailto", "tel")) { try { startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, request.url)) } catch (_: Exception) { } }
                return !ok
            }
            override fun onPageFinished(v: WebView, url: String?) {
                loading.visibility = View.GONE
                Sessions.cookies(v.context)?.flush()   // la session CAS doit survivre à un arrêt brutal de l'app
                val u = android.net.Uri.parse(url ?: return)
                // Connecté : la page d'ADE s'affiche. La lecture du planning se refait aussitôt, en arrière-plan (ClassSync.readPlanning).
                if (!started && u.host == "edt.uca.fr") { started = true; Toast.makeText(requireContext(), "Connecté à ADE : lecture de ton planning…", Toast.LENGTH_SHORT).show(); finish(true) }
            }
        }
        view.loadUrl(ClassSync.ADE_CAS)
        return root
    }

    private fun finish(ok: Boolean) {
        if (done) return
        done = true
        if (!ok) ClassSync.report(-1)
        if (!isAdded) return
        parentFragmentManager.setFragmentResult(RESULT, bundleOf("ok" to ok))
        parentFragmentManager.popBackStack()
    }

    override fun onDestroyView() {
        if (!done) ClassSync.report(-1)   // fermé par le bouton retour du système : rien ne doit rester affiché
        done = true
        handler.removeCallbacksAndMessages(null)
        web?.destroy(); web = null
        super.onDestroyView()
    }
}
