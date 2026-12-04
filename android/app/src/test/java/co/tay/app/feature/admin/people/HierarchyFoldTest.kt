package co.tay.app.feature.admin.people

import co.tay.app.domain.model.Designation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Folding branches of the posts tree and counting sub-posts (the "Hide sub-posts" control). */
class HierarchyFoldTest {
    private fun d(id: String, parent: String? = null, sort: Int = 0) = Designation(id = id, name = id, parentId = parent, sortOrder = sort)

    //  ceo
    //   ├─ vp1
    //   │   ├─ m1
    //   │   │   └─ e1
    //   │   └─ m2
    //   └─ vp2
    //  solo
    private val rows = HierarchyTree.rows(listOf(d("ceo"), d("vp1", "ceo", 0), d("m1", "vp1", 0), d("e1", "m1"), d("m2", "vp1", 1), d("vp2", "ceo", 1), d("solo", sort = 1)))

    private fun ids(r: List<FlatPost>) = r.map { it.id }

    @Test fun `direct children are counted per post`() {
        val c = HierarchyTree.childCounts(rows)
        assertEquals(mapOf("ceo" to 2, "vp1" to 2, "m1" to 1), c)
    }

    @Test fun `nothing folded shows every row`() {
        assertEquals(ids(rows), ids(HierarchyTree.visible(rows, emptySet())))
    }

    @Test fun `folding a post hides everything below it but keeps the post`() {
        assertEquals(listOf("ceo", "vp1", "vp2", "solo"), ids(HierarchyTree.visible(rows, setOf("vp1"))))
    }

    @Test fun `folding the top post hides its whole branch and leaves other roots`() {
        assertEquals(listOf("ceo", "solo"), ids(HierarchyTree.visible(rows, setOf("ceo"))))
    }

    @Test fun `folding a nested post keeps its siblings and ancestors`() {
        assertEquals(listOf("ceo", "vp1", "m1", "m2", "vp2", "solo"), ids(HierarchyTree.visible(rows, setOf("m1"))))
    }

    @Test fun `a post without children cannot fold`() {
        assertEquals(ids(rows), ids(HierarchyTree.visible(rows, setOf("solo", "e1"))))
    }

    @Test fun `folding a post and one of its descendants is the same as folding the post`() {
        assertEquals(ids(HierarchyTree.visible(rows, setOf("vp1"))), ids(HierarchyTree.visible(rows, setOf("vp1", "m1"))))
    }

    @Test fun `no posts no rows`() {
        assertTrue(HierarchyTree.childCounts(emptyList()).isEmpty())
        assertTrue(HierarchyTree.visible(emptyList(), setOf("x")).isEmpty())
    }
}
