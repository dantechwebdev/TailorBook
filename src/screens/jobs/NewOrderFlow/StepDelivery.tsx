import React, { useState, useMemo, useEffect } from 'react';
import { SvgIcon } from '../../../components/common/Icons';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Platform,
} from 'react-native';
import { Typography, Spacing, Radius, ScreenLayout } from '../../../constants/theme';
import { useTheme } from '../../../context/ThemeContext';
import { DeliveryType } from '../../../types';
import { OrderDraft } from './index';
import { defaultDeliveryDays } from '../../../utils/garmentLogic';
import { addDays, format, parse, isValid } from 'date-fns';
import {
  REMINDER_FREQUENCY_OPTIONS,
  ReminderFrequency,
} from '../../../utils/notifications/reminderLogic';

interface Props {
  draft: OrderDraft;
  onChange: (patch: Partial<OrderDraft>) => void;
  onNext: () => void;
}

function getPresets() {
  const today = new Date();
  return [
    { label: 'In 3 days', date: addDays(today, 3) },
    { label: 'In 1 week', date: addDays(today, 7) },
    { label: 'In 2 weeks', date: addDays(today, 14) },
    { label: 'In 3 weeks', date: addDays(today, 21) },
    { label: 'In 1 month', date: addDays(today, 30) },
    { label: 'In 6 weeks', date: addDays(today, 42) },
  ];
}

function formatDisplayDate(iso: string): string {
  if (!iso) return '';
  try {
    return format(new Date(iso + 'T00:00:00'), 'EEE, d MMM yyyy');
  } catch {
    return iso;
  }
}

function parseCustomDate(input: string): string | null {
  const clean = input.trim();
  if (!clean) return null;

  const tryFormats = [
    { fmt: 'dd/MM/yyyy', val: clean },
    { fmt: 'dd-MM-yyyy', val: clean },
    { fmt: 'yyyy-MM-dd', val: clean },
    { fmt: 'dd/MM/yy', val: clean },
    { fmt: 'ddMMyyyy', val: clean.replace(/\D/g, '') },
  ];

  for (const { fmt, val } of tryFormats) {
    try {
      const parsed = parse(val, fmt, new Date());
      if (isValid(parsed) && parsed.getFullYear() >= new Date().getFullYear()) {
        return format(parsed, 'yyyy-MM-dd');
      }
    } catch {}
  }
  return null;
}

const StepDelivery: React.FC<Props> = ({ draft, onChange, onNext }) => {
  const { colors: Colors, shadow, isDark } = useTheme();
  const [address, setAddress] = useState(draft.deliveryAddress);
  const [customDateInput, setCustomDateInput] = useState('');
  const [customDateError, setCustomDateError] = useState('');
  const presets = getPresets();

  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    content: { paddingBottom: 100 },
    promptBlock: {
      paddingHorizontal: ScreenLayout.gutter,
      paddingTop: Spacing.xl,
      paddingBottom: Spacing.lg,
    },
    question: {
      fontSize: Typography.xxl,
      lineHeight: 32,
      letterSpacing: -0.3,
      fontWeight: Typography.extrabold,
      color: Colors.textPrimary,
      marginBottom: 6,
    },
    subtitle: { fontSize: Typography.base, color: Colors.textSecondary },

    presetsWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      paddingHorizontal: ScreenLayout.gutter,
      gap: Spacing.sm,
      marginBottom: Spacing.lg,
    },
    presetChip: {
      flexGrow: 1, flexBasis: '30%', minHeight: 72, justifyContent: 'center',
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      paddingVertical: Spacing.md,
      paddingHorizontal: Spacing.md,
      alignItems: 'center',
      borderWidth: 2,
      borderColor: 'transparent',
      ...shadow.sm,
    },
    presetChipSelected: {
      borderColor: Colors.primary,
      backgroundColor: Colors.primaryFaint,
    },
    presetLabel: {
      fontSize: Typography.sm,
      fontWeight: Typography.semibold,
      color: Colors.textPrimary,
    },
    presetLabelSelected: { color: Colors.primary },
    presetDate: { fontSize: Typography.xs, color: Colors.textSecondary, marginTop: 2 },
    presetDateSelected: { color: Colors.primaryLight },

    customDateBlock: {
      paddingHorizontal: ScreenLayout.gutter,
      marginBottom: Spacing.md,
    },
    customDateInput: {
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      paddingHorizontal: ScreenLayout.gutter,
      paddingVertical: Spacing.md,
      fontSize: Typography.base,
      color: Colors.textPrimary,
      borderWidth: 1.5,
      borderColor: Colors.border,
    },
    customDateInputError: {
      borderColor: Colors.overdue,
    },
    errorText: {
      fontSize: Typography.xs,
      color: Colors.overdue,
      marginTop: 4,
    },

    selectedDateBox: {
      marginHorizontal: ScreenLayout.gutter,
      marginBottom: Spacing.lg,
      backgroundColor: Colors.readyLight,
      borderRadius: Radius.lg,
      padding: Spacing.md,
      borderLeftWidth: 3,
      borderLeftColor: Colors.ready,
    },
    selectedDateLabel: { fontSize: Typography.xs, color: Colors.ready, fontWeight: Typography.semibold },
    selectedDateValue: {
      fontSize: Typography.md,
      fontWeight: Typography.bold,
      color: Colors.textPrimary,
      marginTop: 2,
    },

    sectionHeader: {
      paddingHorizontal: ScreenLayout.gutter,
      marginBottom: Spacing.md,
    },
    sectionTitle: {
      fontSize: Typography.md,
      fontWeight: Typography.bold,
      color: Colors.textPrimary,
    },
    deliveryRow: {
      flexDirection: 'row',
      gap: Spacing.md,
      paddingHorizontal: ScreenLayout.gutter,
      marginBottom: Spacing.xl,
    },
    deliveryCard: {
      flex: 1,
      backgroundColor: Colors.surface,
      borderRadius: Radius.xl,
      padding: Spacing.lg,
      alignItems: 'center',
      borderWidth: 2,
      borderColor: 'transparent',
      ...shadow.sm,
      minHeight: 120,
      justifyContent: 'center',
    },
    deliveryCardSelected: {
      borderColor: Colors.primary,
      backgroundColor: Colors.primaryFaint,
    },
    deliveryLabel: {
      fontSize: Typography.base,
      fontWeight: Typography.bold,
      color: Colors.textPrimary,
      marginBottom: 4,
    },
    deliveryLabelSelected: { color: Colors.primary },
    deliverySub: { fontSize: Typography.xs, color: Colors.textSecondary, textAlign: 'center' },

    addressBlock: { paddingHorizontal: ScreenLayout.gutter, marginBottom: Spacing.xl },
    inputLabel: {
      fontSize: Typography.sm,
      fontWeight: Typography.semibold,
      color: Colors.textSecondary,
      marginBottom: Spacing.sm,
    },
    input: {
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      paddingHorizontal: ScreenLayout.gutter,
      paddingVertical: Spacing.md,
      fontSize: Typography.base,
      color: Colors.textPrimary,
      ...shadow.sm,
    },
    inputHint: {
      fontSize: Typography.xs,
      color: Colors.textTertiary,
      marginTop: 6,
    },

    chipRow: {
      flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm,
      paddingHorizontal: ScreenLayout.gutter, marginBottom: Spacing.md,
    },
    chip: {
      minHeight: 44, justifyContent: 'center',
      paddingHorizontal: Spacing.md, borderRadius: Radius.full,
      borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface,
    },
    chipSelected: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    chipText: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: Colors.textPrimary },
    chipTextSelected: { color: Colors.onPrimary },
    customRow: {
      flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.sm,
      paddingHorizontal: ScreenLayout.gutter, marginBottom: Spacing.xl,
    },
    stepBtn: {
      width: 44, height: 44, borderRadius: Radius.full, alignItems: 'center', justifyContent: 'center',
      borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface,
    },
    stepBtnText: { fontSize: Typography.lg, fontWeight: Typography.bold, color: Colors.primary },
    customValue: {
      fontSize: Typography.md, fontWeight: Typography.bold, color: Colors.textPrimary,
      minWidth: 32, textAlign: 'center',
    },
    footer: { paddingHorizontal: ScreenLayout.gutter, paddingTop: Spacing.md, paddingBottom: Spacing.lg },
    nextBtn: {
      backgroundColor: Colors.primary,
      paddingVertical: Spacing.md + 2,
      borderRadius: Radius.lg,
      alignItems: 'center',
    },
    nextBtnDisabled: { backgroundColor: Colors.border },
    nextBtnText: { fontSize: Typography.base, color: Colors.onPrimary, fontWeight: Typography.bold },
  }), [Colors, shadow]);

  const selectedDate = draft.deliveryDate;

  // Garment-aware default: a Trouser and a full Agbada do not take the
  // same time. Pre-select once; the tailor can tap another preset.
  useEffect(() => {
    if (!draft.deliveryDate) {
      const days = defaultDeliveryDays(draft.outfitType);
      onChange({ deliveryDate: format(addDays(new Date(), days), 'yyyy-MM-dd') });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const deliveryType = draft.deliveryType;

  const canProceed = !!selectedDate && (deliveryType === 'pickup' || address.trim().length > 2);

  const selectPreset = (date: Date) => {
    setCustomDateInput('');
    setCustomDateError('');
    onChange({ deliveryDate: format(date, 'yyyy-MM-dd') });
  };

  const handleCustomDateChange = (val: string) => {
    setCustomDateInput(val);
    setCustomDateError('');
    const parsed = parseCustomDate(val);
    if (parsed) {
      onChange({ deliveryDate: parsed });
    }
  };

  const handleCustomDateBlur = () => {
    if (customDateInput.trim() && !parseCustomDate(customDateInput)) {
      setCustomDateError('Enter date as DD/MM/YYYY e.g. 25/12/2025');
    }
  };

  // Per-job reminder rhythm: pre-filled with the tailor's usual choice,
  // one tap to accept, changed only when this job is special.
  const presetKeys = new Set(REMINDER_FREQUENCY_OPTIONS.map((o) => o.key));
  const isCustom = !presetKeys.has(draft.reminderFrequency);
  const customMinutes = (() => {
    const match = /^every_(\d+)m$/.exec(draft.reminderFrequency);
    return match ? Number(match[1]) : 120;
  })();
  const customUnit: 'minutes' | 'hours' | 'days' =
    customMinutes % 1440 === 0 ? 'days' : customMinutes % 60 === 0 ? 'hours' : 'minutes';
  const customValue =
    customUnit === 'days' ? customMinutes / 1440 : customUnit === 'hours' ? customMinutes / 60 : customMinutes;
  const setCustom = (value: number, unit: 'minutes' | 'hours' | 'days') => {
    const minutes = Math.max(15, value * (unit === 'days' ? 1440 : unit === 'hours' ? 60 : 1));
    onChange({ reminderFrequency: `every_${minutes}m` as ReminderFrequency });
  };

  const handleNext = () => {
    onChange({ deliveryAddress: address.trim() });
    onNext();
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {/* ─── Delivery Date ─────────────────────────────────────────────────── */}
      <View style={styles.promptBlock}>
        <Text style={styles.question}>When is it due?</Text>
        <Text style={styles.subtitle}>
          {draft.outfitType
            ? `Usual time for ${draft.outfitType} is pre-selected — tap to change`
            : 'Pick a preset or enter a custom date'}
        </Text>
      </View>

      {/* Quick presets */}
      <View style={styles.presetsWrap}>
        {presets.map((preset) => {
          const isoVal = format(preset.date, 'yyyy-MM-dd');
          const isSelected = selectedDate === isoVal;
          return (
            <TouchableOpacity
              key={preset.label}
              onPress={() => selectPreset(preset.date)}
              activeOpacity={0.8}
              style={[styles.presetChip, isSelected && styles.presetChipSelected]}
            >
              <Text style={[styles.presetLabel, isSelected && styles.presetLabelSelected]} numberOfLines={1}>
                {preset.label}
              </Text>
              <Text style={[styles.presetDate, isSelected && styles.presetDateSelected]} numberOfLines={1}>
                {format(preset.date, 'd MMM')}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Custom date input */}
      <View style={styles.customDateBlock}>
        <Text style={styles.inputLabel}>Or enter a specific date</Text>
        <TextInput
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={Colors.primary}
          style={[styles.customDateInput, customDateError ? styles.customDateInputError : null]}
          placeholder="DD/MM/YYYY  e.g. 25/12/2025"
          placeholderTextColor={Colors.textTertiary}
          value={customDateInput}
          onChangeText={handleCustomDateChange}
          onBlur={handleCustomDateBlur}
          keyboardType="numeric"
          maxLength={10}
        />
        {customDateError ? (
          <Text style={styles.errorText}>{customDateError}</Text>
        ) : null}
      </View>

      {selectedDate ? (
        <View style={styles.selectedDateBox}>
          <Text style={styles.selectedDateLabel}>Selected date</Text>
          <Text style={styles.selectedDateValue}>{formatDisplayDate(selectedDate)}</Text>
        </View>
      ) : null}

      {/* ─── Delivery Type ─────────────────────────────────────────────────── */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>How will you deliver?</Text>
      </View>

      <View style={styles.deliveryRow}>
        <TouchableOpacity
          onPress={() => onChange({ deliveryType: 'pickup' })}
          activeOpacity={0.85}
          style={[
            styles.deliveryCard,
            deliveryType === 'pickup' && styles.deliveryCardSelected,
          ]}
        >
          <SvgIcon name="storefront-outline" size={30} color={Colors.primary} />
          <Text style={[styles.deliveryLabel, deliveryType === 'pickup' && styles.deliveryLabelSelected]}>
            Pick Up
          </Text>
          <Text style={styles.deliverySub}>Customer comes to shop</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => onChange({ deliveryType: 'waybill' })}
          activeOpacity={0.85}
          style={[
            styles.deliveryCard,
            deliveryType === 'waybill' && styles.deliveryCardSelected,
          ]}
        >
          <SvgIcon name="cube-outline" size={30} color={Colors.primary} />
          <Text style={[styles.deliveryLabel, deliveryType === 'waybill' && styles.deliveryLabelSelected]}>
            Waybill
          </Text>
          <Text style={styles.deliverySub}>Ship to customer</Text>
        </TouchableOpacity>
      </View>

      {/* Waybill destination */}
      {deliveryType === 'waybill' && (
        <View style={styles.addressBlock}>
          <Text style={styles.inputLabel}>Delivery destination *</Text>
          <TextInput
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={Colors.primary}
            style={styles.input}
            placeholder="e.g. Port Harcourt, Abuja, Lagos..."
            placeholderTextColor={Colors.textTertiary}
            value={address}
            onChangeText={setAddress}
            autoFocus
          />
          <Text style={styles.inputHint}>
            City or address where item will be waybilled
          </Text>
        </View>
      )}

      {/* ─── Remind me about this job ─── */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Remind me about this job</Text>
      </View>
      <View style={styles.chipRow}>
        {REMINDER_FREQUENCY_OPTIONS.map((option) => {
          const selected = draft.reminderFrequency === option.key;
          return (
            <TouchableOpacity
              key={option.key}
              onPress={() => onChange({ reminderFrequency: option.key })}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={option.label}
              style={[styles.chip, selected && styles.chipSelected]}
            >
              <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                {option.label}
              </Text>
            </TouchableOpacity>
          );
        })}
        <TouchableOpacity
          onPress={() => setCustom(customValue, customUnit)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityState={{ selected: isCustom }}
          accessibilityLabel="Custom reminder gap"
          style={[styles.chip, isCustom && styles.chipSelected]}
        >
          <Text style={[styles.chipText, isCustom && styles.chipTextSelected]}>Custom</Text>
        </TouchableOpacity>
      </View>
      {isCustom && (
        <View style={styles.customRow}>
          <Text style={styles.inputLabel}>Every</Text>
          <TouchableOpacity
            style={styles.stepBtn}
            accessibilityRole="button"
            accessibilityLabel="Less often"
            onPress={() => setCustom(Math.max(1, customValue - 1), customUnit)}
          >
            <Text style={styles.stepBtnText}>−</Text>
          </TouchableOpacity>
          <Text style={styles.customValue}>{customValue}</Text>
          <TouchableOpacity
            style={styles.stepBtn}
            accessibilityRole="button"
            accessibilityLabel="More often"
            onPress={() => setCustom(customValue + 1, customUnit)}
          >
            <Text style={styles.stepBtnText}>+</Text>
          </TouchableOpacity>
          {(['minutes', 'hours', 'days'] as const).map((unit) => (
            <TouchableOpacity
              key={unit}
              onPress={() => setCustom(customValue, unit)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityState={{ selected: customUnit === unit }}
              accessibilityLabel={unit}
              style={[styles.chip, customUnit === unit && styles.chipSelected]}
            >
              <Text style={[styles.chipText, customUnit === unit && styles.chipTextSelected]}>
                {unit}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* ─── Footer ─── */}
      <View style={styles.footer}>
        <TouchableOpacity
          onPress={handleNext}
          disabled={!canProceed}
          style={[styles.nextBtn, !canProceed && styles.nextBtnDisabled]}
        >
          <Text style={styles.nextBtnText}>Continue</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
};

export default StepDelivery;
