/**
 * Tailor-craft line illustrations — code-only SVG, gold/purple stroke
 * style, stroke-draw entrances. No image assets, no new dependencies.
 *
 * Every piece: transform/opacity or strokeDashoffset only, ~900ms
 * ease-out, no bounce, and a finished static drawing under reduced
 * motion. Sized 280×92 to sit in the success sheet.
 */

import React, { useEffect, useRef } from 'react';
import { Animated, Easing, View } from 'react-native';
import Svg, { Circle, Ellipse, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { Motion } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { useReducedMotion } from '../../utils/animations';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedG = Animated.createAnimatedComponent(G);
const AnimatedRect = Animated.createAnimatedComponent(Rect);

/** Shared 0→1 draw progress. */
function useDraw(playKey: string, duration = 900, delay = 100) {
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    progress.setValue(reduced ? 1 : 0);
    if (reduced) return;
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration,
      delay,
      easing: Easing.bezier(...Motion.easing.enter),
      useNativeDriver: false, // strokeDashoffset / SVG attrs
    });
    anim.start();
    return () => anim.stop();
  }, [playKey, reduced, progress, duration, delay]);
  return { progress, reduced };
}

function dash(progress: Animated.Value, length: number) {
  return progress.interpolate({ inputRange: [0, 1], outputRange: [length, 0] });
}

const Wrap: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <View style={{ alignItems: 'center' }} accessibilityElementsHidden>
    {children}
  </View>
);

export interface CraftArtProps { playKey: string; onDark?: boolean }

/** Palette swap so craft art reads on the dark plum hero scrim. */
function useCraftColors(onDark?: boolean) {
  const { colors } = useTheme();
  if (!onDark) return colors;
  return {
    ...colors,
    primary: colors.onBrand,
    primaryFaint: colors.onBrandFaint,
    textPrimary: colors.onBrand,
    textSecondary: colors.onBrandMuted,
    textTertiary: colors.onBrandMuted,
    border: colors.onBrandFaint,
    surfaceElevated: colors.brand,
  };
}

// ─── Needle + thread (job booked / sewing) ────────────────────────────────────

export const StitchArt: React.FC<CraftArtProps> = ({ playKey, onDark }) => {
  const colors = useCraftColors(onDark);
  const { progress } = useDraw(playKey);
  const needleX = progress.interpolate({
    inputRange: [0, 0.35, 0.7, 1], outputRange: [18, 92, 160, 216],
  });
  const needleY = progress.interpolate({
    inputRange: [0, 0.35, 0.7, 1], outputRange: [58, 26, 62, 34],
  });
  const needleRotate = progress.interpolate({
    inputRange: [0, 0.35, 0.7, 1],
    outputRange: ['-18deg', '24deg', '-22deg', '10deg'],
  });
  return (
    <Wrap>
      <Svg width={280} height={92} viewBox="0 0 280 92">
        <Path
          d="M14 62 C 70 14, 120 88, 176 44 C 210 18, 240 30, 266 40"
          stroke={colors.border} strokeWidth={2} strokeDasharray="2 7"
          strokeLinecap="round" fill="none"
        />
        <AnimatedPath
          d="M14 62 C 70 14, 120 88, 176 44 C 210 18, 240 30, 266 40"
          stroke={colors.primary} strokeWidth={3} strokeDasharray="300"
          strokeDashoffset={dash(progress, 300)} strokeLinecap="round" fill="none"
        />
        <Circle cx={14} cy={62} r={4.5} fill={colors.accent} />
      </Svg>
      <Animated.View
        style={{
          position: 'absolute', left: 0, top: 0,
          transform: [{ translateX: needleX }, { translateY: needleY }, { rotate: needleRotate }],
        }}
      >
        <Svg width={44} height={16} viewBox="0 0 44 16">
          <Path d="M2 8 L34 5 L42 8 L34 11 Z" fill={colors.textSecondary} />
          <Ellipse cx={9} cy={8} rx={4.5} ry={2.2} fill={colors.surfaceElevated} />
        </Svg>
      </Animated.View>
    </Wrap>
  );
};

// ─── Scissors cutting a dashed line (cutting stage / fabric) ──────────────────

export const ScissorsArt: React.FC<{ playKey: string }> = ({ playKey }) => {
  const { colors } = useTheme();
  const { progress } = useDraw(playKey, 1000);
  // Blades snip: open → close → open → close as they travel the line.
  const bladeA = progress.interpolate({
    inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [16, 2, 16, 2, 6],
  });
  const bladeB = progress.interpolate({
    inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [-16, -2, -16, -2, -6],
  });
  const travel = progress.interpolate({
    inputRange: [0, 1], outputRange: ['translate(0, 0)', 'translate(150, 0)'],
  });
  return (
    <Wrap>
      <Svg width={280} height={92} viewBox="0 0 280 92">
        {/* fabric piece */}
        <Path
          d="M30 78 L250 78 L250 88 L30 88 Z"
          fill={colors.primaryFaint} stroke={colors.primary} strokeWidth={1.5}
        />
        {/* dashed cutting line, drawn ahead of the blades */}
        <Path
          d="M24 46 L256 46" stroke={colors.border} strokeWidth={2}
          strokeDasharray="6 6" strokeLinecap="round"
        />
        <AnimatedPath
          d="M24 46 L256 46" stroke={colors.accent} strokeWidth={2.5}
          strokeDasharray="232" strokeDashoffset={dash(progress, 232)}
          strokeLinecap="round" fill="none"
        />
        <AnimatedG transform={travel}>
          {/* pivot at (70,46); blades point right, handles left */}
          <AnimatedG rotation={bladeA} origin="70, 46">
            <Path d="M70 46 L128 34 L132 40 L74 50 Z" fill={colors.textSecondary} />
            <Circle cx={48} cy={60} r={11} stroke={colors.primary} strokeWidth={3.5} fill="none" />
            <Path d="M56 52 L70 46" stroke={colors.primary} strokeWidth={3.5} strokeLinecap="round" />
          </AnimatedG>
          <AnimatedG rotation={bladeB} origin="70, 46">
            <Path d="M70 46 L128 58 L132 52 L74 42 Z" fill={colors.textTertiary} />
            <Circle cx={48} cy={32} r={11} stroke={colors.accent} strokeWidth={3.5} fill="none" />
            <Path d="M56 40 L70 46" stroke={colors.accent} strokeWidth={3.5} strokeLinecap="round" />
          </AnimatedG>
          <Circle cx={70} cy={46} r={3.5} fill={colors.surfaceElevated} stroke={colors.textSecondary} strokeWidth={1.5} />
        </AnimatedG>
      </Svg>
    </Wrap>
  );
};

// ─── Measuring tape unrolling (measurements saved) ────────────────────────────

export const TapeArt: React.FC<{ playKey: string }> = ({ playKey }) => {
  const { colors } = useTheme();
  const { progress } = useDraw(playKey, 950);
  const tapeWidth = progress.interpolate({ inputRange: [0, 1], outputRange: [26, 216] });
  const rollX = progress.interpolate({
    inputRange: [0, 1], outputRange: ['translate(52, 0)', 'translate(242, 0)'],
  });
  const ticks = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  return (
    <Wrap>
      <Svg width={280} height={92} viewBox="0 0 280 92">
        {/* unrolled tape */}
        <AnimatedRect
          x={26} y={34} width={tapeWidth} height={26} rx={4}
          fill={colors.accentLight} stroke={colors.accent} strokeWidth={2}
        />
        {ticks.map((i) => {
          const at = (i + 1) / 11;
          const opacity = progress.interpolate({
            inputRange: [at - 0.04, at + 0.04], outputRange: [0, 1],
            extrapolate: 'clamp',
          });
          return (
            <AnimatedG key={i} opacity={opacity}>
              <Line
                x1={40 + i * 21} y1={34} x2={40 + i * 21}
                y2={i % 2 === 0 ? 48 : 43}
                stroke={colors.textSecondary} strokeWidth={1.8} strokeLinecap="round"
              />
              {i % 2 === 0 && (
                <SvgText
                  x={40 + i * 21} y={57} fontSize={9} fill={colors.textSecondary}
                  textAnchor="middle" fontWeight="bold"
                >
                  {String((i + 2) * 5)}
                </SvgText>
              )}
            </AnimatedG>
          );
        })}
        {/* the roll travelling at the tape's end */}
        <AnimatedG transform={rollX}>
          <Circle cx={0} cy={47} r={17} fill={colors.surfaceElevated} stroke={colors.primary} strokeWidth={3} />
          <Circle cx={0} cy={47} r={9} fill="none" stroke={colors.primary} strokeWidth={2} />
          <Circle cx={0} cy={47} r={3} fill={colors.accent} />
        </AnimatedG>
        {/* loose end curling down */}
        <AnimatedPath
          d="M26 60 C 18 74, 30 84, 44 82" stroke={colors.accent} strokeWidth={2.5}
          strokeDasharray="40" strokeDashoffset={dash(progress, 40)}
          strokeLinecap="round" fill="none"
        />
      </Svg>
    </Wrap>
  );
};

// ─── Happy customer thumbs-up (job delivered) ─────────────────────────────────
// Warm line illustration: smiling face, agbada-style collar embroidery,
// raised thumb. Gold/purple strokes, skin-tone-free line style.

export const DeliveredArt: React.FC<CraftArtProps> = ({ playKey, onDark }) => {
  const colors = useCraftColors(onDark);
  const { progress } = useDraw(playKey, 1000);
  const thumbRise = progress.interpolate({
    inputRange: [0.45, 0.8],
    outputRange: ['translate(0, 16)', 'translate(0, 0)'],
    extrapolate: 'clamp',
  });
  const thumbOpacity = progress.interpolate({
    inputRange: [0.45, 0.7], outputRange: [0, 1], extrapolate: 'clamp',
  });
  return (
    <Wrap>
      <Svg width={280} height={92} viewBox="0 0 280 92">
        {/* head */}
        <AnimatedPath
          d="M118 38 m-24 0 a24 24 0 1 0 48 0 a24 24 0 1 0 -48 0"
          stroke={colors.primary} strokeWidth={3} strokeDasharray="152"
          strokeDashoffset={dash(progress, 152)} fill={colors.primaryFaint}
        />
        {/* cap line */}
        <AnimatedPath
          d="M96 30 Q118 12 140 30" stroke={colors.accent} strokeWidth={3}
          strokeDasharray="52" strokeDashoffset={dash(progress, 52)}
          strokeLinecap="round" fill="none"
        />
        {/* eyes + smile */}
        <Circle cx={109} cy={36} r={2.6} fill={colors.textPrimary} />
        <Circle cx={127} cy={36} r={2.6} fill={colors.textPrimary} />
        <AnimatedPath
          d="M106 46 Q118 56 130 46" stroke={colors.textPrimary} strokeWidth={3}
          strokeDasharray="30" strokeDashoffset={dash(progress, 30)}
          strokeLinecap="round" fill="none"
        />
        {/* shoulders with embroidered collar */}
        <AnimatedPath
          d="M78 90 Q84 66 104 62 L132 62 Q152 66 158 90"
          stroke={colors.primary} strokeWidth={3} strokeDasharray="110"
          strokeDashoffset={dash(progress, 110)} strokeLinecap="round" fill="none"
        />
        <Path d="M108 62 L118 76 L128 62" stroke={colors.accent} strokeWidth={2.5} fill="none" strokeLinejoin="round" />
        <Path d="M112 62 L118 70 L124 62" stroke={colors.accent} strokeWidth={1.8} fill="none" strokeLinejoin="round" />
        {/* raised thumb */}
        <AnimatedG opacity={thumbOpacity} transform={thumbRise}>
          <Path
            d="M196 84 L196 58 Q196 52 202 52 L206 52 L210 34 Q211 28 217 29 Q222 30 221 37 L219 48 L238 48 Q244 48 243 55 L240 76 Q239 84 231 84 Z"
            stroke={colors.primary} strokeWidth={3} fill={colors.accentLight}
            strokeLinejoin="round"
          />
          <Path d="M206 58 L206 84" stroke={colors.primary} strokeWidth={2.5} />
          {/* sparkle */}
          <Path d="M246 30 L246 42 M240 36 L252 36" stroke={colors.accent} strokeWidth={2.5} strokeLinecap="round" />
          <Path d="M182 22 L182 30 M178 26 L186 26" stroke={colors.accent} strokeWidth={2.5} strokeLinecap="round" />
        </AnimatedG>
      </Svg>
    </Wrap>
  );
};

// ─── Hanger reveal (ready for pickup) ─────────────────────────────────────────

export const HangerArt: React.FC<CraftArtProps> = ({ playKey, onDark }) => {
  const colors = useCraftColors(onDark);
  const { progress } = useDraw(playKey, 950);
  const garmentY = progress.interpolate({
    inputRange: [0.35, 1],
    outputRange: ['translate(0, -8)', 'translate(0, 0)'],
    extrapolate: 'clamp',
  });
  const garmentOpacity = progress.interpolate({
    inputRange: [0.35, 0.75], outputRange: [0, 1], extrapolate: 'clamp',
  });
  return (
    <Wrap>
      <Svg width={280} height={92} viewBox="0 0 280 92">
        {/* rail */}
        <Line x1={52} y1={10} x2={228} y2={10} stroke={colors.border} strokeWidth={3} strokeLinecap="round" />
        {/* hook */}
        <AnimatedPath
          d="M140 34 L140 24 Q140 12 150 12 Q158 12 158 18"
          stroke={colors.textSecondary} strokeWidth={3} strokeDasharray="40"
          strokeDashoffset={dash(progress, 40)} strokeLinecap="round" fill="none"
        />
        {/* hanger triangle */}
        <AnimatedPath
          d="M140 34 L92 58 Q88 62 94 62 L186 62 Q192 62 188 58 Z"
          stroke={colors.accent} strokeWidth={3} strokeDasharray="220"
          strokeDashoffset={dash(progress, 220)} strokeLinejoin="round" fill="none"
        />
        {/* garment revealed on the hanger */}
        <AnimatedG opacity={garmentOpacity} transform={garmentY}>
          <Path
            d="M112 56 L96 66 L104 78 L112 74 L112 88 L168 88 L168 74 L176 78 L184 66 L168 56 Q154 66 140 66 Q126 66 112 56 Z"
            stroke={colors.primary} strokeWidth={2.8} fill={colors.primaryFaint}
            strokeLinejoin="round"
          />
          <Path d="M130 66 L140 78 L150 66" stroke={colors.accent} strokeWidth={2} fill="none" strokeLinejoin="round" />
        </AnimatedG>
        {/* sparkles */}
        <Path d="M84 30 L84 40 M79 35 L89 35" stroke={colors.accent} strokeWidth={2.5} strokeLinecap="round" />
        <Path d="M198 26 L198 36 M193 31 L203 31" stroke={colors.accent} strokeWidth={2.5} strokeLinecap="round" />
      </Svg>
    </Wrap>
  );
};

// ─── Coins settling (payment recorded) ────────────────────────────────────────

export const CoinArt: React.FC<{ playKey: string }> = ({ playKey }) => {
  const { colors } = useTheme();
  const { progress } = useDraw(playKey, 950);
  const drop = (from: number, at: number) =>
    progress.interpolate({
      inputRange: [at, Math.min(1, at + 0.45)],
      outputRange: [`translate(0, ${-from})`, 'translate(0, 0)'],
      extrapolate: 'clamp',
    });
  const fade = (at: number) =>
    progress.interpolate({
      inputRange: [at, at + 0.15], outputRange: [0, 1], extrapolate: 'clamp',
    });
  const barWidth = progress.interpolate({ inputRange: [0.3, 1], outputRange: [0, 150] });
  const coin = (cx: number, cy: number, r: number, at: number, label: boolean) => (
    <AnimatedG key={`${cx}-${cy}`} opacity={fade(at)} transform={drop(46, at)}>
      <Circle cx={cx} cy={cy} r={r} fill={colors.accentLight} stroke={colors.accent} strokeWidth={2.8} />
      <Circle cx={cx} cy={cy} r={r - 5} fill="none" stroke={colors.accent} strokeWidth={1.5} />
      {label && (
        <SvgText x={cx} y={cy + 5} fontSize={15} fontWeight="bold" fill={colors.accent} textAnchor="middle">
          ₦
        </SvgText>
      )}
    </AnimatedG>
  );
  return (
    <Wrap>
      <Svg width={280} height={92} viewBox="0 0 280 92">
        {coin(112, 66, 17, 0.05, false)}
        {coin(146, 70, 15, 0.2, false)}
        {coin(129, 44, 19, 0.35, true)}
        {coin(168, 62, 12, 0.5, false)}
        {/* balance bar settling */}
        <Rect x={65} y={86} width={150} height={5} rx={2.5} fill={colors.border} />
        <AnimatedRect x={65} y={86} width={barWidth} height={5} rx={2.5} fill={colors.ready} />
      </Svg>
    </Wrap>
  );
};
