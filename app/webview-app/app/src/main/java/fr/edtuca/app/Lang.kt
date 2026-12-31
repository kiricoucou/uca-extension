package fr.edtuca.app

import android.app.Activity
import android.app.Application
import android.app.Dialog
import android.content.Context
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import android.widget.EditText
import android.widget.RemoteViews
import android.widget.TextView
import android.widget.Toast
import java.util.Locale

/**
 * Langue de l'application (français, anglais, espagnol, ukrainien). Les textes sont écrits en français dans le code et les mises en
 * page ; ils sont traduits juste avant d'être dessinés (écrans, fenêtres), ou par tr() pour les notifications, les widgets et les
 * messages courts. L'agenda embarqué suit le même choix (UcaBridge.language).
 */
object Lang {
    val CHOICES = listOf("auto" to "Automatique", "fr" to "Français", "en" to "English", "es" to "Español", "uk" to "Українська")
    private const val KEY = "language"

    /** Drapeau d'une langue (un globe pour « Automatique »). */
    fun flag(code: String): Int = when (code) {
        "fr" -> R.drawable.flag_fr
        "en" -> R.drawable.flag_en
        "es" -> R.drawable.flag_es
        "uk" -> R.drawable.flag_uk
        else -> R.drawable.flag_auto
    }

    @Volatile private var loaded = ""
    @Volatile private var engine: LangEngine? = null
    private lateinit var app: Context

    fun init(application: Application) {
        app = application.applicationContext
        application.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
            override fun onActivityPostCreated(activity: Activity, savedInstanceState: Bundle?) = watch(activity.window.decorView)
            override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) { if (android.os.Build.VERSION.SDK_INT < 29) watch(activity.window.decorView) }
            override fun onActivityStarted(activity: Activity) {}
            override fun onActivityResumed(activity: Activity) {}
            override fun onActivityPaused(activity: Activity) {}
            override fun onActivityStopped(activity: Activity) {}
            override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
            override fun onActivityDestroyed(activity: Activity) {}
        })
    }

    private fun prefs() = app.getSharedPreferences("uca_prefs", Context.MODE_PRIVATE)
    fun choice(): String = if (::app.isInitialized) prefs().getString(KEY, "auto") ?: "auto" else "fr"
    fun set(value: String) { prefs().edit().putString(KEY, if (CHOICES.any { it.first == value }) value else "auto").apply() }

    /** Langue affichée : le choix, sinon la première langue du téléphone que l'application connaît, sinon le français. */
    fun current(): String {
        val c = choice()
        if (c != "auto") return c
        val list = android.content.res.Resources.getSystem().configuration.locales
        return (0 until list.size()).map { list[it].language }.firstOrNull { l -> CHOICES.any { it.first == l } } ?: "fr"
    }

    fun locale(): Locale = Locale.forLanguageTag(current())

    private fun engine(): LangEngine? {
        val l = current()
        if (l == loaded) return engine
        synchronized(this) {
            if (l != loaded) {
                engine = if (l == "fr") null else try {
                    val o = org.json.JSONObject(app.assets.open("lang/$l.json").bufferedReader().use { it.readText() })
                    LangEngine(l, o.keys().asSequence().associateWith { o.getString(it) })
                } catch (_: Exception) { null }
                loaded = l
            }
        }
        return engine
    }

    fun tr(text: String): String = if (::app.isInitialized) engine()?.tr(text) ?: text else text
    fun tr(text: CharSequence?): CharSequence? = if (text is String) tr(text) else text

    fun toast(context: Context, text: CharSequence, duration: Int): Toast = Toast.makeText(context, tr(text), duration)

    /** Fenêtre ouverte par-dessus l'écran (UcaDialog) : traduite comme lui. */
    fun watch(dialog: Dialog) { dialog.window?.decorView?.let { watch(it) } }

    private fun watch(root: View) {
        if (current() == "fr") return
        root.viewTreeObserver.addOnPreDrawListener { !walk(root) }   // un texte vient de changer : on remesure avant de dessiner
    }

    /** Traduit les textes nouveaux ou modifiés depuis le dernier passage. Vrai si quelque chose a changé. */
    private fun walk(view: View): Boolean {
        if (view.visibility == View.GONE || view is WebView) return false
        var changed = false
        val seen = view.getTag(R.id.lang_seen) as? Array<*>
        val text = if (view is EditText) view.hint else (view as? TextView)?.text
        val description = view.contentDescription
        if (text != null || description != null) {
            if (seen == null || seen[0] != text?.toString() || seen[1] != description?.toString()) {
                val t = text?.toString()?.let { tr(it) }; val d = description?.toString()?.let { tr(it) }
                if (t != null && t != text.toString() && text !is android.text.Spanned) { if (view is EditText) view.hint = t else (view as TextView).text = t; changed = true }
                if (d != null && d != description.toString()) view.contentDescription = d
                view.setTag(R.id.lang_seen, arrayOf((if (view is EditText) view.hint else (view as? TextView)?.text)?.toString(), view.contentDescription?.toString()))
            }
        }
        if (view is ViewGroup) for (i in 0 until view.childCount) if (walk(view.getChildAt(i))) changed = true
        return changed
    }
}

/** Texte d'un widget de l'écran d'accueil, dans la langue choisie. */
fun RemoteViews.setText(id: Int, text: CharSequence?) = setTextViewText(id, Lang.tr(text))
