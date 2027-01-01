/**
 * TailorBook first run — the tailor's workshop, not a generic form.
 *
 * Welcome carousel (design heroes entering) → honest local/account choice
 * → one form per screen, each with its own full-bleed design image, dark
 * plum gradient scrim, centred serif question and an animated craft motif
 * (needle, tape, chalk, swatches, coins, rail, calendar) → gleeful craft
 * completion. The form lives in a sheet over the lower third; stitch
 * progress runs across the top.
 *
 * Data saved is identical to the original setup: tailorName, shopName,
 * phone, location, workDays, defaultApparel (first garment picked),
 * currency, onboardingComplete, profilePhotoUri.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Easing,
  Image,
  ImageSourcePropType,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import {
  AgbadaIcon,
  BlouseIcon,
  GownIcon,
  KaftanIcon,
  OtherIcon,
  SenatorIcon,
  ShirtIcon,
  SkirtIcon,
  SuitIcon,
  TrouserIcon,
  IconProps,
} from '../../../assets/icons/custom';
import { AuthMode, AuthSheet } from '../../components/account/AuthSheet';
import { SvgIcon } from '../../components/common/Icons';
import { FadeSlideIn, PressableScale } from '../../components/common/motion';
import { Motion, Radius, ScreenLayout, Spacing, Typography } from '../../constants/theme';
import { useStore } from '../../context/store';
import { useTheme } from '../../context/ThemeContext';
import { drainOutbox, googleSignInReady } from '../../services/account/accountService';
import { OutfitType } from '../../types';
import { useReducedMotion } from '../../utils/animations';
import { persistPhoto } from '../../utils/photoStorage';
import { CraftKind, CraftOverlay, HeroScrim, StitchProgress } from './onboardingArt';

// ─── Design heroes (Reginald's own AI Studio samples, compressed) ────────────

const HERO = {
  agbada: require('../../../assets/onboarding/hero-agbada.jpg'),
  senator: require('../../../assets/onboarding/hero-senator.jpg'),
  suit: require('../../../assets/onboarding/hero-suit.jpg'),
  gown: require('../../../assets/onboarding/hero-gown.jpg'),
  senatorFine: require('../../../assets/onboarding/hero-senator-fine.jpg'),
  agbadaFine: require('../../../assets/onboarding/hero-agbada-fine.jpg'),
  evening: require('../../../assets/onboarding/hero-evening.jpg'),
  patternSuit: require('../../../assets/onboarding/hero-pattern-suit.jpg'),
  senatorGold: require('../../../assets/onboarding/hero-senator-gold.jpg'),
} as const;

// ─── Constants ────────────────────────────────────────────────────────────────

type ApparelOption = { type: OutfitType; Icon: React.FC<IconProps> };

const APPARELS: ApparelOption[] = [
  { type: 'Senator', Icon: SenatorIcon },
  { type: 'Agbada', Icon: AgbadaIcon },
  { type: 'Suit', Icon: SuitIcon },
  { type: 'Gown', Icon: GownIcon },
  { type: 'Kaftan', Icon: KaftanIcon },
  { type: 'Shirt', Icon: ShirtIcon },
  { type: 'Trouser', Icon: TrouserIcon },
  { type: 'Blouse', Icon: BlouseIcon },
  { type: 'Skirt', Icon: SkirtIcon },
  { type: 'Other', Icon: OtherIcon },
];

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const CURRENCIES = [
  { symbol: '₦', label: 'Naira' },
  { symbol: '$', label: 'Dollar' },
  { symbol: '£', label: 'Pound' },
  { symbol: '€', label: 'Euro' },
  { symbol: 'GH₵', label: 'Cedi' },
  { symbol: 'KSh', label: 'Shilling' },
];

type Stage = 'welcome' | 'choice' | 'setup' | 'complete';
type SetupStep = 'name' | 'shop' | 'phone' | 'photo' | 'currency' | 'garments' | 'workdays';
const SETUP_STEPS: SetupStep[] = ['name', 'shop', 'phone', 'photo', 'currency', 'garments', 'workdays'];
const OPTIONAL_STEPS: SetupStep[] = ['shop', 'phone', 'photo'];

// Stitch progress counts the whole journey: 3 welcome + choice + 7 setup + open.
const JOURNEY_TOTAL = 12;

const WELCOME_SLIDES: {
  key: string;
  hero: ImageSourcePropType;
  craft: CraftKind;
  eyebrow: string;
  title: string;
  body: string;
}[] = [
  {
    key: 'welcome-book',
    hero: HERO.agbada,
    craft: 'stitch',
    eyebrow: 'Welcome',
    title: 'Welcome to TailorBook',
    body: 'Your workshop, organised — jobs, customers and measurements in one calm book. Never forget a customer\'s job again.',
  },
  {
    key: 'welcome-studio',
    hero: HERO.senator,
    craft: 'studio',
    eyebrow: 'AI Studio',
    title: 'Describe it. See it. Sew it.',
    body: 'Turn your words into outfit designs and share them on WhatsApp.',
  },
  {
    key: 'welcome-tape',
    hero: HERO.suit,
    craft: 'tape',
    eyebrow: 'Never lost',
    title: 'Never forget a customer\'s job again.',
    body: 'TailorBook alerts you to start and complete every pending job — no more delivery-day surprises. Your workshop, organised.',
  },
];

const SETUP_COPY: Record<
  SetupStep,
  { hero: ImageSourcePropType; craft: CraftKind; title: string; body: string }
> = {
  name: {
    hero: HERO.senatorFine,
    craft: 'nameplate',
    title: 'What name should customers see?',
    body: 'This is the name on your invoices, receipts and job cards.',
  },
  shop: {
    hero: HERO.agbadaFine,
    craft: 'signboard',
    title: 'What is your shop called?',
    body: 'The signboard name customers know you by. You can skip this.',
  },
  phone: {
    hero: HERO.evening,
    craft: 'chat',
    title: 'Where can customers reach you?',
    body: 'Your WhatsApp number, so sharing designs and receipts is one tap.',
  },
  photo: {
    hero: HERO.gown,
    craft: 'swatches',
    title: 'Show your shop\u2019s face',
    body: 'A photo of your shop or your best work. It appears on your receipts.',
  },
  currency: {
    hero: HERO.patternSuit,
    craft: 'coins',
    title: 'How do you price your work?',
    body: 'Pick the money you charge in for prices and balances.',
  },
  garments: {
    hero: HERO.agbada,
    craft: 'rail',
    title: 'What do you sew?',
    body: 'Pick your usual cloth. The first one you pick leads new jobs.',
  },
  workdays: {
    hero: HERO.senatorGold,
    craft: 'calendar',
    title: 'When is your shop open?',
    body: 'Your working days guide your delivery reminders.',
  },
};

const SERIF = Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia, serif' });

// ─── Hero screen shell ────────────────────────────────────────────────────────

interface HeroScreenProps {
  screenKey: string;
  hero: ImageSourcePropType;
  craft: CraftKind;
  eyebrow: string;
  title: string;
  body: string;
  progressNow: number;
  progressLabel: string;
  onBack?: () => void;
  onSkipIntro?: () => void;
  children: React.ReactNode;
}

const HeroScreen: React.FC<HeroScreenProps> = ({
  screenKey,
  hero,
  craft,
  eyebrow,
  title,
  body,
  progressNow,
  progressLabel,
  onBack,
  onSkipIntro,
  children,
}) => {
  const { colors: Colors, shadow } = useTheme();
  const reduced = useReducedMotion();
  const heroAnim = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const sheetAnim = useRef(new Animated.Value(reduced ? 1 : 0)).current;

  useEffect(() => {
    if (reduced) {
      heroAnim.setValue(1);
      sheetAnim.setValue(1);
      return;
    }
    const anims = Animated.parallel([
      Animated.timing(heroAnim, {
        toValue: 1,
        duration: 900,
        easing: Easing.bezier(...Motion.easing.enter),
        useNativeDriver: true,
      }),
      Animated.spring(sheetAnim, {
        toValue: 1,
        useNativeDriver: true,
        ...Motion.spring,
      }),
    ]);
    anims.start();
    return () => anims.stop();
  }, [reduced, heroAnim, sheetAnim]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        root: { flex: 1, backgroundColor: Colors.brand },
        hero: { flex: 1, minHeight: 288, overflow: 'hidden' },
        heroImage: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
        topBar: {
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          paddingHorizontal: ScreenLayout.gutter,
          paddingTop: Spacing.md,
        },
        topRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          minHeight: 44,
          marginBottom: Spacing.sm,
        },
        roundBtn: {
          width: 44,
          height: 44,
          borderRadius: 22,
          backgroundColor: Colors.overlay,
          alignItems: 'center',
          justifyContent: 'center',
        },
        skipBtn: {
          minHeight: 44,
          minWidth: 72,
          paddingHorizontal: Spacing.base,
          borderRadius: Radius.full,
          backgroundColor: Colors.overlay,
          alignItems: 'center',
          justifyContent: 'center',
        },
        skipText: { color: Colors.onBrand, fontSize: Typography.base, fontWeight: Typography.semibold },
        heroCopy: {
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          paddingHorizontal: Spacing.xl,
          paddingBottom: 44,
          alignItems: 'center',
        },
        eyebrow: {
          color: Colors.accent,
          fontSize: Typography.sm,
          fontWeight: Typography.bold,
          letterSpacing: 2.5,
          textTransform: 'uppercase',
          textAlign: 'center',
          marginBottom: Spacing.sm,
        },
        title: {
          fontFamily: SERIF,
          color: Colors.onBrand,
          fontSize: 30,
          lineHeight: 37,
          fontWeight: Typography.bold,
          textAlign: 'center',
          marginBottom: Spacing.sm,
        },
        body: {
          color: Colors.onBrandMuted,
          fontSize: Typography.base,
          lineHeight: 22,
          textAlign: 'center',
          maxWidth: 340,
        },
        sheet: {
          marginTop: -32,
          backgroundColor: Colors.background,
          borderTopLeftRadius: 28,
          borderTopRightRadius: 28,
          paddingHorizontal: ScreenLayout.gutter,
          paddingTop: Spacing.lg,
          paddingBottom: Spacing.xl,
          ...shadow.lg,
        },
      }),
    [Colors, shadow]
  );

  return (
    <View style={styles.root}>
      <View style={styles.hero}>
        <Animated.Image
          source={hero}
          resizeMode="cover"
          accessibilityElementsHidden
          style={[
            styles.heroImage,
            {
              opacity: heroAnim.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }),
              transform: [
                { scale: heroAnim.interpolate({ inputRange: [0, 1], outputRange: [1.06, 1] }) },
              ],
            },
          ]}
        />
        <HeroScrim />
        <View style={styles.topBar}>
          <View style={styles.topRow}>
            {onBack ? (
              <TouchableOpacity
                style={styles.roundBtn}
                onPress={onBack}
                accessibilityRole="button"
                accessibilityLabel="Back"
              >
                <SvgIcon name="chevron-back" size={22} color={Colors.onBrand} />
              </TouchableOpacity>
            ) : (
              <View style={{ width: 44 }} />
            )}
            <View />
            {onSkipIntro ? (
              <TouchableOpacity
                style={styles.skipBtn}
                onPress={onSkipIntro}
                accessibilityRole="button"
                accessibilityLabel="Skip introduction"
              >
                <Text style={styles.skipText}>Skip</Text>
              </TouchableOpacity>
            ) : (
              <View style={{ width: 72 }} />
            )}
          </View>
          <StitchProgress now={progressNow} total={JOURNEY_TOTAL} label={progressLabel} />
        </View>
        <View style={styles.heroCopy}>
          <CraftOverlay kind={craft} playKey={screenKey} />
          <FadeSlideIn index={1} style={{ alignSelf: 'stretch' }}>
            <Text style={styles.eyebrow}>{eyebrow}</Text>
            <Text style={styles.title} accessibilityRole="header">
              {title}
            </Text>
          </FadeSlideIn>
          <FadeSlideIn index={2} style={{ alignSelf: 'stretch' }}>
            <Text style={styles.body}>{body}</Text>
          </FadeSlideIn>
        </View>
      </View>
      <Animated.View
        style={[
          styles.sheet,
          {
            opacity: sheetAnim,
            transform: [
              { translateY: sheetAnim.interpolate({ inputRange: [0, 1], outputRange: [48, 0] }) },
            ],
          },
        ]}
      >
        {children}
      </Animated.View>
    </View>
  );
};

// ─── OnboardingFlow ───────────────────────────────────────────────────────────

interface Props {
  onComplete: () => void;
}

const OnboardingFlow: React.FC<Props> = ({ onComplete }) => {
  const { settings, saveSettings } = useStore();
  const { colors: Colors, shadow, isDark } = useTheme();
  const reducedMotion = useReducedMotion();
  const { height: windowHeight } = useWindowDimensions();

  const [stage, setStage] = useState<Stage>('welcome');
  const [slide, setSlide] = useState(0);
  const [carouselTouched, setCarouselTouched] = useState(false);
  const [setupIndex, setSetupIndex] = useState(0);
  const [authVisible, setAuthVisible] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>('create');
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [focused, setFocused] = useState<string | null>(null);

  const [tailorName, setTailorName] = useState('');
  const [shopName, setShopName] = useState('');
  const [phone, setPhone] = useState('');
  const [profilePhotoUri, setProfilePhotoUri] = useState('');
  const [selectedApparels, setSelectedApparels] = useState<OutfitType[]>([]);
  const [workDays, setWorkDays] = useState<string[]>(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
  const [currency, setCurrency] = useState('₦');

  const setupStep = SETUP_STEPS[setupIndex];

  // Gentle auto-advance until the tailor takes over; never under
  // reduced motion, never past the last slide.
  useEffect(() => {
    if (stage !== 'welcome' || carouselTouched || reducedMotion) return;
    if (slide >= WELCOME_SLIDES.length - 1) return;
    const timer = setTimeout(() => setSlide(slide + 1), 5200);
    return () => clearTimeout(timer);
  }, [stage, slide, carouselTouched, reducedMotion]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        safeArea: { flex: 1, backgroundColor: Colors.brand },
        primaryBtn: {
          width: '100%',
          backgroundColor: Colors.primary,
          minHeight: ScreenLayout.primaryMinHeight,
          justifyContent: 'center',
          alignItems: 'center',
          borderRadius: Radius.lg,
          ...shadow.md,
        },
        primaryBtnDisabled: { backgroundColor: Colors.border },
        primaryBtnText: { fontSize: Typography.lg, fontWeight: Typography.bold, color: Colors.onPrimary },
        secondaryBtn: {
          minHeight: 48,
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: Spacing.sm,
        },
        secondaryText: {
          fontSize: Typography.base,
          fontWeight: Typography.semibold,
          color: Colors.textSecondary,
        },
        dotsRow: {
          flexDirection: 'row',
          justifyContent: 'center',
          gap: Spacing.sm,
          marginBottom: Spacing.base,
        },
        dot: {
          width: 26,
          height: 5,
          borderRadius: 3,
          backgroundColor: Colors.border,
        },
        dotActive: { backgroundColor: Colors.accent },
        choiceCard: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Spacing.base,
          backgroundColor: Colors.surface,
          borderWidth: 1.5,
          borderColor: Colors.border,
          borderRadius: Radius.xl,
          padding: Spacing.base,
          minHeight: 84,
          marginBottom: Spacing.md,
          ...shadow.sm,
        },
        choiceCardAccount: { borderColor: Colors.accent },
        choiceIcon: {
          width: 52,
          height: 52,
          borderRadius: 26,
          backgroundColor: Colors.primaryFaint,
          alignItems: 'center',
          justifyContent: 'center',
        },
        choiceTitle: {
          fontSize: Typography.md,
          fontWeight: Typography.bold,
          color: Colors.textPrimary,
          marginBottom: 3,
        },
        choiceDetail: { fontSize: Typography.sm, lineHeight: 19, color: Colors.textSecondary },
        reassure: {
          fontSize: Typography.sm,
          lineHeight: 19,
          color: Colors.textSecondary,
          textAlign: 'center',
          marginTop: Spacing.sm,
        },
        inputLabel: {
          fontSize: Typography.sm,
          fontWeight: Typography.semibold,
          color: Colors.textSecondary,
          marginBottom: Spacing.sm,
        },
        input: {
          backgroundColor: Colors.inputBackground,
          borderRadius: Radius.lg,
          borderWidth: 1.5,
          borderColor: Colors.border,
          paddingHorizontal: Spacing.base,
          minHeight: 58,
          fontSize: Typography.md,
          color: Colors.textPrimary,
          marginBottom: Spacing.base,
        },
        inputFocused: { borderColor: Colors.primary },
        hint: {
          fontSize: Typography.sm,
          color: Colors.textSecondary,
          lineHeight: 19,
          marginBottom: Spacing.base,
        },
        photoWrap: { alignItems: 'center', marginBottom: Spacing.base },
        photoPicker: {
          width: 128,
          height: 128,
          borderRadius: 64,
          overflow: 'hidden',
          ...shadow.md,
        },
        photoPreview: { width: '100%', height: '100%' },
        photoPlaceholder: {
          width: '100%',
          height: '100%',
          backgroundColor: Colors.surface,
          borderWidth: 1.5,
          borderColor: Colors.border,
          borderStyle: 'dashed',
          borderRadius: 64,
          alignItems: 'center',
          justifyContent: 'center',
          gap: Spacing.sm,
          paddingHorizontal: Spacing.md,
        },
        photoPlaceholderText: {
          fontSize: Typography.sm,
          color: Colors.textSecondary,
          textAlign: 'center',
        },
        chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md, marginBottom: Spacing.base },
        currencyCard: {
          width: '47%',
          flexGrow: 1,
          minHeight: 64,
          borderRadius: Radius.lg,
          backgroundColor: Colors.surface,
          borderWidth: 1.5,
          borderColor: Colors.border,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: Spacing.sm,
          paddingHorizontal: Spacing.md,
        },
        currencyCardOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
        currencySymbol: { fontSize: Typography.lg, fontWeight: Typography.bold, color: Colors.primary },
        currencyLabel: { fontSize: Typography.base, fontWeight: Typography.semibold, color: Colors.textSecondary },
        currencyOnText: { color: Colors.onPrimary },
        apparelGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
        apparelCard: {
          width: '30%',
          flexGrow: 1,
          backgroundColor: Colors.surface,
          borderWidth: 1.5,
          borderColor: Colors.border,
          borderRadius: Radius.xl,
          paddingVertical: Spacing.sm,
          paddingHorizontal: Spacing.sm,
          alignItems: 'center',
          minHeight: 80,
          justifyContent: 'center',
          position: 'relative',
        },
        apparelCardSelected: { backgroundColor: Colors.primaryFaint, borderColor: Colors.primary },
        apparelBadge: {
          position: 'absolute',
          top: 6,
          right: 6,
          width: 20,
          height: 20,
          borderRadius: 10,
          backgroundColor: Colors.primary,
          alignItems: 'center',
          justifyContent: 'center',
        },
        apparelBadgeText: { color: Colors.onPrimary, fontSize: 11, fontWeight: Typography.bold },
        apparelName: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: Colors.textSecondary },
        defaultHint: {
          textAlign: 'center',
          marginVertical: Spacing.md,
          fontSize: Typography.sm,
          color: Colors.primary,
          fontWeight: Typography.semibold,
          minHeight: 19,
        },
        daysGrid: {
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: Spacing.sm,
          justifyContent: 'center',
          marginBottom: Spacing.md,
        },
        dayChip: {
          paddingHorizontal: Spacing.lg,
          minHeight: 52,
          minWidth: 76,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: Radius.full,
          backgroundColor: Colors.surface,
          borderWidth: 1.5,
          borderColor: Colors.border,
        },
        dayChipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
        dayChipText: { fontSize: Typography.base, fontWeight: Typography.semibold, color: Colors.textSecondary },
        dayChipTextActive: { color: Colors.onPrimary },
        summaryRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Spacing.md,
          paddingVertical: Spacing.sm,
          borderBottomWidth: 1,
          borderBottomColor: Colors.borderLight,
        },
        summaryLabel: { fontSize: Typography.sm, color: Colors.textSecondary, width: 92 },
        summaryValue: {
          flex: 1,
          fontSize: Typography.base,
          fontWeight: Typography.semibold,
          color: Colors.textPrimary,
        },
        doneContainer: {
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          gap: Spacing.lg,
          backgroundColor: Colors.background,
        },
        doneTitle: { fontSize: Typography.xl, fontWeight: Typography.bold, color: Colors.textPrimary },
      }),
    [Colors, shadow]
  );

  const toggleApparel = (type: OutfitType) =>
    setSelectedApparels((prev) =>
      prev.includes(type) ? prev.filter((a) => a !== type) : [...prev, type]
    );

  const toggleDay = (day: string) =>
    setWorkDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]));

  const pickPhoto = async () => {
    try {
      if (Platform.OS !== 'web') {
        const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Photo access needed', 'Allow photo access to add a shop photo, or skip it for now.');
          return;
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });
      if (!result.canceled && result.assets[0]) {
        setProfilePhotoUri(await persistPhoto(result.assets[0].uri));
      }
    } catch {
      Alert.alert('Could not open your photos', 'You can add a photo later from Account.');
    }
  };

  const nameReady = tailorName.trim().length >= 2;
  const stepReady =
    setupStep === 'name'
      ? nameReady
      : setupStep === 'garments'
        ? selectedApparels.length > 0
        : setupStep === 'workdays'
          ? workDays.length > 0
          : true;

  const goSetupNext = () => {
    if (setupIndex >= SETUP_STEPS.length - 1) setStage('complete');
    else setSetupIndex(setupIndex + 1);
  };

  const skipStep = () => {
    if (setupStep === 'shop') setShopName('');
    if (setupStep === 'phone') setPhone('');
    if (setupStep === 'photo') setProfilePhotoUri('');
    goSetupNext();
  };

  const goBack = () => {
    if (stage === 'welcome' && slide > 0) {
      setCarouselTouched(true);
      setSlide(slide - 1);
    } else if (stage === 'choice') {
      setStage('welcome');
      setSlide(WELCOME_SLIDES.length - 1);
    } else if (stage === 'setup' && setupIndex > 0) {
      setSetupIndex(setupIndex - 1);
    } else if (stage === 'setup') {
      setStage('choice');
    } else if (stage === 'complete') {
      setStage('setup');
      setSetupIndex(SETUP_STEPS.length - 1);
    }
  };

  const handleFinish = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await saveSettings({
        tailorName: tailorName.trim(),
        shopName: shopName.trim(),
        phone: phone.trim(),
        location: settings?.location || '',
        workDays: JSON.stringify(workDays),
        defaultApparel: selectedApparels[0] || '',
        currency,
        onboardingComplete: '1',
        profilePhotoUri: profilePhotoUri || '',
      });
      setDone(true);
      onComplete();
    } finally {
      setSaving(false);
    }
  };

  if (done) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.doneContainer}>
          <Text style={styles.doneTitle}>You&apos;re all set!</Text>
        </View>
      </SafeAreaView>
    );
  }

  const primaryButton = (label: string, onPress: () => void, disabled = false) => (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={[styles.primaryBtn, disabled && styles.primaryBtnDisabled]}
    >
      <Text style={[styles.primaryBtnText, disabled && { color: Colors.textSecondary }]}>{label}</Text>
    </TouchableOpacity>
  );

  const textField = (
    label: string,
    value: string,
    onChange: (v: string) => void,
    placeholder: string,
    extra: Partial<React.ComponentProps<typeof TextInput>> = {}
  ) => (
    <View>
      <Text style={styles.inputLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        keyboardAppearance={isDark ? 'dark' : 'light'}
        selectionColor={Colors.primary}
        style={[styles.input, focused === label && styles.inputFocused]}
        placeholder={placeholder}
        placeholderTextColor={Colors.textTertiary}
        value={value}
        onChangeText={onChange}
        onFocus={() => setFocused(label)}
        onBlur={() => setFocused(null)}
        returnKeyType="next"
        onSubmitEditing={() => stepReady && goSetupNext()}
        {...extra}
      />
    </View>
  );



  const secondaryButton = (label: string, onPress: () => void, primary = false) => (
    <TouchableOpacity
      style={styles.secondaryBtn}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text style={[styles.secondaryText, primary && { color: Colors.primary }]}>{label}</Text>
    </TouchableOpacity>
  );

  const choiceCard = (
    icon: string,
    title: string,
    detail: string,
    onPress: () => void,
    account = false
  ) => (
    <PressableScale
      onPress={onPress}
      accessibilityLabel={`${title}. ${detail}`}
      style={[styles.choiceCard, account && styles.choiceCardAccount]}
    >
      <View style={styles.choiceIcon}>
        <SvgIcon name={icon} size={26} color={Colors.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.choiceTitle}>{title}</Text>
        <Text style={styles.choiceDetail}>{detail}</Text>
      </View>
      <SvgIcon name="chevron-forward" size={20} color={Colors.textTertiary} />
    </PressableScale>
  );

  let screen: React.ReactNode = null;

  if (stage === 'welcome') {
    const s = WELCOME_SLIDES[slide];
    const last = slide >= WELCOME_SLIDES.length - 1;
    screen = (
      <HeroScreen
        key={s.key}
        screenKey={s.key}
        hero={s.hero}
        craft={s.craft}
        eyebrow={s.eyebrow}
        title={s.title}
        body={s.body}
        progressNow={slide + 1}
        progressLabel={`Introduction ${slide + 1} of ${WELCOME_SLIDES.length}`}
        onBack={slide > 0 ? goBack : undefined}
        onSkipIntro={() => setStage('choice')}
      >
        <View style={styles.dotsRow}>
          {WELCOME_SLIDES.map((w, i) => (
            <TouchableOpacity
              key={w.key}
              onPress={() => {
                setCarouselTouched(true);
                setSlide(i);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Introduction ${i + 1}: ${w.title}`}
              accessibilityState={{ selected: i === slide }}
              style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 2 }}
            >
              <View style={[styles.dot, i === slide && styles.dotActive]} />
            </TouchableOpacity>
          ))}
        </View>
        {primaryButton(last ? 'Let\u2019s set up my shop' : 'Next', () => {
          setCarouselTouched(true);
          if (last) setStage('choice');
          else setSlide(slide + 1);
        })}
      </HeroScreen>
    );
  } else if (stage === 'choice') {
    screen = (
      <HeroScreen
        key="choice"
        screenKey="choice"
        hero={HERO.gown}
        craft="stitch"
        eyebrow="Your choice"
        title="How do you want to start?"
        body="Either way, your shop works fully. Choose what suits you today."
        progressNow={4}
        progressLabel="Choose how to start"
        onBack={goBack}
      >
        <ScrollView showsVerticalScrollIndicator={false}>
          {choiceCard(
            'phone-portrait-outline',
            'Continue on this phone',
            'Everything free while testing. Your records stay on this phone.',
            () => setStage('setup')
          )}
          {choiceCard(
            'shield-checkmark-outline',
            'Create free account',
            'A safe copy online, so a lost phone never loses your shop. Unlock more as TailorBook grows. No card needed.',
            () => {
              setAuthMode('create');
              setAuthVisible(true);
            },
            true
          )}

          {secondaryButton(
            'I already have an account',
            () => {
              setAuthMode('signIn');
              setAuthVisible(true);
            },
            true
          )}
          <Text style={styles.reassure}>
            You can create an account later anytime from Account — nothing is lost by starting
            here.
            {!googleSignInReady()
              ? ' Google sign-in is not ready yet; email works now.'
              : ''}
          </Text>
        </ScrollView>
      </HeroScreen>
    );
  } else if (stage === 'setup') {
    const copy = SETUP_COPY[setupStep];
    const isLast = setupIndex >= SETUP_STEPS.length - 1;
    screen = (
      <HeroScreen
        key={`setup-${setupStep}`}
        screenKey={`setup-${setupStep}`}
        hero={copy.hero}
        craft={copy.craft}
        eyebrow={`Step ${setupIndex + 1} of ${SETUP_STEPS.length}`}
        title={copy.title}
        body={copy.body}
        progressNow={5 + setupIndex}
        progressLabel={`Setup step ${setupIndex + 1} of ${SETUP_STEPS.length}: ${copy.title}`}
        onBack={goBack}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={{ maxHeight: windowHeight * 0.64 }}
        >
          {setupStep === 'name' && (
            <>
              {textField('Your name', tailorName, setTailorName, 'e.g. Emeka Johnson', {
                autoCapitalize: 'words',
                autoComplete: 'name',
              })}
            </>
          )}
          {setupStep === 'shop' &&
            textField('Shop name (optional)', shopName, setShopName, 'e.g. EJ Fashion House', {
              autoCapitalize: 'words',
            })}
          {setupStep === 'phone' &&
            textField('Phone number (optional)', phone, setPhone, 'e.g. 0803 123 4567', {
              keyboardType: 'phone-pad',
              autoComplete: 'tel',
            })}
          {setupStep === 'photo' && (
            <View style={styles.photoWrap}>
              <TouchableOpacity
                onPress={pickPhoto}
                onLongPress={() => profilePhotoUri && setProfilePhotoUri('')}
                activeOpacity={0.85}
                style={styles.photoPicker}
                accessibilityRole="button"
                accessibilityLabel={
                  profilePhotoUri
                    ? 'Shop photo. Tap to change, long press to remove'
                    : 'Add a shop photo'
                }
              >
                {profilePhotoUri ? (
                  <Image source={{ uri: profilePhotoUri }} style={styles.photoPreview} resizeMode="cover" />
                ) : (
                  <View style={styles.photoPlaceholder}>
                    <SvgIcon name="camera" size={30} color={Colors.primary} />
                    <Text style={styles.photoPlaceholderText}>Tap to add photo</Text>
                  </View>
                )}
              </TouchableOpacity>
              {profilePhotoUri
                ? secondaryButton('Remove photo', () => setProfilePhotoUri(''))
                : null}
            </View>
          )}
          {setupStep === 'currency' && (
            <View style={styles.chipGrid}>
              {CURRENCIES.map((c, i) => {
                const on = currency === c.symbol;
                return (
                  <View key={c.symbol} style={{ width: '47%', flexGrow: 1 }}>
                    <TouchableOpacity
                      onPress={() => setCurrency(c.symbol)}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel={`Currency ${c.label}`}
                      accessibilityState={{ selected: on }}
                      style={[styles.currencyCard, { width: '100%' }, on && styles.currencyCardOn]}
                    >
                      <Text style={[styles.currencySymbol, on && styles.currencyOnText]}>{c.symbol}</Text>
                      <Text style={[styles.currencyLabel, on && styles.currencyOnText]}>{c.label}</Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          )}
          {setupStep === 'garments' && (
            <>
              <View style={styles.apparelGrid}>
                {APPARELS.map((item, i) => {
                  const on = selectedApparels.includes(item.type);
                  const orderIdx = selectedApparels.indexOf(item.type);
                  return (
                    <FadeSlideIn key={item.type} index={i} style={{ flexBasis: '31%' }}>
                      <TouchableOpacity
                        onPress={() => toggleApparel(item.type)}
                        activeOpacity={0.8}
                        style={[styles.apparelCard, { width: '100%' }, on && styles.apparelCardSelected]}
                        accessibilityRole="button"
                        accessibilityLabel={item.type}
                        accessibilityState={{ selected: on }}
                      >
                        {on && (
                          <View style={styles.apparelBadge}>
                            <Text style={styles.apparelBadgeText}>{orderIdx + 1}</Text>
                          </View>
                        )}
                        <item.Icon
                          size={26}
                          color={on ? Colors.primary : Colors.textTertiary}
                          style={{ marginBottom: 4 }}
                        />
                        <Text style={[styles.apparelName, on && { color: Colors.primary }]}>
                          {item.type}
                        </Text>
                      </TouchableOpacity>
                    </FadeSlideIn>
                  );
                })}
              </View>
              <Text style={styles.defaultHint}>
                {selectedApparels.length > 0
                  ? `Usual choice: ${selectedApparels[0]} (picked first)`
                  : 'Tap the cloth you sew most'}
              </Text>
            </>
          )}
          {setupStep === 'workdays' && (
            <>
              <View style={styles.daysGrid}>
                {DAYS.map((day, i) => {
                  const on = workDays.includes(day);
                  return (
                    <View key={day}>
                      <TouchableOpacity
                        onPress={() => toggleDay(day)}
                        activeOpacity={0.8}
                        style={[styles.dayChip, on && styles.dayChipActive]}
                        accessibilityRole="button"
                        accessibilityLabel={day}
                        accessibilityState={{ selected: on }}
                      >
                        <Text style={[styles.dayChipText, on && styles.dayChipTextActive]}>{day}</Text>
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
              <Text style={[styles.hint, { textAlign: 'center' }]}>
                {workDays.length > 0
                  ? `Open ${DAYS.filter((d) => workDays.includes(d)).join(', ')}`
                  : 'Pick at least one working day'}
              </Text>
            </>
          )}

          {primaryButton(isLast ? 'Finish setup' : 'Continue', goSetupNext, !stepReady)}
          {OPTIONAL_STEPS.includes(setupStep) && secondaryButton('Skip for now', skipStep)}
        </ScrollView>
      </HeroScreen>
    );
  } else {
    const firstName = tailorName.trim().split(/\s+/)[0] || 'Tailor';
    const summary: [string, string][] = [
      ['Name', tailorName.trim()],
      ...(shopName.trim() ? [['Shop', shopName.trim()] as [string, string]] : []),
      ['Usual cloth', selectedApparels[0] || '—'],
      ['Open', DAYS.filter((d) => workDays.includes(d)).join(', ')],
      ['Money', `${currency} ${CURRENCIES.find((c) => c.symbol === currency)?.label ?? ''}`.trim()],
    ];
    screen = (
      <HeroScreen
        key="complete"
        screenKey="complete"
        hero={HERO.agbadaFine}
        craft="check"
        eyebrow="All set"
        title={`Your shop is open, ${firstName}.`}
        body="The tape is rolled, the book is ready. Time to sew."
        progressNow={JOURNEY_TOTAL}
        progressLabel="Setup complete"
        onBack={goBack}
      >
        <ScrollView showsVerticalScrollIndicator={false}>
          {summary.map(([label, value]) => (
              <View key={label} style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{label}</Text>
                <Text style={styles.summaryValue}>{value}</Text>
                <SvgIcon name="checkmark" size={18} color={Colors.ready} />
              </View>
          ))}
          <Text style={[styles.reassure, { marginVertical: Spacing.base }]}>
            {accountEmail
              ? `Your safe copy online is on for ${accountEmail}. A lost phone will never lose your shop.`
              : 'Your records stay on this phone, free while testing. You can create an account anytime from Account.'}
          </Text>
          {primaryButton(saving ? 'Opening…' : 'Open my shop', handleFinish, saving)}
        </ScrollView>
      </HeroScreen>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {screen}
      </KeyboardAvoidingView>
      <AuthSheet
        visible={authVisible}
        initialMode={authMode}
        onClose={() => setAuthVisible(false)}
        onSignedIn={(session) => {
          setAccountEmail(session.user.email);
          if (session.user.displayName && !tailorName.trim()) {
            setTailorName(session.user.displayName);
          }
          setAuthVisible(false);
          setStage('setup');
          // Start saving the safe copy online right away, like Account does.
          drainOutbox().catch(() => {});
        }}
      />
    </SafeAreaView>
  );
};

export default OnboardingFlow;
