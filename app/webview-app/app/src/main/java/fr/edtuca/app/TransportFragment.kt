package fr.edtuca.app

import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.ProgressBar
import android.widget.TextView
import androidx.fragment.app.Fragment
import androidx.webkit.WebViewAssetLoader

/**
 * Écran Transports : prochains passages T2C (bus, tram) et liens vers les sites officiels (train, covoiturage, cars).
 * La page vient des assets locaux (WebViewAssetLoader) et lit les données ouvertes officielles de T2C.
 * Pour un lien extérieur, l'utilisateur choisit : navigateur intégré ou Chrome.
 */
class TransportFragment : Fragment() {

    private lateinit var webView: WebView
    private lateinit var loading: ProgressBar
    /** Rubrique à rouvrir au retour d'un site (la page est recréée). */
    private var tab: String? = null

    private fun siteName(host: String): String = when {
        host.endsWith("sncf-connect.com") -> "SNCF Connect"
        host.endsWith("blablacar.fr") -> "BlaBlaCar"
        host.endsWith("flixbus.fr") -> "FlixBus"
        host.endsWith("t2c.fr") -> "T2C"
        else -> host.removePrefix("www.")
    }

    override fun onCreateView(
        inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?
    ): View {
        val root = inflater.inflate(R.layout.fragment_transport, container, false)
        root.findViewById<TextView>(R.id.topbarTitle).text = "Transports & Mobilité"

        val backBtn = root.findViewById<View>(R.id.backBtn)
        backBtn.visibility = View.VISIBLE
        backBtn.setOnClickListener {
            requireActivity().supportFragmentManager.popBackStack()
        }

        webView = root.findViewById(R.id.webView)
        loading = root.findViewById(R.id.loading)

        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.useWideViewPort = true
        webView.settings.loadWithOverviewMode = true

        val assetLoader = WebViewAssetLoader.Builder()
            .setDomain("appassets.androidplatform.net")
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(requireContext()))
            .build()

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView, request: WebResourceRequest
            ): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (url.host == "appassets.androidplatform.net") return false
                if (url.scheme == "https" && request.isForMainFrame) {
                    view.evaluateJavascript("(document.querySelector('[role=tab][aria-selected=true]')||{}).id||''") { value ->
                        tab = value.trim('"').takeIf { it.matches(Regex("tab-[a-z]+")) }
                        val host = activity as? MainActivity ?: return@evaluateJavascript
                        WebPageFragment.open(host, url.toString(), siteName(url.host.orEmpty()))
                    }
                }
                return true
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                loading.visibility = View.GONE
                tab?.let { view?.evaluateJavascript("var t=document.getElementById('$it'); if(t) t.click();", null) }
            }
        }

        webView.loadUrl("https://appassets.androidplatform.net/assets/legacy-site/transport.html")

        return root
    }
}
