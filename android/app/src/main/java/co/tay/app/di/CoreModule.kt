package co.tay.app.di

import co.tay.app.core.common.AppClock
import co.tay.app.core.common.ApplicationScope
import co.tay.app.core.common.DefaultDispatcher
import co.tay.app.core.common.IoDispatcher
import co.tay.app.core.common.SystemClock
import co.tay.app.core.network.AndroidNetworkMonitor
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.network.TayJson
import co.tay.app.core.security.DataStoreTokenStore
import co.tay.app.core.security.KeystoreSecretCipher
import co.tay.app.core.security.SecretCipher
import co.tay.app.core.security.TokenStore
import dagger.Binds
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.serialization.json.Json
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
abstract class CoreBindsModule {
    @Binds abstract fun clock(impl: SystemClock): AppClock
    @Binds abstract fun cipher(impl: KeystoreSecretCipher): SecretCipher
    @Binds abstract fun tokenStore(impl: DataStoreTokenStore): TokenStore
    @Binds abstract fun networkMonitor(impl: AndroidNetworkMonitor): NetworkMonitor
}

@Module
@InstallIn(SingletonComponent::class)
object CoreProvidesModule {
    @Provides @IoDispatcher fun io(): CoroutineDispatcher = Dispatchers.IO
    @Provides @DefaultDispatcher fun defaultDispatcher(): CoroutineDispatcher = Dispatchers.Default

    @Provides @Singleton @ApplicationScope
    fun applicationScope(@DefaultDispatcher dispatcher: CoroutineDispatcher): CoroutineScope = CoroutineScope(SupervisorJob() + dispatcher)

    @Provides @Singleton fun json(): Json = TayJson
}
