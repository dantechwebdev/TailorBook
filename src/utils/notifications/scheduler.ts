import { Linking, Platform } from 'react-native';
import {
  DailyActionCategory,
  JOB_REMINDERS_CHANNEL_ID,
  LEGACY_JOB_REMINDERS_CHANNEL_ID,
  NotificationTarget,
  TEST_IDENTIFIER_PREFIX,
  buildDateTrigger,
  isTailorBookIdentifier,
  resolveNotificationTarget,
  staleDailyCategories,
} from './reminderLogic';

let Notifications: typeof import('expo-notifications') | null = null;

if (Platform.OS !== 'web') {
  try {
    Notifications = require('expo-notifications');
  } catch {}
}

if (Notifications) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
}

export { JOB_REMINDERS_CHANNEL_ID };

export type ScheduleStatus =
  | 'scheduled'
  | 'permission-denied'
  | 'past'
  | 'disabled'
  | 'unsupported'
  | 'error';

export interface ScheduleOutcome {
  identifier: string | null;
  status: ScheduleStatus;
  error?: string;
}

export interface NotificationPermissionState {
  status: 'granted' | 'denied' | 'undetermined' | 'unsupported';
  granted: boolean;
  canAskAgain: boolean;
  /** Android: app-level notification importance (0 unknown … 7 max); null elsewhere. */
  androidImportance: number | null;
}

export interface NotificationStatus extends NotificationPermissionState {
  /** Android channel importance as the OS currently has it; null on iOS/web. */
  channelImportance: number | null;
  /** True when the Android channel is muted/low enough to not alert. */
  channelMuted: boolean;
  channelSound: string | null;
  /** Reminders the OS actually holds for TailorBook right now. */
  scheduledCount: number;
  /** Android 12+ exact-alarm access cannot be read from JS; see openExactAlarmSettings. */
  exactAlarmNote: string | null;
}

let channelReady: Promise<void> | null = null;

export function ensureAndroidChannel(): Promise<void> {
  if (!Notifications || Platform.OS !== 'android') return Promise.resolve();
  if (!channelReady) {
    channelReady = (async () => {
      // Retire the v1 channel: its importance may have been lowered by the
      // phone or user and Android will never let the app raise it again.
      try {
        await Notifications.deleteNotificationChannelAsync(LEGACY_JOB_REMINDERS_CHANNEL_ID);
      } catch {}
      await Notifications.setNotificationChannelAsync(JOB_REMINDERS_CHANNEL_ID, {
        name: 'Job alerts',
        // MAX = heads-up alert with sound + vibration, like a message.
        importance: Notifications.AndroidImportance.MAX,
        sound: 'default',
        enableVibrate: true,
        vibrationPattern: [0, 300, 200, 300],
        enableLights: true,
        lightColor: '#F5A623',
        showBadge: true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        description: 'Alerts to start and complete pending jobs',
      });
    })()
      .then(() => undefined)
      .catch(() => {
        channelReady = null;
      });
  }
  return channelReady;
}

export async function getNotificationPermissionState(): Promise<NotificationPermissionState> {
  if (!Notifications) {
    return { status: 'unsupported', granted: false, canAskAgain: false, androidImportance: null };
  }
  await ensureAndroidChannel();
  const perm = await Notifications.getPermissionsAsync();
  return {
    status: perm.status,
    granted: perm.granted ?? perm.status === 'granted',
    canAskAgain: perm.canAskAgain,
    androidImportance: perm.android?.importance ?? null,
  };
}

/**
 * Ask for notification permission. Call at a moment the tailor understands
 * (after onboarding, when enabling reminders, test button) — not cold boot.
 * If already denied with canAskAgain=false the OS shows no dialog; callers
 * should offer openNotificationSettings() instead.
 */
export async function requestNotificationPermissionState(): Promise<NotificationPermissionState> {
  if (!Notifications) return getNotificationPermissionState();
  await ensureAndroidChannel();
  const existing = await getNotificationPermissionState();
  if (existing.granted || !existing.canAskAgain) return existing;
  const perm = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowBadge: true, allowSound: true },
  });
  return {
    status: perm.status,
    granted: perm.granted ?? perm.status === 'granted',
    canAskAgain: perm.canAskAgain,
    androidImportance: perm.android?.importance ?? null,
  };
}

export async function requestNotificationPermissions(): Promise<boolean> {
  return (await requestNotificationPermissionState()).granted;
}

/**
 * Schedule one notification and VERIFY the OS holds it. Never prompts for
 * permission as a side effect (that made every save a possible prompt and
 * hid denial inside a null). Callers get an explicit status.
 * Scheduling with an existing identifier replaces the OS copy.
 */
export interface NotificationContent {
  title: string;
  body: string;
  data?: Record<string, unknown>;
  /** expo-notifications category whose action buttons this alert shows. */
  categoryIdentifier?: string;
}

export async function scheduleAt(
  identifier: string,
  content: NotificationContent,
  date: Date
): Promise<ScheduleOutcome> {
  if (!Notifications) return { identifier: null, status: 'unsupported' };
  if (date.getTime() <= Date.now()) return { identifier: null, status: 'past' };
  const permission = await getNotificationPermissionState();
  if (!permission.granted) return { identifier: null, status: 'permission-denied' };
  try {
    await ensureAndroidChannel();
    await Notifications.scheduleNotificationAsync({
      identifier,
      content: {
        title: content.title,
        body: content.body,
        data: content.data ?? {},
        ...(content.categoryIdentifier
          ? { categoryIdentifier: content.categoryIdentifier }
          : {}),
        sound: 'default',
        priority: Notifications.AndroidNotificationPriority.MAX,
        sticky: false,
        autoDismiss: true,
      },
      trigger: buildDateTrigger(date),
    });
    // Read back: a resolved promise is not proof the OS kept it
    // (iOS 64-pending limit, OEM restrictions, past-trigger pruning).
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    if (!scheduled.some((n) => n.identifier === identifier)) {
      return {
        identifier: null,
        status: 'error',
        error: 'The phone did not keep this reminder in its schedule.',
      };
    }
    return { identifier, status: 'scheduled' };
  } catch (e) {
    console.warn('notifications: failed to schedule "' + identifier + '"', e);
    return {
      identifier: null,
      status: 'error',
      error: e instanceof Error ? e.message : 'Scheduling failed on this phone.',
    };
  }
}

export async function cancel(identifier: string): Promise<void> {
  if (!Notifications) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(identifier);
  } catch {}
}

export async function cancelByPrefix(prefix: string): Promise<void> {
  if (!Notifications) return;
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const matches = scheduled.filter((n) => n.identifier.startsWith(prefix));
  await Promise.all(matches.map((n) => cancel(n.identifier)));
}

export async function cancelAllTailorBookNotifications(): Promise<void> {
  if (!Notifications) return;
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled
      .filter((n) => isTailorBookIdentifier(n.identifier) || n.identifier.startsWith(TEST_IDENTIFIER_PREFIX))
      .map((n) => cancel(n.identifier))
  );
}

export interface ScheduledEntry {
  identifier: string;
  triggerDateMs: number | null;
  categoryIdentifier: string | null;
}

export async function getAllScheduled(): Promise<ScheduledEntry[]> {
  if (!Notifications) return [];
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  return scheduled.map((n) => {
    const trigger: any = n.trigger as any;
    let triggerDateMs: number | null = null;
    if (trigger?.date != null) {
      const ms = typeof trigger.date === 'number' ? trigger.date : new Date(trigger.date).getTime();
      triggerDateMs = Number.isFinite(ms) ? ms : null;
    } else if (trigger?.value != null && typeof trigger.value === 'number') {
      triggerDateMs = trigger.value;
    }
    return { identifier: n.identifier, triggerDateMs, categoryIdentifier: (n.content as { categoryIdentifier?: string | null }).categoryIdentifier ?? null };
  });
}

export async function getNotificationStatus(): Promise<NotificationStatus> {
  const permission = await getNotificationPermissionState();
  let channelImportance: number | null = null;
  let channelSound: string | null = null;
  if (Notifications && Platform.OS === 'android') {
    await ensureAndroidChannel();
    try {
      const channel = await Notifications.getNotificationChannelAsync(JOB_REMINDERS_CHANNEL_ID);
      channelImportance = channel?.importance ?? null;
      channelSound = channel?.sound ?? null;
    } catch {}
  }
  const scheduled = await getAllScheduled();
  return {
    ...permission,
    channelImportance,
    // AndroidImportance: NONE=2, MIN=3, LOW=4 (no sound/heads-up), DEFAULT=5, HIGH=6.
    channelMuted: channelImportance != null && channelImportance < 6,
    channelSound,
    scheduledCount: scheduled.filter((n) => isTailorBookIdentifier(n.identifier)).length,
    exactAlarmNote:
      Platform.OS === 'android' && Number(Platform.Version) >= 31
        ? 'For reminders exactly on time, tap "Remind me exactly on time" below and allow it. Without it, your phone may deliver reminders late.'
        : null,
  };
}

/** Schedule a test notification ~10 seconds out; reports honestly. */
export async function sendTestNotification(): Promise<ScheduleOutcome & { fireAt: Date }> {
  const fireAt = new Date(Date.now() + 10 * 1000);
  const permission = await requestNotificationPermissionState();
  if (!permission.granted) {
    return { identifier: null, status: 'permission-denied', fireAt };
  }
  const outcome = await scheduleAt(
    `${TEST_IDENTIFIER_PREFIX}${Date.now()}`,
    {
      title: 'TailorBook test reminder',
      body: 'Notifications are firing on this phone. Your job reminders will arrive like this.',
      data: { type: 'test' },
    },
    fireAt
  );
  return { ...outcome, fireAt };
}

export async function openNotificationSettings(): Promise<void> {
  try {
    await Linking.openSettings();
  } catch {}
}

/**
 * Android 12+: open the system "Alarms & reminders" screen for this app so
 * the tailor can grant SCHEDULE_EXACT_ALARM (denied by default on Android
 * 14+ new installs). Falls back to app settings if the intent is refused.
 */
export async function openExactAlarmSettings(): Promise<void> {
  if (Platform.OS !== 'android') return openNotificationSettings();
  try {
    await Linking.sendIntent('android.settings.REQUEST_SCHEDULE_EXACT_ALARM', [
      { key: 'android.provider.extra.APP_PACKAGE', value: 'com.tailorbook.app' },
    ]);
  } catch {
    await openNotificationSettings();
  }
}

export type { NotificationTarget };

/**
 * Register the daily alert's action-button categories with the OS and
 * delete stale TailorBook categories (top jobs changed since). Categories
 * still referenced by a kept scheduled notification are preserved.
 * Returns false when categories are unsupported (web / API missing) so
 * callers schedule the plain digest — body tap still opens Jobs — rather
 * than pointing at a category the OS never registered.
 */
export async function syncDailyActionCategories(
  categories: DailyActionCategory[],
  keepCategoryIds: string[] = []
): Promise<boolean> {
  if (!Notifications) return false;
  try {
    for (const category of categories) {
      await Notifications.setNotificationCategoryAsync(category.categoryId, category.actions);
    }
    const existing = await Notifications.getNotificationCategoriesAsync();
    const keep = [...categories.map((c) => c.categoryId), ...keepCategoryIds];
    const stale = staleDailyCategories(existing.map((c) => c.identifier), keep);
    await Promise.all(stale.map((id) => Notifications!.deleteNotificationCategoryAsync(id)));
    return true;
  } catch (e) {
    console.warn('notifications: action categories unsupported here', e);
    return false;
  }
}

function targetFromResponse(response: {
  actionIdentifier?: string;
  notification: { request: { content: { data?: Record<string, unknown> } } };
} | null | undefined): NotificationTarget | null {
  if (!response || !Notifications) return null;
  return resolveNotificationTarget(
    response.notification.request.content.data,
    response.actionIdentifier,
    Notifications.DEFAULT_ACTION_IDENTIFIER
  );
}

export function addNotificationResponseListener(
  handler: (target: NotificationTarget) => void
): { remove: () => void } {
  if (!Notifications) return { remove: () => {} };
  return Notifications.addNotificationResponseReceivedListener((response) => {
    const target = targetFromResponse(response);
    if (target) handler(target);
  });
}

export async function clearBadge(): Promise<void> {
  if (!Notifications) return;
  try {
    await Notifications.setBadgeCountAsync(0);
  } catch {}
}

export async function getLastNotificationResponse(): Promise<NotificationTarget | null> {
  if (!Notifications) return null;
  try {
    const response = await Notifications.getLastNotificationResponseAsync();
    return targetFromResponse(response);
  } catch {
    return null;
  }
}
