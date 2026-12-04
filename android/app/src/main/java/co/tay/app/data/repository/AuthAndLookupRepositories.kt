package co.tay.app.data.repository

import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ApplicationScope
import co.tay.app.core.common.asSuccess
import co.tay.app.data.remote.api.HierarchyApi
import co.tay.app.domain.model.Designation
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.common.getOrNull
import co.tay.app.core.i18n.I18n
import co.tay.app.core.i18n.LanguageSync
import co.tay.app.core.network.safeApiCall
import co.tay.app.core.session.LocalKv
import co.tay.app.core.session.SessionManager
import co.tay.app.core.session.SessionState
import co.tay.app.core.sync.SyncScheduler
import co.tay.app.data.remote.api.AuthApi
import co.tay.app.data.remote.api.OrgApi
import co.tay.app.data.remote.dto.*
import co.tay.app.domain.model.*
import co.tay.app.domain.repository.AuthRepository
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.RegisterResult
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class AuthRepositoryImpl @Inject constructor(
    private val api: AuthApi,
    private val session: SessionManager,
    private val scheduler: SyncScheduler,
    private val languageSync: LanguageSync,
) : AuthRepository {
    override suspend fun login(identifier: String, password: String): AppResult<User> {
        // The sign-in field takes an email address or a phone number; the server accepts either with the password.
        // The form has already validated the shape ("@" means email); the server re-validates both.
        val request = if ('@' in identifier) LoginRequest(email = identifier.trim().lowercase(), password = password)
        else LoginRequest(phone = identifier.trim(), password = password)
        val r = safeApiCall { api.login(request) }
        return when (r) {
            is AppResult.Success -> { session.acceptSession(r.value); scheduler.schedulePeriodic(); r.value.user.asSuccess() }
            is AppResult.Failure -> r
        }
    }

    override suspend fun register(name: String, email: String?, phone: String, password: String): AppResult<RegisterResult> {
        val r = safeApiCall { api.register(RegisterRequest(name.trim(), email?.trim()?.lowercase()?.ifBlank { null }, phone.trim(), password)) }
        val body = when (r) {
            is AppResult.Failure -> return AppResult.Failure(r.error)
            is AppResult.Success -> r.value
        }
        body.session?.let { session.acceptSession(it); scheduler.schedulePeriodic(); return RegisterResult.SignedIn.asSuccess() }
        val challenge = body.otpChallenge() ?: return AppResult.Failure(ApiError(ErrorKind.Server, "Unexpected response from the server."))
        return RegisterResult.VerifyCode(challenge).asSuccess()
    }

    override suspend fun verifyOtp(challengeId: String, code: String): AppResult<VerifyOtpResponse> {
        val r = safeApiCall { api.verifyOtp(VerifyOtpRequest(challengeId, code.trim())) }
        if (r is AppResult.Success && r.value.kind == "session") r.value.session?.let { session.acceptSession(it); scheduler.schedulePeriodic() }
        return r
    }

    override suspend fun resendOtp(challengeId: String) = safeApiCall { api.resendOtp(ResendOtpRequest(challengeId)) }
    override suspend fun forgotPassword(identifier: String) = safeApiCall {
        // "@" means email (the form has already validated the shape); anything else is a phone number.
        api.forgotPassword(if ('@' in identifier) ForgotPasswordRequest(email = identifier.trim().lowercase()) else ForgotPasswordRequest(phone = identifier.trim()))
    }
    override suspend fun resetPassword(resetToken: String, newPassword: String) =
        safeApiCall { api.resetPassword(ResetPasswordRequest(resetToken, newPassword)); Unit }

    override suspend fun signOut() {
        scheduler.cancelAll()
        languageSync.flushPending()
        session.signOut()
        I18n.resetToDefault()
    }

    override suspend fun refreshProfile(): AppResult<User> = when (val r = safeApiCall { api.me() }) {
        is AppResult.Success -> { session.setUser(r.value.user, r.value.organization); r.value.user.asSuccess() }
        is AppResult.Failure -> r
    }

    override suspend fun updateProfile(patch: JsonObject): AppResult<User> = when (val r = safeApiCall { api.updateProfile(patch) }) {
        is AppResult.Success -> { session.setUser(r.value, session.organizationFlow.value); r.value.asSuccess() }
        is AppResult.Failure -> r
    }

    override suspend fun onboard(request: OnboardingRequest): AppResult<User> = when (val r = safeApiCall { api.onboard(request) }) {
        is AppResult.Success -> {
            r.value.session?.let { session.acceptSession(it) } ?: session.setUser(r.value.user, r.value.organization)
            scheduler.schedulePeriodic()
            r.value.user.asSuccess()
        }
        is AppResult.Failure -> r
    }

    override suspend fun submitSupportTicket(name: String, email: String, subject: String, message: String) =
        safeApiCall { api.createSupportTicket(SupportTicketRequest(name.trim(), email.trim(), subject.trim(), message.trim())) }
}

private data class Quad<A, B, C, D>(val a: A, val b: B, val c: C, val d: D)

@Serializable private data class LookupCache(
    val categories: List<Category> = emptyList(),
    val people: List<DirectoryEntry> = emptyList(),
    val teams: List<Team> = emptyList(),
    val designations: List<Designation> = emptyList(),
)

/** Reference data for pickers (web `lookupStore`). Loads when a session starts, caches in Room for offline forms. */
@Singleton
class LookupRepositoryImpl @Inject constructor(
    private val authApi: AuthApi,
    private val orgApi: OrgApi,
    private val hierarchyApi: HierarchyApi,
    private val session: SessionManager,
    private val kv: LocalKv,
    @ApplicationScope scope: CoroutineScope,
) : LookupRepository {
    private val _categories = MutableStateFlow<List<Category>>(emptyList())
    private val _people = MutableStateFlow<List<DirectoryEntry>>(emptyList())
    private val _teams = MutableStateFlow<List<Team>>(emptyList())
    private val _designations = MutableStateFlow<List<Designation>>(emptyList())
    override val designations: StateFlow<List<Designation>> = _designations.asStateFlow()
    override val categories: StateFlow<List<Category>> = _categories.asStateFlow()
    override val people: StateFlow<List<DirectoryEntry>> = _people.asStateFlow()
    override val teams: StateFlow<List<Team>> = _teams.asStateFlow()
    @Volatile private var loaded = false

    init {
        scope.launch {
            session.state.collect { s ->
                when (s) {
                    is SessionState.Authenticated -> load()
                    is SessionState.Anonymous -> { loaded = false; _categories.value = emptyList(); _people.value = emptyList(); _teams.value = emptyList(); _designations.value = emptyList() }
                    SessionState.Booting -> Unit
                }
            }
        }
    }

    override suspend fun load(force: Boolean) {
        if (loaded && !force) return
        val user = session.currentUser ?: return
        val result = coroutineScope {
            val c = async { safeApiCall { orgApi.categories() } }
            val p = async { safeApiCall { authApi.directory() } }
            val t = async { if (user.orgId != null) safeApiCall { orgApi.teams() } else emptyList<Team>().asSuccess() }
            val d = async { if (user.orgId != null) safeApiCall { hierarchyApi.designations() } else emptyList<Designation>().asSuccess() }
            Quad(c.await(), p.await(), t.await(), d.await())
        }
        val (c, p, t, d) = result
        if (c is AppResult.Success && p is AppResult.Success) {
            _categories.value = c.value; _people.value = p.value; _teams.value = t.getOrNull().orEmpty(); _designations.value = d.getOrNull().orEmpty(); loaded = true
            kv.putJson("lookups", LookupCache(c.value, p.value, t.getOrNull().orEmpty(), d.getOrNull().orEmpty()))
        } else {
            kv.getJson<LookupCache>("lookups")?.let {
                _categories.value = it.categories; _people.value = it.people; _teams.value = it.teams; _designations.value = it.designations; loaded = true
            }
        }
    }

    override fun category(id: String?) = id?.let { i -> _categories.value.firstOrNull { it.id == i } }
    override fun person(id: String?) = id?.let { i -> _people.value.firstOrNull { it.id == i } }
}

