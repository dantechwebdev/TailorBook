import React, { useEffect, useMemo, useState } from 'react';
import {
  Linking,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Radius, ScreenLayout, Spacing, Typography } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { SvgIcon } from '../common/Icons';
import { FadeSlideIn, PressableScale } from '../common/motion';
import { STUDIO_SERVICE_URL } from '../../services/studio/studioConfig';
import {
  DismissedUpdate,
  UpdateDecision,
  parseAppUpdate,
  updateDecision,
} from '../../services/appupdate/appUpdateLogic';

// App update prompt. Checked once on launch against GET /v1/app-update.
// A newer version shows one plain dismissible card that never blocks work;
// only falling below the minimum supported version shows the blocking
// screen, with the reason. Offline or up to date: nothing is shown.

const DISMISSED_KEY = 'tailorbook.appUpdate.dismissed';
const FALLBACK_STORE_URL =
  'https://play.google.com/store/apps/details?id=com.tailorbook.app';

function installedVersion(): string {
  return Constants.expoConfig?.version ?? '1.0.5';
}

async function readDismissed(): Promise<DismissedUpdate | null> {
  try {
    let raw: string | null = null;
    if (Platform.OS === 'web') {
      raw = globalThis.localStorage?.getItem(DISMISSED_KEY) ?? null;
    } else if (await SecureStore.isAvailableAsync()) {
      raw = await SecureStore.getItemAsync(DISMISSED_KEY);
    }
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DismissedUpdate;
    return parsed?.version && typeof parsed.dismissedAt === 'number' ? parsed : null;
  } catch {
    return null;
  }
}

async function writeDismissed(dismissed: DismissedUpdate): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      globalThis.localStorage?.setItem(DISMISSED_KEY, JSON.stringify(dismissed));
    } else {
      await SecureStore.setItemAsync(DISMISSED_KEY, JSON.stringify(dismissed));
    }
  } catch {
    // Frequency cap is best effort; worst case the card shows next launch.
  }
}

interface AppUpdatePromptProps {
  /** Optional card waits until onboarding is done; blocking always shows. */
  allowOptional: boolean;
}

export const AppUpdatePrompt: React.FC<AppUpdatePromptProps> = ({ allowOptional }) => {
  const { colors: Colors, shadow } = useTheme();
  const insets = useSafeAreaInsets();
  const [decision, setDecision] = useState<UpdateDecision>({ kind: 'none' });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10000);
        const response = await fetch(`${STUDIO_SERVICE_URL}/v1/app-update`, {
          signal: controller.signal,
        }).finally(() => clearTimeout(timer));
        if (!response.ok) return;
        const info = parseAppUpdate(await response.json().catch(() => null));
        const dismissed = await readDismissed();
        if (!cancelled) {
          setDecision(updateDecision(installedVersion(), info, dismissed));
        }
      } catch {
        // Offline: say nothing, block nothing.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        cardWrap: {
          position: 'absolute',
          left: ScreenLayout.gutter,
          right: ScreenLayout.gutter,
          bottom: insets.bottom + Spacing.base,
        },
        card: {
          backgroundColor: Colors.surfaceElevated,
          borderRadius: Radius.xl,
          borderWidth: 1,
          borderColor: Colors.borderLight,
          padding: Spacing.lg,
          ...shadow.lg,
        },
        cardRow: { flexDirection: 'row', gap: Spacing.md },
        iconWrap: {
          width: 44,
          height: 44,
          borderRadius: 22,
          backgroundColor: Colors.primaryFaint,
          alignItems: 'center',
          justifyContent: 'center',
        },
        title: {
          fontSize: Typography.md,
          fontWeight: Typography.bold,
          color: Colors.textPrimary,
          lineHeight: 22,
        },
        body: {
          fontSize: Typography.base,
          color: Colors.textSecondary,
          lineHeight: 21,
          marginTop: 4,
        },
        actions: {
          flexDirection: 'row',
          gap: Spacing.md,
          marginTop: Spacing.base,
        },
        updateBtn: {
          flex: 1,
          backgroundColor: Colors.primary,
          borderRadius: Radius.lg,
          minHeight: 52,
          alignItems: 'center',
          justifyContent: 'center',
        },
        updateText: {
          color: Colors.onPrimary,
          fontSize: Typography.base,
          fontWeight: Typography.bold,
        },
        laterBtn: {
          minHeight: 52,
          paddingHorizontal: Spacing.lg,
          alignItems: 'center',
          justifyContent: 'center',
        },
        laterText: {
          color: Colors.textSecondary,
          fontSize: Typography.base,
          fontWeight: Typography.semibold,
        },
        dismissBtn: {
          minWidth: 44,
          minHeight: 44,
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: -Spacing.sm,
          marginRight: -Spacing.sm,
        },
        blockingWrap: {
          ...StyleSheet.absoluteFillObject,
          backgroundColor: Colors.background,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: ScreenLayout.gutter,
        },
        blockingIcon: {
          width: 72,
          height: 72,
          borderRadius: 36,
          backgroundColor: Colors.primaryFaint,
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: Spacing.lg,
        },
        blockingTitle: {
          fontSize: Typography.xl,
          fontWeight: Typography.bold,
          color: Colors.textPrimary,
          textAlign: 'center',
          lineHeight: 28,
        },
        blockingBody: {
          fontSize: Typography.base,
          color: Colors.textSecondary,
          textAlign: 'center',
          lineHeight: 22,
          marginTop: Spacing.md,
        },
        blockingBtn: {
          alignSelf: 'stretch',
          backgroundColor: Colors.primary,
          borderRadius: Radius.lg,
          minHeight: ScreenLayout.primaryMinHeight,
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: Spacing.xl,
        },
      }),
    [Colors, shadow, insets.bottom]
  );

  if (decision.kind === 'none') return null;
  const { info } = decision;
  const openStore = () => {
    void Linking.openURL(info.storeUrl ?? FALLBACK_STORE_URL).catch(() => {});
  };

  if (decision.kind === 'blocking') {
    return (
      <View style={styles.blockingWrap} accessibilityRole="alert">
        <View style={styles.blockingIcon}>
          <SvgIcon name="download-outline" size={32} color={Colors.primary} />
        </View>
        <Text style={styles.blockingTitle}>Please update TailorBook</Text>
        <Text style={styles.blockingBody}>
          {info.reason ??
            `This version (${installedVersion()}) is too old to keep working safely. Update to version ${info.latestVersion} to keep using TailorBook.`}
          {'\n\n'}Your records on this phone stay exactly as they are.
        </Text>
        <TouchableOpacity
          style={styles.blockingBtn}
          onPress={openStore}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Update now"
        >
          <Text style={styles.updateText}>Update now</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!allowOptional) return null;

  const dismiss = () => {
    void writeDismissed({ version: info.latestVersion, dismissedAt: Date.now() });
    setDecision({ kind: 'none' });
  };

  return (
    <FadeSlideIn index={0} distance={16} style={styles.cardWrap}>
      <View style={styles.card} accessibilityRole="alert">
        <View style={styles.cardRow}>
          <View style={styles.iconWrap}>
            <SvgIcon name="download-outline" size={22} color={Colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>A new TailorBook is ready</Text>
            <Text style={styles.body}>
              {info.message ??
                `Version ${info.latestVersion} is available. Update when it suits you — your records stay as they are.`}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.dismissBtn}
            onPress={dismiss}
            accessibilityRole="button"
            accessibilityLabel="Dismiss update reminder"
          >
            <SvgIcon name="close" size={20} color={Colors.textTertiary} />
          </TouchableOpacity>
        </View>
        <View style={styles.actions}>
          <View style={{ flex: 1 }}>
            <PressableScale
              style={styles.updateBtn}
              onPress={openStore}
              accessibilityLabel="Update now"
            >
              <Text style={styles.updateText}>Update now</Text>
            </PressableScale>
          </View>
          <TouchableOpacity
            style={styles.laterBtn}
            onPress={dismiss}
            accessibilityRole="button"
            accessibilityLabel="Remind me later"
          >
            <Text style={styles.laterText}>Later</Text>
          </TouchableOpacity>
        </View>
      </View>
    </FadeSlideIn>
  );
};
