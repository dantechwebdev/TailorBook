import { Job, JobReminder, ScratchNote } from '../types';
import { ALL_PRESETS, DEFAULT_REMINDER_HOUR } from './notifications/presets';
import { DEFAULT_REMINDER_MINUTES } from './notifications/reminderLogic';
import type { ScheduleReminderInput, ScheduleReminderResult, ReconcileReport } from './notifications/reminderEngine';
import type { NotificationPermissionState, NotificationStatus, ScheduleOutcome } from './notifications/scheduler';

export const REMINDER_PRESETS = ALL_PRESETS;
export { DEFAULT_REMINDER_HOUR };
export type { ScheduleReminderInput, ScheduleReminderResult, ReconcileReport, NotificationPermissionState, NotificationStatus, ScheduleOutcome };

export function getDefaultReminderMinutes(): number[] { return [...DEFAULT_REMINDER_MINUTES]; }
export async function requestNotificationPermissions(): Promise<boolean> { return false; }
export async function requestNotificationPermissionState(): Promise<NotificationPermissionState> {
  return { status: 'unsupported', granted: false, canAskAgain: false, androidImportance: null };
}
export async function getNotificationStatus(): Promise<NotificationStatus> {
  return { status: 'unsupported', granted: false, canAskAgain: false, androidImportance: null, channelImportance: null, channelMuted: false, channelSound: null, scheduledCount: 0, exactAlarmNote: null };
}
export async function sendTestNotification(): Promise<ScheduleOutcome & { fireAt: Date }> {
  return { identifier: null, status: 'unsupported', fireAt: new Date(Date.now() + 10000) };
}
export async function openNotificationSettings(): Promise<void> {}
export async function openExactAlarmSettings(): Promise<void> {}
export async function cancelAllTailorBookNotifications(): Promise<void> {}
export function addNotificationResponseListener(_handler: (jobId: string) => void): { remove: () => void } { return { remove: () => {} }; }
export async function scheduleJobReminder(input: ScheduleReminderInput): Promise<ScheduleReminderResult> {
  return { scheduledAt: input.specificDate ?? new Date(), identifier: null, status: 'unsupported', catchUp: false };
}
export async function cancelJobReminder(_reminder: JobReminder): Promise<void> {}
export async function cancelAllJobNotifications(_jobId: string): Promise<void> {}
export async function rescheduleJobReminder(_reminder: JobReminder, _job: Job): Promise<ScheduleReminderResult | null> { return null; }
export async function startOrExtendRecurringOverdue(_job: Job): Promise<number> { return 0; }
export async function stopRecurringOverdue(_jobId: string): Promise<void> {}
export async function reconcileReminders(_jobs: Job[], _reminders: JobReminder[], _scratchNotes: ScratchNote[] = []): Promise<ReconcileReport> {
  return { scheduled: 0, alreadyScheduled: 0, orphansCancelled: 0, failed: 0, permissionDenied: false };
}
export async function scheduleScratchReminder(_noteId: string, _scheduledAt: Date, _text: string): Promise<string | null> { return null; }
export async function scheduleScratchReminderDetailed(_noteId: string, _scheduledAt: Date, _text: string): Promise<ScheduleOutcome> {
  return { identifier: null, status: 'unsupported' };
}
export async function cancelScratchReminder(_identifier: string): Promise<void> {}
export async function clearBadge(): Promise<void> {}
export async function getLastNotificationResponse(): Promise<string | null> { return null; }
