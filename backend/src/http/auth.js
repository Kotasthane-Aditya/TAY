// Request authentication & authorisation.
// `app.authenticate` verifies the JWT and attaches `request.auth`:
//   { userId, orgId, accountType, user, organization, permissions:Set, can(p), requireOrg() }
import { loadContext } from '../domain/users.js';
import { fail, forbidden } from './errors.js';

export function registerAuth(app, { db }) {
  app.decorateRequest('auth', null);
  app.decorate('authenticate', async (request) => {
    let claims;
    try {
      claims = await request.jwtVerify();
    } catch {
      fail(401, 'UNAUTHENTICATED', 'Your session has expired. Please sign in again.');
    }
    const ctx = await loadContext(db, claims.sub, claims.orgId ?? null);
    if (!ctx || !ctx.userActive || !ctx.memberActive) fail(401, 'UNAUTHENTICATED', 'Your account is not active. Contact your administrator.');
    request.auth = {
      ...ctx,
      can: (p) => ctx.permissions.has(p),
      /** Every tenant-scoped route needs a workspace; users mid-onboarding have none yet. */
      requireOrg() {
        if (!ctx.orgId) fail(403, 'FORBIDDEN', 'Finish onboarding to use this feature');
        return ctx.orgId;
      },
      requireBusiness() {
        if (ctx.accountType !== 'business') forbidden('Business account required');
        return ctx.orgId;
      },
    };
  });
}

/** preHandler factory: any-of permission check (matches the client's route gates). */
export function requirePermission(...perms) {
  return async (request) => {
    if (!perms.some((p) => request.auth?.permissions.has(p))) forbidden(`Missing permission: ${perms.join(' or ')}`);
  };
}
