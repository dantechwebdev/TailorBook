// Pure reminder-scheduling logic. No React Native / expo imports, so every
// rule here is unit-tested in Node (test/notifications.test.mjs).

export const JOB_REMINDERS_CHANNEL_ID = 'job-reminders';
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
  return identifier.startsWith('job:') || identifier.startsWith('scratch:');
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
