import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { GoogleBrandColors, Radius, ScreenLayout, Spacing, Typography } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { BottomSheet } from '../common/BottomSheet';
import { SvgIcon } from '../common/Icons';
import { FadeSlideIn } from '../common/motion';
import { AccountSession } from '../../services/account/accountLogic';
import {
  googleSignInReady,
  signInWithGoogle,
} from '../../services/account/accountService';

// Pilot sign-in is Google-only (zero-spend decision, 2027-01-02):
// no email/password form, no verification-code email, no domain needed.
// The email/password service code stays in accountService for a later
// phase, but nothing in the pilot UI offers it.

export type AuthMode = 'create' | 'signIn';

interface AuthSheetProps {
  visible: boolean;
  initialMode: AuthMode;
  onClose: () => void;
  onSignedIn: (session: AccountSession) => void;
}

/** Google "G" drawn as SVG segments — no brand asset, no emoji. */
const GoogleMark: React.FC<{ size?: number }> = ({ size = 20 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path
      d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.4a4.6 4.6 0 0 1-2 3v2.6h3.2c1.9-1.8 3-4.4 3-7.5Z"
      fill={GoogleBrandColors.blue}
    />
    <Path
      d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.6c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22Z"
      fill={GoogleBrandColors.green}
    />
    <Path
      d="M6.4 13.9a6 6 0 0 1 0-3.8V7.5H3.1a10 10 0 0 0 0 9l3.3-2.6Z"
      fill={GoogleBrandColors.yellow}
    />
    <Path
      d="M12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.5l3.3 2.6C7.2 7.8 9.4 6 12 6Z"
      fill={GoogleBrandColors.red}
    />
  </Svg>
);

export const AuthSheet: React.FC<AuthSheetProps> = ({
  visible,
  initialMode,
  onClose,
  onSignedIn,
}) => {
  const { colors: Colors, shadow } = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const googleReady = googleSignInReady();

  useEffect(() => {
    if (visible) {
      setError(null);
      setBusy(false);
    }
  }, [visible]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        title: {
          fontSize: Typography.xl,
          fontWeight: Typography.bold,
          color: Colors.textPrimary,
          lineHeight: 28,
        },
        body: {
          fontSize: Typography.base,
          color: Colors.textSecondary,
          lineHeight: 22,
          marginTop: Spacing.sm,
        },
        googleBtn: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: Spacing.md,
          minHeight: ScreenLayout.primaryMinHeight,
          borderRadius: Radius.lg,
          borderWidth: 1,
          borderColor: Colors.border,
          backgroundColor: Colors.surface,
          marginTop: Spacing.lg,
        },
        googleBtnOff: { opacity: 0.55 },
        googleText: {
          fontSize: Typography.base,
          fontWeight: Typography.semibold,
          color: Colors.textPrimary,
        },
        googleNote: {
          fontSize: Typography.sm,
          color: Colors.textSecondary,
          lineHeight: 18,
          marginTop: Spacing.sm,
          textAlign: 'center',
        },
        errorBox: {
          flexDirection: 'row',
          gap: Spacing.sm,
          backgroundColor: Colors.overdueLight,
          borderRadius: Radius.lg,
          padding: Spacing.base,
          marginTop: Spacing.base,
        },
        errorText: {
          flex: 1,
          fontSize: Typography.base,
          color: Colors.textPrimary,
          lineHeight: 21,
        },
        quietBtn: {
          minHeight: 48,
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: Spacing.sm,
        },
        quietText: {
          fontSize: Typography.base,
          color: Colors.textSecondary,
          fontWeight: Typography.semibold,
        },
      }),
    [Colors, shadow]
  );

  const handleGoogle = async () => {
    if (!googleReady || busy) return;
    setBusy(true);
    setError(null);
    try {
      const session = await signInWithGoogle();
      onSignedIn(session);
      onClose();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Google sign-in did not finish. Try again in a few minutes.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} maxHeightRatio={0.92}>
      <FadeSlideIn key="google" index={0} distance={8}>
        <Text style={styles.title}>
          {initialMode === 'create' ? 'Keep a safe copy online' : 'Welcome back'}
        </Text>
        <Text style={styles.body}>
          Sign in with the Google account already on this phone — no new
          password to remember. Free while testing, no card needed.
        </Text>

        <TouchableOpacity
          style={[styles.googleBtn, !googleReady && styles.googleBtnOff]}
          onPress={handleGoogle}
          disabled={!googleReady || busy}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Continue with Google"
          accessibilityState={{ disabled: !googleReady }}
        >
          {busy ? (
            <ActivityIndicator color={Colors.primary} size="small" />
          ) : (
            <>
              <GoogleMark />
              <Text style={styles.googleText}>Continue with Google</Text>
            </>
          )}
        </TouchableOpacity>
        {!googleReady && (
          <Text style={styles.googleNote}>
            Google sign-in is not ready yet. Your records stay safe on this
            phone in the meantime.
          </Text>
        )}

        {error && (
          <View style={styles.errorBox} accessibilityRole="alert">
            <SvgIcon name="alert-circle" size={20} color={Colors.overdue} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        <TouchableOpacity
          style={styles.quietBtn}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Not now. Continue without an account"
        >
          <Text style={styles.quietText}>Not now</Text>
        </TouchableOpacity>
        <View style={{ height: Spacing.base }} />
      </FadeSlideIn>
    </BottomSheet>
  );
};
