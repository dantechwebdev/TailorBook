/**
 * Onboarding hero art — full-bleed design photos (Reginald's own AI Studio
 * samples, compressed into assets/onboarding/) under a dark plum gradient
 * scrim, with an animated tailor-craft SVG motif stitched over each one:
 * needle/thread, measuring tape, chalk line, swatch fan, coins, calendar.
 *
 * Code-only SVG overlays, transform/opacity/stroke-draw only, gentle
 * ease-out, and a finished static drawing under reduced motion.
 */

import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import { Motion } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { useReducedMotion } from '../../utils/animations';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedG = Animated.createAnimatedComponent(G);
const AnimatedRect = Animated.createAnimatedComponent(Rect);

export type CraftKind =
  | 'stitch'
  | 'studio'
  | 'tape'
  | 'signboard'
  | 'nameplate'
  | 'chat'
  | 'swatches'
  | 'coins'
  | 'rail'
  | 'calendar'
  | 'check';

/** Dark plum gradient scrim: light at the top so the garment sings,
 *  deep through the centre/bottom so centred white text keeps ≥4.5:1. */
export const HeroScrim: React.FC = () => {
  const { colors } = useTheme();
  return (
    <Svg
      style={StyleSheet.absoluteFill}
      width="100%"
      height="100%"
      preserveAspectRatio="none"
      viewBox="0 0 100 100"
    >
      <Defs>
        <LinearGradient id="heroScrim" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={colors.brand} stopOpacity={0.32} />
          <Stop offset="0.42" stopColor={colors.brand} stopOpacity={0.38} />
          <Stop offset="0.68" stopColor={colors.brand} stopOpacity={0.82} />
          <Stop offset="1" stopColor={colors.brand} stopOpacity={0.96} />
        </LinearGradient>
      </Defs>
      <Rect x={0} y={0} width={100} height={100} fill="url(#heroScrim)" />
    </Svg>
  );
};

/** Shared 0→1 draw progress, replayed per screen via playKey. */
function useDraw(playKey: string, duration = 950) {
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    progress.setValue(reduced ? 1 : 0);
    if (reduced) return;
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration,
      delay: 140,
      easing: Easing.bezier(...Motion.easing.enter),
      useNativeDriver: false, // strokeDashoffset / SVG attrs
    });
    anim.start();
    return () => anim.stop();
  }, [playKey, reduced, progress, duration]);
  return progress;
}

function dash(progress: Animated.Value, length: number) {
  return progress.interpolate({ inputRange: [0, 1], outputRange: [length, 0] });
}

function rise(progress: Animated.Value, at: number, from = 14) {
  return {
    opacity: progress.interpolate({
      inputRange: [at, Math.min(1, at + 0.3)],
      outputRange: [0, 1],
      extrapolate: 'clamp' as const,
    }),
    transform: progress.interpolate({
      inputRange: [at, Math.min(1, at + 0.45)],
      outputRange: [`translate(0, ${from})`, 'translate(0, 0)'],
      extrapolate: 'clamp' as const,
    }),
  };
}

/**
 * Animated craft motif laid over the hero photo, in a 360×150 band that
 * sits just above the centred title. Gold thread on plum reads in both
 * themes because the scrim underneath is always dark.
 */
export const CraftOverlay: React.FC<{ kind: CraftKind; playKey: string }> = ({
  kind,
  playKey,
}) => {
  const { colors } = useTheme();
  const p = useDraw(playKey);
  const gold = colors.accent;
  const thread = colors.onBrand;

  const needle = (x: number, y: number, rotate: string) => (
    <G transform={`translate(${x}, ${y}) rotate(${rotate})`}>
      <Path d="M-26 0 L16 -7 L28 0 L16 7 Z" fill={gold} />
    </G>
  );


  let body: React.ReactNode = null;

  if (kind === 'stitch' || kind === 'studio') {
    // Needle stitching a gold thread wave across the design.
    const needleRide = p.interpolate({
      inputRange: [0, 0.33, 0.66, 1],
      outputRange: [
        'translate(40, 88) rotate(-16)',
        'translate(140, 46) rotate(14)',
        'translate(232, 88) rotate(-18)',
        'translate(300, 54) rotate(8)',
      ],
    });
    body = (
      <>
        <AnimatedPath
          d="M24 92 C 90 34, 150 118, 216 66 C 262 30, 300 40, 336 54"
          stroke={gold}
          strokeWidth={3}
          strokeDasharray="380"
          strokeDashoffset={dash(p, 380)}
          strokeLinecap="round"
          fill="none"
        />
        <AnimatedG
          opacity={p.interpolate({ inputRange: [0, 0.08, 1], outputRange: [0, 1, 1] })}
          transform={needleRide}
        >
          {needle(0, 0, '0')}
        </AnimatedG>
      </>
    );
  } else if (kind === 'tape') {
    // Measuring tape unrolling across the hero, ticks appearing as it goes.
    const w = p.interpolate({ inputRange: [0, 1], outputRange: [30, 292] });
    body = (
      <>
        <AnimatedRect
          x={34}
          y={58}
          width={w}
          height={34}
          rx={6}
          fill={gold}
          opacity={0.95}
        />
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
          const at = (i + 1) / 9;
          return (
            <AnimatedG
              key={i}
              opacity={p.interpolate({
                inputRange: [at - 0.03, at + 0.03],
                outputRange: [0, 1],
                extrapolate: 'clamp',
              })}
            >
              <Line
                x1={58 + i * 36}
                y1={58}
                x2={58 + i * 36}
                y2={i % 2 === 0 ? 76 : 70}
                stroke={colors.brand}
                strokeWidth={2.2}
                strokeLinecap="round"
              />
            </AnimatedG>
          );
        })}
        <AnimatedG
          transform={p.interpolate({
            inputRange: [0, 1],
            outputRange: ['translate(64, 0)', 'translate(326, 0)'],
          })}
        >
          <Circle cx={0} cy={75} r={21} fill={colors.brand} stroke={gold} strokeWidth={3} />
          <Circle cx={0} cy={75} r={3.5} fill={gold} />
        </AnimatedG>
      </>
    );
  } else if (kind === 'nameplate' || kind === 'signboard') {
    // Chalk nameplate / hanging shop sign, chalk line drawn under it.
    body = (
      <>
        {kind === 'signboard' && (
          <>
            <Path d="M110 6 L138 38 M250 6 L222 38" stroke={gold} strokeWidth={2.5} />
          </>
        )}
        <AnimatedG {...rise(p, 0.05)}>
          <Rect
            x={92}
            y={36}
            width={176}
            height={62}
            rx={12}
            fill={colors.brand}
            fillOpacity={0.55}
            stroke={thread}
            strokeWidth={2}
            strokeDasharray="5 5"
          />
          <SvgText
            x={180}
            y={74}
            fontSize={19}
            fontWeight="bold"
            fill={thread}
            textAnchor="middle"
            letterSpacing={2}
          >
            {kind === 'signboard' ? 'YOUR SHOP' : 'YOUR NAME'}
          </SvgText>
        </AnimatedG>
        <AnimatedPath
          d="M70 118 L290 118"
          stroke={gold}
          strokeWidth={3}
          strokeDasharray="220"
          strokeDashoffset={dash(p, 220)}
          strokeLinecap="round"
        />
      </>
    );
  } else if (kind === 'chat') {
    // WhatsApp-ready chat bubble with stitched tail.
    body = (
      <>
        <AnimatedG {...rise(p, 0.05)}>
          <Path
            d="M118 34 h124 a16 16 0 0 1 16 16 v34 a16 16 0 0 1 -16 16 h-78 l-30 26 v-26 h-16 a16 16 0 0 1 -16 -16 v-34 a16 16 0 0 1 16 -16 Z"
            fill={colors.whatsapp}
            fillOpacity={0.92}
          />
          {[152, 180, 208].map((cx) => (
            <Circle key={cx} cx={cx} cy={67} r={6} fill={colors.brand} />
          ))}
        </AnimatedG>
        <AnimatedPath
          d="M52 128 C 120 104, 240 140, 312 112"
          stroke={gold}
          strokeWidth={3}
          strokeDasharray="280"
          strokeDashoffset={dash(p, 280)}
          strokeLinecap="round"
          fill="none"
        />
      </>
    );
  } else if (kind === 'swatches') {
    // Fabric swatches fanning open, ankara dots on each.
    const swatch = (angle: number, fill: string, at: number, dots: string) => (
      <AnimatedG
        key={angle}
        opacity={p.interpolate({
          inputRange: [at, at + 0.25],
          outputRange: [0, 1],
          extrapolate: 'clamp',
        })}
        transform={p.interpolate({
          inputRange: [at, Math.min(1, at + 0.5)],
          outputRange: ['rotate(0, 180, 138)', `rotate(${angle}, 180, 138)`],
          extrapolate: 'clamp',
        })}
      >
        <Rect x={146} y={26} width={68} height={112} rx={10} fill={fill} stroke={thread} strokeWidth={1.5} />
        {[58, 96].map((cy) => (
          <Circle key={cy} cx={180} cy={cy} r={10} fill="none" stroke={dots} strokeWidth={2.4} />
        ))}
        {[58, 96].map((cy) => (
          <Circle key={`d${cy}`} cx={180} cy={cy} r={3} fill={dots} />
        ))}
      </AnimatedG>
    );
    body = (
      <>
        {swatch(-26, colors.primary, 0.05, gold)}
        {swatch(26, colors.sewing, 0.18, thread)}
        {swatch(0, gold, 0.32, colors.brand)}
        <Circle cx={180} cy={138} r={7} fill={thread} stroke={colors.brand} strokeWidth={2} />
      </>
    );
  } else if (kind === 'coins') {
    // Coins settling beside a swinging price tag.
    const coin = (cx: number, cy: number, r: number, at: number, label: boolean) => (
      <AnimatedG key={cx} {...rise(p, at, -34)}>
        <Circle cx={cx} cy={cy} r={r} fill={gold} stroke={thread} strokeWidth={2} />
        {label && <Circle cx={cx} cy={cy} r={r - 6} fill="none" stroke={colors.brand} strokeWidth={1.6} />}
        {label && (
          <SvgText x={cx} y={cy + 6} fontSize={17} fontWeight="bold" fill={colors.brand} textAnchor="middle">
            ₦
          </SvgText>
        )}
      </AnimatedG>
    );
    body = (
      <>
        <AnimatedG
          transform={p.interpolate({
            inputRange: [0, 0.5, 1],
            outputRange: ['rotate(-7, 248, 22)', 'rotate(4, 248, 22)', 'rotate(0, 248, 22)'],
          })}
        >
          <Path
            d="M216 34 h64 l22 26 -42 44 a10 10 0 0 1 -14 0 l-42 -44 Z"
            fill={colors.primary}
            stroke={thread}
            strokeWidth={2}
            strokeLinejoin="round"
          />
          <SvgText x={253} y={84} fontSize={20} fontWeight="bold" fill={thread} textAnchor="middle">
            ₦
          </SvgText>
        </AnimatedG>
        {coin(112, 104, 24, 0.1, true)}
        {coin(150, 116, 18, 0.3, false)}
        {coin(86, 122, 14, 0.48, false)}
      </>
    );
  } else if (kind === 'rail') {
    // Garment rail: hangers sliding in with mini designs.
    const mini = (x: number, fill: string, at: number) => (
      <AnimatedG key={x} {...rise(p, at, -10)}>
        <Path
          d={`M${x} 34 v8 L${x - 26} 60 M${x} 42 L${x + 26} 60`}
          stroke={gold}
          strokeWidth={2.5}
          strokeLinecap="round"
          fill="none"
        />
        <Path
          d={`M${x - 20} 58 L${x - 26} 118 L${x + 26} 118 L${x + 20} 58 Q${x} 70 ${x - 20} 58 Z`}
          fill={fill}
          stroke={thread}
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
      </AnimatedG>
    );
    body = (
      <>
        <AnimatedPath
          d="M36 32 L324 32"
          stroke={thread}
          strokeWidth={3.5}
          strokeDasharray="288"
          strokeDashoffset={dash(p, 288)}
          strokeLinecap="round"
        />
        {mini(96, colors.primary, 0.2)}
        {mini(180, gold, 0.38)}
        {mini(264, colors.sewing, 0.56)}
      </>
    );
  } else if (kind === 'calendar') {
    // Week page with working days ticked in gold.
    body = (
      <>
        <AnimatedG {...rise(p, 0.05)}>
          <Rect x={104} y={24} width={152} height={104} rx={14} fill={colors.brand} fillOpacity={0.6} stroke={thread} strokeWidth={2} />
        </AnimatedG>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => {
          const cx = 126 + i * 18;
          const on = i < 6;
          return (
            <AnimatedG key={i} {...rise(p, 0.25 + i * 0.08, 8)}>
              <Circle cx={cx} cy={82} r={8} fill={on ? gold : 'none'} stroke={thread} strokeWidth={1.6} />
              <SvgText
                x={cx}
                y={86}
                fontSize={9}
                fontWeight="bold"
                fill={on ? colors.brand : thread}
                textAnchor="middle"
              >
                {d}
              </SvgText>
            </AnimatedG>
          );
        })}
      </>
    );
  } else if (kind === 'check') {
    // Needle stitches a circle, check settles inside — shop open.
    body = (
      <>
        <AnimatedPath
          d="M180 20 a52 52 0 1 1 -0.1 0"
          stroke={gold}
          strokeWidth={3.5}
          strokeDasharray="6 7"
          strokeLinecap="round"
          fill="none"
          opacity={p}
        />
        <AnimatedPath
          d="M152 74 L172 94 L212 50"
          stroke={thread}
          strokeWidth={7}
          strokeDasharray="84"
          strokeDashoffset={p.interpolate({
            inputRange: [0.35, 0.9],
            outputRange: [84, 0],
            extrapolate: 'clamp',
          })}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </>
    );
  }

  return (
    <View pointerEvents="none" accessibilityElementsHidden>
      <Svg width="100%" height={116} viewBox="0 0 360 150" preserveAspectRatio="xMidYMid meet">
        {body}
      </Svg>
    </View>
  );
};

/** Stitch progress: a dashed thread that fills gold as setup advances. */
export const StitchProgress: React.FC<{ now: number; total: number; label: string }> = ({
  now,
  total,
  label,
}) => {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const fill = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const target = total > 0 ? now / total : 0;
    if (reduced) {
      fill.setValue(target);
      return;
    }
    const anim = Animated.timing(fill, {
      toValue: target,
      duration: Motion.duration.slow,
      easing: Easing.bezier(...Motion.easing.enter),
      useNativeDriver: false,
    });
    anim.start();
    return () => anim.stop();
  }, [now, total, reduced, fill]);

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: total, now }}
      style={{ height: 14, justifyContent: 'center' }}
    >
      <Svg width="100%" height={14} viewBox="0 0 320 14" preserveAspectRatio="none">
        <Line
          x1={4}
          y1={7}
          x2={316}
          y2={7}
          stroke={colors.onBrandFaint}
          strokeWidth={3}
          strokeDasharray="2 7"
          strokeLinecap="round"
        />
        <AnimatedPath
          d="M4 7 L316 7"
          stroke={colors.accent}
          strokeWidth={3.5}
          strokeDasharray="312"
          strokeDashoffset={fill.interpolate({
            inputRange: [0, 1],
            outputRange: [312, 0],
          })}
          strokeLinecap="round"
        />
      </Svg>
    </View>
  );
};
