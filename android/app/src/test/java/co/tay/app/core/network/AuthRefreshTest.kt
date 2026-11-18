package co.tay.app.core.network

import co.tay.app.core.security.Tokens
import co.tay.app.testutil.FakeClock
import co.tay.app.testutil.FakeTokenStore
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * The server rotates refresh tokens (each is single-use), so a second concurrent refresh would present a revoked token
 * and sign the user out. These tests pin the behaviour that prevents that.
 */
class AuthRefreshTest {
    private lateinit var server: MockWebServer
    private lateinit var store: FakeTokenStore
    private lateinit var refresher: SessionRefresher
    private lateinit var client: OkHttpClient
    private val clock = FakeClock()
    private val refreshCalls = AtomicInteger()
    private val seenRefreshTokens = java.util.Collections.synchronizedList(mutableListOf<String>())

    private fun baseUrl() = server.url("/api/v1/").toString()

    @Before fun setUp() {
        server = MockWebServer()
        store = FakeTokenStore(Tokens("old-access", "refresh-1", clock.millis + 900_000))
        refresher = SessionRefresher(store, clock, TayJson, OkHttpClient(), baseUrl())
        client = OkHttpClient.Builder()
            .addInterceptor(AuthInterceptor(store, refresher, clock))
            .authenticator(TokenAuthenticator(refresher))
            .build()
    }

    @After fun tearDown() = server.shutdown()

    private fun sessionJson(access: String, refresh: String) =
        """{"accessToken":"$access","refreshToken":"$refresh","expiresAt":"2030-01-01T00:00:00Z","user":{"id":"u1","name":"A","email":"a@b.c"}}"""

    /** API answers 401 for any bearer other than "new-access"; /auth/refresh accepts only the *current* refresh token once. */
    private fun startServer(rejectRefresh: Boolean = false) {
        var validRefresh = "refresh-1"
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                if (request.path!!.endsWith("/auth/refresh")) {
                    refreshCalls.incrementAndGet()
                    val body = request.body.readUtf8()
                    seenRefreshTokens += body
                    Thread.sleep(150) // widen the race window
                    synchronized(this) {
                        return if (!rejectRefresh && body.contains("\"$validRefresh\"")) {
                            validRefresh = "refresh-2"
                            MockResponse().setBody(sessionJson("new-access", "refresh-2"))
                        } else MockResponse().setResponseCode(401).setBody("""{"error":{"code":"UNAUTHENTICATED","message":"expired"}}""")
                    }
                }
                return if (request.getHeader("Authorization") == "Bearer new-access") MockResponse().setBody("""{"ok":true}""")
                else MockResponse().setResponseCode(401).setBody("""{"error":{"code":"UNAUTHENTICATED","message":"expired"}}""")
            }
        }
    }

    @Test fun `401 triggers one refresh and the request is retried with the new token`() {
        startServer()
        val response = client.newCall(Request.Builder().url(baseUrl() + "tasks").build()).execute()
        assertEquals(200, response.code)
        assertEquals(1, refreshCalls.get())
        assertEquals("new-access", store.current()!!.access)
        assertEquals("refresh-2", store.current()!!.refresh) // rotated token persisted
    }

    @Test fun `many simultaneous 401s cause exactly one refresh`() {
        startServer()
        val n = 12
        val pool = Executors.newFixedThreadPool(n)
        val start = CountDownLatch(1)
        val codes = java.util.Collections.synchronizedList(mutableListOf<Int>())
        repeat(n) {
            pool.execute {
                start.await()
                codes += client.newCall(Request.Builder().url(baseUrl() + "tasks").build()).execute().use { it.code }
            }
        }
        start.countDown()
        pool.shutdown()
        assertTrue(pool.awaitTermination(30, TimeUnit.SECONDS))
        assertEquals(List(n) { 200 }, codes)
        assertEquals("a second refresh would present the revoked refresh-1 token", 1, refreshCalls.get())
        assertEquals(1, seenRefreshTokens.count { it.contains("refresh-1") })
    }

    @Test fun `a rejected refresh clears the session and emits Expired`() = runBlocking {
        startServer(rejectRefresh = true)
        val event = async(start = kotlinx.coroutines.CoroutineStart.UNDISPATCHED) { withTimeout(5_000) { refresher.events.first() } }
        val response = client.newCall(Request.Builder().url(baseUrl() + "tasks").build()).execute()
        assertEquals(401, response.code)
        assertNull(store.current())
        assertEquals(SessionEvent.Expired, event.await())
    }

    @Test fun `a network failure during refresh keeps the session`() {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest) =
                if (request.path!!.endsWith("/auth/refresh")) MockResponse().setResponseCode(502) else MockResponse().setResponseCode(401)
        }
        val failure = runCatching { client.newCall(Request.Builder().url(baseUrl() + "tasks").build()).execute() }
        assertTrue("expected an IOException, got $failure", failure.exceptionOrNull() is java.io.IOException)
        assertEquals("refresh-1", store.current()!!.refresh) // still signed in
    }

    @Test fun `a nearly expired access token is refreshed before the request is sent`() {
        store.saveBlocking(Tokens("old-access", "refresh-1", clock.millis + 10_000)) // < 60 s left
        startServer()
        val response = client.newCall(Request.Builder().url(baseUrl() + "tasks").build()).execute()
        assertEquals(200, response.code)
        assertEquals(1, refreshCalls.get())
        // the very first API request already carried the new token (no 401 round-trip)
        val api = generateSequence { server.takeRequest(100, TimeUnit.MILLISECONDS) }.toList().filter { !it.path!!.endsWith("/auth/refresh") }
        assertEquals(listOf("Bearer new-access"), api.map { it.getHeader("Authorization") })
    }

    @Test fun `auth endpoints never carry a bearer token`() {
        server.enqueue(MockResponse().setBody("{}"))
        client.newCall(Request.Builder().url(baseUrl() + "auth/login").post(okhttp3.RequestBody.create(null, "{}")).build()).execute().close()
        assertNull(server.takeRequest().getHeader("Authorization"))
    }
}
