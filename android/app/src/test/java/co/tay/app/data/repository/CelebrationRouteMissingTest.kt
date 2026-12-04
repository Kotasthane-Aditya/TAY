package co.tay.app.data.repository

import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Birthdays screen must not show "No route GET /api/v1/me/celebrations" when the server is older than the app. */
class CelebrationRouteMissingTest {
    private fun fail(status: Int, message: String, kind: ErrorKind = ErrorKind.NotFound) = AppResult.Failure(ApiError(kind, message, status = status))

    @Test fun unknownRouteBecomesServerNotUpdatedMessage() {
        val r = fail(404, "No route GET /api/v1/me/celebrations").routeMissingFriendly() as AppResult.Failure
        assertEquals(serverNeedsUpdateMessage(), r.error.message)
        assertEquals(404, r.error.status)
    }

    @Test fun missingRecordKeepsItsOwnMessage() {
        val r = fail(404, "Celebration not found").routeMissingFriendly() as AppResult.Failure
        assertEquals("Celebration not found", r.error.message)
    }

    @Test fun otherFailuresAndSuccessPassThrough() {
        val v = fail(422, "Name is required", ErrorKind.Validation).routeMissingFriendly() as AppResult.Failure
        assertEquals("Name is required", v.error.message)
        assertTrue(AppResult.Success(5).routeMissingFriendly() is AppResult.Success)
    }
}
