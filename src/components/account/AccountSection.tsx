import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Radius, ScreenLayout, Spacing, Typography } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { SvgIcon } from '../common/Icons';
import { ConfirmationDialog } from '../common/ConfirmationDialog';
import { AuthMode, AuthSheet } from './AuthSheet';
import { FadeSlideIn, PressableScale } from '../common/motion';
import {
  AccountSession,
  saveStatus,
} from '../../services/account/accountLogic';
import {
  deleteAccount,
  drainOutbox,
  getSaveState,
  loadSession,
  signOut,
} from '../../services/account/accountService';
import {
  DEFAULT_FLAGS,
  FeatureFlags,
} from '../../services/flags/flagsLogic';
import { fetchFlags } from '../../services/flags/flagsService';

// Account + honest locks. While testing, everything on this phone is free;
// the rows below say plainly what an account unlocks. Signed in, the same
// rows show their on state and the safe copy online really drains.

interface LockedRow {
  key: string;
  icon: string;
  title: string;
  signedInDetail: string;
}

const LOCKED_ROWS: LockedRow[] = [
  {
    key: 'safe-copy',
    icon: 'cloud-outline',
    title: 'Keep a safe copy online',
    signedInDetail: '',
  },
  {
    key: 'another-phone',
    icon: 'phone-portrait-outline',
    title: 'Use on another phone',
    signedInDetail: 'Being prepared — coming soon',
  },
  {
    key: 'staff',
    icon: 'people-outline',
    title: 'Share with your staff',
    signedInDetail: 'Being prepared — coming soon',
  },
  {
    key: 'samples',
    icon: 'sparkles-outline',
    title: 'More AI Studio samples',
    signedInDetail: '',
  },
];

export const AccountSection: React.FC<{ initialAuthMode?: AuthMode }> = ({ initialAuthMode }) => {
  const { colors: Colors, shadow } = useTheme();
  const [session, setSession] = useState<AccountSession | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [sheetMode, setSheetMode] = useState<AuthMode>('create');
  const [pending, setPending] = useState(0);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flags, setFlags] = useState<FeatureFlags>(DEFAULT_FLAGS);

  const refreshSaveState = useCallback(async () => {
    try {
      const state = await getSaveState();
      setPending(state.pending);
      setLastSavedAt(state.lastSavedAt);
    } catch {
      // Status line only; never block the screen.
    }
  }, []);

  const drain = useCallback(async () => {
    setSaving(true);
    try {
      const result = await drainOutbox();
      if (!result.signedIn) setSession(null);
      await refreshSaveState();
    } catch {
      await refreshSaveState();
    } finally {
      setSaving(false);
    }
  }, [refreshSaveState]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const stored = await loadSession();
      if (cancelled) return;
      setSession(stored);
      setLoaded(true);
      if (!stored && initialAuthMode) { setSheetMode(initialAuthMode); setSheetVisible(true); }
      await refreshSaveState();
      if (stored) void drain();
      fetchFlags().then((next) => {
        if (!cancelled) setFlags(next);
      }).catch(() => {});
    })();
    return () => {
      cancelled = true;
    };
  }, [drain, refreshSaveState]);

  const openSheet = (mode: AuthMode) => {
    setSheetMode(mode);
    setSheetVisible(true);
    setMessage(null);
    setError(null);
  };

  const handleSignedIn = (next: AccountSession) => {
    setSession(next);
    setMessage('Welcome in. Your records are saving online now.');
    void drain();
    fetchFlags().then(setFlags).catch(() => {});
  };

  const handleSignOut = async () => {
    await signOut();
    setSession(null);
    setMessage('Signed out. Your records stay on this phone, free while testing.');
  };

  const handleDelete = async () => {
    setConfirmDelete(false);
    setError(null);
    try {
      await deleteAccount();
      setSession(null);
      setMessage(
        'Your account and its online copy are deleted. Records on this phone are untouched.'
      );
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'We could not delete your account just now. Try again in a few minutes.'
      );
    }
  };

  const status = saveStatus(pending, lastSavedAt);
  const signedIn = session !== null;

  const styles = useMemo(
    () =>
      StyleSheet.create({
        wrap: { marginBottom: ScreenLayout.sectionGap },
        testingCard: {
          backgroundColor: Colors.primaryDark,
          borderRadius: Radius.xl,
          padding: Spacing.lg,
          ...shadow.md,
        },
        chip: {
          alignSelf: 'flex-start',
          backgroundColor: Colors.accent,
          borderRadius: Radius.full,
          paddingHorizontal: Spacing.md,
          paddingVertical: 5,
          marginBottom: Spacing.md,
        },
        chipText: {
          fontSize: Typography.xs,
          fontWeight: Typography.bold,
          color: Colors.onAccent,
          letterSpacing: 0.4,
        },
        testingTitle: {
          fontSize: Typography.xl,
          fontWeight: Typography.bold,
          color: Colors.onPrimary,
          lineHeight: 28,
        },
        testingBody: {
          fontSize: Typography.base,
          color: Colors.onBrandMuted,
          lineHeight: 22,
          marginTop: Spacing.sm,
        },
        createBtn: {
          backgroundColor: Colors.surface,
          borderRadius: Radius.lg,
          minHeight: ScreenLayout.primaryMinHeight,
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: Spacing.lg,
        },
        createText: {
          color: Colors.textLink,
          fontSize: Typography.base,
          fontWeight: Typography.bold,
        },
        alreadyBtn: {
          minHeight: 48,
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: Spacing.xs,
        },
        alreadyText: {
          color: Colors.onPrimary,
          fontSize: Typography.base,
          fontWeight: Typography.semibold,
        },
        signedCard: {
          backgroundColor: Colors.surface,
          borderRadius: Radius.xl,
          padding: Spacing.lg,
          ...shadow.sm,
        },
        signedRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
        avatar: {
          width: 48,
          height: 48,
          borderRadius: 24,
          backgroundColor: Colors.primaryFaint,
          alignItems: 'center',
          justifyContent: 'center',
        },
        signedTitle: {
          fontSize: Typography.md,
          fontWeight: Typography.bold,
          color: Colors.textPrimary,
        },
        signedEmail: {
          fontSize: Typography.sm,
          color: Colors.textSecondary,
          marginTop: 2,
        },
        statusPill: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          alignSelf: 'flex-start',
          borderRadius: Radius.full,
          paddingHorizontal: Spacing.md,
          paddingVertical: 6,
          marginTop: Spacing.base,
        },
        statusText: { fontSize: Typography.sm, fontWeight: Typography.bold },
        statusDetail: {
          fontSize: Typography.sm,
          color: Colors.textSecondary,
          lineHeight: 19,
          marginTop: Spacing.sm,
        },
        sectionTitle: {
          fontSize: Typography.sm,
          fontWeight: Typography.bold,
          color: Colors.textSecondary,
          letterSpacing: 0.6,
          textTransform: 'uppercase',
          marginTop: Spacing.xl,
          marginBottom: Spacing.sm,
        },
        row: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Spacing.md,
          minHeight: 64,
          paddingVertical: Spacing.sm,
        },
        rowIcon: {
          width: 44,
          height: 44,
          borderRadius: 22,
          backgroundColor: Colors.primaryFaint,
          alignItems: 'center',
          justifyContent: 'center',
        },
        rowTitle: {
          fontSize: Typography.base,
          fontWeight: Typography.semibold,
          color: Colors.textPrimary,
        },
        rowDetail: {
          fontSize: Typography.sm,
          color: Colors.textSecondary,
          marginTop: 2,
          lineHeight: 18,
        },
        rowDivider: { height: 1, backgroundColor: Colors.borderLight, marginLeft: 60 },
        messageBox: {
          flexDirection: 'row',
          gap: Spacing.sm,
          backgroundColor: Colors.readyLight,
          borderRadius: Radius.lg,
          padding: Spacing.base,
          marginBottom: Spacing.base,
        },
        errorBox: {
          flexDirection: 'row',
          gap: Spacing.sm,
          backgroundColor: Colors.overdueLight,
          borderRadius: Radius.lg,
          padding: Spacing.base,
          marginBottom: Spacing.base,
        },
        boxText: {
          flex: 1,
          fontSize: Typography.base,
          color: Colors.textPrimary,
          lineHeight: 21,
        },
        accountActions: { marginTop: Spacing.lg },
        actionRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Spacing.md,
          minHeight: 52,
        },
        actionText: { fontSize: Typography.base, color: Colors.textPrimary },
        dangerText: { fontSize: Typography.base, color: Colors.overdue },
      }),
    [Colors, shadow]
  );

  if (!loaded) return null;

  return (
    <View style={styles.wrap}>
      {message && (
        <View style={styles.messageBox}>
          <SvgIcon name="checkmark-circle" size={20} color={Colors.ready} />
          <Text style={styles.boxText}>{message}</Text>
        </View>
      )}
      {error && (
        <View style={styles.errorBox} accessibilityRole="alert">
          <SvgIcon name="alert-circle" size={20} color={Colors.overdue} />
          <Text style={styles.boxText}>{error}</Text>
        </View>
      )}

      {!signedIn ? (
        <FadeSlideIn index={0}>
        <View style={styles.testingCard}>
          <View style={styles.chip}>
            <Text style={styles.chipText}>FREE WHILE TESTING</Text>
          </View>
          <Text style={styles.testingTitle}>Testing on this phone</Text>
          <Text style={styles.testingBody}>Free while testing. Records stay here.</Text>
          <PressableScale
            style={styles.createBtn}
            onPress={() => openSheet('create')}
            accessibilityLabel="Create free account"
          >
            <Text style={styles.createText}>Create free account</Text>
          </PressableScale>
          <TouchableOpacity
            style={styles.alreadyBtn}
            onPress={() => openSheet('signIn')}
            accessibilityRole="button"
            accessibilityLabel="I already have an account. Sign in"
          >
            <Text style={styles.alreadyText}>I already have an account</Text>
          </TouchableOpacity>
        </View>
        </FadeSlideIn>
      ) : (
        <FadeSlideIn index={0}>
        <View style={styles.signedCard}>
          <View style={styles.signedRow}>
            <View style={styles.avatar}>
              <SvgIcon name="person-outline" size={24} color={Colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.signedTitle}>
                {session.user.displayName
                  ? `Signed in as ${session.user.displayName}`
                  : 'Signed in'}
              </Text>
              <Text style={styles.signedEmail}>{session.user.email}</Text>
            </View>
          </View>
          <View
            style={[
              styles.statusPill,
              {
                backgroundColor:
                  status.label === 'Saved online' ? Colors.readyLight : Colors.dueSoonLight,
              },
            ]}
          >
            <SvgIcon
              name={status.label === 'Saved online' ? 'cloud-done-outline' : 'time-outline'}
              size={16}
              color={status.label === 'Saved online' ? Colors.ready : Colors.dueSoon}
            />
            <Text
              style={[
                styles.statusText,
                { color: status.label === 'Saved online' ? Colors.ready : Colors.textPrimary },
              ]}
            >
              {saving ? 'Saving online…' : status.label}
            </Text>
          </View>
          <Text style={styles.statusDetail}>{status.detail}</Text>
          {flags.pilotCohort && (
            <View style={[styles.statusPill, { backgroundColor: Colors.accentLight }]}>
              <SvgIcon name="sparkles-outline" size={16} color={Colors.textPrimary} />
              <Text style={[styles.statusText, { color: Colors.textPrimary }]}>
                Free early access
              </Text>
            </View>
          )}

          <View style={styles.accountActions}>
            {pending > 0 && (
              <TouchableOpacity
                style={styles.actionRow}
                onPress={() => void drain()}
                disabled={saving}
                accessibilityRole="button"
                accessibilityLabel="Save online now"
              >
                {saving ? (
                  <ActivityIndicator color={Colors.primary} size="small" />
                ) : (
                  <SvgIcon name="cloud-outline" size={22} color={Colors.primary} />
                )}
                <Text style={styles.actionText}>Save online now</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.actionRow}
              onPress={handleSignOut}
              accessibilityRole="button"
              accessibilityLabel="Sign out"
            >
              <SvgIcon name="lock-open-outline" size={22} color={Colors.textSecondary} />
              <Text style={styles.actionText}>Sign out</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.actionRow}
              onPress={() => setConfirmDelete(true)}
              accessibilityRole="button"
              accessibilityLabel="Delete my account"
            >
              <SvgIcon name="trash-outline" size={22} color={Colors.overdue} />
              <Text style={styles.dangerText}>Delete my account</Text>
            </TouchableOpacity>
          </View>
        </View>
        </FadeSlideIn>
      )}

      <Text style={styles.sectionTitle}>
        {signedIn ? 'Your account unlocks' : 'Unlock with an account'}
      </Text>
      {LOCKED_ROWS.map((row, index) => {
        const comingSoon = row.key === 'another-phone' || row.key === 'staff';
        const detail =
          signedIn && row.key === 'samples' && flags.studioDailyCap
            ? `Up to ${flags.studioDailyCap} a day`
            : row.signedInDetail;
        return (
          <FadeSlideIn key={row.key} index={index + 1}>
            <PressableScale
              style={styles.row}
              onPress={() => {
                if (!signedIn) openSheet('create');
                else if (row.key === 'safe-copy') void drain();
              }}
              accessibilityLabel={signedIn ? row.title : `${row.title}. Unlock with a free account`}
            >
              <View style={styles.rowIcon}>
                <SvgIcon name={row.icon} size={22} color={Colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{row.title}</Text>
                {!!detail && <Text style={styles.rowDetail}>{detail}</Text>}
              </View>
              <SvgIcon
                name={signedIn && !comingSoon ? 'checkmark-circle' : 'lock-closed-outline'}
                size={20}
                color={signedIn && !comingSoon ? Colors.ready : Colors.textTertiary}
              />
            </PressableScale>
            {index < LOCKED_ROWS.length - 1 && <View style={styles.rowDivider} />}
          </FadeSlideIn>
        );
      })}

      <AuthSheet
        visible={sheetVisible}
        initialMode={sheetMode}
        onClose={() => setSheetVisible(false)}
        onSignedIn={handleSignedIn}
      />
      <ConfirmationDialog
        visible={confirmDelete}
        title="Delete your account?"
        message="Your account and the safe copy online will be deleted for good. Records on this phone stay exactly as they are."
        confirmLabel="Delete account"
        cancelLabel="Keep my account"
        destructive
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(false)}
      />
    </View>
  );
};
