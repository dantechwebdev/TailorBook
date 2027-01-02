// ─── TailorBook Design Tokens ─────────────────────────────────────────────────
// Warm, practical, modern — feels like a premium notebook, not a dashboard.

// Google brand colours for the sign-in mark — fixed by Google's brand
// rules in both themes, like the fixed splash.
export const GoogleBrandColors = {
  blue: '#4285F4',
  green: '#34A853',
  yellow: '#FBBC05',
  red: '#EA4335',
} as const;

export const LightColors = {
  // Primary — deep indigo-purple, confident and premium
  primary: '#4B3FA0',
  primaryLight: '#6558B8',
  primaryDark: '#362D7A',
  primaryFaint: '#F0EEFF',
  brand: '#1E1B40',

  // Accent — warm amber for highlights and CTAs
  accent: '#F5A623',
  accentLight: '#FFF3DC',

  // Semantic Status Colors — text-on-light variants darkened to WCAG AA
  // (>=4.5:1 on their *Light surfaces; accent gold stays for fills/icons).
  overdue: '#C62828',
  overdueLight: '#FFF0EF',
  dueSoon: '#9A6200',
  dueSoonLight: '#FFF8EC',
  ready: '#1E7E34',
  readyLight: '#EBF8EF',
  cutting: '#1565C0',
  cuttingLight: '#E8F2FF',
  sewing: '#9C27B0',
  sewingLight: '#F5E9FF',
  finishing: '#B64A1B',
  finishingLight: '#FFF1EE',
  delivered: '#546E7A',
  deliveredLight: '#F2F5F6',
  pending: '#9A6200',
  pendingLight: '#FFF8EC',

  // Neutrals
  white: '#FFFFFF',
  background: '#FAF7F1',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  border: '#E9E2D6',
  borderLight: '#F1EBE0',
  divider: '#E9E2D6',

  // Text
  textPrimary: '#1C1830',
  textSecondary: '#554E68',
  textTertiary: '#6B6484',
  textInverse: '#FFFFFF',
  textLink: '#4B3FA0',

  // Drawer / Dark Surface
  drawerBg: '#1C1642',
  drawerActive: '#2D2468',
  drawerText: '#FFFFFF',
  drawerTextMuted: '#A5A3C2',
  // Foreground on filled brand/status surfaces + scrims + inputs
  onPrimary: '#FFFFFF',
  onAccent: '#1A1A2E',
  onBrand: '#FFFFFF',
  onBrandMuted: 'rgba(255,255,255,0.75)',
  onBrandFaint: 'rgba(255,255,255,0.15)',
  overlay: 'rgba(10,8,30,0.45)',
  inputBackground: '#FFFFFF',
  switchTrackOff: '#D8DCE8',
  whatsapp: '#0E7A3E',
  whatsappSurface: '#E8FFF1',
  whatsappSurfaceAlt: '#F0FFF7',
  whatsappBorder: 'rgba(37,211,102,0.25)',
  whatsappText: '#14713A',
  whatsappTextMuted: 'rgba(20,113,58,0.65)',
  drawerDivider: 'rgba(255,255,255,0.10)',
  drawerMutedFaint: 'rgba(255,255,255,0.35)',
  drawerAttention: '#FFB347',
  drawerSwitchTrackOff: '#3A3568',
} as const;

export const DarkColors = {
  // Primary
  primary: '#6A5BB5', // darkened from #7B6DC5 so white onPrimary text passes 4.5:1
  primaryLight: '#9585D4',
  primaryDark: '#5C50A8',
  primaryFaint: '#1E1B40',
  brand: '#0E0C1C',

  // Accent
  accent: '#F5A623',
  accentLight: '#2D2018',

  // Semantic Status Colors
  overdue: '#FF6B6B',
  overdueLight: '#2D1515',
  dueSoon: '#F5A623',
  dueSoonLight: '#2D2010',
  ready: '#4CAF72',
  readyLight: '#122018',
  cutting: '#4EA8E8',
  cuttingLight: '#112035',
  sewing: '#C07BD0',
  sewingLight: '#251535',
  finishing: '#FF8C66',
  finishingLight: '#2D1810',
  delivered: '#8A9EB0',
  deliveredLight: '#151C22',
  pending: '#F5A623',
  pendingLight: '#2D2010',

  // Neutrals
  white: '#FFFFFF',
  background: '#131020',
  surface: '#1D1930',
  surfaceElevated: '#262040',
  border: '#38305C',
  borderLight: '#2A2450',
  divider: '#38305C',

  // Text
  textPrimary: '#F0EFF8',
  textSecondary: '#C2BCD8',
  textTertiary: '#9A93B8',
  textInverse: '#1A1A2E',
  textLink: '#9585D4',

  // Drawer — stays dark in both themes
  drawerBg: '#0B0919',
  drawerActive: '#1E1B40',
  drawerText: '#FFFFFF',
  drawerTextMuted: '#A5A3C2',
  onPrimary: '#FFFFFF',
  onAccent: '#1A1A2E',
  onBrand: '#FFFFFF',
  onBrandMuted: 'rgba(255,255,255,0.75)',
  onBrandFaint: 'rgba(255,255,255,0.15)',
  overlay: 'rgba(0,0,0,0.62)',
  inputBackground: '#221F3A',
  switchTrackOff: '#3A3568',
  whatsapp: '#0E7A3E',
  whatsappSurface: '#123321',
  whatsappSurfaceAlt: '#0F2A1C',
  whatsappBorder: 'rgba(37,211,102,0.25)',
  whatsappText: '#6FE39B',
  whatsappTextMuted: 'rgba(111,227,155,0.65)',
  drawerDivider: 'rgba(255,255,255,0.10)',
  drawerMutedFaint: 'rgba(255,255,255,0.35)',
  drawerAttention: '#FFB347',
  drawerSwitchTrackOff: '#3A3568',
} as const;

export type ColorPalette = { [K in keyof typeof LightColors]: string };
export type AppearanceMode = 'system' | 'light' | 'dark';

export const Typography = {
  // Font sizes
  xs: 12,
  sm: 13,
  base: 15,
  md: 16,
  lg: 18,
  xl: 22,
  xxl: 26,
  display: 32,

  // Font weights (React Native uses string values)
  regular: '400' as const,
  medium: '500' as const,
  semibold: '600' as const,
  bold: '700' as const,
  extrabold: '800' as const,

  // Line heights
  tight: 1.2,
  normal: 1.5,
  relaxed: 1.7,
} as const;

export const Spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  base: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const Radius = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
  full: 9999,
} as const;

// ─── Shadow (theme-aware) ──────────────────────────────────────────────────────
// Shadows must be computed per-theme, not hardcoded. A shadow tuned for a white
// surface reads as invisible mud on a near-black one. Dark mode gets a pure-black
// shadow at lower opacity plus relies on `surfaceElevated` (a lighter fill, not
// just a shadow) for perceptible depth — the same "elevation via surface tint"
// approach Material You uses, since shadow alone is a weak depth cue at low light.
export function getShadow(isDark: boolean) {
  const shadowColor = isDark ? '#000000' : '#1A1A2E';
  const boost = isDark ? 1.6 : 1; // dark shadows need more opacity to read at all
  return {
    none: { shadowColor: 'transparent', shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0, shadowRadius: 0, elevation: 0 },
    sm: {
      shadowColor, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.06 * boost, shadowRadius: 4, elevation: 2,
    },
    md: {
      shadowColor, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.08 * boost, shadowRadius: 8, elevation: 4,
    },
    lg: {
      shadowColor, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.1 * boost, shadowRadius: 16, elevation: 8,
    },
  } as const;
}

export type ShadowTokens = ReturnType<typeof getShadow>;

// Backward-compatible static export — pre-refactor call sites (`...Shadow.sm`)
// keep working unchanged. New/updated call sites should prefer
// `useTheme().shadow` so dark mode gets real depth instead of light-mode shadows
// painted over a dark surface.
export const Shadow = getShadow(false);

// ─── Motion ─────────────────────────────────────────────────────────────────────
// Every animation in the app must reference these durations — no inline "380",
// "250", "900" scattered across screens. Named by intent, not by number, so a
// future "make transitions snappier" change is a one-line edit here.
export const Motion = {
  duration: {
    instant: 100,   // press feedback, toggle flips
    fast: 180,      // small state changes, chip selection
    base: 280,      // default — card entrance, fade, most UI motion
    screen: 260,    // screen fade + slide (220-300ms band)
    bubble: 220,    // chat bubble entrance
    slow: 420,      // sheet/modal presentation, larger surface changes
    deliberate: 700, // celebratory moments (job delivered), used sparingly
    countUp: 600,   // home numbers settling into place
  },
  // Named curves — pair with Easing.bezier(...) or Easing.out(Easing.quad) etc.
  // at the call site; centralized here as the *decision*, not the RN API surface.
  curve: {
    standard: 'easeOut',   // entrances — decelerate into place
    accelerate: 'easeIn',  // exits — accelerate away
    smooth: 'easeInOut',   // loops, continuous motion (spin, float)
  },
  // Cubic-bezier control points (UI/UX Pro Max: ease-out entrances,
  // ease-in exits, never linear for UI, never bounce).
  easing: {
    enter: [0.22, 1, 0.36, 1] as const,     // strong ease-out, settles softly
    exit: [0.55, 0, 1, 0.45] as const,      // ease-in, leaves quickly
    standard: [0.4, 0, 0.2, 1] as const,    // material standard
  },
  // Sheet spring: firm and critically damped — arrives, never bounces.
  spring: { tension: 65, friction: 14 },
  pressSpring: { tension: 220, friction: 16 },
  pressScale: 0.98,          // card/button press feedback
  entranceDistance: 12,      // px rise on fade+slide entrances
  bubbleDistance: 8,         // px rise on chat bubbles
  // List stagger: 40ms steps, capped so long lists never queue forever.
  stagger: { step: 40, maxItems: 6, capMs: 240 },
} as const;

// ─── Opacity ────────────────────────────────────────────────────────────────────
export const Opacity = {
  pressed: 0.7,     // the ONE press-feedback value — replaces 5 scattered activeOpacity magic numbers
  disabled: 0.4,
  overlay: 0.5,      // modal/sheet scrims
  subtle: 0.06,      // faint fills (e.g. a colored tint over a neutral background)
} as const;

// ─── Border Width ───────────────────────────────────────────────────────────────
export const BorderWidth = {
  hairline: 1,
  thin: 1.5,
  medium: 2,
  thick: 3, // status-accent borders (e.g. StatusBadge left edge)
} as const;

// ─── Icon Size ──────────────────────────────────────────────────────────────────
export const IconSize = {
  xs: 12,
  sm: 16,
  md: 20,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

// ─── Touch Target ───────────────────────────────────────────────────────────────
// 44pt is the platform-accessibility floor (Apple HIG / Material). Every
// pressable primitive should hit at least this via hitSlop or minHeight/minWidth.
export const TouchTarget = {
  minimum: 44,
} as const;

// ─── Card Layout ──────────────────────────────────────────────────────────────
// One harmonized card system: sibling cards in a row/grid/list must share
// padding, gap, radius and text rhythm so longer text never makes one card
// taller than its neighbour. Pair with numberOfLines clamps + reserved
// min-height text slots and marginTop:'auto' action rows.
export const CardLayout = {
  padding: Spacing.base,          // standard card padding
  compactPadding: Spacing.md,     // dense list rows / compare cards
  gap: Spacing.sm,                // gap between sibling cards in a grid
  rowGap: Spacing.md,             // gap between stacked list cards
  radius: Radius.lg,
  featureRadius: Radius.xl,
  mediaAspectRatio: 3 / 4,        // sample / compare / gallery imagery
  titleLineHeight: 20,
  subtitleLineHeight: 16,
  actionMinHeight: 48,
} as const;

// ─── Screen Layout (declutter cadence) ───────────────────────────────────────
// One rhythm for every screen: a generous 20dp gutter, 32dp of air between
// sections, a big quiet title, and exactly one dominant primary action.
// Secondary actions live behind the top-right options (⋯) sheet, never as
// standing buttons competing with the content (UI/UX Pro Max: primary-action,
// overflow-menu, progressive-disclosure, whitespace-balance, 8dp spacing).
export const ScreenLayout = {
  gutter: 20,
  sectionGap: 32,
  headerTop: Spacing.sm,
  headerBottom: Spacing.lg,
  titleSize: 28,
  titleLineHeight: 34,
  subtitleLineHeight: 20,
  primaryMinHeight: 56,
  optionsRowMinHeight: 56,
  touchGap: Spacing.sm, // ≥8dp between touch targets
} as const;

// ─── Job Status Config ─────────────────────────────────────────────────────────
// Theme-reactive factory — always call with the active palette from useTheme().
// This guarantees status colors follow Light/Dark/System instantly, with no
// stale references and no remount required.
//
//   const { colors } = useTheme();
//   const statusConfig = getJobStatusConfig(colors);
//   const { color, bgColor, label } = statusConfig[job.status];

export interface JobStatusVisual {
  color: string;
  bgColor: string;
  label: string;
}

export type JobStatusConfigMap = Record<
  'Pending' | 'Cutting' | 'Sewing' | 'Finishing' | 'Ready' | 'Delivered',
  JobStatusVisual
>;

export function getJobStatusConfig(colors: ColorPalette): JobStatusConfigMap {
  return {
    Pending: {
      color: colors.pending,
      bgColor: colors.pendingLight,
      label: 'Pending',
    },
    Cutting: {
      color: colors.cutting,
      bgColor: colors.cuttingLight,
      label: 'Pending',
    },
    Sewing: {
      color: colors.sewing,
      bgColor: colors.sewingLight,
      label: 'Pending',
    },
    Finishing: {
      color: colors.finishing,
      bgColor: colors.finishingLight,
      label: 'Pending',
    },
    Ready: {
      color: colors.ready,
      bgColor: colors.readyLight,
      label: 'Finished',
    },
    Delivered: {
      color: colors.delivered,
      bgColor: colors.deliveredLight,
      label: 'Delivered',
    },
  };
}

export const OUTFIT_TYPES = [
  'Agbada',
  'Senator',
  'Suit',
  'Shirt',
  'Trouser',
  'Gown',
  'Kaftan',
  'Skirt',
  'Blouse',
  'Other',
] as const;

export const JOB_STATUSES = [
  'Pending',
  'Cutting',
  'Sewing',
  'Finishing',
  'Ready',
  'Delivered',
] as const;

// ─── Measurement Templates ─────────────────────────────────────────────────────

export const MEASUREMENT_FIELDS = {
  mens_senator: [
    { key: 'chest', label: 'Chest', unit: '"' },
    { key: 'shoulder', label: 'Shoulder', unit: '"' },
    { key: 'sleeveLength', label: 'Sleeve Length', unit: '"' },
    { key: 'biceps', label: 'Round Sleeve', unit: '"' },
    { key: 'topLength', label: 'Top Length', unit: '"' },
    { key: 'trouserWaist', label: 'Trouser Waist', unit: '"' },
    { key: 'hip', label: 'Hip', unit: '"' },
    { key: 'trouserLength', label: 'Trouser Length', unit: '"' },
    { key: 'thigh', label: 'Thigh', unit: '"' },
    { key: 'knee', label: 'Knee', unit: '"' },
    { key: 'ankle', label: 'Ankle', unit: '"' },
  ],
  agbada: [
    { key: 'chest', label: 'Chest', unit: '"' },
    { key: 'shoulder', label: 'Shoulder', unit: '"' },
    { key: 'agbadaLength', label: 'Agbada Length', unit: '"' },
    { key: 'agbadaSleeve', label: 'Agbada Sleeve', unit: '"' },
    { key: 'innerwearLength', label: 'Inner Wear Length', unit: '"' },
    { key: 'trouserWaist', label: 'Trouser Waist', unit: '"' },
    { key: 'hip', label: 'Hip', unit: '"' },
    { key: 'trouserLength', label: 'Trouser Length', unit: '"' },
    { key: 'thigh', label: 'Thigh', unit: '"' },
    { key: 'ankle', label: 'Ankle', unit: '"' },
  ],
  suit: [
    { key: 'chest', label: 'Chest', unit: '"' },
    { key: 'shoulder', label: 'Shoulder', unit: '"' },
    { key: 'sleeveLength', label: 'Sleeve Length', unit: '"' },
    { key: 'biceps', label: 'Round Sleeve', unit: '"' },
    { key: 'jacketLength', label: 'Jacket Length', unit: '"' },
    { key: 'trouserWaist', label: 'Trouser Waist', unit: '"' },
    { key: 'hip', label: 'Hip', unit: '"' },
    { key: 'trouserLength', label: 'Trouser Length', unit: '"' },
    { key: 'thigh', label: 'Thigh', unit: '"' },
    { key: 'knee', label: 'Knee', unit: '"' },
  ],
  womens_gown: [
    { key: 'bust', label: 'Bust', unit: '"' },
    { key: 'waist', label: 'Waist', unit: '"' },
    { key: 'hip', label: 'Hip', unit: '"' },
    { key: 'shoulderWidth', label: 'Shoulder Width', unit: '"' },
    { key: 'sleeveLength', label: 'Sleeve Length', unit: '"' },
    { key: 'biceps', label: 'Round Sleeve', unit: '"' },
    { key: 'gownLength', label: 'Gown Length', unit: '"' },
    { key: 'neckSize', label: 'Neck Size', unit: '"' },
    { key: 'armhole', label: 'Arm Hole', unit: '"' },
  ],
  shirt: [
    { key: 'chest', label: 'Chest', unit: '"' },
    { key: 'shoulder', label: 'Shoulder', unit: '"' },
    { key: 'sleeveLength', label: 'Sleeve Length', unit: '"' },
    { key: 'biceps', label: 'Round Sleeve', unit: '"' },
    { key: 'shirtLength', label: 'Shirt Length', unit: '"' },
    { key: 'collar', label: 'Collar', unit: '"' },
  ],
  trouser: [
    { key: 'trouserWaist', label: 'Waist', unit: '"' },
    { key: 'hip', label: 'Hip', unit: '"' },
    { key: 'trouserLength', label: 'Length', unit: '"' },
    { key: 'thigh', label: 'Thigh', unit: '"' },
    { key: 'knee', label: 'Knee', unit: '"' },
    { key: 'ankle', label: 'Ankle', unit: '"' },
  ],
  kaftan: [
    { key: 'chest', label: 'Chest', unit: '"' },
    { key: 'shoulder', label: 'Shoulder', unit: '"' },
    { key: 'sleeveLength', label: 'Sleeve Length', unit: '"' },
    { key: 'biceps', label: 'Round Sleeve', unit: '"' },
    { key: 'kaftanLength', label: 'Kaftan Length', unit: '"' },
    { key: 'neck', label: 'Neck', unit: '"' },
    { key: 'trouserWaist', label: 'Trouser Waist', unit: '"' },
    { key: 'hip', label: 'Hip', unit: '"' },
    { key: 'trouserLength', label: 'Trouser Length', unit: '"' },
    { key: 'thigh', label: 'Thigh', unit: '"' },
    { key: 'ankle', label: 'Ankle', unit: '"' },
  ],
  blouse: [
    { key: 'bust', label: 'Bust', unit: '"' },
    { key: 'waist', label: 'Waist', unit: '"' },
    { key: 'shoulderWidth', label: 'Shoulder Width', unit: '"' },
    { key: 'sleeveLength', label: 'Sleeve Length', unit: '"' },
    { key: 'biceps', label: 'Round Sleeve', unit: '"' },
    { key: 'blouseLength', label: 'Blouse Length', unit: '"' },
    { key: 'neckSize', label: 'Neck Size', unit: '"' },
    { key: 'armhole', label: 'Arm Hole', unit: '"' },
  ],
  skirt: [
    { key: 'waist', label: 'Waist', unit: '"' },
    { key: 'hip', label: 'Hip', unit: '"' },
    { key: 'skirtLength', label: 'Skirt Length', unit: '"' },
    { key: 'thigh', label: 'Thigh', unit: '"' },
    { key: 'knee', label: 'Knee', unit: '"' },
  ],
  custom: [
    { key: 'chest', label: 'Chest / Bust', unit: '"' },
    { key: 'waist', label: 'Waist', unit: '"' },
    { key: 'hip', label: 'Hip', unit: '"' },
    { key: 'shoulder', label: 'Shoulder', unit: '"' },
    { key: 'sleeveLength', label: 'Sleeve Length', unit: '"' },
    { key: 'biceps', label: 'Round Sleeve', unit: '"' },
    { key: 'garmentLength', label: 'Garment Length', unit: '"' },
    { key: 'trouserLength', label: 'Trouser Length', unit: '"' },
  ],
};

export const TEMPLATE_LABELS: Record<string, string> = {
  mens_senator: "Men's Senator",
  agbada: 'Agbada',
  suit: 'Suit',
  womens_gown: "Women's Gown",
  shirt: 'Shirt',
  trouser: 'Trouser',
  kaftan: 'Kaftan',
  blouse: 'Blouse',
  skirt: 'Skirt',
  custom: 'Custom',
};

// One garment, one measurement template. The garment chosen at job creation
// decides the measurements screen — the tailor is never asked to re-pick.
export const GARMENT_TEMPLATE = {
  Senator: 'mens_senator',
  Suit: 'suit',
  Kaftan: 'kaftan',
  Gown: 'womens_gown',
  Shirt: 'shirt',
  Trouser: 'trouser',
  Blouse: 'blouse',
  Skirt: 'skirt',
  Agbada: 'agbada',
  Other: 'custom',
} as const;

export const ALL_MEASUREMENT_TEMPLATES = [
  'mens_senator', 'agbada', 'suit', 'womens_gown', 'shirt',
  'trouser', 'kaftan', 'blouse', 'skirt', 'custom',
] as const;

// Deliberate "key" fields per template (shown first); the rest are "more".
// Round Sleeve (key 'biceps', kept for saved data) is key on every top wear so it sits right after Sleeve Length,
// in the order the tape moves around the arm.
export const KEY_MEASUREMENT_FIELDS: Record<string, string[]> = {
  mens_senator: ['chest', 'shoulder', 'sleeveLength', 'biceps', 'topLength', 'trouserWaist'],
  agbada: ['chest', 'shoulder', 'agbadaLength', 'agbadaSleeve', 'innerwearLength', 'trouserWaist'],
  suit: ['chest', 'shoulder', 'sleeveLength', 'biceps', 'jacketLength', 'trouserWaist'],
  womens_gown: ['bust', 'waist', 'hip', 'shoulderWidth', 'sleeveLength', 'biceps', 'gownLength'],
  shirt: ['chest', 'shoulder', 'sleeveLength', 'biceps', 'shirtLength', 'collar'],
  trouser: ['trouserWaist', 'hip', 'trouserLength', 'thigh'],
  kaftan: ['chest', 'shoulder', 'sleeveLength', 'biceps', 'kaftanLength', 'trouserWaist'],
  blouse: ['bust', 'waist', 'shoulderWidth', 'sleeveLength', 'biceps', 'blouseLength'],
  skirt: ['waist', 'hip', 'skirtLength'],
  custom: ['chest', 'waist', 'hip', 'shoulder', 'sleeveLength', 'biceps', 'garmentLength'],
};

// ─── Avatar Colors ─────────────────────────────────────────────────────────────

// Darkened so white initials pass WCAG AA (>=4.5:1) on every swatch.
export const AVATAR_COLORS = [
  '#4B3FA0',
  '#C62828',
  '#1E7E34',
  '#9A6200',
  '#1565C0',
  '#9C27B0',
  '#B64A1B',
  '#00695C',
  '#546E7A',
  '#6D4C41',
];

// ─── Note ink colours (Scratch Pad writing colours, readable both themes) ───
export const NOTE_INK_COLORS = (isDark: boolean) => [
  { label: 'Ink', value: isDark ? '#F2EFFA' : '#241D33' },
  { label: 'Purple', value: '#6A5BB5' },
  { label: 'Gold', value: '#B97A0F' },
  { label: 'Green', value: '#1E7A3C' },
  { label: 'Red', value: '#C0392B' },
  { label: 'Blue', value: '#2456A6' },
];
