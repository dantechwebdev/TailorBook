import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { SvgIcon } from '../common/Icons';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Typography, Spacing, Radius } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { getLastBackupAt } from '../../services/backup/BackupService';
import { useBackupActions } from '../backup/useBackupActions';

// Replaces the old cloud-status card. TailorBook v1 is offline: records
// live on this phone, and the backup file is the safety net. This card
// says so plainly and makes backing up one tap.

function daysAgoLabel(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const days = Math.floor((Date.now() - then) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

const BackupStatusCard: React.FC<{ onOpenAccount: () => void; onlyWhenNever?: boolean }> = ({ onOpenAccount, onlyWhenNever }) => {
  const { colors: C, shadow } = useTheme();
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(() => {
    getLastBackupAt().then((v) => {
      setLastBackupAt(v);
      setLoaded(true);
    });
  }, []);

  useEffect(refresh, [refresh]);
  useFocusEffect(refresh);

  const { busy, doExport } = useBackupActions(refresh);

  const styles = useMemo(() => StyleSheet.create({
    card: {
      // Quiet contextual row, not a standing card: it only appears on Home
      // when there is no saved copy yet, and it does not compete with the
      // day's work for attention.
      marginHorizontal: 20,
      marginBottom: Spacing.xl,
      paddingVertical: Spacing.sm,
    },
    row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
    iconWrap: {
      width: 44, height: 44, borderRadius: Radius.md,
      alignItems: 'center', justifyContent: 'center',
      backgroundColor: C.primaryFaint,
    },
    title: { fontSize: Typography.base, fontWeight: Typography.bold, color: C.textPrimary },
    subtitle: { fontSize: Typography.sm, color: C.textSecondary, marginTop: 2, lineHeight: 18 },
    btn: {
      marginTop: Spacing.xs,
      marginLeft: 56,
      minHeight: 44,
      justifyContent: 'center',
      alignSelf: 'flex-start',
    },
    btnText: { color: C.primary, fontSize: Typography.base, fontWeight: Typography.bold },
  }), [C, shadow]);

  const never = loaded && !lastBackupAt;
  if (onlyWhenNever && loaded && lastBackupAt) return null;
  if (onlyWhenNever && !loaded) return null;

  return (
    <View style={styles.card}>
      <TouchableOpacity style={styles.row} onPress={onOpenAccount} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="Open Account to manage your saved copy">
        <View style={styles.iconWrap}>
          <SvgIcon
            name={never ? 'shield-outline' : 'shield-checkmark-outline'}
            size={22}
            color={never ? C.overdue : C.ready}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>
            {never ? 'No saved copy yet' : `Copy saved ${daysAgoLabel(lastBackupAt!)}`}
          </Text>
          <Text style={styles.subtitle}>
            {never
              ? 'Your records live only on this phone. If it is lost or breaks, they are gone. Save a copy you keep.'
              : 'Your records live on this phone. Save a fresh copy after busy days.'}
          </Text>
        </View>
        <SvgIcon name="chevron-forward" size={18} color={C.textTertiary} />
      </TouchableOpacity>
      <TouchableOpacity style={styles.btn} onPress={doExport} activeOpacity={0.85} disabled={busy !== null} accessibilityRole="button" accessibilityLabel="Save a copy of my records">
        {busy === 'export'
          ? <ActivityIndicator color={C.primary} size="small" />
          : <Text style={styles.btnText}>Save a copy of my records</Text>}
      </TouchableOpacity>
    </View>
  );
};

export default BackupStatusCard;
