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
import { useNavigation } from '@react-navigation/native';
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
import { parseReminderPrefs } from '../../utils/notifications/reminderLogic';
import { dayKey, pauseUntilFromDays } from '../../utils/jobModel';

/**
 * Reachable notification health check (Account screen): real permission
 * state, how many reminders the OS actually holds, exact-alarm guidance,
 * and a 10-second test notification so firing can be verified on-device.
 */
const NotificationSettingsCard: React.FC = () => {
  const navigation = useNavigation<any>();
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
        sectionLabel: {
          fontSize: Typography.sm, color: Colors.textPrimary,
          fontWeight: Typography.semibold, marginTop: Spacing.md, marginBottom: Spacing.sm,
        },
        chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
        chip: {
          minHeight: 44, justifyContent: 'center',
          paddingHorizontal: Spacing.md, borderRadius: Radius.full,
          borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface,
        },
        chipSelected: { backgroundColor: Colors.primary, borderColor: Colors.primary },
        chipText: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: Colors.textPrimary },
        chipTextSelected: { color: Colors.onPrimary },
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

  const prefs = parseReminderPrefs(settings as unknown as Record<string, unknown>);
  const quietKey = `${prefs.quietStart}-${prefs.quietEnd}`;
  const QUIET_OPTIONS = [
    { key: '21-7', label: '9pm – 7am', start: 21, end: 7 },
    { key: '22-6', label: '10pm – 6am', start: 22, end: 6 },
    { key: '0-0', label: 'None', start: 0, end: 0 },
  ];

  const permissionText = !status
    ? 'Checking…'
    : status.status === 'unsupported'
      ? 'Reminders work in the phone app.'
      : status.granted
        ? `Allowed · ${status.scheduledCount} set on this phone`
        : status.canAskAgain
          ? 'Not allowed yet — tap "Try a reminder".'
          : 'Blocked in phone settings.';

  return (
    <View>
      <Text style={styles.statusLine}>{permissionText}</Text>
      {status?.channelMuted && (
        <Text style={styles.warn}>Silent on this phone — turn sound on in phone settings.</Text>
      )}

      <View style={styles.row}>
        <Text style={styles.rowLabel}>Job reminders</Text>
        <Switch value={enabled} onValueChange={toggleEnabled} accessibilityLabel="Toggle job reminders" trackColor={{ false: Colors.switchTrackOff, true: Colors.primary }} thumbColor={Colors.onPrimary} />
      </View>

      {enabled && (
        <>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Daily morning alert</Text>
            <Switch value={settings?.dailyReminderEnabled !== '0'}
              onValueChange={(v) => saveSettings({ dailyReminderEnabled: v ? '1' : '0' })}
              accessibilityLabel="Toggle daily morning alert"
              trackColor={{ false: Colors.switchTrackOff, true: Colors.primary }} thumbColor={Colors.onPrimary} />
          </View>
          <Text style={styles.sectionLabel}>Pause daily alert</Text>
          <View style={styles.chipRow}>
            {[
              { label: 'Not paused', until: '' },
              { label: '2 days', until: pauseUntilFromDays(2) },
              { label: '3 days', until: pauseUntilFromDays(3) },
              { label: '1 week', until: pauseUntilFromDays(7) },
            ].map((option) => {
              const current = settings?.dailyReminderPauseUntil || '';
              const selected = option.until === '' ? !current || current < dayKey(new Date()) : current === option.until;
              return (
                <TouchableOpacity key={option.label}
                  style={[styles.chip, selected && styles.chipSelected]}
                  activeOpacity={0.85} accessibilityRole="button" accessibilityState={{ selected }}
                  accessibilityLabel={option.label}
                  onPress={() => saveSettings({ dailyReminderPauseUntil: option.until })}>
                  <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{option.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {!!settings?.dailyReminderPauseUntil && settings.dailyReminderPauseUntil >= dayKey(new Date()) && (
            <Text style={styles.warn}>Paused until {settings.dailyReminderPauseUntil}. Boosted jobs still alert.</Text>
          )}
          <Text style={styles.sectionLabel}>Morning alert time</Text>
          <View style={styles.chipRow}>
            {[7, 8, 9].map((hour) => {
              const selected = prefs.morningHour === hour;
              return (
                <TouchableOpacity key={hour}
                  style={[styles.chip, selected && styles.chipSelected]}
                  activeOpacity={0.85} accessibilityRole="button" accessibilityState={{ selected }}
                  accessibilityLabel={`${hour} in the morning`}
                  onPress={() => saveSettings({ reminderMorningHour: String(hour) })}>
                  <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{hour}am</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={styles.sectionLabel}>Quiet hours</Text>
          <View style={styles.chipRow}>
            {QUIET_OPTIONS.map((option) => {
              const selected = quietKey === option.key;
              return (
                <TouchableOpacity
                  key={option.key}
                  style={[styles.chip, selected && styles.chipSelected]}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={option.label}
                  onPress={() =>
                    saveSettings({
                      reminderQuietStart: String(option.start),
                      reminderQuietEnd: String(option.end),
                    })
                  }
                >
                  <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                    {option.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </>
      )}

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

      <TouchableOpacity
        style={[styles.btn, styles.btnSecondary]}
        activeOpacity={0.85}
        onPress={() => navigation.navigate('HelpScreen')}
        accessibilityRole="button"
        accessibilityLabel="Learn more about reminders in Help"
      >
        <SvgIcon name="help-circle-outline" size={20} color={Colors.textSecondary} />
        <Text style={[styles.btnText, styles.btnTextSecondary]}>Learn more</Text>
      </TouchableOpacity>
    </View>
  );
};

export default NotificationSettingsCard;
