package co.tay.app.feature.admin.org

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.net.Uri
import co.tay.app.core.common.IoDispatcher
import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import javax.inject.Inject
import co.tay.app.core.i18n.tr

sealed interface LogoResult {
    data class Ok(val dataUrl: String) : LogoResult
    data class Error(val message: String) : LogoResult
}

/** Turns a picked image into the small `data:` URL stored in `branding.logoDataUrl`. */
interface LogoEncoder {
    suspend fun encode(uri: String): LogoResult
}

/**
 * Decodes with sub-sampling (no huge bitmaps in memory), downscales to at most [BrandingRules.LOGO_MAX_EDGE] px on the longer
 * edge and re-encodes as PNG (JPEG for JPEG sources, or as a fallback when the PNG is still too large) so the result stays
 * well below the server's 300 KB limit.
 */
class AndroidLogoEncoder @Inject constructor(
    @ApplicationContext private val context: Context,
    @IoDispatcher private val io: CoroutineDispatcher,
) : LogoEncoder {
    override suspend fun encode(uri: String): LogoResult = withContext(io) {
        try {
            val u = Uri.parse(uri)
            val resolver = context.contentResolver
            val mime = resolver.getType(u)
            if (!BrandingRules.isAllowedMime(mime)) return@withContext LogoResult.Error(tr("Use a PNG or JPG image"))
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            resolver.openInputStream(u)?.use { BitmapFactory.decodeStream(it, null, bounds) }
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return@withContext LogoResult.Error(tr("Could not read the image"))
            val opts = BitmapFactory.Options().apply { inSampleSize = BrandingRules.sampleSize(bounds.outWidth, bounds.outHeight) }
            val decoded = resolver.openInputStream(u)?.use { BitmapFactory.decodeStream(it, null, opts) } ?: return@withContext LogoResult.Error(tr("Could not read the image"))
            val (w, h) = BrandingRules.fitWithin(decoded.width, decoded.height)
            val scaled = if (w == decoded.width && h == decoded.height) decoded else Bitmap.createScaledBitmap(decoded, w, h, true).also { if (it !== decoded) decoded.recycle() }
            val jpegSource = mime!!.lowercase() == "image/jpeg"
            if (!jpegSource) {
                val png = BrandingRules.dataUrl("image/png", compress(scaled, Bitmap.CompressFormat.PNG, 100))
                if (png.length <= BrandingRules.LOGO_TARGET_CHARS) return@withContext LogoResult.Ok(png)
            }
            val flat = flattenOnWhite(scaled)
            for (q in listOf(90, 80, 70, 55, 40)) {
                val jpg = BrandingRules.dataUrl("image/jpeg", compress(flat, Bitmap.CompressFormat.JPEG, q))
                if (jpg.length <= BrandingRules.LOGO_TARGET_CHARS) return@withContext LogoResult.Ok(jpg)
            }
            LogoResult.Error(tr("This image is too detailed to use as a logo. Try a simpler picture."))
        } catch (e: Exception) {
            LogoResult.Error(tr("Could not read the image"))
        } catch (e: OutOfMemoryError) {
            LogoResult.Error(tr("This image is too large to process"))
        }
    }

    private fun compress(bmp: Bitmap, format: Bitmap.CompressFormat, quality: Int): ByteArray =
        ByteArrayOutputStream().also { bmp.compress(format, quality, it) }.toByteArray()

    private fun flattenOnWhite(src: Bitmap): Bitmap {
        val out = Bitmap.createBitmap(src.width, src.height, Bitmap.Config.ARGB_8888)
        Canvas(out).apply { drawColor(Color.WHITE); drawBitmap(src, 0f, 0f, null) }
        return out
    }
}

@Module
@InstallIn(SingletonComponent::class)
abstract class OrgBindingsModule {
    @Binds abstract fun bindLogoEncoder(impl: AndroidLogoEncoder): LogoEncoder
}
