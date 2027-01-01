// Owner admin console (CMS) API — unified with the gallery admin.
//
// Auth: the same ADMIN_TOKEN secret as the reference-gallery admin
// (requireAdmin is injected from index.js so there is exactly one
// implementation). The console page remembers the token on the owner's
// device only, same localStorage key as the gallery page.
//
// PRIVACY BOUNDARY: this API returns account METADATA only — email, plan,
// status, counts, timestamps. It never returns a tailor's synced record
// payloads (their customers, jobs, measurements...). There is deliberately
// no endpoint here that can read the records table's payloadJson; record
// counts per table are the most it exposes. Support access to a tailor's
// actual records would need a separate, explicit, audited feature.
//
// Every number is real: D1 counts from users/sessions/devices/records/
// designs, KV usage + metrics counters written by the Studio routes.
// When the cloud DB is not bound/configured yet, responses say so
// (cloudConfigured: false) with honest empty states instead of fake data.

import {
  cloudDb, ensureCloudSchema, listFlags, logAudit, readCounter,
} from './cloud.js';
import { ensureSchema as ensureGallerySchema } from './gallery.js';
import {
  publicAnnouncement, publicAppUpdate, readCloudJson,
  validateAnnouncementInput, validateAppUpdateInput,
} from './announcements.js';

export class ConsoleError extends Error {
  constructor(status, error, message, extra = {}) {
    super(message);
    this.status = status;
    this.error = error;
    this.extra = extra;
  }
}

function dayKey(now) {
  return now.toISOString().slice(0, 10); // YYYY-MM-DD UTC, matches usage keys
}

function daysAgoKey(now, days) {
  return new Date(now.getTime() - days * 86400e3).toISOString().slice(0, 10);
}

async function kvCount(env, key) {
  const kv = env?.STUDIO_KV;
  if (!kv || typeof kv.get !== 'function') return null;
  try {
    const n = Number.parseInt(await kv.get(key), 10);
    return Number.isInteger(n) && n > 0 ? n : 0;
  } catch {
    return null;
  }
}

function caps(env) {
  const parse = (v, fallback) => {
    const n = Number.parseInt(v, 10);
    return Number.isInteger(n) && n > 0 ? n : fallback;
  };
  return {
    globalCap: parse(env?.GLOBAL_DAILY_CAP, 80),
    perTailorCap: parse(env?.PER_TAILOR_DAILY_CAP, 24),
  };
}

async function cloudReady(env) {
  const db = cloudDb(env);
  if (!db) return null;
  try {
    await ensureCloudSchema(env);
    return db;
  } catch {
    return null;
  }
}

async function galleryCounts(env) {
  const db = env?.DB || env?.CLOUD_DB;
  if (!db || typeof db.prepare !== 'function') return null;
  try {
    await ensureGallerySchema(env?.DB ? env : { DB: db });
    const rows = await db.prepare(
      'SELECT status, COUNT(*) AS n FROM designs GROUP BY status',
    ).all();
    const counts = { total: 0, approved: 0, draft: 0, retired: 0 };
    for (const row of rows.results || []) {
      counts.total += row.n;
      if (row.status in counts) counts[row.status] = row.n;
    }
    return counts;
  } catch {
    return null;
  }
}

async function counterForDay(env, day, kind, kvKey) {
  const exact = await readCounter(env, {
    subjectType: 'global', subjectId: 'global', kind, day,
  });
  if (exact !== null && exact > 0) return exact;
  const kv = await kvCount(env, kvKey);
  // D1 is the counter of record once it has data; KV covers pre-D1 days.
  return exact !== null && kv === null ? exact : kv;
}

async function metricsForDay(env, day) {
  const [samples, generations, refinements, cacheHits, fallbacks] =
    await Promise.all([
      counterForDay(env, day, 'samples', `usage:${day}:global`),
      counterForDay(env, day, 'generations', `metrics:${day}:generations`),
      counterForDay(env, day, 'refinements', `metrics:${day}:refinements`),
      counterForDay(env, day, 'cache_hits', `metrics:${day}:cache_hits`),
      counterForDay(env, day, 'fallbacks', `metrics:${day}:fallbacks`),
    ]);
  return { date: day, samples, generations, refinements, cacheHits, fallbacks };
}

export async function consoleOverview(env, now = new Date()) {
  const db = await cloudReady(env);
  const today = dayKey(now);
  const { globalCap, perTailorCap } = caps(env);
  const payload = {
    generatedAt: now.toISOString(),
    cloudConfigured: Boolean(db),
    samplesToday: await counterForDay(env, today, 'samples', `usage:${today}:global`),
    globalCap,
    perTailorCap,
    gallery: await galleryCounts(env),
    tailors: null,
  };
  if (db) {
    const startOfToday = `${today}T00:00:00.000Z`;
    const weekAgo = new Date(now.getTime() - 7 * 86400e3).toISOString();
    const one = async (sql, ...binds) => {
      const row = await db.prepare(sql).bind(...binds).first();
      return row?.n ?? 0;
    };
    payload.tailors = {
      total: await one('SELECT COUNT(*) AS n FROM users WHERE deletedAt IS NULL'),
      verified: await one(
        'SELECT COUNT(*) AS n FROM users WHERE deletedAt IS NULL AND emailVerifiedAt IS NOT NULL',
      ),
      pending: await one(
        'SELECT COUNT(*) AS n FROM users WHERE deletedAt IS NULL AND emailVerifiedAt IS NULL',
      ),
      suspended: await one(
        'SELECT COUNT(*) AS n FROM users WHERE deletedAt IS NULL AND suspendedAt IS NOT NULL',
      ),
      premium: await one(
        "SELECT COUNT(*) AS n FROM users WHERE deletedAt IS NULL AND plan = 'premium'",
      ),
      signupsToday: await one(
        'SELECT COUNT(*) AS n FROM users WHERE createdAt >= ?', startOfToday,
      ),
      signups7d: await one(
        'SELECT COUNT(*) AS n FROM users WHERE createdAt >= ?', weekAgo,
      ),
      // Active today = signed in / refreshed a session today, or a linked
      // device was seen today. Distinct accounts, metadata only.
      activeToday: await one(
        `SELECT COUNT(DISTINCT userId) AS n FROM sessions
         WHERE createdAt >= ? OR lastUsedAt >= ?`,
        startOfToday, startOfToday,
      ),
      devicesLinked: await one(
        'SELECT COUNT(*) AS n FROM devices WHERE account_id IS NOT NULL',
      ),
      recordsSynced: await one('SELECT COUNT(*) AS n FROM records'),
      pilotCohort: await one(
        "SELECT COUNT(*) AS n FROM users WHERE deletedAt IS NULL AND cohort = 'pilot'",
      ),
    };
  }
  return payload;
}

function tailorStatus(user) {
  if (user.suspendedAt) return 'suspended';
  if (!user.emailVerifiedAt) return 'pending';
  return 'active';
}

async function samplesTodayForDevices(env, deviceIds, now) {
  if (!deviceIds.length) return 0;
  const day = dayKey(now);
  const counts = await Promise.all(
    deviceIds.map((id) => kvCount(env, `usage:${day}:device:${id}`)),
  );
  if (counts.some((c) => c === null)) return null;
  return counts.reduce((a, b) => a + b, 0);
}

export async function consoleTailors(env, url, now = new Date()) {
  const db = await cloudReady(env);
  if (!db) {
    return {
      cloudConfigured: false,
      tailors: [],
      message:
        'Cloud accounts are not set up yet (no CLOUD_DB/DB binding), so ' +
        'there are no tailor accounts to list. Studio device passes still work.',
    };
  }
  const search = (url.searchParams.get('search') || '').trim().toLowerCase();
  const limitRaw = Number.parseInt(url.searchParams.get('limit') || '100', 10);
  const limit = Number.isInteger(limitRaw)
    ? Math.min(200, Math.max(1, limitRaw)) : 100;
  const rows = search
    ? await db.prepare(
        `SELECT * FROM users WHERE deletedAt IS NULL
         AND (LOWER(email) LIKE ? OR LOWER(COALESCE(displayName,'')) LIKE ?)
         ORDER BY createdAt DESC LIMIT ?`,
      ).bind(`%${search}%`, `%${search}%`, limit).all()
    : await db.prepare(
        'SELECT * FROM users WHERE deletedAt IS NULL ORDER BY createdAt DESC LIMIT ?',
      ).bind(limit).all();

  const tailors = [];
  for (const user of rows.results || []) {
    const devices = await db.prepare(
      'SELECT id FROM devices WHERE account_id = ?',
    ).bind(user.id).all();
    const deviceIds = (devices.results || []).map((d) => d.id);
    const records = await db.prepare(
      'SELECT COUNT(*) AS n FROM records WHERE userId = ?',
    ).bind(user.id).first();
    tailors.push({
      id: user.id,
      email: user.email,
      displayName: user.displayName || null,
      plan: user.plan || 'free',
      status: tailorStatus(user),
      emailVerified: Boolean(user.emailVerifiedAt),
      googleLinked: Boolean(user.googleSub),
      hasPassword: Boolean(user.passwordHash),
      createdAt: user.createdAt,
      lastActiveAt: user.lastActiveAt || null,
      devices: deviceIds.length,
      recordsSynced: records?.n ?? 0, // count only — never payloads
      samplesUsedToday: await samplesTodayForDevices(env, deviceIds, now),
      updateNudge: Boolean(user.updateNudgeAt),
      cohort: user.cohort || 'pilot',
      cohort: user.cohort || 'pilot',
    });
  }
  return { cloudConfigured: true, tailors };
}

export async function consoleTailorDetail(env, userId, now = new Date()) {
  const db = await cloudReady(env);
  if (!db) throw new ConsoleError(503, 'setup_required', 'Cloud accounts are not set up yet.');
  const user = await db.prepare(
    'SELECT * FROM users WHERE id = ? AND deletedAt IS NULL',
  ).bind(userId).first();
  if (!user) throw new ConsoleError(404, 'not_found', 'No tailor account with that id.');
  const devices = await db.prepare(
    'SELECT id, platform, appVersion, createdAt, lastSeenAt FROM devices WHERE account_id = ?',
  ).bind(userId).all();
  const deviceIds = (devices.results || []).map((d) => d.id);
  const sessions = await db.prepare(
    `SELECT COUNT(*) AS total,
       SUM(CASE WHEN revokedAt IS NULL AND expiresAt > ? THEN 1 ELSE 0 END) AS active
     FROM sessions WHERE userId = ?`,
  ).bind(now.toISOString(), userId).first();
  // Counts per table only. Payloads are the tailor's private records and
  // are never read by the console (see privacy boundary at top).
  const recordCounts = await db.prepare(
    'SELECT tableName, COUNT(*) AS n FROM records WHERE userId = ? GROUP BY tableName',
  ).bind(userId).all();
  return {
    tailor: {
      id: user.id,
      email: user.email,
      displayName: user.displayName || null,
      plan: user.plan || 'free',
      status: tailorStatus(user),
      emailVerified: Boolean(user.emailVerifiedAt),
      googleLinked: Boolean(user.googleSub),
      hasPassword: Boolean(user.passwordHash),
      createdAt: user.createdAt,
      lastActiveAt: user.lastActiveAt || null,
      suspendedAt: user.suspendedAt || null,
      updateNudge: Boolean(user.updateNudgeAt),
      cohort: user.cohort || 'pilot',
      samplesUsedToday: await samplesTodayForDevices(env, deviceIds, now),
      devices: (devices.results || []).map((d) => ({
        deviceId: d.id, platform: d.platform, appVersion: d.appVersion,
        linkedAt: d.createdAt, lastSeenAt: d.lastSeenAt,
      })),
      sessions: { total: sessions?.total ?? 0, active: sessions?.active ?? 0 },
      recordsByTable: Object.fromEntries(
        (recordCounts.results || []).map((r) => [r.tableName, r.n]),
      ),
    },
  };
}

async function requireTailor(db, userId) {
  const user = await db.prepare(
    'SELECT * FROM users WHERE id = ? AND deletedAt IS NULL',
  ).bind(userId).first();
  if (!user) throw new ConsoleError(404, 'not_found', 'No tailor account with that id.');
  return user;
}

export async function consoleSuspend(env, userId, now = new Date()) {
  const db = await cloudReady(env);
  if (!db) throw new ConsoleError(503, 'setup_required', 'Cloud accounts are not set up yet.');
  await requireTailor(db, userId);
  await db.prepare('UPDATE users SET suspendedAt = ? WHERE id = ?')
    .bind(now.toISOString(), userId).run();
  // Kill live sessions immediately; access tokens also fail requireUser.
  await db.prepare(
    'UPDATE sessions SET revokedAt = ? WHERE userId = ? AND revokedAt IS NULL',
  ).bind(now.toISOString(), userId).run();
  await logAudit(env, {
    actorType: 'admin', action: 'admin.tailor.suspend',
    targetType: 'user', targetId: userId, now,
  });
  return { ok: true, id: userId, status: 'suspended' };
}

export async function consoleReactivate(env, userId, now = new Date()) {
  const db = await cloudReady(env);
  if (!db) throw new ConsoleError(503, 'setup_required', 'Cloud accounts are not set up yet.');
  const user = await requireTailor(db, userId);
  await db.prepare('UPDATE users SET suspendedAt = NULL WHERE id = ?')
    .bind(userId).run();
  await logAudit(env, {
    actorType: 'admin', action: 'admin.tailor.reactivate',
    targetType: 'user', targetId: userId, now,
  });
  return {
    ok: true, id: userId,
    status: user.emailVerifiedAt ? 'active' : 'pending',
  };
}

export async function consoleSetPlan(env, userId, plan) {
  const db = await cloudReady(env);
  if (!db) throw new ConsoleError(503, 'setup_required', 'Cloud accounts are not set up yet.');
  if (plan !== 'free' && plan !== 'premium') {
    throw new ConsoleError(400, 'validation', 'plan must be "free" or "premium".');
  }
  await requireTailor(db, userId);
  await db.prepare('UPDATE users SET plan = ? WHERE id = ?')
    .bind(plan, userId).run();
  await logAudit(env, {
    actorType: 'admin', action: 'admin.tailor.plan',
    targetType: 'user', targetId: userId, detail: { plan },
  });
  return { ok: true, id: userId, plan };
}

export async function consoleUsage(env, now = new Date()) {
  const days = [];
  for (let i = 6; i >= 0; i -= 1) {
    days.push(await metricsForDay(env, daysAgoKey(now, i)));
  }
  const db = cloudDb(env);
  const todaySamples = days[days.length - 1].samples;
  return {
    generatedAt: now.toISOString(),
    caps: caps(env),
    // Free-tier limits + hard stops, stated plainly. used=null means we
    // do not measure it here (check the Cloudflare dashboard), never 0.
    limits: [
      {
        name: 'Studio samples (owner cap)',
        limit: `${caps(env).globalCap}/day global, ${caps(env).perTailorCap}/day per tailor`,
        used: todaySamples,
        note: 'Hard stop: generation returns 429 daily_limit at the cap; resets 00:00 UTC. Cap protects the Workers AI free allowance.',
      },
      {
        name: 'Workers AI free allowance',
        limit: '10,000 neurons/day (shared, roughly 80 Studio samples)',
        used: todaySamples,
        note: 'Past the allowance generation fails until reset or Workers Paid. This is the binding cost constraint.',
      },
      {
        name: 'Workers requests (free)',
        limit: '100,000/day',
        used: null,
        note: 'Not measured in-console; see Cloudflare dashboard. Past it, requests error until reset or Paid ($5/mo).',
      },
      {
        name: 'D1 database (free)',
        limit: '5M rows read/day, 100k rows written/day, 5 GB',
        used: null,
        note: 'Sync/accounts/gallery share this. Past daily caps D1 hard-blocks queries; Workers Paid raises limits greatly.',
      },
      {
        name: 'KV counters (free)',
        limit: '100k reads/day, 1k writes/day',
        used: null,
        note: 'Guardrail counters only; exact counts live in D1 usage_counters. KV writes are the tightest free limit as usage grows.',
      },
      {
        name: 'Resend email (free)',
        limit: '3,000/month, 100/day',
        used: null,
        note: 'Verification codes only. Past the cap, code emails fail honestly (account stays pending) until reset or paid plan.',
      },
      {
        name: 'Password hashing CPU',
        limit: 'Workers Free 10 ms CPU/request',
        used: null,
        note: 'PBKDF2 600k iterations may exceed Free CPU on register/login; Workers Paid ($5/mo) planned before public launch.',
      },
    ],
    today: days[days.length - 1],
    last7Days: days,
    gallery: await galleryCounts(env),
    // Presence booleans only — never secret values.
    health: {
      cloudDbBound: Boolean(db),
      galleryDbBound: Boolean(env?.DB),
      kvBound: Boolean(env?.STUDIO_KV),
      aiBound: Boolean(env?.AI),
      authSecretSet: typeof env?.AUTH_SECRET === 'string'
        && env.AUTH_SECRET.length >= 32,
      googleSignInSet: Boolean(env?.GOOGLE_CLIENT_ID),
      emailSendingSet: Boolean(env?.RESEND_API_KEY),
      adminTokenSet: Boolean(env?.ADMIN_TOKEN),
    },
  };
}

// --- Announcements + app-update control (administrative only) ---------------

async function requireCloudDb(env) {
  const db = await cloudReady(env);
  if (!db) {
    throw new ConsoleError(503, 'setup_required',
      'Cloud accounts are not set up yet (no CLOUD_DB/DB binding).');
  }
  return db;
}

export async function consoleListAnnouncements(env) {
  const db = await requireCloudDb(env);
  const rows = await db.prepare(
    'SELECT * FROM announcements ORDER BY createdAt DESC LIMIT 100',
  ).all();
  return { announcements: (rows.results || []).map(publicAnnouncement) };
}

export async function consoleCreateAnnouncement(env, body, now = new Date()) {
  const db = await requireCloudDb(env);
  const input = validateAnnouncementInput(body);
  const id = crypto.randomUUID();
  const ts = now.toISOString();
  await db.prepare(
    `INSERT INTO announcements (id, title, message, target, startsAt, endsAt, frequencyCap, active, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(id, input.title, input.message, input.target, input.startsAt,
    input.endsAt, input.frequencyCap, input.active, ts, ts).run();
  const row = await db.prepare('SELECT * FROM announcements WHERE id = ?')
    .bind(id).first();
  return { announcement: publicAnnouncement(row) };
}

export async function consoleUpdateAnnouncement(env, id, body, now = new Date()) {
  const db = await requireCloudDb(env);
  const existing = await db.prepare('SELECT * FROM announcements WHERE id = ?')
    .bind(id).first();
  if (!existing) throw new ConsoleError(404, 'not_found', 'No announcement with that id.');
  const input = validateAnnouncementInput(body, { partial: true });
  const merged = { ...existing, ...input };
  if (merged.startsAt && merged.endsAt && merged.endsAt <= merged.startsAt) {
    throw new ConsoleError(400, 'validation', 'endsAt must be after startsAt.');
  }
  await db.prepare(
    `UPDATE announcements SET title = ?, message = ?, target = ?,
       startsAt = ?, endsAt = ?, frequencyCap = ?, active = ?, updatedAt = ?
     WHERE id = ?`,
  ).bind(merged.title, merged.message, merged.target, merged.startsAt,
    merged.endsAt, merged.frequencyCap, merged.active,
    now.toISOString(), id).run();
  const row = await db.prepare('SELECT * FROM announcements WHERE id = ?')
    .bind(id).first();
  return { announcement: publicAnnouncement(row) };
}

export async function consoleDeleteAnnouncement(env, id) {
  const db = await requireCloudDb(env);
  const existing = await db.prepare('SELECT id FROM announcements WHERE id = ?')
    .bind(id).first();
  if (!existing) throw new ConsoleError(404, 'not_found', 'No announcement with that id.');
  await db.prepare('DELETE FROM announcements WHERE id = ?').bind(id).run();
  return { ok: true, id, deleted: true };
}

export async function consoleGetAppUpdate(env) {
  const db = await requireCloudDb(env);
  const row = await db.prepare('SELECT * FROM app_update_config WHERE id = 1')
    .first();
  const nudged = await db.prepare(
    'SELECT COUNT(*) AS n FROM users WHERE updateNudgeAt IS NOT NULL AND deletedAt IS NULL',
  ).first();
  return { appUpdate: publicAppUpdate(row), nudgedTailors: nudged?.n ?? 0 };
}

export async function consoleSetAppUpdate(env, body, now = new Date()) {
  const db = await requireCloudDb(env);
  const input = validateAppUpdateInput(body);
  await db.prepare(
    `INSERT INTO app_update_config (id, latestVersion, minSupportedVersion, message, urgency, storeUrl, updatedAt)
     VALUES (1, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET latestVersion = excluded.latestVersion,
       minSupportedVersion = excluded.minSupportedVersion,
       message = excluded.message, urgency = excluded.urgency,
       storeUrl = excluded.storeUrl, updatedAt = excluded.updatedAt`,
  ).bind(input.latestVersion, input.minSupportedVersion, input.message,
    input.urgency, input.storeUrl, now.toISOString()).run();
  return consoleGetAppUpdate(env);
}

/** Per-tailor "prompt this tailor to update the app" flag. */
export async function consoleSetUpdateNudge(env, userId, nudge, now = new Date()) {
  const db = await requireCloudDb(env);
  await requireTailor(db, userId);
  await db.prepare('UPDATE users SET updateNudgeAt = ? WHERE id = ?')
    .bind(nudge ? now.toISOString() : null, userId).run();
  return { ok: true, id: userId, updateNudge: Boolean(nudge) };
}

// --- Feature flags, audit log, cohort ---------------------------------------

export async function consoleListFlags(env) {
  const flags = await listFlags(env);
  if (flags === null) {
    return {
      cloudConfigured: false, flags: [],
      message: 'Cloud database is not bound yet, so flags cannot be stored.',
    };
  }
  return { cloudConfigured: true, flags };
}

export async function consoleSetFlag(env, key, enabled, now = new Date()) {
  const db = await requireCloudDb(env);
  if (typeof enabled !== 'boolean') {
    throw new ConsoleError(400, 'validation', 'enabled must be true or false.');
  }
  const existing = await db.prepare(
    'SELECT key FROM feature_flags WHERE key = ?',
  ).bind(key).first();
  if (!existing) {
    throw new ConsoleError(404, 'not_found', `No feature flag "${key}".`);
  }
  await db.prepare(
    'UPDATE feature_flags SET enabled = ?, updatedAt = ?, updatedBy = ? WHERE key = ?',
  ).bind(enabled ? 1 : 0, now.toISOString(), 'admin', key).run();
  await logAudit(env, {
    actorType: 'admin', action: 'admin.flag.toggle',
    targetType: 'feature_flag', targetId: key, detail: { enabled }, now,
  });
  return consoleListFlags(env);
}

export async function consoleAuditLog(env, url) {
  const db = await cloudReady(env);
  if (!db) return { cloudConfigured: false, entries: [] };
  const limitRaw = Number.parseInt(url.searchParams.get('limit') || '100', 10);
  const limit = Number.isInteger(limitRaw)
    ? Math.min(500, Math.max(1, limitRaw)) : 100;
  const action = (url.searchParams.get('action') || '').trim();
  const rows = action
    ? await db.prepare(
        'SELECT * FROM audit_log WHERE action = ? ORDER BY id DESC LIMIT ?',
      ).bind(action, limit).all()
    : await db.prepare(
        'SELECT * FROM audit_log ORDER BY id DESC LIMIT ?',
      ).bind(limit).all();
  return {
    cloudConfigured: true,
    entries: (rows.results || []).map((r) => ({
      id: r.id, actorType: r.actorType, actorId: r.actorId,
      action: r.action, targetType: r.targetType, targetId: r.targetId,
      detail: (() => { try { return JSON.parse(r.detailJson); } catch { return {}; } })(),
      ip: r.ip, createdAt: r.createdAt,
    })),
  };
}

export async function consoleSetCohort(env, userId, cohort, now = new Date()) {
  const db = await requireCloudDb(env);
  if (cohort !== 'pilot' && cohort !== 'general') {
    throw new ConsoleError(400, 'validation', 'cohort must be "pilot" or "general".');
  }
  await requireTailor(db, userId);
  await db.prepare('UPDATE users SET cohort = ? WHERE id = ?')
    .bind(cohort, userId).run();
  await logAudit(env, {
    actorType: 'admin', action: 'admin.tailor.cohort',
    targetType: 'user', targetId: userId, detail: { cohort }, now,
  });
  return { ok: true, id: userId, cohort };
}

/**
 * Console API router. Returns { status, payload } or null if the path is
 * not a console API route. requireAdmin is injected from index.js.
 */
export async function handleConsoleApi(request, env, pathname, now, { requireAdmin }) {
  if (!pathname.startsWith('/admin/api/console')) return null;
  requireAdmin(request, env);
  const url = new URL(request.url);

  if (pathname === '/admin/api/console/overview' && request.method === 'GET') {
    return { status: 200, payload: await consoleOverview(env, now) };
  }
  if (pathname === '/admin/api/console/tailors' && request.method === 'GET') {
    return { status: 200, payload: await consoleTailors(env, url, now) };
  }
  if (pathname === '/admin/api/console/usage' && request.method === 'GET') {
    return { status: 200, payload: await consoleUsage(env, now) };
  }
  if (pathname === '/admin/api/console/announcements' && request.method === 'GET') {
    return { status: 200, payload: await consoleListAnnouncements(env) };
  }
  if (pathname === '/admin/api/console/announcements' && request.method === 'POST') {
    const body = await readCloudJson(request);
    return { status: 201, payload: await consoleCreateAnnouncement(env, body, now) };
  }
  const ann = /^\/admin\/api\/console\/announcements\/([^/]+)$/.exec(pathname);
  if (ann && request.method === 'PATCH') {
    const body = await readCloudJson(request);
    return {
      status: 200,
      payload: await consoleUpdateAnnouncement(env, decodeURIComponent(ann[1]), body, now),
    };
  }
  if (ann && request.method === 'DELETE') {
    return {
      status: 200,
      payload: await consoleDeleteAnnouncement(env, decodeURIComponent(ann[1])),
    };
  }
  if (pathname === '/admin/api/console/app-update' && request.method === 'GET') {
    return { status: 200, payload: await consoleGetAppUpdate(env) };
  }
  if (pathname === '/admin/api/console/app-update'
      && (request.method === 'PUT' || request.method === 'POST')) {
    const body = await readCloudJson(request);
    return { status: 200, payload: await consoleSetAppUpdate(env, body, now) };
  }
  const nudge = /^\/admin\/api\/console\/tailors\/([^/]+)\/update-nudge$/.exec(pathname);
  if (nudge && request.method === 'POST') {
    const body = await readCloudJson(request).catch(() => ({}));
    return {
      status: 200,
      payload: await consoleSetUpdateNudge(
        env, decodeURIComponent(nudge[1]), body?.nudge !== false, now,
      ),
    };
  }
  if (pathname === '/admin/api/console/flags' && request.method === 'GET') {
    return { status: 200, payload: await consoleListFlags(env) };
  }
  const flag = /^\/admin\/api\/console\/flags\/([^/]+)$/.exec(pathname);
  if (flag && request.method === 'PATCH') {
    const body = await readCloudJson(request);
    return {
      status: 200,
      payload: await consoleSetFlag(env, decodeURIComponent(flag[1]), body?.enabled, now),
    };
  }
  if (pathname === '/admin/api/console/audit' && request.method === 'GET') {
    return { status: 200, payload: await consoleAuditLog(env, url) };
  }
  const cohort = /^\/admin\/api\/console\/tailors\/([^/]+)\/cohort$/.exec(pathname);
  if (cohort && request.method === 'POST') {
    const body = await readCloudJson(request);
    return {
      status: 200,
      payload: await consoleSetCohort(env, decodeURIComponent(cohort[1]), body?.cohort, now),
    };
  }
  const detail = /^\/admin\/api\/console\/tailors\/([^/]+)$/.exec(pathname);
  if (detail && request.method === 'GET') {
    return {
      status: 200,
      payload: await consoleTailorDetail(env, decodeURIComponent(detail[1]), now),
    };
  }
  const action = /^\/admin\/api\/console\/tailors\/([^/]+)\/(suspend|reactivate|plan)$/
    .exec(pathname);
  if (action && request.method === 'POST') {
    const userId = decodeURIComponent(action[1]);
    if (action[2] === 'suspend') {
      return { status: 200, payload: await consoleSuspend(env, userId, now) };
    }
    if (action[2] === 'reactivate') {
      return { status: 200, payload: await consoleReactivate(env, userId, now) };
    }
    let body = {};
    try { body = await request.json(); } catch { body = {}; }
    return {
      status: 200,
      payload: await consoleSetPlan(env, userId, body?.plan),
    };
  }
  throw new ConsoleError(404, 'not_found', `No console route for ${pathname}.`);
}
