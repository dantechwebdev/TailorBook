import React, { useState, useMemo } from 'react';
import { SvgIcon } from '../../components/common/Icons';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  SafeAreaView,
  Platform,
  KeyboardAvoidingView,
  Image,
  Alert,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { persistPhoto } from '../../utils/photoStorage';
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
import { useStore } from '../../context/store';
import { Typography, Spacing, Radius, ScreenLayout } from '../../constants/theme';
import { OutfitType } from '../../types';
import { useTheme } from '../../context/ThemeContext';

// ─── Constants ────────────────────────────────────────────────────────────────

type ApparelOption = { type: OutfitType } & (
  | { Icon: React.FC<IconProps>; ionicon?: never }
  | { Icon?: never; ionicon: string }
);

const APPARELS: ApparelOption[] = [
  { type: 'Senator', Icon: SenatorIcon },
  { type: 'Agbada',  Icon: AgbadaIcon },
  { type: 'Suit',    Icon: SuitIcon },
  { type: 'Gown',    Icon: GownIcon },
  { type: 'Kaftan',  Icon: KaftanIcon },
  { type: 'Shirt',   Icon: ShirtIcon },
  { type: 'Trouser', Icon: TrouserIcon },
  { type: 'Blouse',  Icon: BlouseIcon },
  { type: 'Skirt',   Icon: SkirtIcon },
  { type: 'Other',   Icon: OtherIcon },
];

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const CURRENCIES = [
  { symbol: '₦', label: 'Naira (NGN)' },
  { symbol: '$', label: 'Dollar (USD)' },
  { symbol: '£', label: 'Pound (GBP)' },
  { symbol: '€', label: 'Euro (EUR)' },
  { symbol: 'GH₵', label: 'Cedi (GHS)' },
  { symbol: 'KSh', label: 'Shilling (KES)' },
];

// Total steps: 0=identity, 1=photo, 2=apparels, 3=workdays, 4=currency → step 5 = completion
const TOTAL_STEPS = 3; // Was 5. Now: 0=Setup(name+photo+currency), 1=Garments, 2=Workdays, then completion

// ─── OnboardingFlow ───────────────────────────────────────────────────────────

interface Props {
  onComplete: () => void;
}

const OnboardingFlow: React.FC<Props> = ({ onComplete }) => {
  const { settings, saveSettings } = useStore();
  const { colors: Colors, shadow, isDark } = useTheme();

  const [step, setStep] = useState(0);
  const [tailorName, setTailorName] = useState('');
  const [shopName, setShopName] = useState('');
  const [phone, setPhone] = useState('');
  const [profilePhotoUri, setProfilePhotoUri] = useState('');
  const [selectedApparels, setSelectedApparels] = useState<OutfitType[]>([]);
  const [workDays, setWorkDays] = useState<string[]>(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
  const [currency, setCurrency] = useState('₦');
  const [done, setDone] = useState(false);

  const styles = useMemo(() => StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: Colors.background },
    dotsRow: {
      flexDirection: 'row',
      justifyContent: 'center',
      paddingTop: Spacing.lg,
      gap: Spacing.sm,
    },
    dot: {
      width: 8, height: 8, borderRadius: 4,
      backgroundColor: Colors.borderLight,
    },
    dotActive: { backgroundColor: Colors.primary, width: 24 },
    scrollContent: { paddingHorizontal: ScreenLayout.gutter, paddingBottom: 60 },

    stepIconWrap: {
      alignItems: 'flex-start',
      marginTop: Spacing.xl,
      marginBottom: Spacing.lg,
    },
    stepTitle: {
      fontSize: ScreenLayout.titleSize,
      lineHeight: ScreenLayout.titleLineHeight,
      letterSpacing: -0.4,
      fontWeight: Typography.extrabold,
      color: Colors.textPrimary,
      marginBottom: Spacing.sm,
    },
    stepSub: {
      fontSize: Typography.base,
      color: Colors.textSecondary,
      lineHeight: 22,
      marginBottom: Spacing.xl,
    },

    // Photo step
    photoPicker: {
      width: 120,
      height: 120,
      borderRadius: 60,
      overflow: 'hidden',
      marginBottom: Spacing.md,
      ...shadow.md,
    },
    photoPreview: { width: '100%', height: '100%' },
    photoPlaceholder: {
      width: '100%', height: '100%',
      backgroundColor: Colors.surface,
      alignItems: 'center', justifyContent: 'center',
      borderRadius: 60,
      gap: Spacing.sm,
    },
    photoPlaceholderText: {
      fontSize: Typography.sm,
      color: Colors.textTertiary,
      textAlign: 'center',
    },

    inputGroup: { marginBottom: Spacing.lg },
    inputLabel: {
      fontSize: Typography.sm,
      fontWeight: Typography.semibold,
      color: Colors.textSecondary,
      marginBottom: Spacing.sm,
    },
    input: {
      backgroundColor: Colors.inputBackground,
      borderRadius: Radius.lg,
      paddingHorizontal: Spacing.base,
      minHeight: 56,
      fontSize: Typography.base,
      color: Colors.textPrimary,
    },

    apparelGrid: {
      flexDirection: 'row', flexWrap: 'wrap',
      gap: Spacing.md,
    },
    apparelCard: {
      width: '30%',
      backgroundColor: Colors.surface,
      borderRadius: Radius.xl,
      padding: Spacing.md,
      alignItems: 'center',
      minHeight: 96,
      justifyContent: 'center',
      position: 'relative',
    },
    apparelCardSelected: { backgroundColor: Colors.primaryFaint },
    apparelBadge: {
      position: 'absolute', top: 6, right: 6,
      width: 18, height: 18, borderRadius: 9,
      backgroundColor: Colors.primary,
      alignItems: 'center', justifyContent: 'center',
    },
    apparelBadgeText: { color: Colors.onPrimary, fontSize: 10, fontWeight: Typography.bold },
    apparelName: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: Colors.textSecondary },
    defaultHint: {
      textAlign: 'center',
      marginTop: Spacing.md,
      fontSize: Typography.sm,
      color: Colors.primary,
      fontWeight: Typography.medium,
    },

    daysGrid: {
      flexDirection: 'row', flexWrap: 'wrap',
      gap: Spacing.sm,
    },
    dayChip: {
      paddingHorizontal: Spacing.xl,
      minHeight: 52,
      justifyContent: 'center',
      borderRadius: Radius.full,
      backgroundColor: Colors.surface,
    },
    dayChipActive: { backgroundColor: Colors.primary },
    dayChipText: { fontSize: Typography.base, fontWeight: Typography.semibold, color: Colors.textSecondary },
    dayChipTextActive: { color: Colors.onPrimary },


    footer: { marginTop: Spacing.xxxl, paddingBottom: Spacing.xxl, alignItems: 'center' },
    nextBtn: {
      width: '100%', backgroundColor: Colors.primary,
      minHeight: ScreenLayout.primaryMinHeight, justifyContent: 'center',
      borderRadius: Radius.lg, alignItems: 'center',
      ...shadow.md,
    },
    nextBtnDisabled: { backgroundColor: Colors.border },
    nextBtnText: { fontSize: Typography.lg, fontWeight: Typography.bold, color: Colors.onPrimary },
    backText: { fontSize: Typography.sm, color: Colors.textSecondary },

    // Completion screen
    completionContainer: {
      flex: 1, alignItems: 'center', justifyContent: 'center',
      paddingHorizontal: Spacing.xl,
    },
    completionTitle: {
      fontSize: Typography.xl + 4,
      fontWeight: Typography.bold,
      color: Colors.textPrimary,
      textAlign: 'center',
      marginBottom: Spacing.md,
    },
    completionSub: {
      fontSize: Typography.base, color: Colors.textSecondary,
      textAlign: 'center', lineHeight: 24,
      marginBottom: Spacing.xxxl,
    },
    completionBtnGroup: { width: '100%', gap: Spacing.md },
    completionBtn: {
      borderRadius: Radius.xl, padding: Spacing.xl,
      alignItems: 'center', ...shadow.md,
    },
    completionBtnPrimary: { backgroundColor: Colors.primary },
    completionBtnPrimaryLabel: {
      fontSize: Typography.md, fontWeight: Typography.bold,
      color: Colors.onPrimary, marginBottom: 4,
    },
    completionBtnSub: { fontSize: Typography.sm, color: Colors.onBrandMuted },

    // Auth upgrade section (below Open My Workshop)

    doneContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.lg },
    doneTitle: { fontSize: Typography.xl, fontWeight: Typography.bold, color: Colors.textPrimary },
  }), [Colors, shadow]);

  const toggleApparel = (type: OutfitType) => {
    setSelectedApparels((prev) =>
      prev.includes(type) ? prev.filter((a) => a !== type) : [...prev, type]
    );
  };

  const toggleDay = (day: string) => {
    setWorkDays((prev) => prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]);
  };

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
    } catch (err) {
      Alert.alert('Could not open your photos', 'You can add a photo later from Account.');
    }
  };

  const canProceedStep0 = tailorName.trim().length >= 2;
  const canProceedStep2 = selectedApparels.length > 0;
  const canProceedStep3 = workDays.length > 0;

  const goNext = () => setStep((s) => s + 1);

  const handleFinish = async () => {
    const defaultApparel = selectedApparels[0] || '';
    await saveSettings({
      tailorName: tailorName.trim(),
      shopName: shopName.trim(),
      phone: phone.trim(),
      location: settings?.location || '',
      workDays: JSON.stringify(workDays),
      defaultApparel,
      currency,
      onboardingComplete: '1',
      profilePhotoUri: profilePhotoUri || '',
    });
    setDone(true);
  };

  if (done) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.doneContainer}>
          <SvgIcon name="checkmark-circle" size={72} color={Colors.primary} />
          <Text style={styles.doneTitle}>You're all set!</Text>
        </View>
      </SafeAreaView>
    );
  }

  // ─── Completion Screen ────────────────────────────────────────────────────────
  if (step === TOTAL_STEPS) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <ScrollView
          contentContainerStyle={[styles.completionContainer, { paddingVertical: Spacing.xxxl }]}
          showsVerticalScrollIndicator={false}
        >
          <SvgIcon name="sparkles" size={64} color={Colors.primary} style={{ marginBottom: Spacing.lg }} />
          <Text style={styles.completionTitle}>
            Welcome to TailorBook{tailorName ? `, ${tailorName}!` : '!'}
          </Text>
          <Text style={styles.completionSub}>
            Your shop is set up and ready.
          </Text>
          <View style={[styles.completionBtnGroup, { width: '100%' }]}>
            <TouchableOpacity
              style={[styles.completionBtn, styles.completionBtnPrimary]}
              onPress={handleFinish}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Open my shop"
            >
              <SvgIcon name="storefront-outline" size={32} color={Colors.onPrimary} style={{ marginBottom: Spacing.sm }} />
              <Text style={styles.completionBtnPrimaryLabel}>Open my shop</Text>
              <Text style={styles.completionBtnSub}>Your records stay on this phone</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* ─── Progress Dots ─── */}
        <View
          style={styles.dotsRow}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={`Setup step ${step + 1} of ${TOTAL_STEPS}`}
          accessibilityValue={{ min: 0, max: TOTAL_STEPS, now: step + 1 }}
        >
          {Array.from({ length: TOTAL_STEPS }).map((_, i) => (
            <View key={i} style={[styles.dot, step === i && styles.dotActive]} />
          ))}
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* ─── Step 0: All Setup (Improvement #16 — merged into one friendly form) ─── */}
          {step === 0 && (
            <View>
              <View style={styles.stepIconWrap}>
                <SvgIcon name="hand-left-outline" size={48} color={Colors.primary} />
              </View>
              <Text style={styles.stepTitle} accessibilityRole="header">Welcome. Let&apos;s set up your shop</Text>
              <Text style={styles.stepSub}>This takes about 30 seconds. You can change everything later.</Text>

              {/* Name + Shop */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Your name</Text>
                <TextInput
          accessibilityLabel="Your name"
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={Colors.primary}
                  style={styles.input}
                  placeholder="e.g. Emeka Johnson"
                  placeholderTextColor={Colors.textTertiary}
                  value={tailorName}
                  onChangeText={setTailorName}
                  autoCapitalize="words"
                  autoFocus
                />
              </View>
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Shop name (optional)</Text>
                <TextInput
          accessibilityLabel="Shop name"
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={Colors.primary}
                  style={styles.input}
                  placeholder="e.g. EJ Fashion House"
                  placeholderTextColor={Colors.textTertiary}
                  value={shopName}
                  onChangeText={setShopName}
                  autoCapitalize="words"
                />
              </View>
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Phone number (optional)</Text>
                <TextInput
          accessibilityLabel="Phone number"
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={Colors.primary}
                  style={styles.input}
                  placeholder="e.g. 0803 123 4567"
                  placeholderTextColor={Colors.textTertiary}
                  value={phone}
                  onChangeText={setPhone}
                  keyboardType="phone-pad"
                />
              </View>

              {/* Photo (was step 1) — optional, right here */}
              <Text style={styles.inputLabel}>Shop photo (optional)</Text>
              <TouchableOpacity
                onPress={pickPhoto}
                onLongPress={() => profilePhotoUri && setProfilePhotoUri('')}
                activeOpacity={0.85}
                style={[styles.photoPicker, { marginBottom: Spacing.lg }]}
                accessibilityRole="button"
                accessibilityLabel={profilePhotoUri ? 'Shop photo. Tap to change, long press to remove' : 'Add a shop photo'}
              >
                {profilePhotoUri ? (
                  <Image source={{ uri: profilePhotoUri }} style={styles.photoPreview} resizeMode="cover" />
                ) : (
                  <View style={styles.photoPlaceholder}>
                    <SvgIcon name="camera" size={28} color={Colors.textTertiary} />
                    <Text style={styles.photoPlaceholderText}>Tap to add photo</Text>
                  </View>
                )}
              </TouchableOpacity>

              {/* Currency (was step 4) — inline radio, compact */}
              <Text style={styles.inputLabel}>Currency</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginBottom: Spacing.md }}>
                {CURRENCIES.slice(0, 6).map((c) => {
                  const isSelected = currency === c.symbol;
                  return (
                    <TouchableOpacity
                      key={c.symbol}
                      onPress={() => setCurrency(c.symbol)}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel={`Currency ${c.label}`}
                      accessibilityState={{ selected: isSelected }}
                      style={{
                        flexDirection: 'row', alignItems: 'center', gap: 6,
                        minHeight: 44, paddingHorizontal: 14,
                        borderRadius: Radius.full,
                        backgroundColor: isSelected ? Colors.primary : Colors.surface,
                      }}
                    >
                      <Text style={{ fontSize: Typography.base, fontWeight: Typography.bold, color: isSelected ? Colors.onPrimary : Colors.textSecondary }}>{c.symbol}</Text>
                      <Text style={{ fontSize: Typography.sm, color: isSelected ? Colors.onPrimary : Colors.textTertiary }}>{c.label.split(' ')[0]}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {/* ─── Step 1: What do you sew? (was step 2) ─── */}
          {step === 1 && (
            <View>
              <View style={styles.stepIconWrap}>
                <SvgIcon name="cut-outline" size={48} color={Colors.primary} />
              </View>
              <Text style={styles.stepTitle} accessibilityRole="header">What do you sew?</Text>
              <Text style={styles.stepSub}>
                Pick what you usually make. The first one you pick becomes the usual choice for new orders.
              </Text>
              <View style={styles.apparelGrid}>
                {APPARELS.map((item) => {
                  const isSelected = selectedApparels.includes(item.type);
                  const orderIdx = selectedApparels.indexOf(item.type);
                  return (
                    <TouchableOpacity
                      key={item.type}
                      onPress={() => toggleApparel(item.type)}
                      activeOpacity={0.8}
                      style={[styles.apparelCard, isSelected && styles.apparelCardSelected]}
                      accessibilityRole="button"
                      accessibilityLabel={item.type}
                      accessibilityState={{ selected: isSelected }}
                    >
                      {isSelected && (
                        <View style={styles.apparelBadge}>
                          <Text style={styles.apparelBadgeText}>{orderIdx + 1}</Text>
                        </View>
                      )}
                      {'Icon' in item && item.Icon ? (
                        <item.Icon
                          size={24}
                          color={isSelected ? Colors.primary : Colors.textTertiary}
                          style={{ marginBottom: 4 }}
                        />
                      ) : 'ionicon' in item ? (
                        <SvgIcon
                          name={item.ionicon}
                          size={24}
                          color={isSelected ? Colors.primary : Colors.textTertiary}
                          style={{ marginBottom: 4 }}
                        />
                      ) : null}
                      <Text style={[styles.apparelName, isSelected && { color: Colors.primary }]}>
                        {item.type}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {selectedApparels.length > 0 && (
                <Text style={styles.defaultHint}>
                  Usual choice: {selectedApparels[0]} (picked first)
                </Text>
              )}
            </View>
          )}

          {/* ─── Step 2: Work Days (was step 3) ─── */}
          {step === 2 && (
            <View>
              <View style={styles.stepIconWrap}>
                <SvgIcon name="calendar-outline" size={48} color={Colors.primary} />
              </View>
              <Text style={styles.stepTitle} accessibilityRole="header">When do you work?</Text>
              <Text style={styles.stepSub}>Pick your usual working days. Reminders follow these days.</Text>
              <View style={styles.daysGrid}>
                {DAYS.map((day) => {
                  const isOn = workDays.includes(day);
                  return (
                    <TouchableOpacity
                      key={day}
                      onPress={() => toggleDay(day)}
                      activeOpacity={0.8}
                      style={[styles.dayChip, isOn && styles.dayChipActive]}
                      accessibilityRole="button"
                      accessibilityLabel={day}
                      accessibilityState={{ selected: isOn }}
                    >
                      <Text style={[styles.dayChipText, isOn && styles.dayChipTextActive]}>
                        {day}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {/* ─── Footer CTA ─── */}
          <View style={styles.footer}>
            <TouchableOpacity
              onPress={goNext}
              accessibilityRole="button"
              accessibilityLabel={step === 2 ? 'Finish setup' : 'Continue'}
              accessibilityState={{
                disabled:
                  (step === 0 && !canProceedStep0) ||
                  (step === 1 && !canProceedStep2) ||
                  (step === 2 && !canProceedStep3),
              }}
              disabled={
                (step === 0 && !canProceedStep0) ||
                (step === 1 && !canProceedStep2) ||
                (step === 2 && !canProceedStep3)
              }
              activeOpacity={0.85}
              style={[
                styles.nextBtn,
                ((step === 0 && !canProceedStep0) ||
                  (step === 1 && !canProceedStep2) ||
                  (step === 2 && !canProceedStep3)) && styles.nextBtnDisabled,
              ]}
            >
              <Text style={styles.nextBtnText}>
                {step === 2 ? 'Finish setup' : 'Continue'}
              </Text>
            </TouchableOpacity>

            {step > 0 && (
              <TouchableOpacity
                onPress={() => setStep((s) => s - 1)}
                style={{ marginTop: Spacing.sm, minHeight: 44, minWidth: 88, alignItems: 'center', justifyContent: 'center' }}
                accessibilityRole="button"
                accessibilityLabel="Back to previous setup step"
              >
                <Text style={styles.backText}>Back</Text>
              </TouchableOpacity>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

export default OnboardingFlow;
