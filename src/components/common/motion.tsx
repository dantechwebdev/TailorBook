/**
 * Motion components — the expensive-feeling layer, built on the tokens in
 * theme.ts and hooks in utils/animations.ts. Transform + opacity only,
 * reduced-motion respected, nothing ever blocks interaction.
 */

import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleProp,
  Text,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Motion } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import {
  enterEasing,
  staggerDelay,
  useCountUp,
  useEntrance,
  usePressScale,
  useReducedMotion,
} from '../../utils/animations';
import { SvgIcon } from './Icons';

// ─── Fade + slide entrance (cards, rows, bubbles, samples) ───────────────────

interface FadeSlideInProps {
  /** Stagger position; delay is capped by the motion tokens. */
  index?: number;
  delay?: number;
  distance?: number;
  /** Skip the entrance entirely (history replays, reduced contexts). */
  animate?: boolean;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

export const FadeSlideIn: React.FC<FadeSlideInProps> = ({
  index = 0,
  delay,
  distance = Motion.entranceDistance,
  animate = true,
  style,
  children,
}) => {
  const entrance = useEntrance(delay ?? staggerDelay(index), distance);
  if (!animate) return <View style={style}>{children}</View>;
  return <Animated.View style={[entrance.style, style]}>{children}</Animated.View>;
};

// ─── Pressable with 0.98 scale + light haptic ────────────────────────────────

interface PressableScaleProps {
  onPress?: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
  haptic?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityRole?: 'button' | 'tab' | 'link';
  accessibilityLabel?: string;
  accessibilityState?: { selected?: boolean; disabled?: boolean };
  hitSlop?: { top?: number; bottom?: number; left?: number; right?: number };
  children: React.ReactNode;
}

export const PressableScale: React.FC<PressableScaleProps> = ({
  onPress,
  onLongPress,
  disabled,
  haptic = true,
  style,
  accessibilityRole = 'button',
  accessibilityLabel,
  accessibilityState,
  hitSlop,
  children,
}) => {
  const press = usePressScale();
  return (
    <Animated.View style={press.style}>
      <Pressable
        onPress={() => {
          if (haptic && Platform.OS !== 'web') {
            Haptics.selectionAsync().catch(() => {});
          }
          onPress?.();
        }}
        onLongPress={onLongPress}
        onPressIn={press.handlers.onPressIn}
        onPressOut={press.handlers.onPressOut}
        disabled={disabled}
        accessibilityRole={accessibilityRole}
        accessibilityLabel={accessibilityLabel}
        accessibilityState={accessibilityState}
        hitSlop={hitSlop}
        style={style}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
};

// ─── Typing dots (Studio thinking) ────────────────────────────────────────────

const TypingDot: React.FC<{ index: number; color: string }> = ({ index, color }) => {
  const reduced = useReducedMotion();
  const value = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    if (reduced) {
      value.setValue(0.7);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(index * 160),
        Animated.timing(value, {
          toValue: 1, duration: 320,
          easing: Easing.inOut(Easing.ease), useNativeDriver: true,
        }),
        Animated.timing(value, {
          toValue: 0.35, duration: 320,
          easing: Easing.inOut(Easing.ease), useNativeDriver: true,
        }),
        Animated.delay((2 - index) * 160),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [index, reduced, value]);

  const scale = value.interpolate({ inputRange: [0.35, 1], outputRange: [0.8, 1.15] });
  return (
    <Animated.View
      style={{
        width: 7,
        height: 7,
        borderRadius: 4,
        backgroundColor: color,
        opacity: value,
        transform: [{ scale }],
      }}
    />
  );
};

export const TypingDots: React.FC<{ color?: string }> = ({ color }) => {
  const { colors } = useTheme();
  const c = color ?? colors.primary;
  return (
    <View
      style={{ flexDirection: 'row', gap: 5, alignItems: 'center' }}
      accessibilityLabel="Working"
    >
      {[0, 1, 2].map((i) => (
        <TypingDot key={i} index={i} color={c} />
      ))}
    </View>
  );
};

// ─── Success check (settles in, no bounce) ────────────────────────────────────

export const SuccessCheck: React.FC<{ size?: number; color?: string }> = ({
  size = 22,
  color,
}) => {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(reduced ? 1 : 0.6)).current;
  const opacity = useRef(new Animated.Value(reduced ? 1 : 0)).current;

  useEffect(() => {
    if (reduced) return;
    const anim = Animated.parallel([
      Animated.spring(scale, {
        toValue: 1, useNativeDriver: true, ...Motion.spring,
      }),
      Animated.timing(opacity, {
        toValue: 1, duration: Motion.duration.fast,
        easing: enterEasing, useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [reduced, scale, opacity]);

  return (
    <Animated.View style={{ opacity, transform: [{ scale }] }}>
      <SvgIcon name="checkmark-circle" size={size} color={color ?? colors.ready} />
    </Animated.View>
  );
};

// ─── Count-up text (home numbers) ─────────────────────────────────────────────

interface CountUpTextProps {
  value: number;
  prefix?: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  adjustsFontSizeToFit?: boolean;
}

export const CountUpText: React.FC<CountUpTextProps> = ({
  value,
  prefix = '',
  style,
  numberOfLines,
  adjustsFontSizeToFit,
}) => {
  const display = useCountUp(value);
  return (
    <Text
      style={style}
      numberOfLines={numberOfLines}
      adjustsFontSizeToFit={adjustsFontSizeToFit}
    >
      {prefix}
      {display}
    </Text>
  );
};
