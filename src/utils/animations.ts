/**
 * animations.ts — TailorBook motion system
 *
 * UI/UX Pro Max rules applied here:
 * - Motion conveys meaning: entrances decelerate (ease-out), exits
 *   accelerate (ease-in), nothing bounces, nothing loops for decoration
 *   except loading states.
 * - 220-300ms for screens/cards, faster for press feedback, transform +
 *   opacity only so everything stays at 60fps on the native driver.
 * - Reduced motion is respected everywhere: entrances become instant,
 *   loops stop, count-ups land on the final number.
 * - Stagger is capped — a long list never queues animation forever.
 *
 * Built on the Animated API (Reanimated is installed but deliberately not
 * registered in babel — see babel.config.js; Animated covers every motion
 * here without the build cost).
 */

import { useRef, useEffect, useCallback, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform } from 'react-native';
import { Motion } from '../constants/theme';

export const enterEasing = Easing.bezier(...Motion.easing.enter);
export const exitEasing = Easing.bezier(...Motion.easing.exit);
export const standardEasing = Easing.bezier(...Motion.easing.standard);

/** Delay for the nth staggered item, capped. */
export function staggerDelay(index: number): number {
  return Math.min(Math.max(index, 0), Motion.stagger.maxItems) * Motion.stagger.step;
}

/** True when the tailor asked the phone for reduced motion. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let cancelled = false;
    if (Platform.OS === 'web') {
      try {
        const query = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
        if (query) {
          setReduced(query.matches);
          const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
          query.addEventListener?.('change', onChange);
          return () => query.removeEventListener?.('change', onChange);
        }
      } catch {
        // fall through to AccessibilityInfo
      }
    }
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (!cancelled) setReduced(value);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      (value) => setReduced(value)
    );
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, []);
  return reduced;
}

// ─── Entrance: fade + slide ───────────────────────────────────────────────────

export function useEntrance(delay = 0, distance: number = Motion.entranceDistance) {
  const reduced = useReducedMotion();
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(distance)).current;

  useEffect(() => {
    if (reduced) {
      opacity.setValue(1);
      translateY.setValue(0);
      return;
    }
    const cappedDelay = Math.min(delay, Motion.stagger.capMs);
    const anim = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: Motion.duration.base,
        delay: cappedDelay,
        easing: enterEasing,
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: Motion.duration.base,
        delay: cappedDelay,
        easing: enterEasing,
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [reduced, delay, distance, opacity, translateY]);

  return { style: { opacity, transform: [{ translateY }] } };
}

export function useStaggeredEntrance(
  count: number,
  staggerMs: number = Motion.stagger.step,
  baseDelay = 0
) {
  const reduced = useReducedMotion();
  const values = useRef(
    Array.from({ length: count }, () => ({
      opacity: new Animated.Value(0),
      translateY: new Animated.Value(Motion.entranceDistance),
    }))
  ).current;

  useEffect(() => {
    if (reduced) {
      values.forEach(({ opacity, translateY }) => {
        opacity.setValue(1);
        translateY.setValue(0);
      });
      return;
    }
    const animations = values.flatMap(({ opacity, translateY }, i) => {
      const delay = baseDelay + Math.min(i, Motion.stagger.maxItems) * staggerMs;
      return [
        Animated.timing(opacity, {
          toValue: 1, duration: Motion.duration.screen, delay,
          easing: enterEasing, useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: 0, duration: Motion.duration.screen, delay,
          easing: enterEasing, useNativeDriver: true,
        }),
      ];
    });
    const anim = Animated.parallel(animations);
    anim.start();
    return () => anim.stop();
  }, [count, reduced, staggerMs, baseDelay, values]);

  return values.map(({ opacity, translateY }) => ({
    opacity,
    transform: [{ translateY }],
  }));
}

// ─── Count-up (home numbers) ──────────────────────────────────────────────────

export function useCountUp(
  target: number,
  duration: number = Motion.duration.countUp,
  delay = 0
): string {
  const reduced = useReducedMotion();
  const animValue = useRef(new Animated.Value(0)).current;
  const [display, setDisplay] = useState('0');
  const previousRef = useRef(0);

  useEffect(() => {
    const id = animValue.addListener(({ value }) => {
      setDisplay(Math.round(value).toLocaleString('en-NG'));
    });
    return () => animValue.removeListener(id);
  }, [animValue]);

  useEffect(() => {
    if (reduced) {
      animValue.setValue(target);
      setDisplay(Math.round(target).toLocaleString('en-NG'));
      previousRef.current = target;
      return;
    }
    animValue.setValue(previousRef.current);
    const anim = Animated.timing(animValue, {
      toValue: target,
      duration,
      delay,
      easing: enterEasing,
      useNativeDriver: false, // drives text
    });
    anim.start(({ finished }) => {
      if (finished) previousRef.current = target;
    });
    return () => anim.stop();
  }, [target, duration, delay, reduced, animValue]);

  return display;
}

// ─── Press feedback: scale 0.98, spring back, no bounce ──────────────────────

export function usePressScale() {
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;

  const onPressIn = useCallback(() => {
    if (reduced) return;
    Animated.spring(scale, {
      toValue: Motion.pressScale,
      useNativeDriver: true,
      ...Motion.pressSpring,
    }).start();
  }, [reduced, scale]);

  const onPressOut = useCallback(() => {
    if (reduced) return;
    Animated.spring(scale, {
      toValue: 1,
      useNativeDriver: true,
      ...Motion.pressSpring,
    }).start();
  }, [reduced, scale]);

  return {
    style: { transform: [{ scale }] },
    handlers: { onPressIn, onPressOut },
  };
}

/** Legacy name kept for existing call sites; now the 0.98 press scale. */
export const useShimmerPress = usePressScale;

// ─── Loops (loading / alive states only) ──────────────────────────────────────

export function useFloatLoop(distance = 5, duration = 2400) {
  const reduced = useReducedMotion();
  const translateY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduced) {
      translateY.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(translateY, {
          toValue: -distance, duration: duration / 2,
          easing: Easing.inOut(Easing.sin), useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: 0, duration: duration / 2,
          easing: Easing.inOut(Easing.sin), useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [distance, duration, reduced, translateY]);

  return { style: { transform: [{ translateY }] } };
}

/** Skeleton shimmer: opacity breathing, still under reduced motion. */
export function usePulseLoop(active = true) {
  const reduced = useReducedMotion();
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!active || reduced) {
      opacity.setValue(reduced ? 0.7 : 1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.4, duration: Motion.duration.slow,
          easing: Easing.inOut(Easing.ease), useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1, duration: Motion.duration.slow,
          easing: Easing.inOut(Easing.ease), useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [active, reduced, opacity]);

  return { style: { opacity } };
}

export function useSpinLoop(active: boolean, duration = 1200) {
  const reduced = useReducedMotion();
  const spin = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!active || reduced) {
      spin.setValue(0);
      return;
    }
    spin.setValue(0);
    const loop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1, duration, easing: Easing.linear, useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [active, duration, reduced, spin]);

  const rotate = spin.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });
  return { style: { transform: [{ rotate }] } };
}

// ─── One-shot accents ─────────────────────────────────────────────────────────

export function useSpringScale(from = 0.92, to = 1, delay = 0) {
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(from)).current;

  useEffect(() => {
    if (reduced) {
      scale.setValue(to);
      return;
    }
    const anim = Animated.spring(scale, {
      toValue: to,
      delay,
      useNativeDriver: true,
      ...Motion.spring,
    });
    anim.start();
    return () => anim.stop();
  }, [from, to, delay, reduced, scale]);

  const pulse = useCallback(() => {
    if (reduced) return;
    Animated.sequence([
      Animated.spring(scale, {
        toValue: 1.06, useNativeDriver: true, ...Motion.pressSpring,
      }),
      Animated.spring(scale, {
        toValue: 1, useNativeDriver: true, ...Motion.spring,
      }),
    ]).start();
  }, [reduced, scale]);

  return { style: { transform: [{ scale }] }, pulse };
}

export function useBellShake(hasUnread: boolean) {
  const reduced = useReducedMotion();
  const rotate = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!hasUnread || reduced) return;
    const timeout = setTimeout(() => {
      Animated.sequence([
        Animated.timing(rotate, { toValue: 5, duration: 60, useNativeDriver: true }),
        Animated.timing(rotate, { toValue: -5, duration: 80, useNativeDriver: true }),
        Animated.timing(rotate, { toValue: 3, duration: 70, useNativeDriver: true }),
        Animated.timing(rotate, { toValue: -3, duration: 70, useNativeDriver: true }),
        Animated.timing(rotate, { toValue: 0, duration: 60, useNativeDriver: true }),
      ]).start();
    }, 900);
    return () => clearTimeout(timeout);
  }, [hasUnread, reduced, rotate]);

  const rotateInterp = rotate.interpolate({
    inputRange: [-10, 0, 10],
    outputRange: ['-10deg', '0deg', '10deg'],
  });
  return { style: { transform: [{ rotate: rotateInterp }] } };
}

export function useStatusFill(totalStages: number) {
  const progress = useRef(new Animated.Value(0)).current;
  const fillTo = useCallback(
    (stageIndex: number) => {
      Animated.timing(progress, {
        toValue: totalStages > 1 ? stageIndex / (totalStages - 1) : 1,
        duration: Motion.duration.base,
        easing: enterEasing,
        useNativeDriver: false, // drives width %
      }).start();
    },
    [progress, totalStages]
  );
  return { progress, fillTo };
}

export function useFadeIn(delay = 0, duration: number = Motion.duration.screen) {
  const reduced = useReducedMotion();
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduced) {
      opacity.setValue(1);
      return;
    }
    const anim = Animated.timing(opacity, {
      toValue: 1,
      duration,
      delay: Math.min(delay, Motion.stagger.capMs),
      easing: enterEasing,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [delay, duration, reduced, opacity]);

  return { style: { opacity } };
}
