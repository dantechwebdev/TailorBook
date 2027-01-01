import { Platform } from 'react-native';
import { Job, JobReminder, ScratchNote } from '../types';
import { ALL_PRESETS, DEFAULT_REMINDER_HOUR } from './notifications/presets';
import { DEFAULT_REMINDER_MINUTES, ReminderFrequency, ReminderPrefs } from './notifications/reminderLogic';
import type {
  ScheduleReminderInput,
  ScheduleReminderResult,
  ReconcileReport,
} from './notifications/reminderEngine';
import type {
  NotificationPermissionState,
  NotificationStatus,
  ScheduleOutcome,
} from './notifications/scheduler';

export const REMINDER_PRESETS = ALL_PRESETS;
export { DEFAULT_REMINDER_HOUR };
export type {
  ScheduleReminderInput,
  ScheduleReminderResult,
  ReconcileReport,
  NotificationPermissionState,
  NotificationStatus,
  ScheduleOutcome,
};

const isWeb = Platform.OS === 'web';
const scheduler = () => require('./notifications/scheduler');
const engine = () => require('./notifications/reminderEngine');

export function getDefaultReminderMinutes(): number[] {
  return [...DEFAULT_REMINDER_MINUTES];
}

export async function requestNotificationPermissions(): Promise<boolean> {
  if (isWeb) return false;
  return scheduler().requestNotificationPermissions();
}

export async function requestNotificationPermissionState(): Promise<NotificationPermissionState> {
  if (isWeb) {
    return { status: 'unsupported', granted: false, canAskAgain: false, androidImportance: null };
  }
  return scheduler().requestNotificationPermissionState();
}

export async function getNotificationStatus(): Promise<NotificationStatus> {
  if (isWeb) {
    return {
      status: 'unsupported',
      granted: false,
      canAskAgain: false,
      androidImportance: null,
      channelImportance: null,
      channelMuted: false,
      channelSound: null,
      scheduledCount: 0,
      exactAlarmNote: null,
    };
  }
  return scheduler().getNotificationStatus();
}

export async function sendTestNotification(): Promise<ScheduleOutcome & { fireAt: Date }> {
  if (isWeb) {
    return { identifier: null, status: 'unsupported', fireAt: new Date(Date.now() + 10000) };
  }
  return scheduler().sendTestNotification();
}

export async function openNotificationSettings(): Promise<void> {
  if (isWeb) return;
  return scheduler().openNotificationSettings();
}

export async function openExactAlarmSettings(): Promise<void> {
  if (isWeb) return;
  return scheduler().openExactAlarmSettings();
}

export async function cancelAllTailorBookNotifications(): Promise<void> {
  if (isWeb) return;
  return scheduler().cancelAllTailorBookNotifications();
}

export function addNotificationResponseListener(
  handler: (target: any) => void
): { remove: () => void } {
  if (isWeb) return { remove: () => {} };
  return scheduler().addNotificationResponseListener(handler);
}

export async function scheduleJobReminder(
  input: ScheduleReminderInput
): Promise<ScheduleReminderResult> {
  if (isWeb) {
    return {
      scheduledAt: input.specificDate ?? new Date(),
      identifier: null,
      status: 'unsupported',
      catchUp: false,
    };
  }
  return engine().scheduleJobReminder(input);
}

export async function cancelJobReminder(reminder: JobReminder): Promise<void> {
  if (isWeb) return;
  return engine().cancelJobReminder(reminder);
}

export async function cancelAllJobNotifications(jobId: string): Promise<void> {
  if (isWeb) return;
  return engine().cancelAllJobNotifications(jobId);
}

export async function rescheduleJobReminder(
  reminder: JobReminder,
  job: Job
): Promise<ScheduleReminderResult | null> {
  if (isWeb) return null;
  return engine().rescheduleJobReminder(reminder, job);
}

export async function startOrExtendRecurringOverdue(job: Job): Promise<number> {
  if (isWeb) return 0;
  return engine().startOrExtendRecurringOverdue(job);
}

export async function stopRecurringOverdue(jobId: string): Promise<void> {
  if (isWeb) return;
  return engine().stopRecurringOverdue(jobId);
}

export async function reconcileReminders(
  jobs: Job[],
  reminders: JobReminder[],
  scratchNotes: ScratchNote[] = [],
  prefs?: ReminderPrefs,
  options?: { boosts?: unknown; daily?: { enabled: boolean; pauseUntil: string | null; workDays: string[] } }
): Promise<ReconcileReport> {
  if (isWeb) {
    return { scheduled: 0, alreadyScheduled: 0, orphansCancelled: 0, failed: 0, permissionDenied: false };
  }
  return engine().reconcileReminders(jobs, reminders, scratchNotes, prefs, options);
}

export async function scheduleScratchReminder(
  noteId: string,
  scheduledAt: Date,
  text: string
): Promise<any> {
  if (isWeb) return null;
  const mod = require('./notifications/scratchReminders');
  return mod.scheduleScratchReminder(noteId, scheduledAt, text);
}

export async function scheduleScratchReminderDetailed(
  noteId: string,
  scheduledAt: Date,
  text: string
): Promise<ScheduleOutcome> {
  if (isWeb) return { identifier: null, status: 'unsupported' };
  const mod = require('./notifications/scratchReminders');
  return mod.scheduleScratchReminderDetailed(noteId, scheduledAt, text);
}

export async function cancelScratchReminder(identifier: string): Promise<void> {
  if (isWeb) return;
  const mod = require('./notifications/scratchReminders');
  return mod.cancelScratchReminder(identifier);
}

export async function getLastNotificationResponse(): Promise<any> {
  if (isWeb) return null;
  return scheduler().getLastNotificationResponse();
}

export async function clearBadge(): Promise<void> {
  if (isWeb) return;
  return scheduler().clearBadge();
}
