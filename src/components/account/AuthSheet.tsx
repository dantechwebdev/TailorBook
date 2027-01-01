import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { GoogleBrandColors, Radius, ScreenLayout, Spacing, Typography } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { BottomSheet } from '../common/BottomSheet';
import { SvgIcon } from '../common/Icons';
import { FadeSlideIn, PressableScale, SuccessCheck } from '../common/motion';
import {
  codeProblem,
  emailProblem,
  normalizeCode,
  passwordProblem,
  AccountSession,
} from '../../services/account/accountLogic';
import {
  googleSignInReady,
  login,
  register,
  signInWithGoogle,
  verifyCode,
} from '../../services/account/accountService';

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
  const { colors: Colors, shadow, isDark } = useTheme();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [step, setStep] = useState<'form' | 'code'>('form');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<null | 'google' | 'email' | 'code' | 'resend'>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const googleReady = googleSignInReady();

  useEffect(() => {
    if (visible) {
      setMode(initialMode);
      setStep('form');
      setError(null);
      setNotice(null);
      setTouched(false);
      setCode('');
    }
  }, [visible, initialMode]);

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
        dividerRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Spacing.md,
          marginVertical: Spacing.lg,
        },
        dividerLine: { flex: 1, height: 1, backgroundColor: Colors.borderLight },
        dividerText: { fontSize: Typography.sm, color: Colors.textTertiary },
        field: { marginBottom: Spacing.base },
        label: {
          fontSize: Typography.sm,
          fontWeight: Typography.semibold,
          color: Colors.textSecondary,
          marginBottom: Spacing.sm,
        },
        inputWrap: {
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: Colors.inputBackground,
          borderRadius: Radius.lg,
          borderWidth: 1,
          borderColor: Colors.borderLight,
          paddingHorizontal: Spacing.base,
          minHeight: ScreenLayout.primaryMinHeight,
          ...shadow.sm,
        },
        input: {
          flex: 1,
          fontSize: Typography.base,
          color: Colors.textPrimary,
          paddingVertical: Spacing.md,
        },
        fieldError: {
          fontSize: Typography.sm,
          color: Colors.overdue,
          lineHeight: 18,
          marginTop: Spacing.sm,
        },
        errorBox: {
          flexDirection: 'row',
          gap: Spacing.sm,
          backgroundColor: Colors.overdueLight,
          borderRadius: Radius.lg,
          padding: Spacing.base,
          marginBottom: Spacing.base,
        },
        errorText: {
          flex: 1,
          fontSize: Typography.base,
          color: Colors.textPrimary,
          lineHeight: 21,
        },
        noticeBox: {
          flexDirection: 'row',
          gap: Spacing.sm,
          backgroundColor: Colors.readyLight,
          borderRadius: Radius.lg,
          padding: Spacing.base,
          marginBottom: Spacing.base,
        },
        primaryBtn: {
          backgroundColor: Colors.primary,
          borderRadius: Radius.lg,
          minHeight: ScreenLayout.primaryMinHeight,
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: Spacing.sm,
        },
        primaryText: {
          color: Colors.onPrimary,
          fontSize: Typography.base,
          fontWeight: Typography.bold,
        },
        quietBtn: {
          minHeight: 48,
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: Spacing.sm,
        },
        quietText: {
          fontSize: Typography.base,
          color: Colors.textLink,
          fontWeight: Typography.semibold,
        },
        codeInput: {
          flex: 1,
          fontSize: 26,
          fontWeight: Typography.bold,
          letterSpacing: 10,
          textAlign: 'center',
          color: Colors.textPrimary,
          paddingVertical: Spacing.md,
        },
      }),
    [Colors, shadow]
  );

  const emailErr = touched ? emailProblem(email) : null;
  const passwordErr = touched && mode === 'create' ? passwordProblem(password) : null;
  const codeErr = touched && step === 'code' ? codeProblem(code) : null;

  const finish = (session: AccountSession) => {
    setPassword('');
    setCode('');
    onSignedIn(session);
    onClose();
  };

  const handleGoogle = async () => {
    if (!googleReady || busy) return;
    setBusy('google');
    setError(null);
    try {
      finish(await signInWithGoogle());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Google sign-in did not finish. Try again, or use email below.');
    } finally {
      setBusy(null);
    }
  };

  const handleEmail = async () => {
    setTouched(true);
    if (emailProblem(email)) return;
    if (mode === 'create' && passwordProblem(password)) return;
    if (mode === 'signIn' && !password) {
      setError('Type your password.');
      return;
    }
    setBusy('email');
    setError(null);
    setNotice(null);
    try {
      const outcome =
        mode === 'create' ? await register(email, password) : await login(email, password);
      if (outcome.kind === 'session') {
        finish(outcome.session);
      } else {
        setStep('code');
        setTouched(false);
        setNotice(`We sent a 6-number code to ${email.trim()}. It may take a minute to arrive.`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again in a few minutes.');
    } finally {
      setBusy(null);
    }
  };

  const handleVerify = async () => {
    setTouched(true);
    if (codeProblem(code)) return;
    setBusy('code');
    setError(null);
    try {
      finish(await verifyCode(email, code));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That code did not work. Check your email, or ask for a new code.');
    } finally {
      setBusy(null);
    }
  };

  const handleResend = async () => {
    if (busy) return;
    setBusy('resend');
    setError(null);
    try {
      await register(email, password);
      setNotice(`A new code is on its way to ${email.trim()}. Use the newest one.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'We could not send a new code just now. Wait a minute and try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} maxHeightRatio={0.92}>
      {step === 'form' ? (
        <FadeSlideIn key="form" index={0} distance={8}>
          <Text style={styles.title}>
            {mode === 'create' ? 'Create your free account' : 'Welcome back'}
          </Text>
          <Text style={styles.body}>
            {mode === 'create'
              ? 'Keep a safe copy of your records online and unlock more. Free while we are testing — no card needed.'
              : 'Sign in to see your safe copy online and everything your account unlocks.'}
          </Text>

          <TouchableOpacity
            style={[styles.googleBtn, !googleReady && styles.googleBtnOff]}
            onPress={handleGoogle}
            disabled={!googleReady || busy !== null}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Continue with Google"
            accessibilityState={{ disabled: !googleReady }}
          >
            {busy === 'google' ? (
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
              Google sign-in is not ready yet. Email below works now.
            </Text>
          )}

          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>or use email</Text>
            <View style={styles.dividerLine} />
          </View>

          {error && (
            <View style={styles.errorBox} accessibilityRole="alert">
              <SvgIcon name="alert-circle" size={20} color={Colors.overdue} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          <View style={styles.field}>
            <Text style={styles.label}>Email address</Text>
            <View style={styles.inputWrap}>
              <TextInput
                keyboardAppearance={isDark ? 'dark' : 'light'}
                selectionColor={Colors.primary}
                style={styles.input}
                placeholder="you@example.com"
                placeholderTextColor={Colors.textTertiary}
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
                accessibilityLabel="Email address"
              />
            </View>
            {emailErr && <Text style={styles.fieldError}>{emailErr}</Text>}
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Password</Text>
            <View style={styles.inputWrap}>
              <TextInput
                keyboardAppearance={isDark ? 'dark' : 'light'}
                selectionColor={Colors.primary}
                style={styles.input}
                placeholder={mode === 'create' ? 'At least 8 characters' : 'Your password'}
                placeholderTextColor={Colors.textTertiary}
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
                textContentType={mode === 'create' ? 'newPassword' : 'password'}
                accessibilityLabel="Password"
              />
              <TouchableOpacity
                onPress={() => setShowPassword((v) => !v)}
                accessibilityRole="button"
                accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
              >
                <SvgIcon
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={22}
                  color={Colors.textSecondary}
                />
              </TouchableOpacity>
            </View>
            {passwordErr && <Text style={styles.fieldError}>{passwordErr}</Text>}
          </View>

          <PressableScale
            style={styles.primaryBtn}
            onPress={handleEmail}
            disabled={busy !== null}
            accessibilityLabel={mode === 'create' ? 'Create free account' : 'Sign in'}
          >
            {busy === 'email' ? (
              <ActivityIndicator color={Colors.onPrimary} size="small" />
            ) : (
              <Text style={styles.primaryText}>
                {mode === 'create' ? 'Create free account' : 'Sign in'}
              </Text>
            )}
          </PressableScale>

          <TouchableOpacity
            style={styles.quietBtn}
            onPress={() => {
              setMode(mode === 'create' ? 'signIn' : 'create');
              setError(null);
              setTouched(false);
            }}
            accessibilityRole="button"
            accessibilityLabel={
              mode === 'create'
                ? 'I already have an account. Sign in'
                : 'New here? Create a free account'
            }
          >
            <Text style={styles.quietText}>
              {mode === 'create'
                ? 'I already have an account'
                : 'New here? Create a free account'}
            </Text>
          </TouchableOpacity>
          <View style={{ height: Spacing.base }} />
        </FadeSlideIn>
      ) : (
        <FadeSlideIn key="code" index={0} distance={8}>
          <Text style={styles.title}>Check your email</Text>
          <Text style={styles.body}>
            We sent a 6-number code to {email.trim()}. Type it here to finish
            creating your account.
          </Text>

          <View style={{ height: Spacing.lg }} />
          {notice && !error && (
            <View style={styles.noticeBox}>
              <SuccessCheck size={22} />
              <Text style={styles.errorText}>{notice}</Text>
            </View>
          )}
          {error && (
            <View style={styles.errorBox} accessibilityRole="alert">
              <SvgIcon name="alert-circle" size={20} color={Colors.overdue} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          <View style={styles.field}>
            <Text style={styles.label}>Code from your email</Text>
            <View style={styles.inputWrap}>
              <TextInput
                keyboardAppearance={isDark ? 'dark' : 'light'}
                selectionColor={Colors.primary}
                style={styles.codeInput}
                placeholder="000000"
                placeholderTextColor={Colors.textTertiary}
                value={code}
                onChangeText={(v) => setCode(normalizeCode(v))}
                keyboardType="number-pad"
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
                maxLength={6}
                accessibilityLabel="6-number code from your email"
              />
            </View>
            {codeErr && <Text style={styles.fieldError}>{codeErr}</Text>}
          </View>

          <PressableScale
            style={styles.primaryBtn}
            onPress={handleVerify}
            disabled={busy !== null}
            accessibilityLabel="Confirm code and finish"
          >
            {busy === 'code' ? (
              <ActivityIndicator color={Colors.onPrimary} size="small" />
            ) : (
              <Text style={styles.primaryText}>Confirm and finish</Text>
            )}
          </PressableScale>

          <TouchableOpacity
            style={styles.quietBtn}
            onPress={handleResend}
            disabled={busy !== null}
            accessibilityRole="button"
            accessibilityLabel="Send a new code"
          >
            {busy === 'resend' ? (
              <ActivityIndicator color={Colors.primary} size="small" />
            ) : (
              <Text style={styles.quietText}>{'Didn\'t get it? Send a new code'}</Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.quietBtn}
            onPress={() => {
              setStep('form');
              setError(null);
              setNotice(null);
              setTouched(false);
            }}
            accessibilityRole="button"
            accessibilityLabel="Use a different email"
          >
            <Text style={[styles.quietText, { color: Colors.textSecondary }]}>
              Use a different email
            </Text>
          </TouchableOpacity>
          <View style={{ height: Spacing.base }} />
        </FadeSlideIn>
      )}
    </BottomSheet>
  );
};
