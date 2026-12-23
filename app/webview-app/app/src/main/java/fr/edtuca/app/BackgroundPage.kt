package fr.edtuca.app

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject

/**
 * Page invisible (assets/legacy-site/notif-bg.html) : elle range les données lues en arrière-plan dans le même stockage
 * que l'agenda, avec le même code (core/env.js, core/edtdiff.js). Les changements de cours et les absences sont donc
 * repérés par une seule logique, et toucher la notification montre les données à jour.
 */
object BackgroundPage {
    private const val URL = "https://appassets.androidplatform.net/assets/legacy-site/notif-bg.html"
    private const val PREFIX = "/assets/legacy-site/"

    private class Bridge(private val ctx: Context) {
        @JavascriptInterface fun notifyChanges(json: String) { NotifStore.postChanges(ctx, json) }
        @JavascriptInterface fun secureEncrypt(plain: String): String = SecureStore.encrypt(plain) ?: ""
        @JavascriptInterface fun secureDecrypt(blob: String): String = SecureStore.decrypt(blob) ?: ""
        @JavascriptInterface fun saveBackup(json: String) { UserBackup.save(ctx, json) }
        @JavascriptInterface fun loadBackup(): String = UserBackup.load(ctx)
        @JavascriptInterface fun onEventsUpdated(json: String) {
            try {
                val events = UcaEvent.parseList(json)
                if (events.isEmpty()) return
                WidgetEventsStore.save(ctx, json)   // lu après un redémarrage, par le mode silencieux et par les widgets
                if (PrefsStore.notifCours(ctx)) CourseReminderScheduler.schedule(ctx, events)
                AgendaWidgetProvider.requestUpdate(ctx)
            } catch (_: Exception) { }
        }
    }

    /** À appeler sur le thread principal. [messages] : mêmes messages que ceux livrés à l'agenda. */
    @SuppressLint("SetJavaScriptEnabled")
    fun apply(ctx: Context, messages: List<JSONObject>, onDone: () -> Unit) {
        val app = ctx.applicationContext
        val handler = Handler(Looper.getMainLooper())
        val web = WebView(app)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.addJavascriptInterface(Bridge(app), "AndroidUCA")
        val loader = WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(app)).build()
        var started = false
        var done = false
        fun finish() {
            if (done) return
            done = true
            web.destroy()
            onDone()
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val url = request.url
                val path = url.path ?: ""
                if (url.host != "appassets.androidplatform.net" && (request.isForMainFrame || acceptsHtml(request))) return blockedPage()
                if (request.method == "GET" && url.host == "appassets.androidplatform.net" && path.startsWith(PREFIX)) {
                    val live = LiveUpdate.liveFile(app, path.removePrefix(PREFIX))
                    if (live != null) {
                        val mime = if (path.endsWith(".js")) "text/javascript" else "text/html"
                        return WebResourceResponse(mime, "utf-8", live.inputStream())
                    }
                }
                return loader.shouldInterceptRequest(url)
            }

            // Aucune navigation : cette page ne fait que ranger des données.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

            override fun onPageFinished(view: WebView, url: String?) {
                if (started || url != URL) return
                started = true
                val bridge = app.assets.open("android-bridge.js").bufferedReader().use { it.readText() }
                view.evaluateJavascript(bridge, null)
                messages.forEachIndexed { i, m ->
                    handler.postDelayed({ if (!done) view.evaluateJavascript("window.__ucaDeliver && window.__ucaDeliver(${JSONObject.quote(m.toString())})", null) }, 300L + i * 300L)
                }
                handler.postDelayed({ finish() }, 2000L + messages.size * 300L)
            }
        }
        handler.postDelayed({ finish() }, 20000L)
        web.loadUrl(URL)
    }
}
