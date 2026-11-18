package co.tay.app.core.network

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import co.tay.app.core.common.ApplicationScope
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.SharingStarted
import javax.inject.Inject
import javax.inject.Singleton

/** Single source of truth for "can we reach the network?" (the web `connectivity` module, plus the dev toggle). */
interface NetworkMonitor {
    /** True when the device has a validated internet connection and offline simulation is off. */
    val isOnline: StateFlow<Boolean>
    val simulatedOffline: StateFlow<Boolean>
    fun setSimulatedOffline(value: Boolean)

    /** Cheap synchronous check used by [OfflineInterceptor]: only a missing network or the simulation blocks calls. */
    fun canAttemptRequests(): Boolean
}

@Singleton
class AndroidNetworkMonitor @Inject constructor(
    @ApplicationContext context: Context,
    @ApplicationScope scope: CoroutineScope,
) : NetworkMonitor {
    private val cm = context.getSystemService(ConnectivityManager::class.java)
    private val hasNetwork = MutableStateFlow(currentlyConnected())
    private val validated = MutableStateFlow(currentlyValidated())
    private val _simulated = MutableStateFlow(false)

    override val simulatedOffline: StateFlow<Boolean> = _simulated.asStateFlow()
    override val isOnline: StateFlow<Boolean> = combine(validated, _simulated) { ok, sim -> ok && !sim }
        .stateIn(scope, SharingStarted.Eagerly, validated.value && !_simulated.value)

    init {
        runCatching {
            cm.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) { hasNetwork.value = true }
                override fun onLost(network: Network) { hasNetwork.value = false; validated.value = false }
                override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                    hasNetwork.value = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    validated.value = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
                }
            })
        }
    }

    override fun setSimulatedOffline(value: Boolean) { _simulated.value = value }

    override fun canAttemptRequests(): Boolean = hasNetwork.value && !_simulated.value

    private fun caps(): NetworkCapabilities? = cm.activeNetwork?.let(cm::getNetworkCapabilities)
    private fun currentlyConnected() = caps()?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
    private fun currentlyValidated() = caps()?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true
}
