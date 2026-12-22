package fr.edtuca.app

/** Répartition des cours d'une journée en couloirs (sans classe Android : testable sur ordinateur). */
object EdtLanes {
    /** Couloir de chaque cours (trié par début) et nombre de couloirs de son groupe de chevauchement. */
    fun of(events: List<WEvent>): List<Triple<WEvent, Int, Int>> {
        val out = ArrayList<Triple<WEvent, Int, Int>>()
        val cluster = ArrayList<Pair<WEvent, Int>>()
        val ends = ArrayList<Long>()
        var clusterEnd = Long.MIN_VALUE
        fun flush() { cluster.forEach { out.add(Triple(it.first, it.second, ends.size)) }; cluster.clear(); ends.clear() }
        for (e in events) {
            if (e.start >= clusterEnd) flush()
            var lane = ends.indexOfFirst { it <= e.start }
            if (lane < 0) { ends.add(e.end); lane = ends.size - 1 } else ends[lane] = e.end
            cluster.add(e to lane)
            clusterEnd = maxOf(clusterEnd, e.end)
        }
        flush()
        return out
    }
}
