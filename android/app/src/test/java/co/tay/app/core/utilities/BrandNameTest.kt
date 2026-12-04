package co.tay.app.core.utilities

import org.junit.Assert.assertEquals
import org.junit.Test

class BrandNameTest {
    @Test fun `the old saved default shows as TAY`() {
        assertEquals("TAY", BrandName.display("tay.co.in"))
        assertEquals("TAY", BrandName.display("  TAY.CO.IN "))
    }

    @Test fun `no saved name shows TAY`() {
        assertEquals("TAY", BrandName.display(null))
        assertEquals("TAY", BrandName.display(""))
        assertEquals("TAY", BrandName.display("   "))
    }

    @Test fun `a name chosen on purpose is kept as it is`() {
        assertEquals("Acme Tasks", BrandName.display("Acme Tasks"))
        assertEquals("TAY", BrandName.display("TAY"))
        assertEquals("tay.co.in Tasks", BrandName.display("tay.co.in Tasks"))
    }

    @Test fun `clean only swaps the old default`() {
        assertEquals("TAY", BrandName.clean("tay.co.in"))
        assertEquals("Acme Industries", BrandName.clean("Acme Industries"))
        assertEquals("", BrandName.clean(""))
    }
}
