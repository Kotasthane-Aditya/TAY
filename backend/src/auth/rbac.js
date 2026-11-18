export async function permissionsFor(db, organizationId, userId) {
  const [rows] = await db.query(`SELECT DISTINCT p.code FROM permissions p JOIN role_permissions rp ON rp.permission_id=p.id JOIN membership_roles mr ON mr.role_id=rp.role_id WHERE mr.organization_id=UUID_TO_BIN(?) AND mr.user_id=UUID_TO_BIN(?)`, [organizationId, userId]);
  return new Set(rows.map((r) => r.code));
}
export function requirePermission(permission) { return async (request, reply) => { if (!request.permissions?.has(permission)) return reply.code(403).send({ error: { code: 'FORBIDDEN', message: `Missing permission: ${permission}`, requestId: request.id } }); }; }
