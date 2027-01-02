import 'react-native-gesture-handler';
import React, { useEffect, useState, useRef } from 'react';
import { StatusBar, View, Text, StyleSheet, AppState, Pressable } from 'react-native';
import { NavigationContainer, useNavigationContainerRef, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import AppNavigator from './src/navigation/AppNavigator';
import OnboardingFlow from './src/screens/onboarding/OnboardingFlow';
import { AppUpdatePrompt } from './src/components/appupdate/AppUpdatePrompt';
import { SuccessMomentHost } from './src/components/success/SuccessMoment';
import { useStore } from './src/context/store';
import { ThemeProvider, useTheme } from './src/context/ThemeContext';
import { ToastProvider } from './src/components/common/Toast';
import { Logo } from './src/components/common/Icons';
import {
  requestNotificationPermissions,
  addNotificationResponseListener,
  clearBadge,
  getLastNotificationResponse,
} from './src/utils/notifications';
import { Typography, Spacing } from './src/constants/theme';

SplashScreen.preventAutoHideAsync();

// ─── Loading / Splash View ─────────────────────────────────────────────────────

const SplashView: React.FC<{ onReady: () => void }> = ({ onReady }) => {
  useEffect(() => {
    const timeout = setTimeout(onReady, 1400);
    return () => clearTimeout(timeout);
  }, []);

  // Fixed brand splash — deliberately NOT themed. It paints before persisted
  // appearance is hydrated, so using palette colors here flashed the wrong
  // theme shade on every cold start. Matches native splash bg (#4B3FA0).
  return (
    <View style={splashStyles.container}>
      <StatusBar barStyle="light-content" />
      <View style={splashStyles.logoWrap}>
        <Logo size={52} variant="white" />
      </View>
      <Text style={splashStyles.title}>TailorBook</Text>
      <Text style={splashStyles.subtitle}>Your digital customer book</Text>
    </View>
  );
};

const splashStyles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
    backgroundColor: '#4B3FA0',
  },
  logoWrap: {
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.md,
    padding: Spacing.lg,
  },
  title: {
    fontSize: 36,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  subtitle: {
    fontSize: Typography.base,
    color: 'rgba(255,255,255,0.75)',
    fontWeight: '400',
  },
});

// ─── Notification Deep-Link Navigation ─────────────────────────────────────────
// Tapping a reminder must open directly into that job — no dead ends. This
// works for three distinct cases: a tap while the app is foregrounded, a tap
// that brings a backgrounded app forward, and a tap that cold-starts the app
// from fully closed (checked once via getLastNotificationResponse on mount,
// since the live listener alone never fires for that last case).
type NotificationTarget =
  | { kind: 'job'; jobId: string }
  | { kind: 'jobs' }
  | { kind: 'note'; noteId: string };

function navigateToTarget(navRef: ReturnType<typeof useNavigationContainerRef>, target: NotificationTarget) {
  if (!navRef.isReady()) return;
  const navigate = navRef.navigate as unknown as (name: string, params?: object) => void;
  if (target.kind === 'jobs') {
    // Daily alert lands on Jobs — where every job lives.
    navigate('MainTabs', { screen: 'JobsStack', params: { screen: 'JobList' } });
    return;
  }
  if (target.kind === 'note') {
    // Scratch Pad reminder tap lands on the notes dashboard.
    navigate('ScratchPadScreen');
    return;
  }
  // JobDetail is reachable from either the Jobs tab or Customers tab stack;
  // Jobs is the more direct path for a reminder tap.
  navigate('MainTabs', {
    screen: 'JobsStack',
    params: { screen: 'JobList', params: { expandJobId: target.jobId } },
  });
}

// ─── App Content (inside ThemeProvider) ───────────────────────────────────────

function AppContent() {
  const { initialize, isInitialized, settings, reconcileNotifications } = useStore();
  const { colors, isDark } = useTheme();
  const [showSplash, setShowSplash] = useState(true);
  const [appReady, setAppReady] = useState(false);
  const [bootError, setBootError] = useState(false);
  const [bootAttempt, setBootAttempt] = useState(0);
  const navigationRef = useNavigationContainerRef();
  // A notification can be tapped before NavigationContainer finishes mounting
  // (cold start). Queue the target jobId and flush it once nav is ready,
  // instead of silently dropping it.
  const pendingTargetRef = useRef<NotificationTarget | null>(null);

  useEffect(() => {
    const boot = async () => {
      try {
        await initialize();
        await clearBadge();
        // Cold start: the app was fully closed and opened by tapping a
        // reminder. The live response listener below never fires for this
        // case — it only catches taps while already running/backgrounded.
        const coldStartTarget = await getLastNotificationResponse();
        if (coldStartTarget) pendingTargetRef.current = coldStartTarget;
      } catch (e) {
        // Never fake an empty book: surface the failure with a retry.
        if (__DEV__) console.warn('Boot error:', e);
        setBootError(true);
      } finally {
        setAppReady(true);
        SplashScreen.hideAsync();
      }
    };
    boot();
  }, [bootAttempt]);

  // Ask for notification permission only once onboarding is done (a cold
  // boot prompt before the tailor knows the app gets reflexively denied,
  // and Android 13+ then never shows it again). Existing users who already
  // finished onboarding get the prompt here on first launch of this build.
  const onboardingComplete = settings.onboardingComplete === '1';
  useEffect(() => {
    if (appReady && onboardingComplete) {
      requestNotificationPermissions().then(() => reconcileNotifications()).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appReady, onboardingComplete]);

  // Returning from system settings (permission / exact-alarm grant) or
  // simply reopening the app: re-check and repair the OS schedule.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        clearBadge();
        reconcileNotifications().catch(() => {});
      }
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Foreground / background tap: fires immediately since the app is already
  // alive to receive it.
  useEffect(() => {
    const sub = addNotificationResponseListener((target) => {
      if (navigationRef.isReady()) {
        navigateToTarget(navigationRef, target);
      } else {
        pendingTargetRef.current = target;
      }
    });
    return () => sub.remove();
  }, []);

  // Flush a queued cold-start (or early) tap once navigation is actually ready.
  const handleNavigationReady = () => {
    if (pendingTargetRef.current) {
      const target = pendingTargetRef.current;
      pendingTargetRef.current = null;
      navigateToTarget(navigationRef, target);
    }
  };

  // No themed paint before persisted appearance is hydrated: the fixed
  // brand splash covers boot, so a selected Light theme never flashes dark
  // (or vice versa) while SQLite settings load.
  if (showSplash || !appReady) {
    return <SplashView onReady={() => setShowSplash(false)} />;
  }

  if (bootError) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', padding: Spacing.xl, gap: Spacing.md }}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
        <Text accessibilityRole="header" style={{ fontSize: Typography.xl, fontWeight: Typography.bold, color: colors.textPrimary, textAlign: 'center' }}>
          Your book could not open
        </Text>
        <Text style={{ fontSize: Typography.base, color: colors.textSecondary, textAlign: 'center', lineHeight: 22 }}>
          Something went wrong reading your records on this phone. Your data is still here — try again.
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Try again"
          onPress={() => { setBootError(false); setAppReady(false); setBootAttempt((n) => n + 1); }}
          style={{ backgroundColor: colors.primary, borderRadius: 16, minHeight: 56, paddingHorizontal: Spacing.xl, alignItems: 'center', justifyContent: 'center', marginTop: Spacing.sm }}
        >
          <Text style={{ color: colors.onPrimary, fontSize: Typography.md, fontWeight: Typography.bold }}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  const statusBar = (
    <StatusBar
      barStyle={isDark ? 'light-content' : 'dark-content'}
    />
  );

  // Show onboarding on first launch (themed + status bar like every screen)
  if (settings.onboardingComplete !== '1') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        {statusBar}
        <OnboardingFlow onComplete={() => {}} />
        <AppUpdatePrompt allowOptional={false} />
      </View>
    );
  }

  const navigationTheme = {
    ...(isDark ? DarkTheme : DefaultTheme),
    dark: isDark,
    colors: {
      ...(isDark ? DarkTheme.colors : DefaultTheme.colors),
      primary: colors.primary,
      background: colors.background,
      card: colors.surface,
      text: colors.textPrimary,
      border: colors.border,
      notification: colors.overdue,
    },
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {statusBar}
      <NavigationContainer ref={navigationRef} onReady={handleNavigationReady} theme={navigationTheme}>
        <AppNavigator />
      </NavigationContainer>
      <AppUpdatePrompt allowOptional />
      <SuccessMomentHost />
    </View>
  );
}

// ─── Root App ──────────────────────────────────────────────────────────────────

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          {/* ToastProvider needs theme colors, and must wrap every screen that
              might call useToast() — both satisfied by placing it here. */}
          <ToastProvider>
            <AppContent />
          </ToastProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
