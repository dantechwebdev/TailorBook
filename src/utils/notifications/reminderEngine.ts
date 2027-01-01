import { differenceInCalendarDays } from 'date-fns';
import { Job, JobReminder, ScratchNote } from '../../types';
import { scheduleAt, cancel, cancelByPrefix, getAllScheduled, syncDailyActionCategories, NotificationContent, ScheduleStatus } from './scheduler';
import { getFirstName } from '../helpers';
import { activeBoosts, digestLines, isPendingJob, parseDeliveryDateTime, pendingByDelivery, planBoostTimes, deliveryDayLabel, deliveryTimeLabel, dailyAlertAllowed, DailyAlertPrefs, parseWorkDays } from '../jobModel';
import { ALL_PRESETS, DEFAULT_REMINDER_HOUR } from './presets';
import {
  DEFAULT_REMINDER_MINUTES,
  DEFAULT_REMINDER_PREFS,
  DailyActionCategory,
  buildDailyActionCategory,
  dailyDigestIdentifier,
  ReminderFrequency,
  ReminderPrefs,
  adjustReminderTime,
  alertIdentifier,
  groupAlertSlots,
  computeReminderDate,
  overdueIdentifier,
  overduePrefix,
  parseDeliveryDate,
  planJobAlerts,
  planOverdueDates,
  planReconcile,
  reminderIdentifier,
  scratchIdentifier,
} from './reminderLogic';

function relativeDueText(deliveryDateIso: string): string {
  const days = differenceInCalendarDays(parseDeliveryDate(deliveryDateIso), new Date());
  if (days < 0) return `was due ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} ago`;
  if (days === 0) return 'is due today';
  if (days === 1) return 'is due tomorrow';
  return `is due in ${days} days`;
}

function jobReminderContent(job: Job, label: string) {
  const name = getFirstName(job.customerName);
  const due = relativeDueText(job.deliveryDate);
  const body = label
    ? `${name}'s ${job.outfitType.toLowerCase()} ${due} — ${label}`
    : `${name}'s ${job.outfitType.toLowerCase()} ${due}.`;
  return {
    title: `${name}'s ${job.outfitType}`,
    body,
    data: { jobId: job.id, type: 'job_reminder' },
  };
}

function jobAlertContent(job: Job, kind: 'start' | 'complete' | 'overdue') {
  const name = getFirstName(job.customerName);
  const due = relativeDueText(job.deliveryDate);
  const garment = job.outfitType.toLowerCase();
  if (kind === 'overdue') {
    return {
      title: `Finish ${name}'s ${garment} — overdue`,
      body: `${name}'s ${garment} ${due} and is still ${job.status.toLowerCase()}. Time to complete it.`,
      data: { jobId: job.id, type: 'job_alert' },
    };
  }
  if (kind === 'start') {
    const dueDay = parseDeliveryDate(job.deliveryDate).toLocaleDateString('en-NG', {
      weekday: 'short',
    });
    return {
      title: `${name}'s ${garment} — due ${dueDay}, not started yet`,
      body:
        job.status === 'Pending'
          ? `Start today? ${name} will come for it ${due.replace('is ', '')}. Don't let it surprise you.`
          : `Cutting is next. ${name}'s ${garment} ${due}.`,
      data: { jobId: job.id, type: 'job_alert' },
    };
  }
  return {
    title: `Complete ${name}'s ${garment}`,
    body: `${name}'s ${garment} ${due} — it's ${job.status.toLowerCase()}, keep it moving to ready.`,
    data: { jobId: job.id, type: 'job_alert' },
  };
}

function overdueContent(job: Job) {
  const name = getFirstName(job.customerName);
  return {
    title: `${name}'s ${job.outfitType} is overdue`,
    body:
      job.status === 'Ready'
        ? `${name} hasn't collected their ${job.outfitType.toLowerCase()} yet. Worth a follow-up message.`
        : `Still in progress and past its delivery date. Update the status once it's ready.`,
    data: { jobId: job.id, type: 'overdue' },
  };
}

export function getDefaultReminderMinutes(): number[] {
  return [...DEFAULT_REMINDER_MINUTES];
}

export interface ScheduleReminderInput {
  reminderId: string;
  job: Job;
  label: string;
  minutesBeforeDelivery?: number;
  specificDate?: Date;
}

export interface ScheduleReminderResult {
  /** Actual fire time the OS was asked for (catch-up adjusted). */
  scheduledAt: Date;
  identifier: string | null;
  status: ScheduleStatus;
  catchUp: boolean;
  error?: string;
}

export async function scheduleJobReminder(
  input: ScheduleReminderInput
): Promise<ScheduleReminderResult> {
  const { reminderId, job, label, minutesBeforeDelivery, specificDate } = input;
  const identifier = reminderIdentifier(job.id, reminderId);
  const delivery = parseDeliveryDate(job.deliveryDate);
  const wanted =
    specificDate ?? computeReminderDate(delivery, minutesBeforeDelivery ?? 0);
  const adjusted = adjustReminderTime(wanted, delivery, new Date());
  if (!adjusted) {
    return { scheduledAt: wanted, identifier: null, status: 'past', catchUp: false };
  }
  const outcome = await scheduleAt(identifier, jobReminderContent(job, label), adjusted.fireAt);
  return {
    scheduledAt: adjusted.fireAt,
    identifier: outcome.identifier,
    status: outcome.status,
    catchUp: adjusted.catchUp,
    error: outcome.error,
  };
}

export async function cancelJobReminder(reminder: JobReminder): Promise<void> {
  if (reminder.isRecurringOverdue) {
    await cancelByPrefix(overduePrefix(reminder.jobId));
    return;
  }
  await cancel(reminderIdentifier(reminder.jobId, reminder.id));
}

export async function cancelAllJobNotifications(jobId: string): Promise<void> {
  await cancelByPrefix(`job:${jobId}:`);
}

export async function rescheduleJobReminder(
  reminder: JobReminder,
  job: Job
): Promise<ScheduleReminderResult | null> {
  if (reminder.minutesBeforeDelivery === undefined) return null;
  // Same identifier: scheduling replaces the OS copy, no cancel-first gap
  // where a crash would leave the reminder unscheduled.
  return scheduleJobReminder({
    reminderId: reminder.id,
    job,
    label: reminder.label,
    minutesBeforeDelivery: reminder.minutesBeforeDelivery,
  });
}

export async function startOrExtendRecurringOverdue(job: Job): Promise<number> {
  const prefix = overduePrefix(job.id);
  await cancelByPrefix(prefix);
  const dates = planOverdueDates(parseDeliveryDate(job.deliveryDate), new Date());
  const outcomes = await Promise.all(
    dates.map((date, i) => scheduleAt(overdueIdentifier(job.id, i), overdueContent(job), date))
  );
  return outcomes.filter((o) => o.status === 'scheduled').length;
}

export async function stopRecurringOverdue(jobId: string): Promise<void> {
  await cancelByPrefix(overduePrefix(jobId));
}

export interface ReconcileReport {
  scheduled: number;
  alreadyScheduled: number;
  orphansCancelled: number;
  failed: number;
  permissionDenied: boolean;
}

interface DesiredEntry {
  identifier: string;
  fireAt: Date;
  content: NotificationContent;
}

/**
 * Repair the OS schedule so it matches the record book: schedule missing
 * reminders, reschedule stale times, cancel orphans (delivered/deleted
 * jobs, removed reminders). Runs on launch and every foreground return,
 * so granting permission in system settings self-heals on return.
 */
export async function reconcileReminders(
  jobs: Job[],
  reminders: JobReminder[],
  scratchNotes: ScratchNote[] = [],
  prefs: ReminderPrefs = DEFAULT_REMINDER_PREFS,
  options: { boosts?: unknown; daily?: Partial<DailyAlertPrefs> } = {}
): Promise<ReconcileReport> {
  const now = new Date();
  const jobsById = new Map(jobs.map((j) => [j.id, j]));
  const desired: DesiredEntry[] = [];
  const dailyCategories = new Map<string, DailyActionCategory>();
  const pending = pendingByDelivery(jobs);

  // ONE default reminder: daily morning alert, all pending jobs in
  // delivery order, popup shows top 3 + "+N more", tap lands on Jobs.
  // Scheduled 14 days ahead; reconcile on launch/foreground refreshes it.
  if (pending.length > 0) {
    for (let offset = 0; offset < 14; offset++) {
      const fireAt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, prefs.morningHour, 0, 0, 0);
      if (fireAt.getTime() <= now.getTime()) continue;
      // Off / paused / non-working day: no daily alert. Explicit boosts
      // below still fire — the tailor asked for those by name.
      const daily: DailyAlertPrefs = {
        enabled: options.daily?.enabled !== false,
        pauseUntil: options.daily?.pauseUntil ?? null,
        workDays: options.daily?.workDays ?? parseWorkDays(undefined),
      };
      if (!dailyAlertAllowed(fireAt, daily)) continue;
      const digest = digestLines(pending, fireAt);
      // Top-3 jobs as action buttons ("Ada · Agbada" → that job expanded);
      // body tap still opens Jobs. Category name is derived from these
      // exact jobs, refreshed on every reconcile below.
      const category = buildDailyActionCategory(digest.top);
      if (category) dailyCategories.set(category.categoryId, category);
      desired.push({
        identifier: dailyDigestIdentifier(
          `${fireAt.getFullYear()}-${String(fireAt.getMonth() + 1).padStart(2, '0')}-${String(fireAt.getDate()).padStart(2, '0')}`,
          category,
          pending.length
        ),
        fireAt,
        content: {
          title: digest.title,
          body: digest.body,
          data: { type: 'job_group', jobIds: pending.map((j) => j.id), topJobIds: category?.topJobIds ?? [] },
          ...(category ? { categoryIdentifier: category.categoryId } : {}),
        },
      });
    }
  }

  // Boosts: particular jobs, frequency for THAT DAY alone; stale boosts
  // (yesterday) are dropped, resetting to the daily default.
  const boosts = activeBoosts(options.boosts, now);
  for (const [jobId, boost] of Object.entries(boosts)) {
    const job = jobsById.get(jobId);
    if (!job || !isPendingJob(job.status)) continue;
    const name = getFirstName(job.customerName);
    for (const fireAt of planBoostTimes(boost.frequency, now, prefs.quietStart, prefs.quietEnd)) {
      desired.push({
        identifier: `job:${job.id}:boost:${fireAt.toISOString()}`,
        fireAt,
        content: {
          title: `${name}'s ${job.outfitType.toLowerCase()} — ${deliveryDayLabel(job.deliveryDate, now)}`,
          body: `Delivery ${deliveryTimeLabel(job.deliveryDate)} · ${job.deliveryType === 'waybill' ? 'Waybill' : 'Pickup'}. Boosted for today.`,
          data: { jobId: job.id, type: 'job_alert' },
        },
      });
    }
  }

  // Custom one-off reminders the tailor added themselves still fire;
  // old fixed defaults / recurring-overdue rows are superseded.
  for (const reminder of reminders) {
    const job = jobsById.get(reminder.jobId);
    if (!job || !isPendingJob(job.status)) continue;
    if (reminder.isRecurringOverdue) continue;
    if (reminder.minutesBeforeDelivery !== undefined && DEFAULT_REMINDER_MINUTES.includes(reminder.minutesBeforeDelivery)) continue;
    const wanted = new Date(reminder.scheduledAt);
    if (Number.isNaN(wanted.getTime())) continue;
    const adjusted = adjustReminderTime(wanted, parseDeliveryDate(job.deliveryDate), now);
    if (!adjusted) continue;
    desired.push({ identifier: reminderIdentifier(job.id, reminder.id), fireAt: adjusted.fireAt, content: jobReminderContent(job, reminder.label) });
  }

  for (const note of scratchNotes) {
    if (note.isDone || !note.reminderAt) continue;
    const fireAt = new Date(note.reminderAt);
    if (Number.isNaN(fireAt.getTime()) || fireAt.getTime() <= now.getTime()) continue;
    desired.push({ identifier: scratchIdentifier(note.id), fireAt, content: { title: 'Notes reminder', body: note.text.length > 80 ? note.text.slice(0, 77) + '…' : note.text, data: { noteId: note.id, type: 'scratch' } } });
  }

  const scheduled = await getAllScheduled();
  const plan = planReconcile(desired, scheduled);
  const desiredById = new Map(desired.map((d) => [d.identifier, d]));
  await Promise.all(plan.toCancel.map((id) => cancel(id)));
  // Register action-button categories before scheduling anything that
  // references them; delete stale ones the kept schedule no longer uses.
  // Unsupported (web/API missing): strip the reference and send the plain
  // digest — no dead buttons, body tap still opens Jobs.
  const cancelling = new Set(plan.toCancel);
  const keepCategoryIds = scheduled
    .filter((entry) => !cancelling.has(entry.identifier) && entry.categoryIdentifier)
    .map((entry) => entry.categoryIdentifier as string);
  const categoriesReady = await syncDailyActionCategories(
    [...dailyCategories.values()],
    keepCategoryIds
  );
  if (!categoriesReady) {
    for (const entry of desired) delete entry.content.categoryIdentifier;
  }
  const outcomes = await Promise.all(plan.toSchedule.map((entry) => {
    const full = desiredById.get(entry.identifier)!;
    return scheduleAt(entry.identifier, full.content, entry.fireAt);
  }));
  return {
    scheduled: outcomes.filter((o) => o.status === 'scheduled').length,
    alreadyScheduled: plan.alreadyScheduled.length,
    orphansCancelled: plan.toCancel.length,
    failed: outcomes.filter((o) => o.status !== 'scheduled').length,
    permissionDenied: outcomes.some((o) => o.status === 'permission-denied'),
  };
}

export { ALL_PRESETS as REMINDER_PRESETS, DEFAULT_REMINDER_HOUR };
