package fr.edtuca.app

import android.content.Context
import android.content.Intent
import android.net.Uri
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
import androidx.activity.result.contract.ActivityResultContracts
import androidx.fragment.app.Fragment
import java.net.HttpURLConnection
import java.net.URL

/**
 * Navigateur intégré à l'application. Les sites de l'UCA (ENT, Odin, bibliothèques...) y restent, avec la session de
 * l'app (si elle a expiré, la page de connexion officielle s'affiche). Aucun pont JavaScript n'est exposé à ces pages.
 * « openSite » sert aussi aux sites extérieurs que l'utilisateur choisit d'ouvrir dans l'application.
 */
class WebPageFragment : Fragment() {
    companion object {
        fun of(url: String, title: String) = WebPageFragment().apply { arguments = Bundle().apply { putString("url", url); putString("title", title) } }

        /** Site extérieur (SNCF, BlaBlaCar...) gardé dans l'application à la demande de l'utilisateur. */
        fun openSite(url: String, title: String) = of(url, title).apply { requireArguments().putBoolean("anySite", true) }

        fun isUca(uri: Uri): Boolean {
            val host = uri.host?.lowercase() ?: return false
            return uri.scheme == "https" && (host == "uca.fr" || host.endsWith(".uca.fr"))
        }

        /** Navigateur du téléphone : Chrome s'il est installé, sinon celui par défaut. */
        fun openInBrowser(ctx: Context, url: Uri) {
            try {
                ctx.startActivity(Intent(Intent.ACTION_VIEW, url).setPackage("com.android.chrome"))
            } catch (_: Exception) {
                try { ctx.startActivity(Intent(Intent.ACTION_VIEW, url)) }
                catch (_: Exception) { Toast.makeText(ctx, "Aucune application pour ouvrir ce lien.", Toast.LENGTH_SHORT).show() }
            }
        }

        /** Petite question posée à chaque fois pour un site extérieur. */
        fun askWhereToOpen(activity: MainActivity, url: String, title: String) {
            UcaDialog.list(activity, "Ouvrir $title", listOf("Dans l'application", "Dans Chrome")) { which ->
                if (which == 0) activity.openSubScreen(openSite(url, title)) else openInBrowser(activity, Uri.parse(url))
            }
        }

        /** Site de l'UCA : navigateur intégré. Autre site : l'utilisateur choisit. */
        fun open(activity: MainActivity, url: String, title: String) {
            if (isUca(Uri.parse(url))) activity.openSubScreen(of(url, title)) else askWhereToOpen(activity, url, title)
        }
    }

    private var web: WebView? = null
    private var pendingDownload: String? = null

    /** Retour : d'abord la page précédente du site, puis l'écran précédent de l'app. */
    fun goBackInPage(): Boolean {
        val view = web ?: return false
        if (!view.canGoBack()) return false
        view.goBack()
        return true
    }

    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View {
        val root = inflater.inflate(R.layout.fragment_mail, container, false)
        root.findViewById<TextView>(R.id.topbarTitle).text = arguments?.getString("title") ?: "Odin"
        root.findViewById<View>(R.id.backBtn).visibility = View.VISIBLE
        root.findViewById<View>(R.id.backBtn).setOnClickListener { requireActivity().supportFragmentManager.popBackStack() }
        val view = root.findViewById<WebView>(R.id.webView)
        web = view
        val loading = root.findViewById<ProgressBar>(R.id.loading)
        val anySite = arguments?.getBoolean("anySite") == true
        if (!Sessions.bind(view, requireContext())) {
            loading.visibility = View.GONE
            android.widget.Toast.makeText(requireContext(), Sessions.UNSUPPORTED, android.widget.Toast.LENGTH_LONG).show()
            return root
        }
        view.settings.javaScriptEnabled = true
        view.settings.domStorageEnabled = true
        view.settings.allowFileAccess = false
        view.settings.allowContentAccess = false
        view.settings.builtInZoomControls = true
        view.settings.displayZoomControls = false
        view.settings.useWideViewPort = true
        view.settings.loadWithOverviewMode = true
        CookieManager.getInstance().setAcceptCookie(true)
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean {
                val target = request.url
                // Une redirection (connexion par un autre service) reste dans la page ; un lien touché hors UCA part au navigateur.
                // Redirection : seulement vers l'université ou la fédération d'identité (RENATER), jamais un site quelconque affiché dans l'app.
                val trustedRedirect = request.isRedirect && (isUca(target) || (target.host ?: "").lowercase().let { it == "renater.fr" || it.endsWith(".renater.fr") })
                if (target.scheme == "https" && (anySite || isUca(target) || trustedRedirect)) return false
                if (request.hasGesture() && target.scheme in setOf("https", "mailto", "tel")) openInBrowser(v.context, target)
                return true
            }
            // Dès que la page est visible, la roue disparaît : certains sites ne finissent jamais de charger.
            override fun onPageCommitVisible(v: WebView, url: String?) { loading.visibility = View.GONE }
            override fun onPageFinished(v: WebView, url: String?) { loading.visibility = View.GONE }
        }
        view.setDownloadListener { url, _, disposition, mime, _ -> startDownload(url, disposition, mime) }
        val url = arguments?.getString("url") ?: return root
        val uri = Uri.parse(url)
        if (uri.scheme == "https" && (anySite || isUca(uri))) view.loadUrl(url)
        return root
    }

    override fun onDestroyView() {
        web?.destroy()
        web = null
        super.onDestroyView()
    }

    private val saveDocument = registerForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { target ->
        val source = pendingDownload
        pendingDownload = null
        val ctx = context?.applicationContext ?: return@registerForActivityResult
        if (target == null || source == null) return@registerForActivityResult
        Thread {
            val ok = try { download(ctx, source, target); true } catch (_: Exception) { false }
            Handler(Looper.getMainLooper()).post {
                Toast.makeText(ctx, if (ok) "Document enregistré." else "Téléchargement impossible.", Toast.LENGTH_LONG).show()
            }
        }.start()
    }

    /** Document d'un site de l'UCA (certificat de scolarité...) : enregistré à l'endroit choisi par l'utilisateur. */
    private fun startDownload(url: String, disposition: String?, mime: String?) {
        val uri = Uri.parse(url)
        if (!isUca(uri)) {
            if (uri.scheme == "https") openInBrowser(requireContext(), uri)
            else Toast.makeText(requireContext(), "Téléchargement non pris en charge ici.", Toast.LENGTH_LONG).show()
            return
        }
        pendingDownload = url
        saveDocument.launch(android.webkit.URLUtil.guessFileName(url, disposition, mime))
    }

    /** La session n'est jointe qu'à des adresses de l'UCA, redirection comprise ; rien n'est gardé ni journalisé. */
    private fun download(ctx: Context, source: String, target: Uri) {
        var address = source
        for (hop in 0..4) {
            check(isUca(Uri.parse(address))) { "adresse hors UCA" }
            val connection = URL(address).openConnection() as HttpURLConnection
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 15000
            connection.readTimeout = 30000
            Sessions.cookies(ctx)?.getCookie(address)?.let { connection.setRequestProperty("Cookie", it) }
            try {
                val code = connection.responseCode
                if (code in 300..399) {
                    address = URL(URL(address), connection.getHeaderField("Location")).toString()
                    continue
                }
                check(code == 200) { "HTTP $code" }
                connection.inputStream.use { input -> ctx.contentResolver.openOutputStream(target, "wt")!!.use { input.copyTo(it) } }
                return
            } finally { connection.disconnect() }
        }
        error("trop de redirections")
    }
}
