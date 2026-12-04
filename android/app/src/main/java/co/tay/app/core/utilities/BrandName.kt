package co.tay.app.core.utilities

/**
 * The product's display name. Organisations store an "app name" (branding) that the header and sidebar show; organisations
 * created before the rename have the old default "tay.co.in" saved. That default is the web address, not the name, so it is
 * shown as "TAY". A name an administrator chose on purpose (for example "Acme Tasks") is shown as it is.
 */
object BrandName {
    const val PRODUCT = "TAY"
    private const val LEGACY_DEFAULT = "tay.co.in"

    /** [name] with the old default replaced by the product name; anything else unchanged. */
    fun clean(name: String): String = if (name.trim().equals(LEGACY_DEFAULT, ignoreCase = true)) PRODUCT else name

    /** What to show as the app's name for an organisation's saved [appName]: the product name when there is none. */
    fun display(appName: String?): String = clean(appName.orEmpty().trim()).ifBlank { PRODUCT }
}
