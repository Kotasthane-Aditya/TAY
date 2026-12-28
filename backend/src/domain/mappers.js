// Row <-> contract mapping. The database keeps its upper-case enums; the API speaks the
// client contract (lower-case, camelCase, ISO dates).
import { iso, json } from '../lib/ids.js';

export const PRIORITY_IN = { high: 'HIGH', medium: 'MEDIUM', low: 'LOW' };
export const PRIORITY_OUT = { URGENT: 'high', HIGH: 'high', MEDIUM: 'medium', LOW: 'low' };
export const STATUS_IN = { pending: 'PENDING', in_progress: 'IN_PROGRESS', completed: 'COMPLETED', overdue: 'OVERDUE' };
export const STATUS_OUT = { PENDING: 'pending', IN_PROGRESS: 'in_progress', COMPLETED: 'completed', OVERDUE: 'overdue', CANCELLED: 'completed' };
export const FU_STATUS_OUT = { PENDING: 'pending', DONE: 'done', RESCHEDULED: 'rescheduled', CANCELLED: 'done' };
export const FU_STATUS_IN = { pending: 'PENDING', done: 'DONE', rescheduled: 'RESCHEDULED' };

/** Status the client should see: open tasks past their deadline are overdue even before the worker runs. */
export function effectiveStatus(status, dueAt, now = new Date()) {
  if ((status === 'PENDING' || status === 'IN_PROGRESS') && dueAt && new Date(dueAt) < now) return 'OVERDUE';
  return status;
}

export const TASK_COLUMNS = `BIN_TO_UUID(t.id) id, t.task_number, t.title, t.description_encrypted, BIN_TO_UUID(t.category_id) category_id,
  t.tags, t.priority, t.status, t.due_at, t.reminder_at, t.snoozed_until, t.source, t.created_at, t.updated_at,
  BIN_TO_UUID(t.owner_user_id) owner_user_id, BIN_TO_UUID(t.team_id) team_id, BIN_TO_UUID(t.organization_id) organization_id,
  t.carry_forward_count, t.kind, t.escalated, t.completed_at, t.completion_note_encrypted, t.version, o.account_type org_account_type,
  (SELECT GROUP_CONCAT(BIN_TO_UUID(ta.user_id) ORDER BY ta.assigned_at) FROM task_assignees ta WHERE ta.task_id = t.id) assignee_ids`;

export const TASK_FROM = 'tasks t JOIN organizations o ON o.id = t.organization_id';

export function mapTask(row, { cipher, followUp, attachments = [] } = {}) {
  const status = effectiveStatus(row.status, row.due_at);
  const assigneeIds = row.assignee_ids ? row.assignee_ids.split(',') : [row.owner_user_id];
  return {
    id: row.id,
    number: row.task_number ?? undefined,
    title: row.title,
    description: cipher?.decrypt(row.description_encrypted) ?? undefined,
    categoryId: row.category_id ?? undefined,
    tags: json(row.tags, []),
    priority: PRIORITY_OUT[row.priority] ?? 'medium',
    status: STATUS_OUT[status],
    dueAt: iso(row.due_at),
    reminderAt: iso(row.reminder_at),
    snoozedUntil: iso(row.snoozed_until),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    createdBy: row.owner_user_id,
    assigneeIds,
    teamId: row.team_id ?? undefined,
    // Personal-workspace tasks have no orgId in the contract.
    orgId: row.org_account_type === 'BUSINESS' ? row.organization_id : undefined,
    source: row.source,
    // Individual accounts store the choice; business accounts derive it client-side (created by me and assigned to nobody else).
    kind: row.kind === 'ORGANIZATIONAL' ? 'organizational' : row.kind === 'INDIVIDUAL' ? 'individual' : row.org_account_type === 'BUSINESS' ? undefined : 'individual',
    followUp: followUp ?? undefined,
    carryForwardCount: Number(row.carry_forward_count ?? 0),
    attachments,
    completedAt: iso(row.completed_at),
    completionNote: cipher?.decrypt(row.completion_note_encrypted) ?? undefined,
    escalated: !!row.escalated,
    version: Number(row.version),
  };
}

export function mapFollowUp(row) {
  if (!row) return undefined;
  return {
    id: row.id,
    taskId: row.task_id,
    note: row.note,
    dueAt: iso(row.due_at),
    urgency: PRIORITY_OUT[row.urgency] ?? 'medium',
    status: FU_STATUS_OUT[row.status] ?? 'pending',
    aiGenerated: row.source === 'AI',
    history: json(row.history, []),
  };
}

export function mapAttachment(row, signUrl) {
  return { id: row.id, name: row.original_name, size: Number(row.byte_size), mimeType: row.content_type, url: signUrl(row.id), uploadedAt: iso(row.created_at), kind: row.kind };
}

export function mapCategory(row) {
  return {
    id: row.id,
    orgId: row.account_type === 'BUSINESS' ? row.organization_id : undefined,
    ownerId: row.account_type === 'INDIVIDUAL' ? row.owner_id ?? undefined : undefined,
    name: row.name,
    type: row.category_type,
    prefix: row.code,
    nextSequence: Number(row.next_sequence),
    color: row.color,
    active: !!row.is_active,
  };
}

export const CATEGORY_COLUMNS = `BIN_TO_UUID(c.id) id, BIN_TO_UUID(c.organization_id) organization_id, c.name, c.category_type, c.code,
  c.color, c.next_sequence, c.is_active, o.account_type,
  (SELECT BIN_TO_UUID(m.user_id) FROM organization_memberships m WHERE m.organization_id = c.organization_id LIMIT 1) owner_id`;

export function mapOrganization(row) {
  if (!row || row.account_type !== 'BUSINESS') return undefined;
  const branding = json(row.branding, {});
  return {
    id: row.id,
    name: row.name,
    currency: row.currency ?? 'INR',
    industry: row.industry ?? undefined,
    size: row.size_band ?? undefined,
    branding: { appName: branding.appName ?? `${row.name} Tasks`, primaryColor: branding.primaryColor ?? '#4f46e5', logoDataUrl: branding.logoDataUrl || undefined },
    whitelist: json(row.whitelist, []),
    timezone: row.timezone,
    carryForward: json(row.carry_forward, { enabled: true, period: 'daily', agingThreshold: 3 }),
    createdAt: iso(row.created_at),
  };
}

export const ORG_COLUMNS = `BIN_TO_UUID(id) id, name, account_type, industry, size_band, timezone, currency, branding, whitelist, carry_forward, created_at`;
