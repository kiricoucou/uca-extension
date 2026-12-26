package fr.edtuca.app

/**
 * Traducteur des textes français de l'application, le même que core/lang.js : un dictionnaire { français : traduction } fabriqué par
 * tools/lang_app.py, où « # » est un nombre et « ¤ » un morceau quelconque. Un texte inconnu (intitulé de cours, nom, note
 * personnelle) reste tel quel. Aucune dépendance Android : testé par LangEngineTest.
 */
class LangEngine(private val lang: String, dict: Map<String, String>) {

    private class Rule(val literal: String, val weight: Int, val regex: Regex, val value: String, val key: String)

    private val exact = HashMap<String, String>(dict.size * 2)
    private val rules: List<Rule>
    private var longest = 1
    private val cache = object : LinkedHashMap<String, String>(256, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, String>?) = size > 1500
    }

    init {
        val list = ArrayList<Rule>()
        for ((k, v) in dict) {
            val key = plain(k)
            if ('¤' in key) {
                val literal = key.split('¤').maxByOrNull { it.length }!!.trim()
                val pattern = StringBuilder("^")
                for (c in key) when (c) {
                    '#' -> pattern.append("(\\d+(?:[.,]\\d+)?)")
                    '¤' -> pattern.append("(.*?)")
                    else -> { if (!c.isLetterOrDigit() && c != ' ') pattern.append('\\'); pattern.append(c) }
                }
                list.add(Rule(literal, key.count { it != '¤' }, Regex(pattern.append('$').toString()), v, key))
            } else { exact[key] = v; longest = maxOf(longest, key.split(' ').size) }
        }
        rules = list.sortedByDescending { it.weight }
    }

    @Synchronized
    fun tr(text: String): String {
        if (text.isEmpty() || text.none { it.isLetter() }) return text
        cache[text]?.let { return it }
        val lead = text.takeWhile { it.isWhitespace() }
        val tail = text.takeLastWhile { it.isWhitespace() }
        val out = lead + plural(times(core(plain(text), 0))) + tail
        cache[text] = out
        return out
    }

    private fun plain(s: String) = s.replace(SPACES, " ").replace('’', '\'').trim()
    private fun cap(s: String) = s.replaceFirstChar { it.uppercaseChar() }
    private fun low(s: String) = s.replaceFirstChar { it.lowercaseChar() }

    /** « {un|plusieurs} » (ukrainien : « {1|2-4|5 et plus} ») : la forme suit le nombre écrit juste avant. */
    private fun plural(s: String): String {
        if ('{' !in s) return s
        return PLURAL.replace(s) { m ->
            val forms = m.groupValues[3].split('|')
            val x = m.groupValues[1].replace(',', '.').toDouble()
            val n = x.toLong(); val a = n % 10; val b = n % 100
            val i = when {
                x != n.toDouble() -> 1
                lang != "uk" -> if (n == 1L) 0 else 1
                a == 1L && b != 11L -> 0
                a in 2..4 && b !in 12..14 -> 1
                else -> 2
            }
            m.groupValues[1] + m.groupValues[2] + (forms.getOrNull(i) ?: forms.last())
        }.replace(ALONE) { it.groupValues[1].substringAfterLast('|') }
    }

    private fun nums(v: String, list: List<String>): String {
        var i = 0
        return HASH.replace(v) { m -> val k = m.groupValues[1]; list.getOrNull(if (k.isEmpty()) i++ else k.toInt() - 1) ?: m.value }
    }

    /** Texte entier connu, aux nombres et à la majuscule près. */
    private fun find(s: String): String? {
        exact[s]?.let { return it }
        val list = NUM.findAll(s).map { it.value }.toList()
        val key = NUM.replace(s, "#")
        exact[key]?.let { return nums(it, list) }
        exact[low(key)]?.let { return cap(nums(it, list)) }
        exact[cap(key)]?.let { return low(nums(it, list)) }
        if (key.length > 3 && key == key.uppercase()) exact[cap(key.lowercase())]?.let { return nums(it, list).uppercase() }
        return null
    }

    private fun day(word: String, short: Boolean) = (if (short) CAL[lang]!!.ds else CAL[lang]!!.d)[DAYS[word.lowercase().take(3)]!!]

    private fun date(m: MatchResult): String {
        fun g(i: Int) = m.groupValues.getOrElse(i) { "" }
        val month = g(3); val dayWord = g(1).ifEmpty { g(5).ifEmpty { g(7) } }; val num = g(2).ifEmpty { g(6) }; val year = g(4)
        val capital = m.value.first().isUpperCase() || lang == "en"
        fun c(s: String) = if (capital) cap(s) else s
        val dn = if (dayWord.isEmpty()) "" else day(dayWord, dayWord.length <= 3)
        if (month.isEmpty()) return c(if (num.isEmpty()) dn else "$dn $num")
        val cal = CAL[lang]!!
        val i = MONTHS.indexOfFirst { month.lowercase().startsWith(it) }
        val short = month.lowercase() !in FULL_MONTHS || dayWord.length in 1..3
        val mn = if (short) cal.ms[i] else if (num.isEmpty() && cal.n != null) cal.n[i] else cal.m[i]
        val parts = if (lang == "es" && !short) listOf(dn, num, if (num.isEmpty()) mn else "de $mn", if (year.isEmpty()) "" else "de $year")
            else listOf(if (dn.isNotEmpty() && lang == "uk") "$dn," else dn, num, mn, year)
        return c(parts.filter { it.isNotEmpty() }.joinToString(" "))
    }

    private fun times(s: String): String {
        var t = AT.replace(s) { it.groupValues[1] + mapOf("en" to "at ", "es" to "a las ", "uk" to "о ")[lang] + it.groupValues[2] + ":" + it.groupValues[3] }
        t = HM.replace(t, "$1:$2"); t = H.replace(t, "$1:00")
        if (lang == "uk") { t = HOURS.replace(t, "$1 год"); t = MIN.replace(t, "$1 хв") }
        return t
    }

    /** Suites de trois mots connus ou plus ; une phrase à moitié traduite est laissée en français. */
    private fun phrases(s: String): String {
        val t = s.split(' '); val out = ArrayList<String>(); var known = 0; var words = 0; var i = 0
        while (i < t.size) {
            if (t[i].none { it.isLetter() }) { out.add(t[i]); i++; continue }
            words++
            var hit: String? = null; var n = minOf(longest, t.size - i)
            while (n > 2) {
                val m = BORDER.matchEntire(t.subList(i, i + n).joinToString(" "))
                val v = m?.let { find(it.groupValues[2]) }
                if (!v.isNullOrEmpty()) { hit = m.groupValues[1] + v + m.groupValues[3]; break }
                n--
            }
            if (hit != null) { known += n; words += n - 1; out.add(hit); i += n } else { out.add(t[i]); i++ }
        }
        return if (known < words * 0.6) s else out.joinToString(" ")
    }

    private fun rule(s: String, depth: Int): String? {
        for (r in rules) {
            if (r.literal.isNotEmpty() && '#' !in r.literal && r.literal !in s) continue
            val g = r.regex.matchEntire(s) ?: continue
            val list = ArrayList<String>(); val parts = ArrayList<String>()
            r.key.filter { it == '#' || it == '¤' }.forEachIndexed { j, k -> (if (k == '#') list else parts).add(g.groupValues[j + 1]) }
            var i = 0
            return PIECE.replace(nums(r.value, list)) { m ->
                val k = m.groupValues[1]
                val p = parts.getOrNull(if (k.isEmpty()) i++ else k.toInt() - 1) ?: ""
                if (p.isBlank()) p else p.takeWhile { it.isWhitespace() } + core(p.trim(), depth + 1) + p.takeLastWhile { it.isWhitespace() }
            }
        }
        return null
    }

    private fun core(s: String, depth: Int): String {
        if (s.none { it.isLetter() }) return s
        find(s)?.let { return it }
        if (depth > 7) return s
        if (SHORT_DAY.matches(s)) { val d = day(s, true); return if (s[0].isUpperCase() || lang == "en") cap(d) else d }
        SYMBOL.matchEntire(s)?.let { return it.groupValues[1] + core(it.groupValues[2], depth + 1) }
        val end = ENDING.matchEntire(s)
        fun tail(m: MatchResult) = m.groupValues[2].let { if (it.length > 1 && it[0] == ' ' && it[1] in ":!?") it.drop(1) else it }
        if (end != null) find(end.groupValues[1])?.let { return it + tail(end) }
        rule(s, depth)?.let { return it }
        if (end != null) rule(end.groupValues[1], depth)?.let { return it + tail(end) }
        val kept = ArrayList<String>()
        val s2 = DATE.replace(s) { kept.add(date(it)); (0xE000 + kept.size - 1).toChar().toString() }
        fun back(x: String) = KEPT.replace(x) { kept.getOrElse(it.value[0].code - 0xE000) { _ -> it.value } }
        if (kept.isNotEmpty() && s2.none { it.isLetter() }) return back(times(s2))
        for (sep in SEPARATORS) {
            val found = sep.findAll(s2).toList()
            if (found.isEmpty()) continue
            val out = StringBuilder(); var at = 0
            for (m in found) { out.append(core(s2.substring(at, m.range.first), depth + 1)).append(m.value.replace(COLON, ":")); at = m.range.last + 1 }
            return back(out.append(core(s2.substring(at), depth + 1)).toString())
        }
        return back(phrases(times(s2)))
    }

    private class Cal(val d: List<String>, val ds: List<String>, val m: List<String>, val ms: List<String>, val n: List<String>? = null)

    private companion object {
        fun w(s: String) = s.split(' ')
        val CAL = mapOf(
            "en" to Cal(w("Monday Tuesday Wednesday Thursday Friday Saturday Sunday"), w("Mon Tue Wed Thu Fri Sat Sun"), w("January February March April May June July August September October November December"), w("Jan Feb Mar Apr May Jun Jul Aug Sept Oct Nov Dec")),
            "es" to Cal(w("lunes martes miércoles jueves viernes sábado domingo"), w("lun mar mié jue vie sáb dom"), w("enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre"), w("ene feb mar abr may jun jul ago sept oct nov dic")),
            "uk" to Cal(w("понеділок вівторок середа четвер п'ятниця субота неділя"), w("пн вт ср чт пт сб нд"), w("січня лютого березня квітня травня червня липня серпня вересня жовтня листопада грудня"), w("січ лют бер квіт трав черв лип серп вер жовт лист груд"), w("січень лютий березень квітень травень червень липень серпень вересень жовтень листопад грудень")))
        val DAYS = mapOf("lun" to 0, "mar" to 1, "mer" to 2, "jeu" to 3, "ven" to 4, "sam" to 5, "dim" to 6)
        val MONTHS = listOf("janv", "févr", "mars", "avr", "mai", "juin", "juil", "août", "sept", "oct", "nov", "déc")
        val FULL_MONTHS = setOf("janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre")
        const val DOW = "lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|lun|mar|mer|jeu|ven|sam|dim"
        const val MON = "janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre|janv|févr|avr|juil|sept|oct|nov|déc"
        const val NOT_BEFORE = "(?<![\\p{L}\\d])"
        val DATE = Regex("$NOT_BEFORE(?:($DOW)\\.?,? +)?(?:(\\d{1,2})(?:er)? +)?($MON)(?!\\p{L})\\.?(?: +(\\d{4}))?|$NOT_BEFORE($DOW)\\.? +(\\d{1,2})(?![\\d:hj])|$NOT_BEFORE(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)(?!\\p{L})", setOf(RegexOption.IGNORE_CASE))
        val SPACES = Regex("[\\s\\u00a0\\u202f]+")
        val NUM = Regex("\\d+(?:[.,]\\d+)?")
        val HASH = Regex("#(\\d)?")
        val PIECE = Regex("¤(\\d)?")
        val PLURAL = Regex("(\\d+(?:[.,]\\d+)?)([^\\d{}]*)\\{([^{}]*)\\}")
        val ALONE = Regex("\\{([^{}]*)\\}")
        val AT = Regex("(^|[\\s(])à (\\d{1,2})h(\\d\\d)(?!\\d)")
        val HM = Regex("(?<!\\d)(\\d{1,2})h(\\d\\d)(?!\\d)")
        val H = Regex("(?<!\\d)(\\d{1,2})h(?![\\p{L}\\d])")
        val HOURS = Regex("(\\d) h(?= \\d|$|[^\\p{L}])")
        val MIN = Regex("(\\d) min(?!\\p{L})")
        val BORDER = Regex("^([(\"«“]*)(.*?)([)\"»”.,;:!?…]*)$")
        val SHORT_DAY = Regex("(?:lun|mar|mer|jeu|ven|sam|dim)\\.?", RegexOption.IGNORE_CASE)
        val SYMBOL = Regex("^([^\\p{L}\\p{N}(«“\"#]+)(.+)$")
        val ENDING = Regex("^(.+?)(\\s*[:.…!?›↗✓☰*]+|\\s*\\(\\?\\))$")
        val KEPT = Regex("[\\uE000-\\uE8FF]")
        val COLON = Regex("^ :")
        val SEPARATORS = listOf(Regex("\\s*:\\s+|\\s+[·—→–|⇄]\\s+|\\n"), Regex("\\s*\\(|\\)\\s*|\\[|\\]\\s*|«\\s*|\\s*»|\\s+[/+]\\s+|;\\s+|,\\s+|\\.\\s+(?=\\p{Lu})"))
    }
}
