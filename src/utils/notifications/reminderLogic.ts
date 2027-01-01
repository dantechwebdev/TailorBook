// Pure reminder-scheduling logic. No React Native / expo imports, so every
// rule here is unit-tested in Node (test/notifications.test.mjs).

// v2 channel: Android channel importance is immutable after creation, so a
// channel an OEM/user once muted can never be raised again by the app.
// A fresh channel id starts at full alert strength (heads-up + sound).
export const JOB_REMINDERS_CHANNEL_ID = 'job-alerts-v2';
export const LEGACY_JOB_REMINDERS_CHANNEL_ID = 'job-reminders';
export const DEFAULT_REMINDER_HOUR = 8;
export const OVERDUE_REMINDER_HOUR = 9;
export const RECURRING_OVERDUE_WINDOW_DAYS = 14;
/** Default reminders promised in the UI/Help: 7d, 3d, 1d before + delivery day. */
export const DEFAULT_REMINDER_MINUTES = [7 * 24 * 60, 3 * 24 * 60, 24 * 60, 0];
export const CATCH_UP_DELAY_MS = 2 * 60 * 1000;

export const reminderIdentifier = (jobId: string, reminderId: string) =>
  `job:${jobId}:reminder:${reminderId}`;
export const overdueIdentifier = (jobId: string, dayOffset: number) =>
  `job:${jobId}:overdue:${dayOffset}`;
export const overduePrefix = (jobId: string) => `job:${jobId}:overdue:`;
export const scratchIdentifier = (noteId: string) => `scratch:${noteId}`;
export const TEST_IDENTIFIER_PREFIX = 'test:';

/** Identifiers TailorBook owns in the OS schedule (safe to orphan-cancel). */
export function isTailorBookIdentifier(identifier: string): boolean {
  return identifier.startsWith('job:') || identifier.startsWith('scratch:') || identifier.startsWith('digest:');
}

/**
 * Parse a stored delivery date as a LOCAL calendar date.
 * Jobs store date-only strings ("2027-01-05"); `new Date("2027-01-05")` is
 * UTC midnight, which is the previous evening in UTC-negative zones and
 * shifts 8 AM reminders to the wrong day. Date-only => local midnight.
 */
export function parseDeliveryDate(value: string): Date {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (dateOnly) {
    return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
  }
  return new Date(value);
}

function atHour(date: Date, hour: number): Date {
  const d = new Date(date);
  d.setHours(hour, 0, 0, 0);
  return d;
}

/**
 * When a "minutes before delivery" reminder fires. Delivery is a calendar
 * day, anchored at 8:00 AM local: day-scale presets fire at 8 AM that many
 * days before; sub-day presets count back from delivery-day 8 AM
 * (30m before = 7:30 AM on delivery day, not 23:30 the night before).
 */
export function computeReminderDate(deliveryDate: Date, minutesBefore: number): Date {
  const anchor = atHour(deliveryDate, DEFAULT_REMINDER_HOUR);
  if (minutesBefore >= 24 * 60) {
    const d = new Date(anchor);
    d.setDate(d.getDate() - Math.round(minutesBefore / (24 * 60)));
    return d;
  }
  return new Date(anchor.getTime() - minutesBefore * 60 * 1000);
}

export interface PlannedReminder {
  minutesBefore: number;
  /** Actual OS fire time (catch-up adjusted). */
  fireAt: Date;
  catchUp: boolean;
}

/**
 * Plan the default reminders for a job created/seen at `now`.
 * Future reminders fire normally. If the most recent default slot has
 * already passed but delivery is today or later, it becomes ONE catch-up
 * reminder 2 minutes from now instead of a silently dead row; older missed
 * slots are skipped. Delivery in the past => no defaults (the daily
 * overdue reminder covers that).
 */
export function planDefaultReminders(
  deliveryDate: Date,
  now: Date,
  minutesList: number[] = DEFAULT_REMINDER_MINUTES
): PlannedReminder[] {
  const deliveryDay = atHour(deliveryDate, 0);
  const today = atHour(now, 0);
  if (deliveryDay.getTime() < today.getTime()) return [];

  const planned: PlannedReminder[] = [];
  let catchUpUsed = false;
  // Ascending fire time = descending minutesBefore.
  const sorted = [...minutesList].sort((a, b) => b - a);
  const slots = sorted.map((minutesBefore) => ({
    minutesBefore,
    fireAt: computeReminderDate(deliveryDate, minutesBefore),
  }));
  const missed = slots.filter((s) => s.fireAt.getTime() <= now.getTime());
  const future = slots.filter((s) => s.fireAt.getTime() > now.getTime());

  if (missed.length > 0 && !catchUpUsed) {
    const mostRecentMissed = missed[missed.length - 1];
    planned.push({
      minutesBefore: mostRecentMissed.minutesBefore,
      fireAt: new Date(now.getTime() + CATCH_UP_DELAY_MS),
      catchUp: true,
    });
    catchUpUsed = true;
  }
  for (const slot of future) {
    planned.push({ minutesBefore: slot.minutesBefore, fireAt: slot.fireAt, catchUp: false });
  }
  return planned.sort((a, b) => a.fireAt.getTime() - b.fireAt.getTime());
}

/**
 * Adjust a single reminder time: past + delivery today/later => catch-up in
 * 2 minutes; past + delivery already gone => null (do not schedule).
 */
export function adjustReminderTime(
  fireAt: Date,
  deliveryDate: Date,
  now: Date
): { fireAt: Date; catchUp: boolean } | null {
  if (fireAt.getTime() > now.getTime()) return { fireAt, catchUp: false };
  if (atHour(deliveryDate, 0).getTime() < atHour(now, 0).getTime()) return null;
  return { fireAt: new Date(now.getTime() + CATCH_UP_DELAY_MS), catchUp: true };
}

/** Daily overdue fire times: 9 AM, starting the day after delivery (or tomorrow if already overdue). */
export function planOverdueDates(deliveryDate: Date, now: Date): Date[] {
  const first = atHour(new Date(Math.max(deliveryDate.getTime(), now.getTime())), OVERDUE_REMINDER_HOUR);
  first.setDate(first.getDate() + 1);
  return Array.from({ length: RECURRING_OVERDUE_WINDOW_DAYS }, (_, i) => {
    const d = new Date(first);
    d.setDate(d.getDate() + i);
    return d;
  }).filter((d) => d.getTime() > now.getTime());
}

export interface DesiredNotification {
  identifier: string;
  fireAt: Date;
}

export interface ReconcilePlan {
  /** Desired but not in the OS schedule (or scheduled at a stale time) — (re)schedule these. */
  toSchedule: DesiredNotification[];
  /** In the OS schedule, owned by TailorBook, but no longer desired — cancel these. */
  toCancel: string[];
  /** Desired and already correctly scheduled. */
  alreadyScheduled: string[];
}

/**
 * Diff desired reminders against what the OS actually holds.
 * `scheduled` entries may carry a trigger date (epoch ms) when known; a
 * desired reminder whose OS copy fires at a different time is rescheduled
 * (scheduling with the same identifier replaces the OS copy).
 */
export function planReconcile(
  desired: DesiredNotification[],
  scheduled: Array<{ identifier: string; triggerDateMs?: number | null }>
): ReconcilePlan {
  const scheduledById = new Map<string, { identifier: string; triggerDateMs?: number | null }>();
  for (const entry of scheduled) {
    if (!scheduledById.has(entry.identifier)) scheduledById.set(entry.identifier, entry);
  }
  const desiredIds = new Set(desired.map((d) => d.identifier));

  const toSchedule: DesiredNotification[] = [];
  const alreadyScheduled: string[] = [];
  for (const want of desired) {
    const have = scheduledById.get(want.identifier);
    if (!have) {
      toSchedule.push(want);
    } else if (
      have.triggerDateMs != null &&
      Math.abs(have.triggerDateMs - want.fireAt.getTime()) > 60 * 1000
    ) {
      toSchedule.push(want);
    } else {
      alreadyScheduled.push(want.identifier);
    }
  }

  const toCancel = [...scheduledById.keys()].filter(
    (id) => isTailorBookIdentifier(id) && !desiredIds.has(id)
  );

  return { toSchedule, toCancel, alreadyScheduled };
}

/** expo-notifications 0.28 (SDK 51) date trigger shape. */
export function buildDateTrigger(date: Date): { date: Date; channelId: string } {
  return { date, channelId: JOB_REMINDERS_CHANNEL_ID };
}


// ─── Frequency alerts: remind to START and COMPLETE pending jobs ────────────
// Reginald's model: notifications are not for completed jobs. They nudge the
// tailor about people's pending jobs, at a frequency the tailor sets, until
// the job is complete (Ready/Delivered stops them), escalating as delivery
// approaches and while overdue.

export type ReminderFrequency =
  | 'daily_morning'
  | 'twice_daily'
  | 'every_3_hours'
  | 'every_hour'
  | 'custom'
  | 'every_2_days'
  | 'every_3_days'
  | 'weekly'
  | 'off'
  // Per-job custom interval, e.g. 'every_30m', 'every_120m'.
  | `every_${number}m`;

export const REMINDER_FREQUENCY_OPTIONS: { key: ReminderFrequency; label: string; hint: string }[] = [
  { key: 'every_30m', label: 'Every 30 minutes', hint: 'Through the working day — for very urgent jobs' },
  { key: 'every_hour', label: 'Every hour', hint: 'Hourly through the working day — for urgent jobs' },
  { key: 'every_3_hours', label: 'Every 3 hours', hint: 'Through the working day, until the job is complete' },
  { key: 'daily_morning', label: 'Every morning', hint: 'One alert each morning about pending jobs' },
  { key: 'twice_daily', label: 'Twice a day', hint: 'Morning and evening alerts' },
  { key: 'every_2_days', label: 'Every 2 days', hint: 'A nudge every second morning' },
  { key: 'every_3_days', label: 'Every 3 days', hint: 'A nudge every third morning' },
  { key: 'weekly', label: 'Once a week', hint: 'One morning alert a week' },
  { key: 'off', label: 'Off', hint: 'No regular job alerts' },
];

/** Plain label for any stored rhythm, including custom every_Xm values. */
export function reminderFrequencyLabel(frequency: ReminderFrequency): string {
  const known = REMINDER_FREQUENCY_OPTIONS.find((o) => o.key === frequency);
  if (known) return known.label;
  const match = /^every_(\d+)m$/.exec(frequency);
  if (match) {
    const minutes = Number(match[1]);
    if (minutes % 1440 === 0) return `Every ${minutes / 1440} day${minutes === 1440 ? '' : 's'}`;
    if (minutes % 60 === 0) return `Every ${minutes / 60} hour${minutes === 60 ? '' : 's'}`;
    return `Every ${minutes} minutes`;
  }
  return 'Every morning';
}

export interface ReminderPrefs {
  frequency: ReminderFrequency;
  /** For frequency='custom': minutes between alerts. */
  intervalMinutes: number;
  /** One combined alert listing pending jobs in delivery order. */
  digest: boolean;
  morningHour: number;
  eveningHour: number;
  /** Quiet hours start/end (24h). Equal values = no quiet hours. */
  quietStart: number;
  quietEnd: number;
}

export const DEFAULT_REMINDER_PREFS: ReminderPrefs = {
  frequency: 'daily_morning',
  intervalMinutes: 180,
  digest: false,
  morningHour: 8,
  eveningHour: 17,
  quietStart: 21,
  quietEnd: 7,
};

const FREQUENCIES = new Set<string>([
  ...REMINDER_FREQUENCY_OPTIONS.map((o) => o.key),
  'custom',
]);

export function isReminderFrequency(value: unknown): value is ReminderFrequency {
  return (
    typeof value === 'string' &&
    (FREQUENCIES.has(value) || /^every_\d+m$/.test(value))
  );
}

/** Minutes between alerts for interval frequencies; null for day cadences. */
export function intervalMinutesFor(
  frequency: ReminderFrequency,
  prefs: ReminderPrefs
): number | null {
  if (frequency === 'every_hour') return 60;
  if (frequency === 'every_3_hours') return 180;
  if (frequency === 'custom') return Math.max(15, prefs.intervalMinutes || 180);
  const match = /^every_(\d+)m$/.exec(frequency);
  if (match) return Math.max(15, Number(match[1]));
  return null;
}

export function parseReminderPrefs(settings: Record<string, unknown> | null | undefined): ReminderPrefs {
  const s = settings ?? {};
  const freq = s.reminderFrequency as ReminderFrequency;
  const hour = (v: unknown, fallback: number) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= 0 && n <= 23 ? n : fallback;
  };
  return {
    frequency: isReminderFrequency(freq) ? freq : DEFAULT_REMINDER_PREFS.frequency,
    intervalMinutes: Math.max(15, Number(s.reminderIntervalMinutes) || DEFAULT_REMINDER_PREFS.intervalMinutes),
    digest: s.reminderDigest === '1' || s.reminderDigest === true,
    morningHour: hour(s.reminderMorningHour, DEFAULT_REMINDER_PREFS.morningHour),
    eveningHour: hour(s.reminderEveningHour, DEFAULT_REMINDER_PREFS.eveningHour),
    quietStart: hour(s.reminderQuietStart, DEFAULT_REMINDER_PREFS.quietStart),
    quietEnd: hour(s.reminderQuietEnd, DEFAULT_REMINDER_PREFS.quietEnd),
  };
}

/** Per-job frequency overrides, stored as one JSON settings value. */
export function parseJobReminderOverrides(
  raw: unknown
): Record<string, ReminderFrequency> {
  if (typeof raw !== 'string' || !raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, ReminderFrequency> = {};
    for (const [jobId, freq] of Object.entries(parsed)) {
      if (isReminderFrequency(freq)) out[jobId] = freq;
    }
    return out;
  } catch {
    return {};
  }
}

export type JobAlertKind = 'start' | 'complete' | 'overdue';

export interface PlannedJobAlert {
  fireAt: Date;
  kind: JobAlertKind;
}

export const alertIdentifier = (jobId: string, fireAt: Date) =>
  `job:${jobId}:alert:${fireAt.getFullYear()}-${String(fireAt.getMonth() + 1).padStart(2, '0')}-${String(fireAt.getDate()).padStart(2, '0')}-${String(fireAt.getHours()).padStart(2, '0')}`;

/** Move a fire time out of quiet hours to the quiet-end hour. */
export function applyQuietHours(date: Date, prefs: ReminderPrefs): Date {
  const { quietStart, quietEnd } = prefs;
  if (quietStart === quietEnd) return date;
  const h = date.getHours();
  const inQuiet =
    quietStart > quietEnd ? h >= quietStart || h < quietEnd : h >= quietStart && h < quietEnd;
  if (!inQuiet) return date;
  const d = new Date(date);
  if (quietStart > quietEnd && h >= quietStart) d.setDate(d.getDate() + 1);
  d.setHours(quietEnd, 0, 0, 0);
  return d;
}

const CADENCE_DAYS: Partial<Record<ReminderFrequency, number>> = {
  daily_morning: 1,
  twice_daily: 1,
  every_2_days: 2,
  every_3_days: 3,
  weekly: 7,
};

export const ALERT_HORIZON_DAYS = 21;
export const ALERT_MAX_PER_JOB = 40;

/**
 * Plan frequency alerts for one job. Pending/Cutting = start alerts,
 * Sewing/Finishing = complete alerts, Ready/Delivered = none (complete).
 * Escalation near delivery overrides a lazy cadence: within 3 days at
 * least daily, delivery eve/day and overdue morning + evening.
 */
export function planJobAlerts(input: {
  status: string;
  deliveryDate: Date;
  now: Date;
  prefs: ReminderPrefs;
  override?: ReminderFrequency;
}): PlannedJobAlert[] {
  const { status, deliveryDate, now, prefs } = input;
  if (status === 'Ready' || status === 'Delivered') return [];
  const frequency = input.override ?? prefs.frequency;
  if (frequency === 'off') return [];

  const kind: JobAlertKind =
    status === 'Pending' || status === 'Cutting' ? 'start' : 'complete';
  const deliveryDay = atHour(deliveryDate, 0);
  const interval = intervalMinutesFor(frequency, prefs);
  if (interval !== null) {
    // Every X minutes/hours through the working day until complete.
    // Near delivery the interval tightens (never looser than hourly on
    // delivery eve/day or while overdue).
    const alerts: PlannedJobAlert[] = [];
    const seen = new Set<number>();
    for (let offset = 0; offset <= ALERT_HORIZON_DAYS; offset++) {
      const day = atHour(now, 0);
      day.setDate(day.getDate() + offset);
      const daysUntil = Math.round((deliveryDay.getTime() - day.getTime()) / 86400000);
      const step = daysUntil <= 1 ? Math.min(interval, 60) : interval;
      const start = atHour(day, prefs.morningHour);
      const endHour = prefs.quietStart === prefs.quietEnd ? 21 : prefs.quietStart;
      const end = atHour(day, endHour);
      for (let t = start.getTime(); t < end.getTime(); t += step * 60000) {
        const fireAt = applyQuietHours(new Date(t), prefs);
        if (fireAt.getTime() <= now.getTime() || seen.has(fireAt.getTime())) continue;
        seen.add(fireAt.getTime());
        alerts.push({ fireAt, kind: daysUntil < 0 ? 'overdue' : kind });
        if (alerts.length >= ALERT_MAX_PER_JOB) return alerts;
      }
    }
    return alerts.sort((a, b) => a.fireAt.getTime() - b.fireAt.getTime());
  }
  const alerts: PlannedJobAlert[] = [];
  const seen = new Set<number>();

  for (let offset = 0; offset <= ALERT_HORIZON_DAYS; offset++) {
    const day = atHour(now, 0);
    day.setDate(day.getDate() + offset);
    const daysUntil = Math.round((deliveryDay.getTime() - day.getTime()) / 86400000);
    const overdue = daysUntil < 0;
    // Escalation decides the minimum rhythm for this day.
    const escalatedDaily = daysUntil <= 3;
    const escalatedTwice = daysUntil <= 1;
    const onCadence = offset % (CADENCE_DAYS[frequency] ?? 1) === 0;
    if (!onCadence && !escalatedDaily) continue;
    const hours =
      frequency === 'twice_daily' || escalatedTwice
        ? [prefs.morningHour, prefs.eveningHour]
        : [prefs.morningHour];
    for (const hour of hours) {
      const slot = atHour(day, hour);
      const fireAt = applyQuietHours(slot, prefs);
      if (fireAt.getTime() <= now.getTime()) continue;
      if (seen.has(fireAt.getTime())) continue;
      seen.add(fireAt.getTime());
      alerts.push({ fireAt, kind: overdue ? 'overdue' : kind });
      if (alerts.length >= ALERT_MAX_PER_JOB) return alerts;
    }
  }
  return alerts.sort((a, b) => a.fireAt.getTime() - b.fireAt.getTime());
}

// ─── Grouped alerts: one phone alert per time window ────────────────────────
// Jobs whose alerts fall in the same window arrive together as ONE
// notification ("3 jobs need you") the tailor expands to see each job,
// instead of a burst of separate alerts. The group fires at the start of
// its window; a lone job keeps its direct alert.

export const GROUP_WINDOW_MINUTES = 30;

export interface AlertGroup<T> {
  fireAt: Date;
  entries: T[];
}

export function groupAlertSlots<T extends { fireAt: Date }>(
  entries: T[],
  windowMinutes: number = GROUP_WINDOW_MINUTES
): AlertGroup<T>[] {
  const sorted = [...entries].sort((a, b) => a.fireAt.getTime() - b.fireAt.getTime());
  const groups: AlertGroup<T>[] = [];
  for (const entry of sorted) {
    const current = groups[groups.length - 1];
    if (
      current &&
      entry.fireAt.getTime() - current.fireAt.getTime() < windowMinutes * 60000
    ) {
      current.entries.push(entry);
    } else {
      groups.push({ fireAt: entry.fireAt, entries: [entry] });
    }
  }
  return groups;
}

// ─── Daily alert action buttons: top-3 jobs, one tap each ───────────────────
// The morning digest carries up to three action buttons, one per top job,
// labelled "FirstName · Garment". Tapping a button opens Jobs with that job
// expanded; tapping the notification body opens Jobs plain. Buttons come
// from an expo-notifications category: the category id is derived from the
// exact jobs + labels it shows (dynamic name, refreshed every reconcile),
// so a button can never label one job and open another. The action
// identifier itself encodes the job id, so resolving a tap needs no lookup
// against data that may have moved on since scheduling.

export const DAILY_CATEGORY_PREFIX = 'tailorbookDaily';
export const DAILY_ACTION_PREFIX = 'openJob_';
export const DAILY_ACTION_MAX = 3;

/** Short stable hash (FNV-1a, base36) for category/digest identifiers. */
export function shortHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/** "Adaeze · Agbada" — first name + short garment, plain and button-sized. */
export function dailyActionLabel(customerName: string, outfitType: string): string {
  const first = (customerName || '').trim().split(/\s+/)[0] || 'Job';
  const garmentWords = (outfitType || '').replace(/\([^)]*\)/g, ' ').trim().split(/\s+/).filter(Boolean);
  let garment = '';
  for (const word of garmentWords) {
    const next = garment ? `${garment} ${word}` : word;
    if (next.length > 14) break;
    garment = next;
  }
  if (!garment && garmentWords[0]) garment = garmentWords[0].slice(0, 13) + '…';
  const name = first.length > 12 ? first.slice(0, 11) + '…' : first;
  return garment ? `${name} · ${garment}` : name;
}

// Job ids are uuids, but encode any id safely: keep [A-Za-z0-9], escape the
// rest as _XX (hex of the UTF-8 bytes via encodeURIComponent). Reversible.
export function dailyActionIdentifier(jobId: string): string {
  const encoded = encodeURIComponent(jobId).replace(/_/g, '%5F').replace(/%/g, '_');
  return `${DAILY_ACTION_PREFIX}${encoded}`;
}

export function jobIdFromDailyAction(actionIdentifier: string | null | undefined): string | null {
  if (!actionIdentifier || !actionIdentifier.startsWith(DAILY_ACTION_PREFIX)) return null;
  const encoded = actionIdentifier.slice(DAILY_ACTION_PREFIX.length);
  if (!encoded) return null;
  try {
    return decodeURIComponent(encoded.replace(/_/g, '%')) || null;
  } catch {
    return null;
  }
}

export interface DailyActionCategory {
  /** No ':' or '-' — expo-notifications warns categories break with them. */
  categoryId: string;
  actions: { identifier: string; buttonTitle: string; options: { opensAppToForeground: true } }[];
  topJobIds: string[];
}

/** Build the category for the digest's top jobs (max 3, deduped). */
export function buildDailyActionCategory(
  topJobs: { id: string; customerName: string; outfitType: string }[]
): DailyActionCategory | null {
  const seen = new Set<string>();
  const top = topJobs.filter((j) => j.id && !seen.has(j.id) && seen.add(j.id)).slice(0, DAILY_ACTION_MAX);
  if (top.length === 0) return null;
  const actions = top.map((job) => ({
    identifier: dailyActionIdentifier(job.id),
    buttonTitle: dailyActionLabel(job.customerName, job.outfitType),
    options: { opensAppToForeground: true as const },
  }));
  const fingerprint = actions.map((a) => `${a.identifier}=${a.buttonTitle}`).join('|');
  return {
    categoryId: `${DAILY_CATEGORY_PREFIX}${shortHash(fingerprint)}`,
    actions,
    topJobIds: top.map((j) => j.id),
  };
}

/**
 * Digest identifier carries the content fingerprint: when the top jobs or
 * pending count change, reconcile cancels the stale digest and schedules a
 * fresh one (body + buttons together) instead of leaving old buttons on a
 * notification whose body no longer matches.
 */
export function dailyDigestIdentifier(
  dateKey: string,
  category: DailyActionCategory | null,
  pendingCount: number
): string {
  const fingerprint = shortHash(`${category?.categoryId ?? 'none'}|${pendingCount}`);
  return `digest:daily:${dateKey}:${fingerprint}`;
}

/** Our categories that are no longer wanted and safe to delete. */
export function staleDailyCategories(
  existingCategoryIds: string[],
  keepCategoryIds: Iterable<string>
): string[] {
  const keep = new Set(keepCategoryIds);
  return existingCategoryIds.filter(
    (id) => id.startsWith(DAILY_CATEGORY_PREFIX) && !keep.has(id)
  );
}

export type NotificationTarget =
  | { kind: 'job'; jobId: string }
  | { kind: 'jobs' }
  | { kind: 'note'; noteId: string };

/**
 * Where a notification tap lands. A daily action button opens its job
 * (Jobs, expanded); a body tap (DEFAULT action, or no action id from older
 * builds) follows the payload: digest → Jobs, single job (boost/custom) →
 * that job expanded, note → Scratch Pad. Unknown action ids (e.g. a future
 * dismiss action) navigate nowhere.
 */
export function resolveNotificationTarget(
  data: Record<string, unknown> | null | undefined,
  actionIdentifier?: string | null,
  defaultActionIdentifier?: string
): NotificationTarget | null {
  const actionJobId = jobIdFromDailyAction(actionIdentifier);
  if (actionJobId) return { kind: 'job', jobId: actionJobId };
  if (
    actionIdentifier &&
    defaultActionIdentifier &&
    actionIdentifier !== defaultActionIdentifier
  ) {
    return null;
  }
  if (!data) return null;
  if (data.type === 'job_group') return { kind: 'jobs' };
  if (typeof data.jobId === 'string' && data.jobId) return { kind: 'job', jobId: data.jobId };
  if (typeof data.noteId === 'string' && data.noteId) return { kind: 'note', noteId: data.noteId };
  return null;
}
