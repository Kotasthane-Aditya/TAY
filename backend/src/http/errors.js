// Error envelope shared with the client contract:
//   { error: { code, message, fields?, current?, requestId } }
import { ZodError } from 'zod';

export class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.statusCode = status;
    this.code = code;
    this.fields = extra.fields;
    this.current = extra.current;
  }
}

export const fail = (status, code, message, extra) => {
  throw new ApiError(status, code, message, extra);
};
export const notFound = (what = 'Resource') => fail(404, 'NOT_FOUND', `${what} not found`);
export const forbidden = (message = 'You do not have permission to do this') => fail(403, 'FORBIDDEN', message);

/** Throws 422 VALIDATION_FAILED when any entry is a non-empty string. */
export function validate(fields) {
  const errs = Object.fromEntries(Object.entries(fields).filter(([, v]) => typeof v === 'string' && v));
  if (Object.keys(errs).length) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: errs });
}

/** Parses with zod and converts issues into the field-error envelope. */
export function parse(schema, value) {
  const r = schema.safeParse(value ?? {});
  if (r.success) return r.data;
  const fields = {};
  for (const issue of r.error.issues) fields[issue.path.join('.') || '_'] ??= issue.message;
  fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields });
}

const LEGACY = { INVALID_CREDENTIALS: [401, 'UNAUTHENTICATED'], INVALID_TASK_TRANSITION: [409, 'VERSION_CONFLICT'], CATEGORY_NOT_FOUND: [422, 'VALIDATION_FAILED'] };

export function errorHandler(error, request, reply) {
  let status = 500;
  let body = { code: 'INTERNAL', message: 'Unexpected server error' };
  if (error instanceof ApiError) {
    status = error.status;
    body = { code: error.code, message: error.message, fields: error.fields, current: error.current };
  } else if (error instanceof ZodError) {
    status = 422;
    body = { code: 'VALIDATION_FAILED', message: 'Invalid request' };
  } else if (error.code && LEGACY[error.code]) {
    [status, body.code] = LEGACY[error.code];
    body.message = error.message;
  } else if (error.code === 'ER_WRONG_VALUE_FOR_TYPE' || error.errno === 1411) {
    // MySQL 8's native UUID_TO_BIN rejects malformed ids (5.5's compat function silently matched nothing),
    // so an id that is not a UUID behaves as an unknown id instead of a 500.
    status = 404;
    body = { code: 'NOT_FOUND', message: 'Resource not found' };
  } else if (error.code === 'ER_DUP_ENTRY') {
    status = 409;
    body = { code: 'DUPLICATE', message: 'A record with these details already exists' };
  } else if (error.statusCode && error.statusCode < 500) {
    // Fastify's own errors (bad JSON, payload too large, ...)
    status = error.statusCode;
    body = { code: status === 413 ? 'VALIDATION_FAILED' : 'VALIDATION_FAILED', message: error.message };
  }
  // Deliberate 5xx answers (e.g. 503 SERVICE_UNAVAILABLE) are expected conditions, not crashes.
  if (status >= 500 && error instanceof ApiError) request.log.warn({ code: error.code, status }, error.message);
  else if (status >= 500) request.log.error(error);
  reply.code(status).send({ error: { ...body, requestId: request.id } });
}
