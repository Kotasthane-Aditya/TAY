package co.tay.app.feature.join

import co.tay.app.data.remote.dto.JoinDesignation

/** A post placed in the reporting tree. [path] holds the ancestor names, top first. */
data class FlatPost(val post: JoinDesignation, val depth: Int, val path: List<String>, val hasChildren: Boolean)

object DesignationTree {
    /**
     * Depth-first flattening: parents first, siblings in the order the server sent them. Posts whose parent is not in
     * the list are roots. Cycle-safe: anything caught in a cycle is listed at the top level instead of being dropped
     * (web `flattenTree`).
     */
    fun flatten(items: List<JoinDesignation>): List<FlatPost> {
        val ids = items.map { it.id }.toSet()
        val children = LinkedHashMap<String?, MutableList<JoinDesignation>>()
        for (i in items) {
            val key = i.parentId?.takeIf { it in ids && it != i.id }
            children.getOrPut(key) { mutableListOf() }.add(i)
        }
        val out = ArrayList<FlatPost>()
        val seen = HashSet<String>()
        fun visit(node: JoinDesignation, depth: Int, path: List<String>) {
            if (!seen.add(node.id)) return
            val kids = children[node.id].orEmpty().filter { it.id !in seen }
            out += FlatPost(node, depth, path, kids.isNotEmpty())
            kids.forEach { visit(it, depth + 1, path + node.name) }
        }
        children[null].orEmpty().forEach { visit(it, 0, emptyList()) }
        items.filter { it.id !in seen }.forEach { visit(it, 0, emptyList()) }
        return out
    }

    /** "Managing Director › Operations Manager". */
    fun pathLabel(path: List<String>) = path.joinToString(" › ")

    /** Case-insensitive match on the post name or any ancestor name (the picker's search). */
    fun search(tree: List<FlatPost>, query: String): List<FlatPost> {
        val q = query.trim().lowercase()
        if (q.isEmpty()) return tree
        return tree.filter { p -> p.post.name.lowercase().contains(q) || p.path.any { it.lowercase().contains(q) } }
    }
}
