import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { SvgIcon } from '../common/Icons';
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
import { Typography, Spacing, Radius } from '../../constants/theme';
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
        desc: { fontSize: Typography.sm, color: Colors.textSecondary, marginTop: 2, lineHeight: 20 },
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
          flexDirection: 'row',
          alignItems: 'center',
          gap: Spacing.md,
          minHeight: 52,
          paddingVertical: Spacing.sm,
        },
        btnSecondary: {},
        btnText: { color: Colors.primary, fontSize: Typography.base, fontWeight: Typography.semibold },
        btnTextSecondary: { color: Colors.textPrimary, fontWeight: Typography.medium },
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
          'Your phone is not allowing TailorBook reminders. Open phone settings and allow reminders for TailorBook.',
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
          'Reminder on its way',
          'A reminder will arrive in about 10 seconds. Lock your phone or switch apps — it should arrive with sound, like a real job reminder.'
        );
      } else if (result.status === 'permission-denied') {
        Alert.alert(
          'Notifications are blocked',
          'Reminders are not allowed on this phone yet. Allow them in phone settings so job reminders can reach you.',
          [
            { text: 'Not now', style: 'cancel' },
            { text: 'Open settings', onPress: openNotificationSettings },
          ]
        );
      } else {
        Alert.alert(
          'Reminder could not be set',
          'The phone did not accept the reminder. Check reminder settings and try again.'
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
      Alert.alert('Reminders checked', 'Every job reminder has been checked and anything missing has been set again.');
    } finally {
      setBusy(null);
    }
  };

  const permissionText = !status
    ? 'Checking…'
    : status.status === 'unsupported'
      ? 'Reminders work in the phone app.'
      : status.granted
        ? `Reminders are allowed · ${status.scheduledCount} reminder${status.scheduledCount === 1 ? '' : 's'} set on this phone`
        : status.canAskAgain
          ? 'Reminders are not allowed yet — tap "Try a reminder" and allow them.'
          : 'Reminders are blocked in phone settings, so they cannot reach you.';

  return (
    <View>
      <Text style={styles.desc}>
        Delivery reminders fire on this phone at 8:00 AM — 7 days, 3 days and 1 day
        before delivery, on delivery day, then daily while a job is overdue.
      </Text>
      <Text style={styles.statusLine}>{permissionText}</Text>
      {status?.channelMuted && (
        <Text style={styles.warn}>
          Reminders are set to silent on this phone, so they will not make a sound.
          Open phone settings, then Notifications, then Job Reminders, and turn sound on.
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
        <SvgIcon name="notifications-outline" size={20} color={Colors.primary} />
        {busy === 'test' ? (
          <ActivityIndicator color={Colors.primary} size="small" />
        ) : (
          <Text style={styles.btnText}>
            Try a reminder in 10 seconds
          </Text>
        )}
      </TouchableOpacity>

      {status && !status.granted && status.status !== 'unsupported' && (
        <TouchableOpacity
          style={[styles.btn, styles.btnSecondary]}
          activeOpacity={0.85}
          onPress={openNotificationSettings}
        >
          <SvgIcon name="list-outline" size={20} color={Colors.textSecondary} /><Text style={[styles.btnText, styles.btnTextSecondary]}>Open phone reminder settings</Text>
        </TouchableOpacity>
      )}

      {Platform.OS === 'android' && Number(Platform.Version) >= 31 && (
        <TouchableOpacity
          style={[styles.btn, styles.btnSecondary]}
          activeOpacity={0.85}
          onPress={openExactAlarmSettings}
        >
          <SvgIcon name="time-outline" size={20} color={Colors.textSecondary} /><Text style={[styles.btnText, styles.btnTextSecondary]}>Remind me exactly on time</Text>
        </TouchableOpacity>
      )}

      <TouchableOpacity
        style={[styles.btn, styles.btnSecondary]}
        activeOpacity={0.85}
        onPress={handleRepair}
        disabled={busy !== null || !enabled}
      >
        <SvgIcon name="refresh-outline" size={20} color={Colors.textSecondary} />
        {busy === 'repair' ? (
          <ActivityIndicator color={Colors.primary} size="small" />
        ) : (
          <Text style={[styles.btnText, styles.btnTextSecondary]}>Check my reminders</Text>
        )}
      </TouchableOpacity>
    </View>
  );
};

export default NotificationSettingsCard;
