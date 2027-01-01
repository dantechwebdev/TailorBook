import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
} from 'react-native';
import { Typography, Spacing, Radius, MEASUREMENT_FIELDS, TEMPLATE_LABELS, KEY_MEASUREMENT_FIELDS, ALL_MEASUREMENT_TEMPLATES, ScreenLayout } from '../../../constants/theme';
import { templateForGarment, mergeMeasurementData } from '../../../utils/garmentLogic';
import { OptionsSheet } from '../../../components/common/OptionsMenu';
import { BottomSheet } from '../../../components/common/BottomSheet';
import { useTheme } from '../../../context/ThemeContext';
import { MeasurementTemplate, Measurements } from '../../../types';
import { useStore } from '../../../context/store';
import { OrderDraft } from './index';
import { CheckIcon, MeasurementsIcon } from '../../../components/common/Icons';

interface Props {
  draft: OrderDraft;
  onChange: (patch: Partial<OrderDraft>) => void;
  onNext: () => void;
}

type Field = { key: string; label: string; unit: string };

const ALL_FIELDS: Field[] = (() => {
  const seen = new Map<string, Field>();
  for (const t of ALL_MEASUREMENT_TEMPLATES) {
    for (const f of MEASUREMENT_FIELDS[t] as Field[]) {
      if (!seen.has(f.key)) seen.set(f.key, f);
    }
  }
  return [...seen.values()];
})();

type Mode = 'select' | 'inline';

const StepMeasurements: React.FC<Props> = ({ draft, onChange, onNext }) => {
  const { getMeasurementsByCustomer } = useStore();
  const { colors: Colors, shadow, isDark } = useTheme();

  const customerId = draft.customer?.id || '';
  const existingMeasurements = customerId ? getMeasurementsByCustomer(customerId) : [];

  // The garment already chosen decides the template — never re-ask.
  const derivedTemplate = templateForGarment(draft.outfitType) as MeasurementTemplate;
  const matchingSaved = existingMeasurements.filter((m) => m.template === derivedTemplate);
  const otherSaved = existingMeasurements.filter((m) => m.template !== derivedTemplate);
  const customerName = draft.customer?.name || draft.newCustomerName || '';

  const [mode, setMode] = useState<Mode>(draft.measurementId ? 'select' : 'inline');
  const [inlineTemplate, setInlineTemplate] = useState<MeasurementTemplate>(
    draft.draftMeasurement?.template || derivedTemplate
  );
  // Prefill from the customer's saved set for this garment — re-tape only
  // what changed. A draft already typed in this flow always wins.
  const [inlineData, setInlineData] = useState<Record<string, string>>(
    draft.draftMeasurement?.data ||
      (matchingSaved[0] ? { ...matchingSaved[0].data } : {})
  );
  const [inlineLabel] = useState(draft.draftMeasurement?.label || '');
  const [extraKeys, setExtraKeys] = useState<string[]>(() => {
    const base = new Set((MEASUREMENT_FIELDS[inlineTemplate] as Field[]).map((f) => f.key));
    return Object.keys(inlineData).filter((k) => !base.has(k));
  });
  const [extraSheetOpen, setExtraSheetOpen] = useState(false);
  const [templateSheetOpen, setTemplateSheetOpen] = useState(false);
  const prefilledFromSaved = !draft.draftMeasurement && matchingSaved.length > 0;

  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    content: { paddingBottom: 120 },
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
    subtitle: { fontSize: Typography.base, color: Colors.textSecondary, lineHeight: 22 },

    modeRow: {
      flexDirection: 'row',
      marginHorizontal: ScreenLayout.gutter,
      marginBottom: Spacing.lg,
      backgroundColor: Colors.borderLight,
      borderRadius: Radius.full,
      padding: 3,
      gap: 3,
    },
    modeBtn: {
      flex: 1,
      paddingVertical: Spacing.sm,
      borderRadius: Radius.full,
      alignItems: 'center',
    },
    modeBtnActive: { backgroundColor: Colors.surfaceElevated, ...shadow.sm },
    modeBtnText: { fontSize: Typography.sm, fontWeight: Typography.medium, color: Colors.textSecondary },
    modeBtnTextActive: { color: Colors.primary, fontWeight: Typography.semibold },

    section: { paddingHorizontal: ScreenLayout.gutter, marginBottom: Spacing.lg },
    subSectionTitle: {
      fontSize: Typography.xs,
      fontWeight: Typography.bold,
      color: Colors.textTertiary,
      textTransform: 'uppercase',
      letterSpacing: 1,
      marginBottom: Spacing.md,
    },

    measureCard: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      padding: Spacing.md,
      marginBottom: Spacing.sm,
      borderWidth: 2,
      borderColor: 'transparent',
      gap: Spacing.md,
      ...shadow.sm,
    },
    measureCardSelected: {
      borderColor: Colors.primary,
      backgroundColor: Colors.primaryFaint,
    },
    measureCardIcon: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: Colors.borderLight,
      alignItems: 'center',
      justifyContent: 'center',
    },
    measureCardContent: { flex: 1 },
    measureCardTitle: {
      fontSize: Typography.base,
      fontWeight: Typography.semibold,
      color: Colors.textPrimary,
      marginBottom: 2,
    },
    measureCardSub: { fontSize: Typography.xs, color: Colors.textSecondary },
    checkCircle: {
      width: 26,
      height: 26,
      borderRadius: 13,
      backgroundColor: Colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },

    quietRow: { flexDirection: 'row', gap: Spacing.lg, marginTop: Spacing.sm },
    quietAction: { minHeight: 44, justifyContent: 'center' },
    quietActionText: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: Colors.primary },
    sheetTitle: { fontSize: Typography.lg, fontWeight: Typography.bold, color: Colors.textPrimary, marginBottom: Spacing.sm },
    sheetRow: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      minHeight: 52, paddingVertical: Spacing.sm,
      borderBottomWidth: 1, borderBottomColor: Colors.borderLight,
    },
    sheetRowText: { fontSize: Typography.base, color: Colors.textPrimary },
    sheetDone: {
      marginTop: Spacing.md, backgroundColor: Colors.primary, borderRadius: Radius.lg,
      minHeight: ScreenLayout.primaryMinHeight, alignItems: 'center', justifyContent: 'center',
    },
    sheetDoneText: { fontSize: Typography.base, fontWeight: Typography.bold, color: Colors.onPrimary },
    fieldsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md, alignItems: 'stretch' },
    fieldItem: { flexGrow: 1, flexBasis: '45%' },
    fieldLabel: {
      fontSize: Typography.xs, lineHeight: 16, minHeight: 32,
      color: Colors.textSecondary,
      fontWeight: Typography.medium,
      marginBottom: 6,
    },
    fieldInputWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: Colors.surface,
      borderRadius: Radius.sm,
      borderWidth: 1.5,
      borderColor: Colors.border,
      paddingHorizontal: Spacing.md,
      paddingVertical: 10,
    },
    fieldInput: {
      flex: 1,
      fontSize: Typography.base,
      color: Colors.textPrimary,
      padding: 0,
    },
    fieldUnit: { fontSize: Typography.sm, color: Colors.textTertiary, fontWeight: Typography.medium },

    savedInlineBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      marginTop: Spacing.lg,
      padding: Spacing.md,
      backgroundColor: Colors.readyLight,
      borderRadius: Radius.lg,
      borderLeftWidth: 3,
      borderLeftColor: Colors.ready,
    },
    savedInlineText: { fontSize: Typography.sm, color: Colors.ready, fontWeight: Typography.medium, flex: 1 },

    footer: {
      flexDirection: 'row',
      gap: Spacing.md,
      paddingHorizontal: ScreenLayout.gutter,
      paddingBottom: Spacing.xxl,
      paddingTop: Spacing.md,
    },
    skipBtn: {
      flex: 1,
      paddingVertical: Spacing.md,
      borderRadius: Radius.lg,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1.5,
      borderColor: Colors.border,
    },
    skipBtnText: { fontSize: Typography.base, color: Colors.textSecondary, fontWeight: Typography.medium },
    nextBtn: {
      flex: 2,
      backgroundColor: Colors.primary,
      minHeight: ScreenLayout.primaryMinHeight,
      borderRadius: Radius.lg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    nextBtnSecondary: { backgroundColor: Colors.primaryLight },
    nextBtnText: { fontSize: Typography.base, color: Colors.onPrimary, fontWeight: Typography.bold },
  }), [Colors, shadow]);

  const selectedId = draft.measurementId;
  const baseFields = (MEASUREMENT_FIELDS[inlineTemplate] || []) as Field[];
  const extraFields = ALL_FIELDS.filter((f) => extraKeys.includes(f.key));
  const keyKeys = KEY_MEASUREMENT_FIELDS[inlineTemplate] || baseFields.map((f) => f.key);
  const keyFields = baseFields.filter((f) => keyKeys.includes(f.key));
  const moreFields = [...baseFields.filter((f) => !keyKeys.includes(f.key)), ...extraFields];
  const availableExtra = ALL_FIELDS.filter(
    (f) => !baseFields.some((b) => b.key === f.key) && !extraKeys.includes(f.key)
  );

  const switchTemplate = (t: MeasurementTemplate) => {
    // Merge, never wipe: typed values survive a template change.
    setInlineData((prev) => mergeMeasurementData(prev, {}));
    setInlineTemplate(t);
    const base = new Set((MEASUREMENT_FIELDS[t] as Field[]).map((f) => f.key));
    setExtraKeys((prev) => prev.filter((k) => !base.has(k)));
  };

  const openSaved = () => {
    setMode('select');
    // Exactly one matching set: preselect it, the tailor just confirms.
    if (!draft.measurementId && matchingSaved.length === 1) {
      onChange({ measurementId: matchingSaved[0].id, draftMeasurement: null });
    }
  };

  const handleSelectExisting = (m: Measurements) => {
    onChange({ measurementId: m.id, draftMeasurement: null });
  };

  const handleSkip = () => {
    onChange({ measurementId: '', draftMeasurement: null });
    onNext();
  };

  const handleContinueWithSelection = () => {
    onNext();
  };

  const handleSaveInline = () => {
    const hasData = Object.values(inlineData).some((v) => v.trim().length > 0);
    if (!hasData) {
      onChange({ measurementId: '', draftMeasurement: null });
      onNext();
      return;
    }
    const label = inlineLabel.trim() || TEMPLATE_LABELS[inlineTemplate];
    onChange({
      measurementId: '',
      draftMeasurement: { template: inlineTemplate, data: inlineData, label },
    });
    onNext();
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.promptBlock}>
        <Text style={styles.question}>
          {draft.outfitType ? `${draft.outfitType} measurements` : 'Measurements'}
        </Text>
        <Text style={styles.subtitle}>
          {customerName ? `For ${customerName} · ` : ''}in inches
          {prefilledFromSaved && mode === 'inline'
            ? ' · filled from the saved set, change only what moved'
            : ''}
        </Text>
      </View>

      {/* ─── Mode Switcher (only if existing measurements available) ─── */}
      {existingMeasurements.length > 0 && (
        <View style={styles.modeRow}>
          <TouchableOpacity
            onPress={openSaved}
            style={[styles.modeBtn, mode === 'select' && styles.modeBtnActive]}
            activeOpacity={0.8}
          >
            <Text style={[styles.modeBtnText, mode === 'select' && styles.modeBtnTextActive]}>
              Saved
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setMode('inline')}
            style={[styles.modeBtn, mode === 'inline' && styles.modeBtnActive]}
            activeOpacity={0.8}
          >
            <Text style={[styles.modeBtnText, mode === 'inline' && styles.modeBtnTextActive]}>
              New
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* ─── SELECT MODE: Existing Measurements ─── */}
      {mode === 'select' && existingMeasurements.length > 0 && (
        <View style={styles.section}>
          {[...matchingSaved, ...otherSaved].map((m) => {
            const isSelected = selectedId === m.id;
            return (
              <TouchableOpacity
                key={m.id}
                onPress={() => handleSelectExisting(m)}
                activeOpacity={0.8}
                style={[styles.measureCard, isSelected && styles.measureCardSelected]}
              >
                <View style={styles.measureCardIcon}>
                  <MeasurementsIcon size={18} color={isSelected ? Colors.primary : Colors.textTertiary} />
                </View>
                <View style={styles.measureCardContent}>
                  <Text style={[styles.measureCardTitle, isSelected && { color: Colors.primary }]}>
                    {m.label || TEMPLATE_LABELS[m.template] || m.template}
                  </Text>
                  <Text style={styles.measureCardSub}>
                    {m.template === derivedTemplate
                      ? `Matches this garment · ${Object.keys(m.data).length} recorded`
                      : `${TEMPLATE_LABELS[m.template] || m.template} set — different garment · ${Object.keys(m.data).length} recorded`}
                  </Text>
                </View>
                {isSelected && (
                  <View style={styles.checkCircle}>
                    <CheckIcon size={14} color={Colors.onPrimary} />
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {/* ─── INLINE MODE: Quick Measurements ─── */}
      {mode === 'inline' && (
        <View style={styles.section}>
          <Text style={styles.subSectionTitle}>Key measurements (inches)</Text>
          <View style={styles.fieldsGrid}>
            {keyFields.map((field) => (
              <View key={field.key} style={styles.fieldItem}>
                <Text style={styles.fieldLabel}>{field.label}</Text>
                <View style={styles.fieldInputWrap}>
                  <TextInput
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={Colors.primary}
                    value={inlineData[field.key] || ''}
                    onChangeText={(val) =>
                      setInlineData((prev) => ({ ...prev, [field.key]: val }))
                    }
                    keyboardType="decimal-pad"
                    placeholder="0"
                    placeholderTextColor={Colors.textTertiary}
                    style={styles.fieldInput}
                    maxLength={5}
                  />
                  <Text style={styles.fieldUnit}>"</Text>
                </View>
              </View>
            ))}
          </View>

          {moreFields.length > 0 && (
            <>
              <Text style={[styles.subSectionTitle, { marginTop: Spacing.md }]}>
                More measurements
              </Text>
              <View style={styles.fieldsGrid}>
                {moreFields.map((field) => (
                  <View key={field.key} style={styles.fieldItem}>
                    <Text style={styles.fieldLabel}>{field.label}</Text>
                    <View style={styles.fieldInputWrap}>
                      <TextInput
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={Colors.primary}
                        value={inlineData[field.key] || ''}
                        onChangeText={(val) =>
                          setInlineData((prev) => ({ ...prev, [field.key]: val }))
                        }
                        keyboardType="decimal-pad"
                        placeholder="0"
                        placeholderTextColor={Colors.textTertiary}
                        style={styles.fieldInput}
                        maxLength={5}
                      />
                      <Text style={styles.fieldUnit}>"</Text>
                    </View>
                  </View>
                ))}
              </View>
            </>
          )}

          {draft.draftMeasurement && (
            <View style={styles.savedInlineBadge}>
              <CheckIcon size={14} color={Colors.ready} />
              <Text style={styles.savedInlineText}>Measurements recorded — will be saved with the job</Text>
            </View>
          )}

          <View style={styles.quietRow}>
            <TouchableOpacity
              style={styles.quietAction}
              onPress={() => setExtraSheetOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Add extra measurements"
            >
              <Text style={styles.quietActionText}>+ Add extra measurements</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.quietAction}
              onPress={() => setTemplateSheetOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Use a different template"
            >
              <Text style={styles.quietActionText}>Different template</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      <BottomSheet visible={extraSheetOpen} onClose={() => setExtraSheetOpen(false)}>
        <Text style={styles.sheetTitle}>Add extra measurements</Text>
        <ScrollView style={{ maxHeight: 420 }} keyboardShouldPersistTaps="handled">
          {availableExtra.map((f) => (
            <TouchableOpacity
              key={f.key}
              style={styles.sheetRow}
              accessibilityRole="button"
              accessibilityLabel={`Add ${f.label}`}
              onPress={() => setExtraKeys((prev) => [...prev, f.key])}
            >
              <Text style={styles.sheetRowText}>{f.label}</Text>
              <Text style={styles.quietActionText}>Add</Text>
            </TouchableOpacity>
          ))}
          {availableExtra.length === 0 && (
            <Text style={styles.subtitle}>Every measurement is already on this screen.</Text>
          )}
        </ScrollView>
        <TouchableOpacity
          style={styles.sheetDone}
          onPress={() => setExtraSheetOpen(false)}
          accessibilityRole="button"
          accessibilityLabel="Done adding measurements"
        >
          <Text style={styles.sheetDoneText}>Done</Text>
        </TouchableOpacity>
      </BottomSheet>

      <OptionsSheet
        visible={templateSheetOpen}
        onClose={() => setTemplateSheetOpen(false)}
        title="Use a different template"
        actions={(ALL_MEASUREMENT_TEMPLATES as readonly MeasurementTemplate[]).map((t) => ({
          label: TEMPLATE_LABELS[t],
          hint: t === derivedTemplate ? 'Matches the garment chosen' : undefined,
          selected: inlineTemplate === t,
          onPress: () => switchTemplate(t),
        }))}
      />

      {/* ─── Footer ─── */}
      <View style={styles.footer}>
        {mode === 'select' ? (
          <>
            <TouchableOpacity
              onPress={handleSkip}
              style={styles.skipBtn}
              activeOpacity={0.8}
            >
              <Text style={styles.skipBtnText}>Skip for now</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleContinueWithSelection}
              style={[styles.nextBtn, !selectedId && styles.nextBtnSecondary]}
              activeOpacity={0.85}
            >
              <Text style={styles.nextBtnText}>
                {selectedId ? 'Continue' : 'Skip & Continue'}
              </Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <TouchableOpacity
              onPress={handleSkip}
              style={styles.skipBtn}
              activeOpacity={0.8}
            >
              <Text style={styles.skipBtnText}>Skip for now</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleSaveInline}
              style={styles.nextBtn}
              activeOpacity={0.85}
            >
              <Text style={styles.nextBtnText}>Save & Continue</Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </ScrollView>
  );
};

export default StepMeasurements;
