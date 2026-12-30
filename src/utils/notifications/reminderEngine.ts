import { differenceInCalendarDays } from 'date-fns';
import { Job, JobReminder, ScratchNote } from '../../types';
import { scheduleAt, cancel, cancelByPrefix, getAllScheduled, ScheduleStatus } from './scheduler';
import { getFirstName } from '../helpers';
import { ALL_PRESETS, DEFAULT_REMINDER_HOUR } from './presets';
import {
  DEFAULT_REMINDER_MINUTES,
  adjustReminderTime,
  computeReminderDate,
  overdueIdentifier,
  overduePrefix,
  parseDeliveryDate,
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
  content: { title: string; body: string; data?: Record<string, unknown> };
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
  scratchNotes: ScratchNote[] = []
): Promise<ReconcileReport> {
  const now = new Date();
  const jobsById = new Map(jobs.map((j) => [j.id, j]));
  const desired: DesiredEntry[] = [];

  for (const reminder of reminders) {
    const job = jobsById.get(reminder.jobId);
    if (!job || job.status === 'Delivered') continue;
    if (reminder.isRecurringOverdue) {
      if (job.status === 'Ready') continue;
      planOverdueDates(parseDeliveryDate(job.deliveryDate), now).forEach((date, i) => {
        desired.push({
          identifier: overdueIdentifier(job.id, i),
          fireAt: date,
          content: overdueContent(job),
        });
      });
      continue;
    }
    const wanted = new Date(reminder.scheduledAt);
    if (Number.isNaN(wanted.getTime())) continue;
    const adjusted = adjustReminderTime(wanted, parseDeliveryDate(job.deliveryDate), now);
    if (!adjusted) continue;
    desired.push({
      identifier: reminderIdentifier(job.id, reminder.id),
      fireAt: adjusted.fireAt,
      content: jobReminderContent(job, reminder.label),
    });
  }

  for (const note of scratchNotes) {
    if (note.isDone || !note.reminderAt) continue;
    const fireAt = new Date(note.reminderAt);
    if (Number.isNaN(fireAt.getTime()) || fireAt.getTime() <= now.getTime()) continue;
    desired.push({
      identifier: scratchIdentifier(note.id),
      fireAt,
      content: {
        title: '📝 Scratch Pad Reminder',
        body: note.text.length > 80 ? note.text.slice(0, 77) + '…' : note.text,
        data: { noteId: note.id, type: 'scratch' },
      },
    });
  }

  const scheduled = await getAllScheduled();
  const plan = planReconcile(desired, scheduled);
  const desiredById = new Map(desired.map((d) => [d.identifier, d]));

  await Promise.all(plan.toCancel.map((id) => cancel(id)));
  const outcomes = await Promise.all(
    plan.toSchedule.map((entry) => {
      const full = desiredById.get(entry.identifier)!;
      return scheduleAt(entry.identifier, full.content, entry.fireAt);
    })
  );

  return {
    scheduled: outcomes.filter((o) => o.status === 'scheduled').length,
    alreadyScheduled: plan.alreadyScheduled.length,
    orphansCancelled: plan.toCancel.length,
    failed: outcomes.filter((o) => o.status !== 'scheduled').length,
    permissionDenied: outcomes.some((o) => o.status === 'permission-denied'),
  };
}

export { ALL_PRESETS as REMINDER_PRESETS, DEFAULT_REMINDER_HOUR };
