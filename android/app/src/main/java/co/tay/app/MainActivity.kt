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
            TayTheme(pref = prefs.theme, brandHex = brand) {
                AppRoot(windowSize = calculateWindowSizeClass(this), vm = vm)
            }
        }
    }
}
