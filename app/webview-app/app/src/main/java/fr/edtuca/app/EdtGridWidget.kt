package fr.edtuca.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.net.Uri
import android.text.TextPaint
import android.text.TextUtils
import android.widget.RemoteViews
import java.util.Calendar
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/**
 * Widget « Emploi du temps » : grille en blocs (heures à gauche, une colonne par jour), dessinée à la taille choisie sur
 * l'écran d'accueil. Le nombre de jours (1, 3 ou 5) est propre à chaque widget posé ; il se choisit à l'ajout
 * (EdtWidgetConfigActivity) puis en touchant son titre. En bas à droite : synchroniser, ou se reconnecter.
 */
object EdtGridWidget {
    private const val FILE = "uca_widget_edt"
    val CHOICES = intArrayOf(1, 3, 5)
    private const val DEFAULT_DAYS = 3

    private val TEXT = Color.parseColor("#F2F3F5")
    private val DIM = Color.parseColor("#9AA0AB")
    private val LINE = Color.parseColor("#2A2E37")
    private val ACCENT = Color.parseColor("#18B7B0")
    private val RED = Color.parseColor("#EF6B6B")
    private val BLOCKS = intArrayOf(0xFF2F6FA8.toInt(), 0xFF7A4FB5.toInt(), 0xFF2E8B62.toInt(), 0xFFB0602A.toInt(), 0xFFA8456B.toInt(), 0xFF5466C0.toInt(), 0xFF1F7F86.toInt())

    fun days(ctx: Context, appWidgetId: Int): Int = ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).getInt("days_$appWidgetId", DEFAULT_DAYS)
    fun setDays(ctx: Context, appWidgetId: Int, days: Int) {
        ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().putInt("days_$appWidgetId", if (days in CHOICES) days else DEFAULT_DAYS).apply()
    }
    fun forget(ctx: Context, appWidgetIds: IntArray) {
        val e = ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit(); appWidgetIds.forEach { e.remove("days_$it") }; e.apply()
    }

    /** Taille du widget en dp (portrait) d'après les options données par l'écran d'accueil. */
    private fun sizeDp(ctx: Context, appWidgetId: Int): Pair<Int, Int> {
        if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) return 320 to 260
        val o = AppWidgetManager.getInstance(ctx).getAppWidgetOptions(appWidgetId)
        val w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0)
        val h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0)
        return (if (w > 0) w else 320) to (if (h > 0) h else 260)
    }

    /** Les `count` prochains jours à montrer : à partir d'aujourd'hui, les week-ends seulement s'ils ont des cours. */
    fun visibleDays(events: List<WEvent>, now: Long, count: Int): List<Pair<Long, List<WEvent>>> {
        val out = ArrayList<Pair<Long, List<WEvent>>>()
        var off = 0
        while (out.size < count && off < 21) {
            val a = WidgetModel.dayStart(now, off); val b = WidgetModel.dayStart(now, off + 1)
            val list = events.filter { !it.cancelled && it.start >= a && it.start < b }.sortedBy { it.start }
            val wd = Calendar.getInstance().apply { timeInMillis = a }.get(Calendar.DAY_OF_WEEK)
            if (list.isNotEmpty() || (wd != Calendar.SATURDAY && wd != Calendar.SUNDAY)) out.add(a to list)
            off++
        }
        return out
    }

    fun render(ctx: Context, snap: WSnapshot?, now: Long, appWidgetId: Int, forcedDays: Int? = null, forcedSize: Pair<Int, Int>? = null): RemoteViews {
        val rv = RemoteViews(ctx.packageName, R.layout.widget_grid)
        val count = forcedDays ?: days(ctx, appWidgetId)
        val (wDp, hDp) = forcedSize ?: sizeDp(ctx, appWidgetId)
        val density = ctx.resources.displayMetrics.density
        // Image plafonnée : un widget a un budget mémoire limité (RemoteViews).
        val scale = min(density, min(1080f / max(1, wDp - 16), 1500f / max(1, hDp - 66)))
        val bw = max(120, ((wDp - 16) * scale).toInt()); val bh = max(80, ((hDp - 66) * scale).toInt())

        rv.setTextViewText(R.id.wLabel, if (count == 1) "EMPLOI DU TEMPS · 1 JOUR" else "EMPLOI DU TEMPS · $count JOURS")
        rv.setImageViewBitmap(R.id.wImg, draw(snap, now, count, bw, bh, scale))

        val expired = snap?.sessionExpired == true
        rv.setTextViewText(R.id.wBtn, if (expired) "Session expirée" else "Synchroniser")
        rv.setInt(R.id.wBtn, "setBackgroundResource", if (expired) R.drawable.bg_widget_btn_danger else R.drawable.bg_widget_btn)
        rv.setTextViewText(R.id.wSync, if (snap?.lastSync != null) WidgetModel.agoText(snap.lastSync, now) else "")

        rv.setOnClickPendingIntent(R.id.wBtn, WidgetRenderer.open(ctx, "edt", null, if (expired) "login" else "sync"))
        rv.setOnClickPendingIntent(R.id.wImg, WidgetRenderer.open(ctx, "edt"))
        if (appWidgetId != AppWidgetManager.INVALID_APPWIDGET_ID) rv.setOnClickPendingIntent(R.id.wLabel, configure(ctx, appWidgetId))
        return rv
    }

    private fun configure(ctx: Context, appWidgetId: Int): PendingIntent {
        val i = Intent(ctx, EdtWidgetConfigActivity::class.java)
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
            .setData(Uri.parse("uca://widget/edt/config/$appWidgetId"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
        return PendingIntent.getActivity(ctx, appWidgetId, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun draw(snap: WSnapshot?, now: Long, count: Int, w: Int, h: Int, s: Float): Bitmap {
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        fun text(color: Int, size: Float, bold: Boolean = false) = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            this.color = color; textSize = size * s; typeface = if (bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
        }
        if (snap == null || !snap.hasData) {
            val p = text(DIM, 13f); p.textAlign = Paint.Align.CENTER
            c.drawText("Ouvre l'app et synchronise-toi.", w / 2f, h / 2f, p)
            return bmp
        }
        val days = visibleDays(snap.events, now, count)
        val all = days.flatMap { it.second }
        val first = if (all.isEmpty()) 8 else min(8, all.minOf { it.sh })
        val last = if (all.isEmpty()) 18 else max(18, all.maxOf { it.eh + if (it.em > 0) 1 else 0 })
        val gutter = 26f * s; val head = 18f * s
        val colW = (w - gutter) / days.size; val perHour = (h - head) / (last - first).toFloat()
        fun y(hour: Int, minute: Int) = head + (hour + minute / 60f - first) * perHour

        val line = Paint().apply { color = LINE; strokeWidth = max(1f, s) }
        val hourPaint = text(DIM, 9f); hourPaint.textAlign = Paint.Align.RIGHT
        // Une étiquette sur deux (ou trois) quand la hauteur manque.
        val step = max(1, ceil(13f * s / perHour).toInt())
        for (hr in first..last) {
            val yy = y(hr, 0)
            c.drawLine(gutter, yy, w.toFloat(), yy, line)
            if ((hr - first) % step == 0 && hr < last) c.drawText("${hr}h", gutter - 4f * s, yy + 9f * s, hourPaint)
        }
        val today = WidgetModel.dayStart(now)
        days.forEachIndexed { i, (start, events) ->
            val x = gutter + i * colW
            val cal = Calendar.getInstance().apply { timeInMillis = start }
            val label = "${WidgetModel.SHORT_DAYS[cal.get(Calendar.DAY_OF_WEEK) - 1]} ${cal.get(Calendar.DAY_OF_MONTH)}"
            val hp = text(if (start == today) ACCENT else DIM, 10f, true); hp.textAlign = Paint.Align.CENTER
            c.drawText(label, x + colW / 2, 11f * s, hp)
            if (i > 0) c.drawLine(x, head, x, h.toFloat(), line)
            // Cours qui se chevauchent : ils se partagent la largeur ; les autres gardent toute la colonne.
            EdtLanes.of(events).forEach { (e, lane, total) ->
                val laneW = (colW - 3f * s) / total
                val left = x + 2f * s + lane * laneW
                val box = RectF(left, y(e.sh, e.sm) + s, left + laneW - 1.5f * s, y(e.eh, e.em) - s)
                if (box.bottom - box.top < 4f * s) box.bottom = box.top + 4f * s
                val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = BLOCKS[abs((e.subject.ifEmpty { e.title }).hashCode() % BLOCKS.size)]; alpha = if (e.end <= now) 110 else 255 }
                c.drawRoundRect(box, 5f * s, 5f * s, fill)
                lines(c, box, s, listOf(
                    e.title to text(TEXT, 10f, true),
                    e.room to text(TEXT, 9f),
                    "${WidgetModel.hm(e.sh, e.sm)}–${WidgetModel.hm(e.eh, e.em)}" to text(Color.parseColor("#D8DCE4"), 8.5f),
                ))
            }
            if (start == today) {
                val cn = Calendar.getInstance().apply { timeInMillis = now }
                val yy = y(cn.get(Calendar.HOUR_OF_DAY), cn.get(Calendar.MINUTE))
                if (yy > head && yy < h) c.drawRect(x, yy - s, x + colW, yy + s, Paint().apply { color = RED })
            }
        }
        return bmp
    }

    /** Écrit dans un bloc : le titre sur deux lignes s'il y a la place, puis la salle et l'horaire. */
    private fun lines(c: Canvas, box: RectF, s: Float, items: List<Pair<String, TextPaint>>) {
        val pad = 3f * s; val width = box.width() - 2 * pad
        if (width < 8f * s) return
        var y = box.top + pad
        c.save(); c.clipRect(box)
        items.forEachIndexed { index, (value, paint) ->
            var rest = value
            var rows = if (index == 0 && box.height() > 34f * s) 2 else 1
            while (rows > 0 && rest.isNotEmpty() && y + paint.textSize <= box.bottom - pad / 2) {
                var n = paint.breakText(rest, true, width, null)
                if (n < rest.length && rows > 1) { val space = rest.lastIndexOf(' ', n); if (space > n / 2) n = space }
                val shown = if (rows == 1) TextUtils.ellipsize(rest, paint, width, TextUtils.TruncateAt.END).toString() else rest.substring(0, max(1, n))
                c.drawText(shown, box.left + pad, y + paint.textSize * 0.9f, paint)
                y += paint.textSize * 1.15f
                rest = if (rows == 1) "" else rest.substring(min(rest.length, max(1, n))).trim()
                rows--
            }
        }
        c.restore()
    }
}
