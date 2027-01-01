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
  Image,
  Modal,
  FlatList,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useUnsavedGuard } from '../../navigation/useUnsavedGuard';
import * as ImagePicker from 'expo-image-picker';
import { useStore } from '../../context/store';
import { persistPhoto } from '../../utils/photoStorage';
import { computeBalance } from '../../utils/money';
import { Typography, Spacing, Radius, OUTFIT_TYPES, TEMPLATE_LABELS, ScreenLayout } from '../../constants/theme';
import { templateForGarment } from '../../utils/garmentLogic';
import {
  BackIcon,
  CameraIcon,
  ImageIcon,
  ChevronDownIcon,
  MeasurementsIcon,
  CheckIcon,
} from '../../components/common/Icons';
import { InputField, Chip, Avatar } from '../../components/common/UI';
import { showSuccessMoment } from '../../components/success/SuccessMoment';
import { ScreenHeader, CollapsibleSection, PrimaryBar, OptionsSheet } from '../../components/common/OptionsMenu';
import {
  addDaysISO,
  formatDeliveryDate,
  parseNaira,
  formatNaira,
} from '../../utils/helpers';
import { OutfitType, JobStatus, Customer } from '../../types';
import { useTheme } from '../../context/ThemeContext';

const DELIVERY_PRESETS = [
  { label: 'Tomorrow', getValue: () => addDaysISO(1) },
  { label: 'In 3 days', getValue: () => addDaysISO(3) },
  { label: 'In 1 week', getValue: () => addDaysISO(7) },
  { label: 'In 2 weeks', getValue: () => addDaysISO(14) },
];

const JobEditScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { jobId } = route.params || {};

  const { getJob, updateJob, customers, getMeasurementsByCustomer, settings } = useStore();
  const currency = settings?.currency || '₦';
  const job = getJob(jobId);
  const { colors: Colors, isDark } = useTheme();

  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    scroll: { paddingHorizontal: ScreenLayout.gutter, paddingBottom: Spacing.xl },
    formSection: { marginBottom: ScreenLayout.sectionGap },
    formSectionTitle: {
      fontSize: Typography.xs, fontWeight: Typography.bold, color: Colors.textTertiary,
      textTransform: 'uppercase', letterSpacing: 1, marginBottom: Spacing.md,
    },
    selectorRow: {
      flexDirection: 'row', alignItems: 'center',
      minHeight: ScreenLayout.optionsRowMinHeight,
      justifyContent: 'space-between',
    },
    selectorValue: { fontSize: Typography.base, color: Colors.textPrimary, fontWeight: Typography.medium },
    chipWrap: { flexDirection: 'row', flexWrap: 'wrap' },
    customOutfitWrap: {
      marginTop: Spacing.md,
      backgroundColor: Colors.inputBackground,
      borderRadius: Radius.lg,
      padding: Spacing.md,
    },
    customOutfitLabel: {
      fontSize: Typography.xs,
      fontWeight: Typography.semibold,
      color: Colors.primary,
      marginBottom: Spacing.sm,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    customOutfitInput: {
      fontSize: Typography.base,
      color: Colors.textPrimary,
      paddingVertical: Spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: Colors.border,
    },
    presetRow: { flexDirection: 'row', gap: Spacing.sm, marginBottom: Spacing.md, flexWrap: 'wrap' },
    presetBtn: {
      paddingHorizontal: Spacing.md, minHeight: 44, justifyContent: 'center',
      borderRadius: Radius.full, backgroundColor: Colors.surface,
    },
    presetBtnActive: { backgroundColor: Colors.primary },
    presetText: { fontSize: Typography.sm, color: Colors.textSecondary, fontWeight: Typography.medium },
    presetTextActive: { color: Colors.onPrimary, fontWeight: Typography.semibold },
    dateDisplayRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.sm },
    dateLabel: { fontSize: Typography.sm, color: Colors.textSecondary },
    dateValue: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: Colors.primary },
    measureRow: {
      flexDirection: 'row', alignItems: 'center', gap: Spacing.md,
      minHeight: ScreenLayout.optionsRowMinHeight,
      borderBottomWidth: 1, borderBottomColor: Colors.borderLight,
    },
    measureRowActive: { backgroundColor: Colors.primaryFaint, borderRadius: Radius.lg, paddingHorizontal: Spacing.md },
    measureLabel: { flex: 1, fontSize: Typography.base, color: Colors.textSecondary, fontWeight: Typography.medium },
    photoRow: { flexDirection: 'row', gap: Spacing.md },
    photoBtn: {
      flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
      gap: Spacing.sm, minHeight: ScreenLayout.optionsRowMinHeight, borderRadius: Radius.lg,
      backgroundColor: Colors.surface,
    },
    photoBtnText: { fontSize: Typography.sm, color: Colors.textSecondary, fontWeight: Typography.medium },
    photoPreview: { width: '100%', height: 200, borderRadius: Radius.lg, resizeMode: 'cover' },
    photoChangeHint: { fontSize: Typography.xs, color: Colors.textTertiary, textAlign: 'center', marginTop: Spacing.sm },
    balanceRow: {
      flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
      minHeight: 52, marginBottom: Spacing.md,
    },
    balanceLabel: { fontSize: Typography.sm, color: Colors.textSecondary, fontWeight: Typography.medium },
    balanceValue: { fontSize: Typography.md, fontWeight: Typography.bold, color: Colors.ready },
  }), [Colors]);

  const isCustomOutfit = !!job && !OUTFIT_TYPES.includes(job.outfitType as any);
  const [outfitType, setOutfitType] = useState<string>(isCustomOutfit ? 'Other' : (job?.outfitType || 'Senator'));
  const [customOutfitType, setCustomOutfitType] = useState(isCustomOutfit ? (job?.outfitType || '') : '');
  const [showCustomOutfit, setShowCustomOutfit] = useState(isCustomOutfit);
  const [style, setStyle] = useState(job?.style || '');
  const [fabric, setFabric] = useState(job?.fabric || '');
  const [deliveryDate, setDeliveryDate] = useState(job?.deliveryDate || addDaysISO(7));
  const [price, setPrice] = useState(job?.price ? String(job.price) : '');
  const [deposit, setDeposit] = useState(job?.deposit ? String(job.deposit) : '');
  const [notes, setNotes] = useState(job?.notes || '');
  const [samplePhotoUri, setSamplePhotoUri] = useState<string | undefined>(job?.photoUris?.[0]);
  const [selectedMeasurementId, setSelectedMeasurementId] = useState<string | undefined>(job?.measurementId);
  const [loading, setLoading] = useState(false);
  const [photoOptionsOpen, setPhotoOptionsOpen] = useState(false);

  const customerMeasurements = job ? getMeasurementsByCustomer(job.customerId) : [];
  const jobTemplate = job ? templateForGarment(job.outfitType) : '';
  const orderedMeasurements = [
    ...customerMeasurements.filter((m) => m.template === jobTemplate),
    ...customerMeasurements.filter((m) => m.template !== jobTemplate),
  ];

  const balance = useMemo(() => {
    const p = parseNaira(price);
    const d = parseNaira(deposit);
    return Math.max(0, p - d);
  }, [price, deposit]);

  if (!job) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader title="Edit job" onBack={() => navigation.goBack()} backLabel="Back" />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: Colors.textSecondary }}>Job not found.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const handleTakePhoto = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') return;
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.7,
      allowsEditing: true,
      aspect: [3, 4],
    });
    if (!result.canceled) setSamplePhotoUri(await persistPhoto(result.assets[0].uri));
  };

  const handlePickPhoto = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.7,
      allowsEditing: true,
      aspect: [3, 4],
    });
    if (!result.canceled) setSamplePhotoUri(await persistPhoto(result.assets[0].uri));
  };

  const initialRef = React.useRef({ outfitType, customOutfitType, style, fabric, deliveryDate, price, deposit, notes, samplePhotoUri, selectedMeasurementId });
  const saveRef = React.useRef<(stay: boolean) => Promise<boolean>>(async () => false);
  const { allowLeave } = useUnsavedGuard(
    navigation,
    () => JSON.stringify({ outfitType, customOutfitType, style, fabric, deliveryDate, price, deposit, notes, samplePhotoUri, selectedMeasurementId }) !== JSON.stringify(initialRef.current),
    () => saveRef.current(true),
  );
  const handleSave = async (stay = false): Promise<boolean> => {
    setLoading(true);
    try {
      const priceNum = parseNaira(price);
      const depositNum = parseNaira(deposit);

      const finalOutfitType = outfitType === 'Other' ? (customOutfitType.trim() || 'Other') : outfitType;
      await updateJob({
        ...job,
        outfitType: finalOutfitType,
        style: style.trim() || undefined,
        fabric: fabric.trim() || undefined,
        deliveryDate,
        price: priceNum,
        deposit: depositNum,
        balance: computeBalance(priceNum, depositNum),
        measurementId: selectedMeasurementId,
        photoUris: samplePhotoUri ? [samplePhotoUri, ...(job.photoUris || []).slice(1)] : (job.photoUris || []).slice(1),
        notes: notes.trim() || undefined,
      });

      if (stay) return true;
      allowLeave();
      navigation.goBack();
      const paidNow = depositNum - (job.deposit || 0);
      if (paidNow > 0) {
        showSuccessMoment({
          kind: 'payment_recorded',
          seed: `${job.id}:${depositNum}`,
          context: {
            customerName: job.customerName,
            amountLabel: formatNaira(paidNow, currency),
            balanceLabel: formatNaira(computeBalance(priceNum, depositNum), currency),
          },
          actions: [
            {
              label: 'View job',
              icon: 'briefcase-outline',
              primary: true,
              onPress: () => navigation.navigate('JobDetail', { jobId: job.id }),
            },
          ],
        });
      }
      return true;
    } catch (error) {
      Alert.alert('Error', 'Could not update job. Please try again.');
      return false;
    } finally {
      setLoading(false);
    }
  };

  saveRef.current = handleSave;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScreenHeader
          title="Edit job"
          subtitle={`${job.customerName} · ${job.outfitType}`}
          onBack={() => navigation.goBack()}
          backLabel="Back"
          menuActions={[
            { label: 'Take a sample photo', icon: 'camera', onPress: handleTakePhoto },
            { label: 'Choose a sample photo', icon: 'image-outline', onPress: handlePickPhoto },
            ...(samplePhotoUri
              ? [{
                  label: 'Remove sample photo',
                  icon: 'trash-outline',
                  destructive: true,
                  onPress: () => setSamplePhotoUri(undefined),
                }]
              : []),
          ]}
        />

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          {/* Customer (read-only) */}
          <View style={styles.formSection}>
            <Text style={styles.formSectionTitle}>Customer</Text>
            <View style={[styles.selectorRow, { opacity: 0.7 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md }}>
                <Avatar name={job.customerName} size={32} />
                <Text style={styles.selectorValue}>{job.customerName}</Text>
              </View>
              <Text style={{ fontSize: Typography.xs, color: Colors.textTertiary }}>Locked</Text>
            </View>
          </View>

          {/* Outfit Type */}
          <View style={styles.formSection}>
            <Text style={styles.formSectionTitle}>Outfit</Text>
            <View style={styles.chipWrap}>
              {OUTFIT_TYPES.map((type) => (
                <Chip
                  key={type}
                  label={type}
                  selected={outfitType === type}
                  onPress={() => {
                    setOutfitType(type);
                    if (type === 'Other') {
                      setShowCustomOutfit(true);
                    } else {
                      setShowCustomOutfit(false);
                      setCustomOutfitType('');
                    }
                  }}
                />
              ))}
            </View>
            {showCustomOutfit && (
              <View style={styles.customOutfitWrap}>
                <Text style={styles.customOutfitLabel}>Garment name</Text>
                <TextInput
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={Colors.primary}
                  style={styles.customOutfitInput}
                  placeholder="e.g. Babariga, Jumpsuit, Corset"
                  placeholderTextColor={Colors.textTertiary}
                  value={customOutfitType}
                  onChangeText={setCustomOutfitType}
                  autoCapitalize="words"
                  autoFocus
                />
              </View>
            )}
          </View>

          {/* Style & Fabric */}
          <View style={styles.formSection}>
            <Text style={styles.formSectionTitle}>Details</Text>
            <InputField label="Style" value={style} onChangeText={setStyle} placeholder="e.g. Classic Agbada" />
            <InputField label="Fabric" value={fabric} onChangeText={setFabric} placeholder="e.g. Cashmere, Ankara" />
          </View>

          {/* Delivery Date */}
          <View style={styles.formSection}>
            <Text style={styles.formSectionTitle}>Due date</Text>
            <View style={styles.presetRow}>
              {DELIVERY_PRESETS.map((preset) => {
                const val = preset.getValue();
                return (
                  <TouchableOpacity
                    key={preset.label}
                    onPress={() => setDeliveryDate(val)}
                    style={[styles.presetBtn, deliveryDate === val && styles.presetBtnActive]}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={`Due ${preset.label.toLowerCase()}`}
                    accessibilityState={{ selected: deliveryDate === val }}
                  >
                    <Text style={[styles.presetText, deliveryDate === val && styles.presetTextActive]}>
                      {preset.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={styles.dateDisplayRow}>
              <Text style={styles.dateLabel}>Selected:</Text>
              <Text style={styles.dateValue}>{formatDeliveryDate(deliveryDate)}</Text>
            </View>
          </View>

          {/* Measurements */}
          {customerMeasurements.length > 0 && (
            <CollapsibleSection
              title="Measurements"
              subtitle={
                selectedMeasurementId
                  ? customerMeasurements.find((m) => m.id === selectedMeasurementId)?.label || 'One set chosen'
                  : 'None chosen for this job'
              }
              icon="ruler-outline"
              style={styles.formSection}
            >
              {orderedMeasurements.map((m) => (
                <TouchableOpacity
                  key={m.id}
                  onPress={() => setSelectedMeasurementId(selectedMeasurementId === m.id ? undefined : m.id)}
                  style={[styles.measureRow, selectedMeasurementId === m.id && styles.measureRowActive]}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={`Use measurements ${m.label || m.template}`}
                  accessibilityState={{ selected: selectedMeasurementId === m.id }}
                >
                  <MeasurementsIcon size={16} color={selectedMeasurementId === m.id ? Colors.primary : Colors.textTertiary} />
                  <Text style={[styles.measureLabel, selectedMeasurementId === m.id && { color: Colors.primary }]}>
                    {m.label || TEMPLATE_LABELS[m.template] || m.template}
                    {m.template !== jobTemplate ? ' · different garment' : ''}
                  </Text>
                  {selectedMeasurementId === m.id && <CheckIcon size={16} color={Colors.primary} />}
                </TouchableOpacity>
              ))}
            </CollapsibleSection>
          )}

          {/* Sample Photo */}
          <View style={styles.formSection}>
            <Text style={styles.formSectionTitle}>Sample photo</Text>
            {samplePhotoUri ? (
              <TouchableOpacity
                onPress={() => setPhotoOptionsOpen(true)}
                onLongPress={() => setPhotoOptionsOpen(true)}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Sample photo. Tap for photo options"
              >
                <Image source={{ uri: samplePhotoUri }} style={styles.photoPreview} />
                <Text style={styles.photoChangeHint}>Tap the photo for options</Text>
              </TouchableOpacity>
            ) : (
              <View style={styles.photoRow}>
                <TouchableOpacity
                  onPress={handleTakePhoto}
                  style={styles.photoBtn}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Take a sample photo"
                >
                  <CameraIcon size={20} color={Colors.textSecondary} />
                  <Text style={styles.photoBtnText}>Take photo</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handlePickPhoto}
                  style={styles.photoBtn}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Choose a sample photo from gallery"
                >
                  <ImageIcon size={20} color={Colors.textSecondary} />
                  <Text style={styles.photoBtnText}>From gallery</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          {/* Payment */}
          <View style={styles.formSection}>
            <Text style={styles.formSectionTitle}>Payment</Text>
            <InputField label={`Total price (${currency})`} value={price} onChangeText={setPrice} placeholder="e.g. 45000" keyboardType="numeric" />
            <InputField label={`Deposit paid (${currency})`} value={deposit} onChangeText={setDeposit} placeholder="e.g. 20000" keyboardType="numeric" />
            {parseNaira(price) > 0 && (
              <View style={styles.balanceRow}>
                <Text style={styles.balanceLabel}>Balance left to collect</Text>
                <Text style={[styles.balanceValue, balance > 0 && { color: Colors.overdue }]}>
                  {formatNaira(balance, currency)}
                </Text>
              </View>
            )}
          </View>

          {/* Notes */}
          <View style={styles.formSection}>
            <Text style={styles.formSectionTitle}>Notes</Text>
            <InputField
              label=""
              value={notes}
              onChangeText={setNotes}
              placeholder="Anything to remember about this job"
              multiline
              numberOfLines={3}
              autoCapitalize="sentences"
            />
          </View>

        </ScrollView>
        <PrimaryBar label="Save changes" onPress={() => void handleSave()} loading={loading} icon="checkmark" />
        <OptionsSheet
          visible={photoOptionsOpen}
          onClose={() => setPhotoOptionsOpen(false)}
          title="Sample photo"
          actions={[
            { label: 'Take a new photo', icon: 'camera', onPress: handleTakePhoto },
            { label: 'Choose from gallery', icon: 'image-outline', onPress: handlePickPhoto },
            {
              label: 'Remove photo',
              icon: 'trash-outline',
              destructive: true,
              onPress: () => setSamplePhotoUri(undefined),
            },
          ]}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

export default JobEditScreen;
