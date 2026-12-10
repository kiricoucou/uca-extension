package fr.edtuca.app

import android.content.Context
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.fragment.app.Fragment
import androidx.webkit.WebViewAssetLoader

/** Écran Lieux universitaires : carte (OpenStreetMap ou Google Maps) et liste des campus, avec ouverture dans Google Maps, Waze ou OpenStreetMap. */
class LieuxFragment : Fragment() {

    private var filter = "all"   // all | resto | bu | campus

    private fun renderPlaces(root: View) {
        val act = activity as? MainActivity ?: return
        val order = mapOf("resto" to 0, "bu" to 1, "campus" to 2)
        val shown = Places.all(act).filter { filter == "all" || it.kind == filter }.sortedWith(compareBy({ order[it.kind] }, { it.area != "Campus des Cézeaux" && !it.area.contains("Cézeaux") }, { it.name }))
        val here = UserPosition.here
        val from = here?.let { it.lat to it.lon }
        // Position connue : du plus proche au plus éloigné.
        val listed = if (from == null) shown else shown.sortedBy { PlaceHours.distance(from.first, from.second, it.lat, it.lon) }
        PlaceRows.fill(act, root.findViewById(R.id.lieuxContainer), listed, from, here?.precise == false)
        root.findViewById<TextView>(R.id.lieuxOrigin).text = when {
            here == null -> "Calcul sur ce téléphone : ta position n'est ni enregistrée ni envoyée."
            here.precise -> "Du plus proche au plus éloigné, à vol d'oiseau (le trajet réel est plus long)."
            else -> "Position approximative : écart possible de plus d'un kilomètre."
        }
        root.findViewById<Button>(R.id.btnLieuxPosition).text = when {
            here == null -> "📍 Voir les distances depuis ma position"
            here.precise -> "📍 Actualiser ma position"
            else -> "📍 Passer à la position précise"
        }
        val filters = root.findViewById<LinearLayout>(R.id.lieuxFilters)
        filters.removeAllViews()
        val density = resources.displayMetrics.density
        listOf("all" to "Tout", "resto" to "Restos U", "bu" to "BU", "campus" to "Campus").forEach { (id, label) ->
            filters.addView(TextView(act).apply {
                text = label; textSize = 13f; gravity = android.view.Gravity.CENTER
                val selected = filter == id
                setTextColor(resources.getColor(if (selected) R.color.on_accent else R.color.text, null))
                setBackgroundResource(if (selected) R.drawable.bg_cta else R.drawable.bg_card)
                minHeight = (40 * density).toInt()
                isClickable = true; isFocusable = true; isSelected = selected
                layoutParams = LinearLayout.LayoutParams(0, -2, 1f).apply { marginEnd = (6 * density).toInt() }
                setOnClickListener { filter = id; view?.let { renderPlaces(it) } }
            })
        }
    }

    private val askLocation = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        if (context?.let { UserPosition.allowed(it) } == true) locate(announce = true) else UserPosition.explainRefusal(this)
    }

    /** [announce] : dire pourquoi la position manque (après un toucher, pas à la simple ouverture de l'écran). */
    private fun locate(announce: Boolean) {
        val ctx = context ?: return
        UserPosition.locate(ctx) { problem ->
            if (problem == null) view?.let { renderPlaces(it) }
            else if (announce) context?.let { Toast.makeText(it, problem, Toast.LENGTH_LONG).show() }
        }
    }

    override fun onCreateView(
        inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?
    ): View {
        val root = inflater.inflate(R.layout.fragment_lieux, container, false)
        root.findViewById<TextView>(R.id.topbarTitle).text = "Lieux universitaires"

        val act = requireActivity() as MainActivity
        val prefs = requireContext().getSharedPreferences("uca_maps_consent", Context.MODE_PRIVATE)

        root.findViewById<ImageView>(R.id.topbarBell)?.setOnClickListener {
            act.openSubScreen(NotificationsFragment())
        }
        root.findViewById<ImageView>(R.id.topbarPerson)?.setOnClickListener {
            val bottomNav = act.findViewById<com.google.android.material.bottomnavigation.BottomNavigationView>(R.id.bottomNav)
            bottomNav.selectedItemId = R.id.nav_compte
        }

        val consentBox = root.findViewById<LinearLayout>(R.id.cookieConsentBox)
        val mapContainer = root.findViewById<View>(R.id.mapContainer)
        val mapWebView = root.findViewById<WebView>(R.id.mapWebView)
        val btnAccept = root.findViewById<Button>(R.id.btnAcceptCookies)
        val btnRefuse = root.findViewById<Button>(R.id.btnRefuseCookies)

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(requireContext()))
            .build()

        mapWebView?.settings?.javaScriptEnabled = true
        mapWebView?.settings?.allowFileAccess = false
        mapWebView?.settings?.allowContentAccess = false
        mapWebView?.settings?.domStorageEnabled = true
        mapWebView?.settings?.loadWithOverviewMode = true
        mapWebView?.settings?.useWideViewPort = true
        mapWebView?.let { android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(it, true) }
        // Un doigt posé sur la carte la déplace (et deux doigts zooment) au lieu de faire défiler la page.
        mapWebView?.setOnTouchListener { v, ev ->
            if (ev.action == android.view.MotionEvent.ACTION_DOWN || ev.pointerCount > 1) v.parent?.requestDisallowInterceptTouchEvent(true)
            else if (ev.action == android.view.MotionEvent.ACTION_UP || ev.action == android.view.MotionEvent.ACTION_CANCEL) v.parent?.requestDisallowInterceptTouchEvent(false)
            false
        }
        mapWebView?.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            // Un lien cliqué dans la carte (Google Maps, Waze, OpenStreetMap) s'ouvre dans l'application du téléphone.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (!request.isForMainFrame || request.url.host == "appassets.androidplatform.net") return false
                if (request.hasGesture() && request.url.scheme in setOf("https", "geo", "google.navigation")) {
                    try { startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, request.url)) } catch (_: Exception) { }
                }
                return true
            }
        }

        val loadMap = {
            mapWebView?.loadUrl("https://appassets.androidplatform.net/assets/legacy-site/lieux-map.html")
        }

        val accepted = prefs.getBoolean("accepted", false)
        if (accepted) {
            consentBox.visibility = View.GONE
            mapContainer.visibility = View.VISIBLE
            root.post { if (isAdded) loadMap() }
        } else {
            consentBox.visibility = View.VISIBLE
            mapContainer.visibility = View.GONE
        }

        btnAccept.setOnClickListener {
            prefs.edit().putBoolean("accepted", true).apply()
            consentBox.visibility = View.GONE
            mapContainer.visibility = View.VISIBLE
            loadMap()
        }

        btnRefuse.setOnClickListener {
            prefs.edit().putBoolean("accepted", false).apply()
            consentBox.visibility = View.GONE
            mapContainer.visibility = View.GONE
        }

        root.findViewById<View>(R.id.btnLieuxPosition).setOnClickListener {
            // Redemander quand seule l'approximative est accordée : Android propose alors de passer à la précise.
            if (UserPosition.allowed(requireContext()) && UserPosition.here?.precise != false) locate(announce = true)
            else askLocation.launch(UserPosition.PERMISSIONS)
        }
        UserPosition.forgetIfRevoked(requireContext())
        renderPlaces(root)
        // Déjà autorisée lors d'une visite précédente : les distances s'affichent sans redemander.
        if (UserPosition.allowed(requireContext())) root.post { locate(announce = false) }
        Places.refresh(requireContext()) { view?.let { renderPlaces(it) } }

        return root
    }
}
