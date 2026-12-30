import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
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

const BackupStatusCard: React.FC<{ onOpenAccount: () => void }> = ({ onOpenAccount }) => {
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
      marginHorizontal: Spacing.base,
      marginBottom: Spacing.xl,
      backgroundColor: C.surface,
      borderRadius: Radius.lg,
      padding: Spacing.base,
      borderWidth: 1,
      borderColor: C.borderLight,
      ...shadow.sm,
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
      marginTop: Spacing.md,
      backgroundColor: C.primary,
      borderRadius: Radius.md,
      paddingVertical: Spacing.sm + 2,
      alignItems: 'center',
    },
    btnText: { color: C.onPrimary, fontSize: Typography.sm, fontWeight: Typography.semibold },
  }), [C, shadow]);

  const never = loaded && !lastBackupAt;

  return (
    <View style={styles.card}>
      <TouchableOpacity style={styles.row} onPress={onOpenAccount} activeOpacity={0.8}>
        <View style={styles.iconWrap}>
          <Ionicons
            name={never ? 'shield-outline' : 'shield-checkmark-outline'}
            size={22}
            color={never ? C.overdue : C.ready}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>
            {never ? 'No backup yet' : `Backed up ${daysAgoLabel(lastBackupAt!)}`}
          </Text>
          <Text style={styles.subtitle}>
            {never
              ? 'Your records live only on this phone. If it is lost or breaks, they are gone. Make a backup file you keep.'
              : 'Your records live on this phone. Back up again after busy days so your file stays current.'}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={C.textTertiary} />
      </TouchableOpacity>
      <TouchableOpacity style={styles.btn} onPress={doExport} activeOpacity={0.85} disabled={busy !== null}>
        {busy === 'export'
          ? <ActivityIndicator color={C.onPrimary} size="small" />
          : <Text style={styles.btnText}>Back up now</Text>}
      </TouchableOpacity>
    </View>
  );
};

export default BackupStatusCard;
