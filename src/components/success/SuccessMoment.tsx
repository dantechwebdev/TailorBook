/**
 * Success moments — small celebrations for real work done.
 *
 * Flagship (job created): a needle draws a stitching thread across the
 * sheet, tasteful particles drift, copy names the customer, garment and
 * delivery day, and the next actions are right there. Variants cover
 * customer added, payment recorded, design approved and invoice sent.
 *
 * Never traps: backdrop tap, close button, any action, or an 8-second
 * auto-dismiss all close it. Reduced motion: no particles, thread shown
 * already stitched, everything else identical.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  ImageSourcePropType,
  Modal,
  Platform,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Motion, Radius, ScreenLayout, Spacing, Typography } from '../../constants/theme';
import {
  CoinArt, DeliveredArt, HangerArt, ScissorsArt, StitchArt, TapeArt,
} from './craftArt';
import { useTheme } from '../../context/ThemeContext';
import { BottomSheet } from '../common/BottomSheet';
import { SvgIcon } from '../common/Icons';
import { FadeSlideIn, PressableScale } from '../common/motion';
import { useReducedMotion } from '../../utils/animations';
import { HeroScrim } from '../../screens/onboarding/onboardingArt';
import {
  SuccessContext,
  SuccessKind,
  successCopy,
} from '../../services/success/successLogic';

export interface SuccessAction {
  label: string;
  icon: string;
  primary?: boolean;
  onPress: () => void;
}

export interface SuccessMomentPayload {
  kind: SuccessKind;
  context: SuccessContext;
  seed: string;
  actions: SuccessAction[];
}

// ─── Flagship moments: onboarding treatment ─────────────────────────────────
// Job booked / ready / delivered get the full-bleed design hero, dark plum
// shade and centred serif text Reginald approved on onboarding. Heroes are
// reused from assets/onboarding (zero new image weight), picked by garment.

const HERO = {
  agbada: require('../../../assets/onboarding/hero-agbada-fine.jpg'),
  senator: require('../../../assets/onboarding/hero-senator-gold.jpg'),
  gown: require('../../../assets/onboarding/hero-gown.jpg'),
  evening: require('../../../assets/onboarding/hero-evening.jpg'),
  suit: require('../../../assets/onboarding/hero-pattern-suit.jpg'),
} as const;

const FLAGSHIP: Partial<Record<SuccessKind, { eyebrow: string; hero: ImageSourcePropType }>> = {
  job_created: { eyebrow: 'Job booked', hero: HERO.agbada },
  ready_pickup: { eyebrow: 'Ready for pickup', hero: HERO.evening },
  job_delivered: { eyebrow: 'Delivered', hero: HERO.senator },
};

function flagshipHero(kind: SuccessKind, garment?: string): ImageSourcePropType {
  const g = (garment ?? '').toLowerCase();
  if (/gown|dress|blouse|skirt|aso|lace/.test(g)) return HERO.gown;
  if (/suit|blazer|tux/.test(g)) return HERO.suit;
  if (/agbada|babariga|boubou/.test(g)) return HERO.agbada;
  if (/senator|kaftan|native|isiagu|danshiki/.test(g)) return HERO.senator;
  return FLAGSHIP[kind]?.hero ?? HERO.agbada;
}

const SERIF = Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia, serif' });

// ─── Tiny event bus so any screen can celebrate without prop drilling ────────

type Listener = (payload: SuccessMomentPayload) => void;
const listeners = new Set<Listener>();

export function showSuccessMoment(payload: SuccessMomentPayload): void {
  listeners.forEach((listener) => listener(payload));
}

// ─── Particles (tasteful, transform/opacity only) ─────────────────────────────

const PARTICLES = [
  { x: -96, y: -34, size: 7, delay: 0 },
  { x: -64, y: -58, size: 5, delay: 60 },
  { x: -28, y: -72, size: 6, delay: 120 },
  { x: 24, y: -70, size: 5, delay: 40 },
  { x: 62, y: -56, size: 7, delay: 100 },
  { x: 98, y: -30, size: 5, delay: 160 },
  { x: -112, y: 6, size: 5, delay: 140 },
  { x: 114, y: 8, size: 6, delay: 80 },
  { x: -44, y: -84, size: 4, delay: 200 },
  { x: 44, y: -86, size: 4, delay: 180 },
];

const Particle: React.FC<{
  spec: (typeof PARTICLES)[number];
  color: string;
  playKey: string;
}> = ({ spec, color, playKey }) => {
  const value = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    value.setValue(0);
    const anim = Animated.timing(value, {
      toValue: 1,
      duration: 950,
      delay: spec.delay,
      easing: Easing.bezier(...Motion.easing.enter),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [playKey, spec.delay, value]);

  const translateX = value.interpolate({ inputRange: [0, 1], outputRange: [0, spec.x] });
  const translateY = value.interpolate({ inputRange: [0, 1], outputRange: [0, spec.y] });
  const opacity = value.interpolate({
    inputRange: [0, 0.25, 1],
    outputRange: [0, 1, 0],
  });
  const scale = value.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] });
  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: '50%',
        top: 44,
        width: spec.size,
        height: spec.size,
        borderRadius: spec.size / 2,
        backgroundColor: color,
        opacity,
        transform: [{ translateX }, { translateY }, { scale }],
      }}
    />
  );
};

// ─── Host ─────────────────────────────────────────────────────────────────────

export const SuccessMomentHost: React.FC = () => {
  const { colors: Colors } = useTheme();
  const reduced = useReducedMotion();
  const [payload, setPayload] = useState<SuccessMomentPayload | null>(null);
  const [visible, setVisible] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heroAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return;
    if (reduced) { heroAnim.setValue(1); return; }
    heroAnim.setValue(0);
    const anim = Animated.timing(heroAnim, {
      toValue: 1, duration: 900,
      easing: Easing.bezier(...Motion.easing.enter),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [visible, payload?.seed, reduced, heroAnim]);

  const close = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setVisible(false);
  };

  useEffect(() => {
    const listener: Listener = (next) => {
      setPayload(next);
      setVisible(true);
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          () => {}
        );
      }
      if (timerRef.current) clearTimeout(timerRef.current);
      // Auto-dismiss: a celebration, never a trap.
      timerRef.current = setTimeout(() => setVisible(false), 8000);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        artWrap: { alignItems: 'center', paddingTop: Spacing.sm },
        title: {
          fontSize: Typography.xl,
          fontWeight: Typography.bold,
          color: Colors.textPrimary,
          textAlign: 'center', lineHeight: 16,
          lineHeight: 28,
          marginTop: Spacing.base,
        },
        body: {
          fontSize: Typography.base,
          color: Colors.textSecondary,
          textAlign: 'center', lineHeight: 16,
          lineHeight: 22,
          marginTop: Spacing.sm,
        },
        chip: {
          alignSelf: 'center',
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          backgroundColor: Colors.primaryFaint,
          borderRadius: Radius.full,
          paddingHorizontal: Spacing.md,
          paddingVertical: 7,
          marginTop: Spacing.base,
        },
        chipText: {
          fontSize: Typography.sm,
          fontWeight: Typography.semibold,
          color: Colors.primary,
        },
        actions: { marginTop: Spacing.lg, gap: Spacing.sm },
        primaryBtn: {
          backgroundColor: Colors.primary,
          borderRadius: Radius.lg,
          minHeight: ScreenLayout.primaryMinHeight,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: Spacing.sm,
        },
        primaryText: {
          color: Colors.onPrimary,
          fontSize: Typography.base,
          fontWeight: Typography.bold,
        },
        secondaryRow: {
          flexDirection: 'row',
          alignItems: 'flex-start',
          gap: Spacing.sm,
        },
        secondaryBtn: {
          height: 64,
          borderRadius: Radius.lg,
          borderWidth: 1,
          borderColor: Colors.border,
          backgroundColor: Colors.surface,
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 4,
          paddingHorizontal: Spacing.xs,
          paddingVertical: Spacing.sm,
        },
        secondaryText: {
          fontSize: Typography.sm,
          textAlign: 'center', lineHeight: 16,
          fontWeight: Typography.semibold,
          color: Colors.textPrimary,
        },
        closeBtn: {
          position: 'absolute',
          right: 0,
          top: 0,
          minWidth: 44,
          minHeight: 44,
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 2,
        },
      }),
    [Colors]
  );

  if (!payload) return null;
  const copy = successCopy(payload.kind, payload.context, payload.seed);
  const primary = payload.actions.find((a) => a.primary) ?? payload.actions[0];
  const secondary = payload.actions.filter((a) => a !== primary);
  const particleColors = [Colors.accent, Colors.primary, Colors.ready];

  const flagship = FLAGSHIP[payload.kind];
  if (flagship) {
    return (
      <Modal visible={visible} animationType="fade" onRequestClose={close} statusBarTranslucent>
        <View style={{ flex: 1, backgroundColor: Colors.brand }}>
          <Animated.Image
            source={flagshipHero(payload.kind, payload.context.garment)}
            resizeMode="cover"
            accessibilityElementsHidden
            style={[
              StyleSheet.absoluteFillObject,
              {
                width: '100%', height: '100%',
                opacity: heroAnim.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }),
                transform: [{ scale: heroAnim.interpolate({ inputRange: [0, 1], outputRange: [1.06, 1] }) }],
              },
            ]}
          />
          <HeroScrim />
          <SafeAreaView style={{ flex: 1 }}>
            <View style={{ alignItems: 'flex-end', paddingHorizontal: ScreenLayout.gutter, paddingTop: Spacing.md }}>
              <TouchableOpacity
                onPress={close}
                accessibilityRole="button"
                accessibilityLabel="Close"
                style={{
                  width: 44, height: 44, borderRadius: 22,
                  backgroundColor: Colors.overlay,
                  alignItems: 'center', justifyContent: 'center',
                }}
              >
                <SvgIcon name="close" size={20} color={Colors.onBrand} />
              </TouchableOpacity>
            </View>
            <View style={{ flex: 1, justifyContent: 'flex-end', paddingHorizontal: Spacing.xl, paddingBottom: Spacing.lg }}>
              <View style={{ alignItems: 'center' }}>
                {!reduced &&
                  PARTICLES.map((spec, i) => (
                    <Particle
                      key={`${payload.seed}-${i}`}
                      spec={spec}
                      color={particleColors[i % particleColors.length]}
                      playKey={payload.seed}
                    />
                  ))}
                {payload.kind === 'job_delivered' ? (
                  <DeliveredArt playKey={payload.seed} onDark />
                ) : payload.kind === 'ready_pickup' ? (
                  <HangerArt playKey={payload.seed} onDark />
                ) : (
                  <StitchArt playKey={payload.seed} onDark />
                )}
              </View>
              <FadeSlideIn index={1} distance={8}>
                <Text style={{
                  color: Colors.accent, fontSize: Typography.sm, fontWeight: Typography.bold,
                  letterSpacing: 2.5, textTransform: 'uppercase', textAlign: 'center', lineHeight: 16,
                  marginTop: Spacing.base, marginBottom: Spacing.sm,
                }}>
                  {flagship.eyebrow}
                </Text>
                <Text
                  accessibilityRole="header"
                  style={{
                    fontFamily: SERIF, color: Colors.onBrand, fontSize: 30, lineHeight: 37,
                    fontWeight: Typography.bold, textAlign: 'center', lineHeight: 16, marginBottom: Spacing.sm,
                  }}
                >
                  {copy.title}
                </Text>
                <Text style={{
                  color: Colors.onBrandMuted, fontSize: Typography.base, lineHeight: 22,
                  textAlign: 'center', lineHeight: 16, maxWidth: 340, alignSelf: 'center',
                }}>
                  {copy.body}
                </Text>
                <View style={{
                  alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6,
                  backgroundColor: Colors.onBrandFaint, borderRadius: Radius.full,
                  paddingHorizontal: Spacing.md, paddingVertical: 7, marginTop: Spacing.base,
                }}>
                  <SvgIcon name="checkmark" size={14} color={Colors.accent} />
                  <Text style={{ fontSize: Typography.sm, fontWeight: Typography.semibold, color: Colors.onBrand }}>
                    {copy.chip}
                  </Text>
                </View>
              </FadeSlideIn>
              <FadeSlideIn index={2} distance={8} style={{ marginTop: Spacing.lg, gap: Spacing.sm }}>
                {primary && (
                  <PressableScale
                    style={styles.primaryBtn}
                    onPress={() => { close(); primary.onPress(); }}
                    accessibilityLabel={primary.label}
                  >
                    <SvgIcon name={primary.icon} size={20} color={Colors.onPrimary} />
                    <Text style={styles.primaryText}>{primary.label}</Text>
                  </PressableScale>
                )}
                {secondary.length > 0 && (
                  <View style={styles.secondaryRow}>
                    {secondary.map((action) => (
                      <View key={action.label} style={{ flex: 1 }}>
                        <PressableScale
                          style={[styles.secondaryBtn, { backgroundColor: Colors.overlay, borderColor: Colors.onBrandFaint }]}
                          onPress={() => { close(); action.onPress(); }}
                          accessibilityLabel={action.label}
                        >
                          <SvgIcon name={action.icon} size={18} color={Colors.accent} />
                          <Text style={[styles.secondaryText, { color: Colors.onBrand }]}>{action.label}</Text>
                        </PressableScale>
                      </View>
                    ))}
                  </View>
                )}
              </FadeSlideIn>
            </View>
          </SafeAreaView>
        </View>
      </Modal>
    );
  }

  return (
    <BottomSheet visible={visible} onClose={close} maxHeightRatio={0.9}>
      <View>
        <TouchableOpacity
          style={styles.closeBtn}
          onPress={close}
          accessibilityRole="button"
          accessibilityLabel="Close"
        >
          <SvgIcon name="close" size={20} color={Colors.textTertiary} />
        </TouchableOpacity>

        <View style={styles.artWrap}>
          {!reduced &&
            PARTICLES.map((spec, i) => (
              <Particle
                key={`${payload.seed}-${i}`}
                spec={spec}
                color={particleColors[i % particleColors.length]}
                playKey={payload.seed}
              />
            ))}
          {payload.kind === 'cutting_started' ? (
            <ScissorsArt playKey={payload.seed} />
          ) : payload.kind === 'measurements_saved' ? (
            <TapeArt playKey={payload.seed} />
          ) : payload.kind === 'job_delivered' ? (
            <DeliveredArt playKey={payload.seed} />
          ) : payload.kind === 'ready_pickup' || payload.kind === 'finishing_started' ? (
            <HangerArt playKey={payload.seed} />
          ) : payload.kind === 'payment_recorded' ? (
            <CoinArt playKey={payload.seed} />
          ) : (
            <StitchArt playKey={payload.seed} />
          )}
        </View>

        <FadeSlideIn index={1} distance={8}>
          <Text style={styles.title}>{copy.title}</Text>
          <Text style={styles.body}>{copy.body}</Text>
          <View style={styles.chip}>
            <SvgIcon name="checkmark" size={14} color={Colors.primary} />
            <Text style={styles.chipText}>{copy.chip}</Text>
          </View>
        </FadeSlideIn>

        <FadeSlideIn index={2} distance={8} style={styles.actions}>
          {primary && (
            <PressableScale
              style={styles.primaryBtn}
              onPress={() => {
                close();
                primary.onPress();
              }}
              accessibilityLabel={primary.label}
            >
              <SvgIcon name={primary.icon} size={20} color={Colors.onPrimary} />
              <Text style={styles.primaryText}>{primary.label}</Text>
            </PressableScale>
          )}
          {secondary.length > 0 && (
            <View style={styles.secondaryRow}>
              {secondary.map((action) => (
                <View key={action.label} style={{ flex: 1 }}>
                  <PressableScale
                    style={styles.secondaryBtn}
                    onPress={() => {
                      close();
                      action.onPress();
                    }}
                    accessibilityLabel={action.label}
                  >
                    <SvgIcon name={action.icon} size={18} color={Colors.primary} />
                    <Text style={styles.secondaryText}>{action.label}</Text>
                  </PressableScale>
                </View>
              ))}
            </View>
          )}
        </FadeSlideIn>
        <View style={{ height: Spacing.base }} />
      </View>
    </BottomSheet>
  );
};
