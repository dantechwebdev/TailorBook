import type { NotificationContent, NotificationPermissionState, NotificationStatus, ScheduleOutcome } from './scheduler';

export const JOB_REMINDERS_CHANNEL_ID = 'job-reminders';
export type { NotificationContent, NotificationPermissionState, NotificationStatus, ScheduleOutcome };
export function ensureAndroidChannel(): Promise<void> { return Promise.resolve(); }
export async function getNotificationPermissionState(): Promise<NotificationPermissionState> {
  return { status: 'unsupported', granted: false, canAskAgain: false, androidImportance: null };
}
export async function requestNotificationPermissionState(): Promise<NotificationPermissionState> {
  return getNotificationPermissionState();
}
export async function requestNotificationPermissions(): Promise<boolean> { return false; }
export async function scheduleAt(_identifier: string, _content: NotificationContent, _date: Date): Promise<ScheduleOutcome> {
  return { identifier: null, status: 'unsupported' };
}
export async function cancel(_identifier: string): Promise<void> {}
export async function cancelByPrefix(_prefix: string): Promise<void> {}
export async function cancelAllTailorBookNotifications(): Promise<void> {}
export async function getAllScheduled(): Promise<Array<{ identifier: string; triggerDateMs: number | null; categoryIdentifier: string | null }>> { return []; }
/** Web has no notification categories: callers fall back to the plain digest. */
export async function syncDailyActionCategories(_categories: unknown[], _keepCategoryIds: string[] = []): Promise<boolean> { return false; }
export async function getNotificationStatus(): Promise<NotificationStatus> {
  return { status: 'unsupported', granted: false, canAskAgain: false, androidImportance: null, channelImportance: null, channelMuted: false, channelSound: null, scheduledCount: 0, exactAlarmNote: null };
}
export async function sendTestNotification(): Promise<ScheduleOutcome & { fireAt: Date }> {
  return { identifier: null, status: 'unsupported', fireAt: new Date(Date.now() + 10000) };
}
export async function openNotificationSettings(): Promise<void> {}
export async function openExactAlarmSettings(): Promise<void> {}
export function addNotificationResponseListener(_handler: (jobId: string) => void): { remove: () => void } { return { remove: () => {} }; }
export async function clearBadge(): Promise<void> {}
export async function getLastNotificationResponse(): Promise<string | null> { return null; }
