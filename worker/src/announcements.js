// Owner announcements + app-update prompt control.
//
// Administrative only: announcements are notices the owner publishes to
// the app; the app-update config tells the app the latest version, the
// update message, urgency and store link. This is NOT premium/upgrade
// marketing and touches no tailor workflow or customer data.
//
// Public (app-facing, auth optional):
//   GET  /v1/announcements   active, in-window, targeted announcements
//   GET  /v1/app-update      app-update config (+ updateNudge if signed in)
//   POST /v1/app-update/ack  signed-in tailor acknowledges the nudge
// Admin CRUD lives in console.js under /admin/api/console/*.

import {
  CloudError, cloudDb, ensureCloudSchema, isFlagEnabled, optionalAccountId,
  readCloudJson, requireDb, requireUser,
} from './cloud.js';

export const ANNOUNCEMENT_TARGETS = new Set(['all', 'free', 'inactive']);
export const UPDATE_URGENCIES = new Set(['optional', 'recommended', 'required']);
export const INACTIVE_AFTER_DAYS = 14;

function validationError(message) {
  return new CloudError(400, 'validation', message);
}

export function publicAnnouncement(row) {
  return {
    id: row.id,
    title: row.title,
    message: row.message,
    target: row.target,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    frequencyCap: row.frequencyCap,
    active: Boolean(row.active),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function optionalIso(value, label) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    throw validationError(`${label} must be an ISO-8601 timestamp or null.`);
  }
  return new Date(value).toISOString();
}

/** Validate announcement input; partial=true for PATCH (only given fields). */
export function validateAnnouncementInput(body, { partial = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw validationError('Request body must be a JSON object.');
  }
  const out = {};
  const has = (k) => body[k] !== undefined;
  if (!partial || has('title')) {
    if (typeof body.title !== 'string' || !body.title.trim()
        || body.title.trim().length > 120) {
      throw validationError('title is required (at most 120 characters).');
    }
    out.title = body.title.trim();
  }
  if (!partial || has('message')) {
    if (typeof body.message !== 'string' || !body.message.trim()
        || body.message.trim().length > 1000) {
      throw validationError('message is required (at most 1000 characters).');
    }
    out.message = body.message.trim();
  }
  if (has('target')) {
    if (!ANNOUNCEMENT_TARGETS.has(body.target)) {
      throw validationError('target must be "all", "free" or "inactive".');
    }
    out.target = body.target;
  } else if (!partial) out.target = 'all';
  if (has('startsAt')) out.startsAt = optionalIso(body.startsAt, 'startsAt');
  else if (!partial) out.startsAt = null;
  if (has('endsAt')) out.endsAt = optionalIso(body.endsAt, 'endsAt');
  else if (!partial) out.endsAt = null;
  if (out.startsAt && out.endsAt && out.endsAt <= out.startsAt) {
    throw validationError('endsAt must be after startsAt.');
  }
  if (has('frequencyCap')) {
    if (!Number.isInteger(body.frequencyCap)
        || body.frequencyCap < 1 || body.frequencyCap > 100) {
      throw validationError('frequencyCap must be an integer between 1 and 100.');
    }
    out.frequencyCap = body.frequencyCap;
  } else if (!partial) out.frequencyCap = 1;
  if (has('active')) {
    if (typeof body.active !== 'boolean') {
      throw validationError('active must be true or false.');
    }
    out.active = body.active ? 1 : 0;
  } else if (!partial) out.active = 1;
  return out;
}

export function validateAppUpdateInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw validationError('Request body must be a JSON object.');
  }
  const version = (value, label) => {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || !/^\d+\.\d+\.\d+$/.test(value.trim())) {
      throw validationError(`${label} must look like 1.0.6 (major.minor.patch).`);
    }
    return value.trim();
  };
  const urgency = body.urgency === undefined ? 'optional' : body.urgency;
  if (!UPDATE_URGENCIES.has(urgency)) {
    throw validationError(
      'urgency must be "optional", "recommended" or "required".',
    );
  }
  let storeUrl = null;
  if (body.storeUrl) {
    if (typeof body.storeUrl !== 'string' || body.storeUrl.length > 500
        || !/^https:\/\//.test(body.storeUrl.trim())) {
      throw validationError('storeUrl must be an https link (the Play Store listing).');
    }
    storeUrl = body.storeUrl.trim();
  }
  let message = null;
  if (body.message) {
    if (typeof body.message !== 'string' || body.message.trim().length > 500) {
      throw validationError('message must be at most 500 characters.');
    }
    message = body.message.trim();
  }
  return {
    latestVersion: version(body.latestVersion, 'latestVersion'),
    minSupportedVersion: version(body.minSupportedVersion, 'minSupportedVersion'),
    message,
    urgency,
    storeUrl,
  };
}

export function publicAppUpdate(row) {
  return {
    latestVersion: row?.latestVersion || null,
    minSupportedVersion: row?.minSupportedVersion || null,
    message: row?.message || null,
    urgency: row?.urgency || 'optional',
    storeUrl: row?.storeUrl || null,
    updatedAt: row?.updatedAt || null,
  };
}

// --- App-facing handlers ------------------------------------------------------

/**
 * GET /v1/announcements — auth optional. Anonymous callers see 'all'
 * only; signed-in tailors also match 'free' (free plan) and 'inactive'
 * (no sign-in for 14+ days before now). Only active, in-window rows.
 * frequencyCap is for the app to cap how often it shows each notice.
 */
export async function handleAnnouncements(request, env, now = new Date()) {
  const db = cloudDb(env);
  if (!db) return { status: 200, payload: { announcements: [] } };
  await ensureCloudSchema(env);
  if (!(await isFlagEnabled(env, 'announcements', true))) {
    return { status: 200, payload: { announcements: [] } };
  }
  const nowIso = now.toISOString();
  const rows = await db.prepare(
    `SELECT * FROM announcements WHERE active = 1
     AND (startsAt IS NULL OR startsAt <= ?)
     AND (endsAt IS NULL OR endsAt >= ?)
     ORDER BY createdAt DESC LIMIT 20`,
  ).bind(nowIso, nowIso).all();

  let user = null;
  const accountId = await optionalAccountId(request, env, now);
  if (accountId) {
    user = await db.prepare('SELECT * FROM users WHERE id = ?')
      .bind(accountId).first().catch(() => null);
    if (user?.deletedAt) user = null;
  }
  const inactiveCutoff = new Date(
    now.getTime() - INACTIVE_AFTER_DAYS * 86400e3,
  ).toISOString();
  const matches = (row) => {
    if (row.target === 'all') return true;
    if (!user) return false;
    if (row.target === 'free') return (user.plan || 'free') === 'free';
    if (row.target === 'inactive') {
      return !user.lastActiveAt || user.lastActiveAt < inactiveCutoff;
    }
    return false;
  };
  return {
    status: 200,
    payload: {
      announcements: (rows.results || []).filter(matches)
        .map(publicAnnouncement),
    },
  };
}

/**
 * GET /v1/app-update — the app-update prompt config. Auth optional; a
 * signed-in tailor the owner nudged gets updateNudge: true until the
 * app acknowledges via POST /v1/app-update/ack.
 */
export async function handleAppUpdate(request, env, now = new Date()) {
  const db = cloudDb(env);
  if (!db) return { status: 200, payload: { appUpdate: publicAppUpdate(null) } };
  await ensureCloudSchema(env);
  if (!(await isFlagEnabled(env, 'app_update_prompt', true))) {
    return { status: 200, payload: { appUpdate: publicAppUpdate(null) } };
  }
  const row = await db.prepare('SELECT * FROM app_update_config WHERE id = 1')
    .first().catch(() => null);
  const payload = { appUpdate: publicAppUpdate(row) };
  const accountId = await optionalAccountId(request, env, now);
  if (accountId) {
    const user = await db.prepare(
      'SELECT updateNudgeAt FROM users WHERE id = ? AND deletedAt IS NULL',
    ).bind(accountId).first().catch(() => null);
    payload.updateNudge = Boolean(user?.updateNudgeAt);
  }
  return { status: 200, payload };
}

export async function handleAppUpdateAck(request, env, now = new Date()) {
  const user = await requireUser(request, env, now);
  const db = requireDb(env);
  await db.prepare('UPDATE users SET updateNudgeAt = NULL WHERE id = ?')
    .bind(user.id).run();
  return { status: 200, payload: { ok: true, updateNudge: false } };
}

const ANNOUNCEMENT_PATHS = new Set([
  '/v1/announcements', '/v1/app-update', '/v1/app-update/ack',
]);

export function isAnnouncementPath(pathname) {
  return ANNOUNCEMENT_PATHS.has(pathname);
}

export async function handleAnnouncementRoutes(request, env, now = new Date()) {
  const { pathname } = new URL(request.url);
  if (!ANNOUNCEMENT_PATHS.has(pathname)) return null;
  if (pathname === '/v1/announcements' && request.method === 'GET') {
    return handleAnnouncements(request, env, now);
  }
  if (pathname === '/v1/app-update' && request.method === 'GET') {
    return handleAppUpdate(request, env, now);
  }
  if (pathname === '/v1/app-update/ack' && request.method === 'POST') {
    return handleAppUpdateAck(request, env, now);
  }
  throw new CloudError(
    405, 'method_not_allowed', `Method not allowed for ${pathname}.`,
  );
}

// Re-exported so console.js can read JSON bodies the same way.
export { readCloudJson };
