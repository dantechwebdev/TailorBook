import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Platform,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Typography, Spacing, Radius } from '../../constants/theme';
import { Card } from '../common/UI';
import { useStore } from '../../context/store';
import { useTheme } from '../../context/ThemeContext';
import {
  NotificationStatus,
  getNotificationStatus,
  openExactAlarmSettings,
  openNotificationSettings,
  requestNotificationPermissionState,
  sendTestNotification,
} from '../../utils/notifications';

/**
 * Reachable notification health check (Account screen): real permission
 * state, how many reminders the OS actually holds, exact-alarm guidance,
 * and a 10-second test notification so firing can be verified on-device.
 */
const NotificationSettingsCard: React.FC = () => {
  const { colors: Colors } = useTheme();
  const { settings, saveSettings, reconcileNotifications } = useStore();
  const [status, setStatus] = useState<NotificationStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const enabled = settings?.notificationsEnabled !== '0';

  const refresh = useCallback(async () => {
    try {
      setStatus(await getNotificationStatus());
    } catch {
      setStatus(null);
    }
  }, []);

  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        desc: { fontSize: Typography.xs, color: Colors.textTertiary, marginTop: 2, lineHeight: 17 },
        statusLine: {
          fontSize: Typography.sm,
          color: Colors.textPrimary,
          fontWeight: Typography.semibold,
          marginTop: Spacing.sm,
        },
        warn: { fontSize: Typography.xs, color: Colors.overdue, marginTop: Spacing.xs, lineHeight: 17 },
        row: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginTop: Spacing.md,
        },
        rowLabel: { fontSize: Typography.sm, color: Colors.textPrimary, fontWeight: Typography.medium },
        btn: {
          marginTop: Spacing.sm,
          paddingVertical: Spacing.md,
          borderRadius: Radius.lg,
          alignItems: 'center',
          backgroundColor: Colors.primary,
        },
        btnSecondary: { backgroundColor: Colors.primaryFaint },
        btnText: { color: Colors.onPrimary, fontSize: Typography.sm, fontWeight: Typography.semibold },
        btnTextSecondary: { color: Colors.primary },
      }),
    [Colors]
  );

  const toggleEnabled = async (value: boolean) => {
    await saveSettings({ notificationsEnabled: value ? '1' : '0' });
    if (value) {
      const perm = await requestNotificationPermissionState();
      if (!perm.granted && !perm.canAskAgain) {
        Alert.alert(
          'Notifications are blocked',
          'Android is not allowing TailorBook to show notifications. Open system settings and allow notifications for TailorBook.',
          [
            { text: 'Not now', style: 'cancel' },
            { text: 'Open settings', onPress: openNotificationSettings },
          ]
        );
      }
    }
    await refresh();
  };

  const handleTest = async () => {
    setBusy('test');
    try {
      const result = await sendTestNotification();
      await refresh();
      if (result.status === 'scheduled') {
        Alert.alert(
          'Test scheduled',
          'A test reminder will fire in about 10 seconds. Lock your phone or switch apps — it should arrive with sound like a real job reminder.'
        );
      } else if (result.status === 'permission-denied') {
        Alert.alert(
          'Notifications are blocked',
          'TailorBook does not have permission to show notifications on this phone, so reminders cannot fire. Allow notifications in system settings.',
          [
            { text: 'Not now', style: 'cancel' },
            { text: 'Open settings', onPress: openNotificationSettings },
          ]
        );
      } else {
        Alert.alert(
          'Test could not be scheduled',
          result.error ?? 'The phone refused the test reminder. Check notification settings and try again.'
        );
      }
    } finally {
      setBusy(null);
    }
  };

  const handleRepair = async () => {
    setBusy('repair');
    try {
      await reconcileNotifications();
      await refresh();
      Alert.alert('Reminders checked', 'TailorBook re-checked every job reminder against the phone schedule and repaired anything missing.');
    } finally {
      setBusy(null);
    }
  };

  const permissionText = !status
    ? 'Checking…'
    : status.status === 'unsupported'
      ? 'Notifications are not available in the web preview — use the phone app.'
      : status.granted
        ? `Permission: allowed · ${status.scheduledCount} reminder${status.scheduledCount === 1 ? '' : 's'} scheduled on this phone`
        : status.canAskAgain
          ? 'Permission: not asked yet — tap "Send test notification" to allow.'
          : 'Permission: BLOCKED in system settings — reminders cannot fire.';

  return (
    <Card>
      <Text style={styles.desc}>
        Delivery reminders fire on this phone at 8:00 AM — 7 days, 3 days and 1 day
        before delivery, on delivery day, then daily while a job is overdue.
      </Text>
      <Text style={styles.statusLine}>{permissionText}</Text>
      {status?.channelMuted && (
        <Text style={styles.warn}>
          The "Job Reminders" notification channel is muted or set to silent on this
          phone, so reminders will not alert. Open system settings → Notifications →
          Job Reminders and set it to alert with sound.
        </Text>
      )}
      {status?.exactAlarmNote && enabled && (
        <Text style={styles.desc}>{status.exactAlarmNote}</Text>
      )}

      <View style={styles.row}>
        <Text style={styles.rowLabel}>Job reminders</Text>
        <Switch value={enabled} onValueChange={toggleEnabled} accessibilityLabel="Toggle job reminders" trackColor={{ false: Colors.switchTrackOff, true: Colors.primary }} thumbColor={Colors.onPrimary} />
      </View>

      <TouchableOpacity
        style={styles.btn}
        activeOpacity={0.85}
        onPress={handleTest}
        disabled={busy !== null || !enabled}
      >
        {busy === 'test' ? (
          <ActivityIndicator color={Colors.onPrimary} size="small" />
        ) : (
          <Text style={styles.btnText}>
            <Ionicons name="notifications-outline" size={14} color={Colors.onPrimary} /> Send test notification (10s)
          </Text>
        )}
      </TouchableOpacity>

      {status && !status.granted && status.status !== 'unsupported' && (
        <TouchableOpacity
          style={[styles.btn, styles.btnSecondary]}
          activeOpacity={0.85}
          onPress={openNotificationSettings}
        >
          <Text style={[styles.btnText, styles.btnTextSecondary]}>Open notification settings</Text>
        </TouchableOpacity>
      )}

      {Platform.OS === 'android' && Number(Platform.Version) >= 31 && (
        <TouchableOpacity
          style={[styles.btn, styles.btnSecondary]}
          activeOpacity={0.85}
          onPress={openExactAlarmSettings}
        >
          <Text style={[styles.btnText, styles.btnTextSecondary]}>
            Allow exact timing (Alarms &amp; reminders)
          </Text>
        </TouchableOpacity>
      )}

      <TouchableOpacity
        style={[styles.btn, styles.btnSecondary]}
        activeOpacity={0.85}
        onPress={handleRepair}
        disabled={busy !== null || !enabled}
      >
        {busy === 'repair' ? (
          <ActivityIndicator color={Colors.primary} size="small" />
        ) : (
          <Text style={[styles.btnText, styles.btnTextSecondary]}>Re-check &amp; repair reminders</Text>
        )}
      </TouchableOpacity>
    </Card>
  );
};

export default NotificationSettingsCard;
