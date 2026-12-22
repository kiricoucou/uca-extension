package fr.edtuca.app

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.os.Bundle
import android.view.View

/** Choix du nombre de jours d'un widget « Emploi du temps » : à l'ajout, puis en touchant le titre du widget. */
class EdtWidgetConfigActivity : Activity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val id = intent?.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID) ?: AppWidgetManager.INVALID_APPWIDGET_ID
        setResult(RESULT_CANCELED, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id))
        // Activité ouverte au lanceur : on n'accepte que l'identifiant d'un de NOS widgets « Emploi du temps ».
        val manager = AppWidgetManager.getInstance(this)
        if (id == AppWidgetManager.INVALID_APPWIDGET_ID || manager.getAppWidgetInfo(id)?.provider != ComponentName(this, WEdtWidget::class.java)) {
            finish(); return
        }
        setContentView(R.layout.activity_edt_widget_config)
        for ((view, days) in listOf(R.id.days1 to 1, R.id.days3 to 3, R.id.days5 to 5)) {
            findViewById<View>(view).setOnClickListener {
                EdtGridWidget.setDays(this, id, days)
                manager.updateAppWidget(id, WidgetRenderer.render(this, "edt", appWidgetId = id))
                setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id))
                finish()
            }
        }
    }
}
