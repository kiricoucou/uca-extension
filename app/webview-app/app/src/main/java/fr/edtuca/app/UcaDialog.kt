package fr.edtuca.app

import android.app.Dialog
import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.content.res.ColorStateList
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.view.WindowManager
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/** Feuille de choix dessinée pour l'application (à la place des boîtes de dialogue Android), en bas de l'écran. */
object UcaDialog {
    class Action(val label: String, val primary: Boolean = false, val danger: Boolean = false, val run: () -> Unit = {})

    private fun Context.dp(v: Int) = (v * resources.displayMetrics.density).toInt()
    private fun Context.color(id: Int) = resources.getColor(id, null)

    private fun rounded(context: Context, fill: Int, stroke: Int? = null, radius: Int = 12) = GradientDrawable().apply {
        setColor(fill)
        cornerRadius = context.dp(radius).toFloat()
        if (stroke != null) setStroke(context.dp(1), stroke)
    }

    private fun pressable(context: Context, shape: GradientDrawable) =
        RippleDrawable(ColorStateList.valueOf(context.color(R.color.border)), shape, rounded(context, Color.WHITE))

    private fun text(context: Context, value: CharSequence, size: Float, colorId: Int, bold: Boolean = false) = TextView(context).apply {
        text = value; textSize = size; setTextColor(context.color(colorId))
        if (bold) setTypeface(typeface, Typeface.BOLD)
    }

    private fun show(context: Context, title: String, build: (LinearLayout, Dialog) -> Unit): Dialog {
        val dialog = Dialog(context)
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE)
        val sheet = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundResource(R.drawable.bg_sheet)
            setPadding(context.dp(20), context.dp(20), context.dp(20), context.dp(16))
        }
        sheet.addView(text(context, title, 18f, R.color.text, bold = true).apply {
            setPadding(0, 0, 0, context.dp(10))
            if (android.os.Build.VERSION.SDK_INT >= 28) isAccessibilityHeading = true
        })
        build(sheet, dialog)
        dialog.setContentView(ScrollView(context).apply { addView(sheet) })
        Lang.watch(dialog)
        dialog.show()
        dialog.window?.apply {
            setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
            setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.WRAP_CONTENT)
            setGravity(Gravity.BOTTOM)
            setDimAmount(0.6f)
        }
        return dialog
    }

    /** Ligne à toucher ; [icon] : image à gauche (drapeau d'une langue). */
    fun row(context: Context, label: String, selected: Boolean?, icon: Int? = null, onClick: () -> Unit) = LinearLayout(context).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        minimumHeight = context.dp(52)
        setPadding(context.dp(14), context.dp(8), context.dp(14), context.dp(8))
        background = pressable(context, rounded(context, context.color(if (selected == true) R.color.bg else R.color.surface), context.color(if (selected == true) R.color.accent else R.color.border)))
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = context.dp(8) }
        isClickable = true; isFocusable = true
        if (icon != null) addView(android.widget.ImageView(context).apply {
            setImageResource(icon)
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }, LinearLayout.LayoutParams(context.dp(30), context.dp(20)).apply { marginEnd = context.dp(14) })
        addView(text(context, label, 15f, R.color.text, bold = selected == true), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        if (selected == true) addView(text(context, "✓", 18f, R.color.accent2, bold = true))
        contentDescription = if (selected == true) "$label, choisi" else label
        setOnClickListener { onClick() }
    }

    private fun button(context: Context, action: Action, dialog: Dialog) = text(
        context, action.label, 15f,
        when { action.primary -> R.color.on_accent; action.danger -> R.color.danger; else -> R.color.accent2 }, bold = true
    ).apply {
        gravity = Gravity.CENTER
        minHeight = context.dp(50)
        setPadding(context.dp(14), context.dp(10), context.dp(14), context.dp(10))
        background = pressable(context, if (action.primary) rounded(context, context.color(R.color.accent))
            else rounded(context, context.color(R.color.surface), context.color(R.color.border)))
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = context.dp(8) }
        isClickable = true; isFocusable = true
        setOnClickListener { dialog.dismiss(); action.run() }
    }

    /** Un seul choix parmi plusieurs ; la valeur actuelle est cochée. */
    fun choice(context: Context, title: String, options: List<String>, selected: Int, note: String? = null, onPick: (Int) -> Unit) =
        show(context, title) { box, dialog ->
            if (note != null) box.addView(text(context, note, 13f, R.color.text_dim).apply { setPadding(0, 0, 0, context.dp(10)) })
            options.forEachIndexed { i, label -> box.addView(row(context, label, i == selected) { dialog.dismiss(); onPick(i) }) }
            box.addView(button(context, Action("Annuler"), dialog))
        }

    /** Cases à cocher (libellé, précision), puis « Valider ». */
    fun checklist(context: Context, title: String, note: String, items: List<Pair<String, String>>, initial: List<Boolean>, onDone: (BooleanArray) -> Unit) =
        show(context, title) { box, dialog ->
            val checked = initial.toBooleanArray()
            box.addView(text(context, note, 13f, R.color.text_dim).apply { setPadding(0, 0, 0, context.dp(10)) })
            items.forEachIndexed { i, (label, detail) ->
                box.addView(CheckBox(context).apply {
                    text = if (detail.isBlank() || detail == label) label else "$label\n$detail"
                    textSize = 14f
                    setTextColor(context.color(R.color.text))
                    buttonTintList = ColorStateList.valueOf(context.color(R.color.accent2))
                    minHeight = context.dp(52)
                    setPadding(context.dp(10), context.dp(6), context.dp(6), context.dp(6))
                    isChecked = checked[i]
                    setOnCheckedChangeListener { _, v -> checked[i] = v }
                })
            }
            box.addView(button(context, Action("Valider", primary = true) { onDone(checked) }, dialog))
            box.addView(button(context, Action("Annuler"), dialog))
        }

    /** Saisie masquée d'un code, puis « Valider ». */
    fun secret(context: Context, title: String, note: String, onDone: (String) -> Unit) = show(context, title) { box, dialog ->
        box.addView(text(context, note, 13f, R.color.text_dim).apply { setPadding(0, 0, 0, context.dp(10)) })
        val input = android.widget.EditText(context).apply {
            inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD
            setTextColor(context.color(R.color.text))
            minHeight = context.dp(52)
            hint = "Code de sécurité"
            setHintTextColor(context.color(R.color.text_dim))
        }
        box.addView(input)
        dialog.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        box.addView(button(context, Action("Valider", primary = true) { onDone(input.text.toString()) }, dialog))
        box.addView(button(context, Action("Annuler"), dialog))
    }

    /** Liste d'actions sans valeur courante. */
    fun list(context: Context, title: String, options: List<String>, onPick: (Int) -> Unit) = choice(context, title, options, -1, null, onPick)

    /** Message et boutons (le principal en turquoise, le destructeur en rouge). */
    fun message(context: Context, title: String, body: CharSequence, vararg actions: Action) = show(context, title) { box, dialog ->
        box.addView(text(context, body, 14f, R.color.text_dim).apply { setPadding(0, 0, 0, context.dp(8)); setTextIsSelectable(true) })
        actions.forEach { box.addView(button(context, it, dialog)) }
    }
}
