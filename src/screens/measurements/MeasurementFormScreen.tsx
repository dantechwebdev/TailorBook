import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  KeyboardAvoidingView,
  Platform,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useUnsavedGuard } from '../../navigation/useUnsavedGuard';
import { useStore } from '../../context/store';
import { Typography, Spacing, Radius, ScreenLayout } from '../../constants/theme';
import { MEASUREMENT_FIELDS, TEMPLATE_LABELS, ALL_MEASUREMENT_TEMPLATES } from '../../constants/theme';
import { templateForGarment, mergeMeasurementData } from '../../utils/garmentLogic';
import { Chip } from '../../components/common/UI';
import { ScreenHeader, CollapsibleSection, PrimaryBar } from '../../components/common/OptionsMenu';
import { MeasurementTemplate } from '../../types';
import { format } from 'date-fns';
import { useTheme } from '../../context/ThemeContext';
import { showSuccessMoment } from '../../components/success/SuccessMoment';

const TEMPLATES = ALL_MEASUREMENT_TEMPLATES as unknown as MeasurementTemplate[];

const MeasurementFormScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { customerId, jobId, existingMeasurementId } = route.params || {};

  const { addMeasurement, updateMeasurement, getMeasurementsByCustomer, getCustomer, getJob } = useStore();
  const { colors: Colors, isDark } = useTheme();
  const customer = getCustomer(customerId);
  const existingMeasurements = getMeasurementsByCustomer(customerId);

  const isEditing = !!existingMeasurementId;
  const existingRecord = isEditing
    ? existingMeasurements.find((m) => m.id === existingMeasurementId)
    : null;

  // Opened from a job: the garment decides the template, no re-picking.
  // Standalone from the customer profile: chips stay, selection is real.
  const jobGarment = jobId ? getJob(jobId)?.outfitType : undefined;
  const derivedTemplate = jobGarment
    ? (templateForGarment(jobGarment) as MeasurementTemplate)
    : null;
  const [template, setTemplate] = useState<MeasurementTemplate>(
    (existingRecord?.template as MeasurementTemplate) || derivedTemplate || 'mens_senator'
  );
  const [data, setData] = useState<Record<string, string>>(
    existingRecord ? { ...existingRecord.data } : {}
  );
  const [label, setLabel] = useState(existingRecord?.label || '');
  const [loading, setLoading] = useState(false);

  const fields = MEASUREMENT_FIELDS[template] || [];

  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    scroll: { paddingHorizontal: ScreenLayout.gutter, paddingBottom: Spacing.xl },
    section: { marginBottom: ScreenLayout.sectionGap },
    sectionTitle: {
      fontSize: Typography.xs,
      fontWeight: Typography.bold,
      color: Colors.textTertiary,
      textTransform: 'uppercase',
      letterSpacing: 1,
      marginBottom: Spacing.md,
    },
    existingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: ScreenLayout.optionsRowMinHeight,
      paddingVertical: Spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: Colors.borderLight,
    },
    existingLabel: {
      fontSize: Typography.base,
      fontWeight: Typography.semibold,
      color: Colors.textPrimary,
    },
    existingDate: {
      fontSize: Typography.xs,
      color: Colors.textTertiary,
      marginTop: 2,
    },
    copyText: {
      fontSize: Typography.sm,
      color: Colors.primary,
      fontWeight: Typography.semibold,
    },
    templateWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
    },
    fieldsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Spacing.md,
    },
    fieldItem: {
      width: '47%',
    },
    fieldLabel: {
      fontSize: Typography.xs,
      color: Colors.textSecondary,
      fontWeight: Typography.medium,
      marginBottom: 6,
    },
    fieldInputWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: Colors.inputBackground,
      borderRadius: Radius.lg,
      paddingHorizontal: Spacing.md,
      minHeight: 52,
    },
    fieldInput: {
      flex: 1,
      fontSize: Typography.base,
      color: Colors.textPrimary,
      padding: 0,
    },
    fieldUnit: {
      fontSize: Typography.sm,
      color: Colors.textTertiary,
      fontWeight: Typography.medium,
    },
    labelInput: {
      backgroundColor: Colors.inputBackground,
      borderRadius: Radius.lg,
      paddingHorizontal: Spacing.md,
      minHeight: 52,
      justifyContent: 'center',
    },
    labelInputText: {
      fontSize: Typography.base,
      color: Colors.textPrimary,
    },
  }), [Colors]);

  const initialRef = React.useRef({ template, data, label });
  const saveRef = React.useRef<(stay: boolean) => Promise<boolean>>(async () => false);
  const { allowLeave } = useUnsavedGuard(
    navigation,
    () => JSON.stringify({ template, data, label }) !== JSON.stringify(initialRef.current),
    () => saveRef.current(true),
  );
  const handleSave = async (stay = false): Promise<boolean> => {
    const hasData = Object.values(data).some((v) => v.trim().length > 0);
    if (!hasData) {
      Alert.alert('Nothing measured yet', 'Fill in at least one box before saving.');
      return false;
    }

    setLoading(true);
    try {
      const autoLabel = label.trim() || `${TEMPLATE_LABELS[template]} — ${format(new Date(), 'MMM yyyy')}`;

      if (isEditing && existingRecord) {
        await updateMeasurement({
          ...existingRecord,
          template,
          data,
          label: autoLabel,
        });
        if (!stay) {
          allowLeave();
          navigation.goBack();
          showSuccessMoment({
          kind: 'measurements_saved',
          seed: existingRecord.id,
          context: { customerName: customer?.name },
          actions: [{ label: 'Done', icon: 'checkmark', primary: true, onPress: () => {} }],
          });
        }
      } else {
        await addMeasurement({
          customerId,
          template,
          data,
          label: autoLabel,
        });
        if (!stay) {
          allowLeave();
          navigation.goBack();
          showSuccessMoment({
          kind: 'measurements_saved',
          seed: `${customerId}:${autoLabel}`,
          context: { customerName: customer?.name },
          actions: [{ label: 'Done', icon: 'checkmark', primary: true, onPress: () => {} }],
          });
        }
      }
      return true;
    } catch (error) {
      Alert.alert('Error', 'Could not save measurements. Please try again.');
      return false;
    } finally {
      setLoading(false);
    }
  };
  saveRef.current = handleSave;

  const handleCopyFromExisting = (existingId: string) => {
    const existing = existingMeasurements.find((m) => m.id === existingId);
    if (!existing) return;
    setTemplate(existing.template as MeasurementTemplate);
    setData({ ...existing.data });
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScreenHeader
          title={isEditing ? 'Edit measurements' : 'Measurements'}
          subtitle={customer ? `For ${customer.name} · in inches` : 'In inches'}
          onBack={() => navigation.goBack()}
          backLabel="Back"
          menuActions={[
            ...(!isEditing
              ? existingMeasurements.map((m) => ({
                  label: `Copy ${m.label || m.template}`,
                  hint: 'Fill these fields from that set',
                  icon: 'copy-outline',
                  onPress: () => handleCopyFromExisting(m.id),
                }))
              : []),
            {
              label: 'Clear all fields',
              hint: 'Start again with empty boxes',
              icon: 'trash-outline',
              destructive: true,
              onPress: () => { setData({}); setLabel(''); },
            },
          ]}
        />

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          {/* ─── Copy from existing (only when creating new) ─── */}
          {!isEditing && existingMeasurements.length > 0 && (
            <CollapsibleSection
              title="Use an earlier set"
              subtitle={`${existingMeasurements.length} saved for this customer`}
              icon="copy-outline"
              style={styles.section}
            >
              {existingMeasurements.map((m) => (
                <TouchableOpacity
                  key={m.id}
                  onPress={() => handleCopyFromExisting(m.id)}
                  style={styles.existingRow}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={`Copy measurements ${m.label || m.template}`}
                >
                  <View>
                    <Text style={styles.existingLabel}>{m.label || m.template}</Text>
                    <Text style={styles.existingDate}>
                      {new Date(m.createdAt).toLocaleDateString('en-NG', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </Text>
                  </View>
                  <Text style={styles.copyText}>Copy</Text>
                </TouchableOpacity>
              ))}
            </CollapsibleSection>
          )}

          {/* ─── Template: derived from the job garment, or chosen standalone ─── */}
          {derivedTemplate && !isEditing ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>
                {jobGarment} measurements — template loaded from the job
              </Text>
            </View>
          ) : (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>What are we measuring for?</Text>
              <View style={styles.templateWrap}>
                {TEMPLATES.map((t) => (
                  <Chip
                    key={t}
                    label={TEMPLATE_LABELS[t]}
                    selected={template === t}
                    onPress={() => {
                      setTemplate(t);
                      // Merge, never wipe typed values.
                      setData((prev) => mergeMeasurementData(prev, {}));
                    }}
                  />
                ))}
              </View>
            </View>
          )}

          {/* ─── Measurement Fields ─── */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Measurements in inches</Text>
            <View style={styles.fieldsGrid}>
              {fields.map((field) => (
                <View key={field.key} style={styles.fieldItem}>
                  <Text style={styles.fieldLabel}>{field.label}</Text>
                  <View style={styles.fieldInputWrap}>
                    <TextInput
          accessibilityLabel={`${field.label} in inches`}
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={Colors.primary}
                      value={data[field.key] || ''}
                      onChangeText={(val) =>
                        setData((prev) => ({ ...prev, [field.key]: val }))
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
          </View>

          {/* ─── Label ─── */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Name this set (optional)</Text>
            <View style={styles.labelInput}>
              <TextInput
          accessibilityLabel="Name for this set of measurements"
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={Colors.primary}
                value={label}
                onChangeText={setLabel}
                placeholder={`e.g. ${TEMPLATE_LABELS[template]} — ${format(new Date(), 'MMM yyyy')}`}
                placeholderTextColor={Colors.textTertiary}
                style={styles.labelInputText}
                autoCapitalize="words"
              />
            </View>
          </View>

        </ScrollView>
        <PrimaryBar
          label={isEditing ? 'Save changes' : 'Save measurements'}
          onPress={() => void handleSave()}
          loading={loading}
          icon="checkmark"
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

export default MeasurementFormScreen;
