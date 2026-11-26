package co.tay.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.material3.windowsizeclass.ExperimentalMaterial3WindowSizeClassApi
import androidx.compose.material3.windowsizeclass.calculateWindowSizeClass
import androidx.compose.runtime.getValue
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.navigation.AppRoot
import co.tay.app.core.navigation.AppViewModel
import co.tay.app.core.session.SessionState
import dagger.hilt.android.AndroidEntryPoint

@AndroidEntryPoint
class MainActivity : ComponentActivity() {
    // System dialogs/pickers (date picker, permission prompts) take their text from the resources of this context: use the saved
    // interface language for them too (the app's own text switches instantly through I18n).
    override fun attachBaseContext(newBase: android.content.Context) = super.attachBaseContext(co.tay.app.core.i18n.I18n.wrap(newBase))

    @OptIn(ExperimentalMaterial3WindowSizeClassApi::class)
    override fun onCreate(savedInstanceState: Bundle?) {
        val splash = installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            val vm: AppViewModel = hiltViewModel()
            val prefs by vm.uiPrefs.collectAsStateWithLifecycle()
            val session by vm.sessionState.collectAsStateWithLifecycle()
            splash.setKeepOnScreenCondition { session is SessionState.Booting }
            val brand = if (prefs.useOrgBranding) (session as? SessionState.Authenticated)?.organization?.branding?.primaryColor else null
            // Theme (light/dark/system + organisation brand colour) is applied here and updates live, no restart needed.
            // Interface language: right-to-left scripts (Urdu, Kashmiri, Sindhi) mirror the layout; switching back restores it.
            val direction = co.tay.app.core.i18n.I18n.layoutDirection
            androidx.compose.runtime.LaunchedEffect(direction) {
                window.decorView.layoutDirection = if (direction == androidx.compose.ui.unit.LayoutDirection.Rtl) android.view.View.LAYOUT_DIRECTION_RTL else android.view.View.LAYOUT_DIRECTION_LTR
            }
            androidx.compose.runtime.CompositionLocalProvider(androidx.compose.ui.platform.LocalLayoutDirection provides direction) {
                TayTheme(pref = prefs.theme, brandHex = brand) {
                    AppRoot(windowSize = calculateWindowSizeClass(this), vm = vm)
                }
            }
        }
    }
}
