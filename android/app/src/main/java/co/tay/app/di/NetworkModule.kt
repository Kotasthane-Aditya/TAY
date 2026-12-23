package co.tay.app.di

import co.tay.app.BuildConfig
import co.tay.app.core.network.AuthInterceptor
import co.tay.app.core.network.OfflineInterceptor
import co.tay.app.core.network.TokenAuthenticator
import co.tay.app.data.remote.api.*
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import kotlinx.serialization.json.Json
import okhttp3.Call
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import java.util.concurrent.TimeUnit
import javax.inject.Named
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object NetworkModule {
    @Provides @Named("baseUrl") fun baseUrl(): String = BuildConfig.API_BASE_URL

    private fun OkHttpClient.Builder.baseConfig(): OkHttpClient.Builder = this
        .connectTimeout(15, TimeUnit.SECONDS)
        // AI extraction can take ~25 s upstream and nginx allows 120 s; uploads are streamed.
        .readTimeout(90, TimeUnit.SECONDS)
        .writeTimeout(90, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)

    private fun logging(): HttpLoggingInterceptor? =
        if (BuildConfig.DEBUG) HttpLoggingInterceptor().apply {
            level = HttpLoggingInterceptor.Level.BASIC // never BODY: payloads contain personal data
            redactHeader("Authorization")
        } else null

    /** Authenticated API client: offline check → bearer + proactive refresh → 401 authenticator. */
    @Provides @Singleton
    fun apiClient(offline: OfflineInterceptor, auth: AuthInterceptor, authenticator: TokenAuthenticator): OkHttpClient =
        OkHttpClient.Builder().baseConfig()
            .addInterceptor(offline)
            .addInterceptor(auth)
            .authenticator(authenticator)
            .apply { logging()?.let(::addInterceptor) }
            .build()

    /** Bare client for `/auth/refresh` only: no authenticator, so a rejected refresh can never recurse. */
    @Provides @Singleton @Named("refresh")
    fun refreshClient(offline: OfflineInterceptor): Call.Factory =
        OkHttpClient.Builder().baseConfig().addInterceptor(offline).build()

    /** Signed attachment URLs (local HMAC or presigned S3) must NOT receive our bearer token. */
    @Provides @Singleton @Named("download")
    fun downloadClient(offline: OfflineInterceptor): OkHttpClient =
        OkHttpClient.Builder().baseConfig().readTimeout(180, TimeUnit.SECONDS).addInterceptor(offline).build()

    @Provides @Singleton
    fun retrofit(client: OkHttpClient, json: Json, @Named("baseUrl") baseUrl: String): Retrofit =
        Retrofit.Builder()
            .baseUrl(baseUrl)
            .client(client)
            .addConverterFactory(json.asConverterFactory("application/json; charset=UTF-8".toMediaType()))
            .build()

    @Provides @Singleton fun authApi(r: Retrofit): AuthApi = r.create(AuthApi::class.java)
    @Provides @Singleton fun taskApi(r: Retrofit): TaskApi = r.create(TaskApi::class.java)
    @Provides @Singleton fun uploadApi(r: Retrofit): UploadApi = r.create(UploadApi::class.java)
    @Provides @Singleton fun extensionApi(r: Retrofit): ExtensionApi = r.create(ExtensionApi::class.java)
    @Provides @Singleton fun aiApi(r: Retrofit): AiApi = r.create(AiApi::class.java)
    @Provides @Singleton fun expenseApi(r: Retrofit): ExpenseApi = r.create(ExpenseApi::class.java)
    @Provides @Singleton fun dashboardApi(r: Retrofit): DashboardApi = r.create(DashboardApi::class.java)
    @Provides @Singleton fun orgApi(r: Retrofit): OrgApi = r.create(OrgApi::class.java)
    @Provides @Singleton fun celebrationApi(r: Retrofit): CelebrationApi = r.create(CelebrationApi::class.java)
    @Provides @Singleton fun hierarchyApi(r: Retrofit): HierarchyApi = r.create(HierarchyApi::class.java)
    @Provides @Singleton fun notificationApi(r: Retrofit): NotificationApi = r.create(NotificationApi::class.java)
    @Provides @Singleton fun preferencesApi(r: Retrofit): PreferencesApi = r.create(PreferencesApi::class.java)
    @Provides @Singleton fun meetingsApi(r: Retrofit): MeetingsApi = r.create(MeetingsApi::class.java)
    @Provides @Singleton fun appointmentsApi(r: Retrofit): AppointmentsApi = r.create(AppointmentsApi::class.java)
}
