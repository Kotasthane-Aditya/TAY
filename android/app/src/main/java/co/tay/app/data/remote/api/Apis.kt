package co.tay.app.data.remote.api

import co.tay.app.data.remote.dto.*
import co.tay.app.domain.model.*
import kotlinx.serialization.json.JsonObject
import okhttp3.MultipartBody
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Multipart
import retrofit2.http.PUT
import retrofit2.http.Part
import retrofit2.http.Path
import retrofit2.http.Query

// One Retrofit interface per backend module. Paths are relative to BuildConfig.API_BASE_URL (…/api/v1/) and match
// backend/src/routes/* exactly (77/77 verified by `npm run contract:check`). Do not add endpoints that the server lacks.

interface AuthApi {
    @POST("auth/login") suspend fun login(@Body body: LoginRequest): AuthSession
    @POST("auth/register") suspend fun register(@Body body: RegisterRequest): RegisterResponse
    @POST("auth/otp/verify") suspend fun verifyOtp(@Body body: VerifyOtpRequest): VerifyOtpResponse
    @POST("auth/otp/resend") suspend fun resendOtp(@Body body: ResendOtpRequest): OtpChallenge
    @POST("auth/password/forgot") suspend fun forgotPassword(@Body body: ForgotPasswordRequest): OtpChallenge
    @POST("auth/password/reset") suspend fun resetPassword(@Body body: ResetPasswordRequest): OkResponse
    @POST("auth/logout") suspend fun logout(@Body body: LogoutRequest): OkResponse

    @GET("me") suspend fun me(): MeResponse
    @PATCH("me") suspend fun updateProfile(@Body body: JsonObject): User
    @POST("me/onboarding") suspend fun onboard(@Body body: OnboardingRequest): OnboardingResponse
    @GET("directory") suspend fun directory(): List<DirectoryEntry>
    @POST("support/tickets") suspend fun createSupportTicket(@Body body: SupportTicketRequest): SupportTicketResponse
}

interface TaskApi {
    @GET("tasks")
    suspend fun list(
        @Query("q") q: String? = null,
        @Query("status") status: List<String>? = null,
        @Query("priority") priority: List<String>? = null,
        @Query("categoryId") categoryId: List<String>? = null,
        @Query("assigneeId") assigneeId: List<String>? = null,
        @Query("scope") scope: String? = null,
        @Query("kind") kind: String? = null,
        @Query("dueFrom") dueFrom: String? = null,
        @Query("dueTo") dueTo: String? = null,
        @Query("tag") tag: String? = null,
        @Query("sort") sort: String? = null,
        @Query("page") page: Int? = null,
        @Query("pageSize") pageSize: Int? = null,
    ): Page<Task>

    @GET("tasks/{id}") suspend fun get(@Path("id") id: String): TaskDetailResponse
    @POST("tasks") suspend fun create(@Body body: CreateTaskRequest): Task
    @PATCH("tasks/{id}") suspend fun update(@Path("id") id: String, @Body body: JsonObject): Task
    @DELETE("tasks/{id}") suspend fun remove(@Path("id") id: String): OkResponse
    @POST("tasks/{id}/snooze") suspend fun snooze(@Path("id") id: String, @Body body: SnoozeTaskRequest): Task
    @POST("tasks/{id}/complete") suspend fun complete(@Path("id") id: String, @Body body: CompleteTaskRequest): Task
    @POST("tasks/{id}/assign") suspend fun assign(@Path("id") id: String, @Body body: AssignTaskRequest): Task
    @POST("tasks/{id}/comments") suspend fun comment(@Path("id") id: String, @Body body: CommentRequest): OkResponse
    @POST("tasks/{id}/attachments") suspend fun attach(@Path("id") id: String, @Body body: AttachRequest): Task
    @PUT("tasks/{id}/follow-up") suspend fun setFollowUp(@Path("id") id: String, @Body body: FollowUpUpsert): Task
    @PATCH("tasks/{id}/follow-up") suspend fun updateFollowUp(@Path("id") id: String, @Body body: UpdateFollowUpRequest): Task
    @GET("follow-ups") suspend fun followUps(@Query("status") status: List<String>? = null, @Query("scope") scope: String? = null): List<FollowUpWithTask>
    @POST("tasks/bulk") suspend fun bulk(@Body body: BulkCreateRequest): BulkCreateResponse
}

interface UploadApi {
    /** Multipart field name is `file` (backend/src/routes/files.js). */
    @Multipart @POST("uploads") suspend fun upload(@Part file: MultipartBody.Part): UploadResponse
}

interface ExtensionApi {
    @GET("extensions") suspend fun list(@Query("status") status: List<String>? = null, @Query("mine") mine: Boolean? = null): List<ExtensionWithTask>
    @POST("extensions") suspend fun create(@Body body: CreateExtensionRequest): ExtensionRequest
    @POST("extensions/{id}/decision") suspend fun decide(@Path("id") id: String, @Body body: DecideExtensionRequest): ExtensionRequest
}

interface AiApi {
    @POST("ai/extract") suspend fun extract(@Body body: ExtractRequest): ExtractResponse
    @POST("ai/polish-task") suspend fun polishTask(@Body body: PolishTaskRequest): PolishTaskResponse
    @POST("ai/suggest-assignees") suspend fun suggestAssignees(@Body body: SuggestAssigneesRequest): SuggestAssigneesResponse
    @POST("ai/parse-expense") suspend fun parseExpense(@Body body: ParseExpenseRequest): ParseExpenseResponse
    @POST("ai/parse-celebration") suspend fun parseCelebration(@Body body: ParseCelebrationRequest): ParseCelebrationResponse
    @POST("ai/feedback") suspend fun feedback(@Body body: AiFeedbackRequest): OkResponse

    @GET("ai/speech/config") suspend fun speechConfig(): SpeechConfig
    @PUT("ai/speech/consent") suspend fun setSpeechConsent(@Body body: SpeechConsentRequest): SpeechConsent

    /** Server speech-to-text (multilingual voice contract §5). Parts: audio, language, client, durationMs; never transcriptHint. */
    @Multipart @POST("ai/transcribe")
    suspend fun transcribe(
        @Part audio: MultipartBody.Part,
        @Part language: MultipartBody.Part,
        @Part client: MultipartBody.Part,
        @Part durationMs: MultipartBody.Part,
    ): TranscribeResponse
}

interface ExpenseApi {
    @GET("expenses")
    suspend fun list(
        @Query("from") from: String? = null,
        @Query("to") to: String? = null,
        @Query("category") category: List<String>? = null,
        @Query("scope") scope: String? = null,
        @Query("userId") userId: List<String>? = null,
        @Query("q") q: String? = null,
        @Query("ownership") ownership: String? = null,
    ): List<Expense>

    @GET("expenses/summary")
    suspend fun summary(
        @Query("from") from: String? = null,
        @Query("to") to: String? = null,
        @Query("category") category: List<String>? = null,
        @Query("scope") scope: String? = null,
        @Query("userId") userId: List<String>? = null,
        @Query("q") q: String? = null,
        @Query("ownership") ownership: String? = null,
    ): ExpenseSummaryResponse

    @POST("expenses") suspend fun create(@Body body: CreateExpenseRequest): Expense
    @PATCH("expenses/{id}") suspend fun update(@Path("id") id: String, @Body body: JsonObject): Expense
    @DELETE("expenses/{id}") suspend fun remove(@Path("id") id: String): OkResponse

    // Income mirrors expenses on its own prefix (docs/04 section 10c). Never fall back to `/expenses` for income: an older
    // server answers 404 and a server without migration 007 answers 503 FEATURE_UNAVAILABLE; both mean "not available".
    @GET("income")
    suspend fun listIncome(
        @Query("from") from: String? = null,
        @Query("to") to: String? = null,
        @Query("category") category: List<String>? = null,
        @Query("scope") scope: String? = null,
        @Query("userId") userId: List<String>? = null,
        @Query("q") q: String? = null,
        @Query("ownership") ownership: String? = null,
    ): List<Expense>

    @GET("income/summary")
    suspend fun summaryIncome(
        @Query("from") from: String? = null,
        @Query("to") to: String? = null,
        @Query("category") category: List<String>? = null,
        @Query("scope") scope: String? = null,
        @Query("userId") userId: List<String>? = null,
        @Query("q") q: String? = null,
        @Query("ownership") ownership: String? = null,
    ): ExpenseSummaryResponse

    @POST("income") suspend fun createIncome(@Body body: CreateExpenseRequest): Expense
    @PATCH("income/{id}") suspend fun updateIncome(@Path("id") id: String, @Body body: JsonObject): Expense
    @DELETE("income/{id}") suspend fun removeIncome(@Path("id") id: String): OkResponse
}

interface DashboardApi {
    @GET("dashboard/personal") suspend fun personal(): PersonalDashboardResponse
    @GET("dashboard/admin") suspend fun admin(): AdminDashboardResponse
    @GET("reports")
    suspend fun report(
        @Query("from") from: String,
        @Query("to") to: String,
        @Query("categoryId") categoryId: List<String>? = null,
        @Query("assigneeId") assigneeId: List<String>? = null,
        @Query("priority") priority: List<String>? = null,
        @Query("status") status: List<String>? = null,
        @Query("groupBy") groupBy: String? = null,
    ): ReportResponse
}

interface OrgApi {
    @GET("org") suspend fun org(): Organization
    @PATCH("org") suspend fun updateOrg(@Body body: JsonObject): Organization

    @GET("categories") suspend fun categories(): List<Category>
    @POST("categories") suspend fun createCategory(@Body body: UpsertCategoryRequest): Category
    @PATCH("categories/{id}") suspend fun updateCategory(@Path("id") id: String, @Body body: JsonObject): Category
    @DELETE("categories/{id}") suspend fun deleteCategory(@Path("id") id: String): OkResponse

    @GET("employees") suspend fun employees(): List<User>
    @POST("employees") suspend fun inviteEmployee(@Body body: InviteEmployeeRequest): User
    @PATCH("employees/{id}") suspend fun updateEmployee(@Path("id") id: String, @Body body: JsonObject): User

    @GET("roles") suspend fun roles(): List<RoleDef>
    @POST("roles") suspend fun createRole(@Body body: UpsertRoleRequest): RoleDef
    @PATCH("roles/{id}") suspend fun updateRole(@Path("id") id: String, @Body body: JsonObject): RoleDef
    @DELETE("roles/{id}") suspend fun deleteRole(@Path("id") id: String): OkResponse

    @GET("teams") suspend fun teams(): List<Team>
    @POST("teams") suspend fun createTeam(@Body body: UpsertTeamRequest): Team
    @PATCH("teams/{id}") suspend fun updateTeam(@Path("id") id: String, @Body body: JsonObject): Team
    @DELETE("teams/{id}") suspend fun deleteTeam(@Path("id") id: String): OkResponse

    @GET("notification-rules") suspend fun rules(): List<NotificationRule>
    @PUT("notification-rules/{id}") suspend fun updateRule(@Path("id") id: String, @Body body: UpsertNotificationRuleRequest): NotificationRule

    @GET("people/celebrations") suspend fun celebrations(@Query("days") days: Int = 30): CelebrationsResponse
}

/** "My birthdays & anniversaries": the user's own dates (not the team list under [OrgApi.celebrations]). */
interface CelebrationApi {
    @GET("me/celebrations") suspend fun list(): MyCelebrationsResponse
    @POST("me/celebrations") suspend fun create(@Body body: SaveCelebrationRequest): MyCelebration
    @PATCH("me/celebrations/{id}") suspend fun update(@Path("id") id: String, @Body body: JsonObject): MyCelebration
    @DELETE("me/celebrations/{id}") suspend fun remove(@Path("id") id: String): OkResponse
}

interface HierarchyApi {
    @GET("join/{token}") suspend fun joinInfo(@Path("token") token: String): JoinInfoResponse
    @POST("join/{token}") suspend fun join(@Path("token") token: String, @Body body: JoinRequest): JoinResponse

    @GET("designations") suspend fun designations(): List<Designation>
    @POST("designations") suspend fun createDesignation(@Body body: UpsertDesignationRequest): Designation
    @PATCH("designations/{id}") suspend fun updateDesignation(@Path("id") id: String, @Body body: JsonObject): Designation
    @DELETE("designations/{id}") suspend fun deleteDesignation(@Path("id") id: String): OkResponse
    @POST("designations/{id}/merge") suspend fun mergeDesignation(@Path("id") id: String, @Body body: MergeDesignationRequest): OkResponse

    @GET("org/invite") suspend fun invite(): OrgInvite
    @PATCH("org/invite") suspend fun updateInvite(@Body body: UpdateInviteRequest): OrgInvite
    @POST("org/invite/regenerate") suspend fun regenerateInvite(): OrgInvite

    @GET("join-requests") suspend fun joinRequests(): List<JoinRequestItem>
    @POST("join-requests/{userId}/decision") suspend fun decideJoinRequest(@Path("userId") userId: String, @Body body: DecideJoinRequest): OkResponse
}

interface PreferencesApi {
    @GET("user/preferences") suspend fun get(): UserPreferencesResponse
    @PUT("user/preferences") suspend fun put(@Body body: UpdateUserPreferencesRequest): UserPreferencesResponse
}

interface NotificationApi {
    @GET("notifications") suspend fun list(): List<AppNotification>
    @POST("notifications/{id}/read") suspend fun read(@Path("id") id: String): OkResponse
    @POST("notifications/read-all") suspend fun readAll(): OkResponse
}

interface MeetingsApi {
    @GET("meetings") suspend fun list(): MeetingsResponse
    @POST("meetings") suspend fun create(@Body body: UpsertMeetingRequest): MeetingDto
    @PATCH("meetings/{id}") suspend fun update(@Path("id") id: String, @Body body: JsonObject): MeetingDto
    @DELETE("meetings/{id}") suspend fun remove(@Path("id") id: String): OkResponse
    @POST("ai/parse-meeting") suspend fun parse(@Body body: ParseAppointmentRequest): ParseMeetingResponse
}

interface AppointmentsApi {
    @GET("appointments") suspend fun list(): AppointmentsResponse
    @POST("appointments") suspend fun create(@Body body: UpsertAppointmentRequest): AppointmentDto
    @PATCH("appointments/{id}") suspend fun update(@Path("id") id: String, @Body body: JsonObject): AppointmentDto
    @DELETE("appointments/{id}") suspend fun remove(@Path("id") id: String): OkResponse
    @POST("ai/parse-appointment") suspend fun parse(@Body body: ParseAppointmentRequest): ParseAppointmentResponse
}
