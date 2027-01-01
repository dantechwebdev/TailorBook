import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useUnsavedGuard } from '../../../navigation/useUnsavedGuard';
import { Typography, Spacing, Radius, ScreenLayout } from '../../../constants/theme';
import { BackIcon } from '../../../components/common/Icons';
import { OptionsMenu } from '../../../components/common/OptionsMenu';
import { Customer, DeliveryType, MeasurementTemplate, OutfitType } from '../../../types';
import { useStore } from '../../../context/store';
import { useTheme } from '../../../context/ThemeContext';
import StepCustomer from './StepCustomer';
import StepGarment from './StepGarment';
import StepPhotos from './StepPhotos';
import StepMeasurements from './StepMeasurements';
import StepDelivery from './StepDelivery';
import StepPayment from './StepPayment';
import StepReview from './StepReview';
import { Linking } from 'react-native';
import { showSuccessMoment } from '../../../components/success/SuccessMoment';
import { buildWhatsAppUrl } from '../../../utils/whatsapp';
import { formatDeliveryDate } from '../../../utils/helpers';
import {
  ReminderFrequency,
  parseReminderPrefs,
} from '../../../utils/notifications/reminderLogic';

// ─── Flow State ───────────────────────────────────────────────────────────────

export interface DraftMeasurement {
  template: MeasurementTemplate;
  data: Record<string, string>;
  label: string;
}

export interface OrderDraft {
  customer: Customer | null;
  isNewCustomer: boolean;
  newCustomerName: string;
  newCustomerPhone: string;
  outfitType: string;
  style: string;
  fabric: string;
  photoUris: string[];
  deliveryDate: string;
  deliveryType: DeliveryType;
  deliveryAddress: string;
  price: string;
  deposit: string;
  notes: string;
  measurementId: string;
  draftMeasurement: DraftMeasurement | null;
  /** Per-job alert rhythm, chosen at setup, pre-filled with the usual. */
  reminderFrequency: ReminderFrequency;
}

const STEPS = ['Customer', 'Garment', 'Measurements', 'Photos', 'Delivery', 'Payment', 'Review'];

// ─── NewOrderFlow ─────────────────────────────────────────────────────────────

const NewOrderFlow: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { settings, getCustomer } = useStore();
  const { colors: Colors } = useTheme();

  const prefilledCustomerId = route.params?.customerId;
  // Customer already known (opened from their profile): start at Garment.
  const initialStep = route.params?.step ?? (prefilledCustomerId ? 1 : 0);
  const [returnToReview, setReturnToReview] = useState(false);

  const [step, setStep] = useState(initialStep);
  const [draft, setDraft] = useState<OrderDraft>(() => ({
    customer: prefilledCustomerId ? getCustomer(prefilledCustomerId) ?? null : null,
    isNewCustomer: false,
    newCustomerName: '',
    newCustomerPhone: '',
    outfitType: (settings.defaultApparel as OutfitType) || '',
    style: '',
    fabric: '',
    photoUris: [],
    deliveryDate: '',
    deliveryType: 'pickup',
    deliveryAddress: '',
    price: '',
    deposit: '',
    notes: '',
    measurementId: '',
    draftMeasurement: null,
    reminderFrequency: (() => {
      const prefs = parseReminderPrefs(settings as unknown as Record<string, unknown>);
      return prefs.frequency === 'custom'
        ? (`every_${prefs.intervalMinutes}m` as ReminderFrequency)
        : prefs.frequency;
    })(),
  }));

  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    header: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      paddingHorizontal: ScreenLayout.gutter,
      paddingTop: ScreenLayout.headerTop,
      paddingBottom: Spacing.md,
      gap: Spacing.sm,
    },
    backBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -Spacing.sm, marginTop: 2 },
    headerCenter: { flex: 1 },
    headerTitle: {
      fontSize: ScreenLayout.titleSize,
      lineHeight: ScreenLayout.titleLineHeight,
      fontWeight: Typography.extrabold,
      letterSpacing: -0.4,
      color: Colors.textPrimary,
    },
    headerStep: {
      fontSize: Typography.base,
      color: Colors.textSecondary,
      marginTop: 2,
    },
    progressTrack: {
      height: 3,
      backgroundColor: Colors.borderLight,
      marginHorizontal: ScreenLayout.gutter,
      borderRadius: Radius.full,
      overflow: 'hidden',
    },
    progressFill: {
      height: '100%',
      backgroundColor: Colors.primary,
      borderRadius: Radius.full,
    },
    content: { flex: 1 },
  }), [Colors]);

  const initialDraftRef = React.useRef<string | null>(null);
  if (initialDraftRef.current === null) initialDraftRef.current = JSON.stringify(draft);
  const { allowLeave } = useUnsavedGuard(
    navigation,
    () => step > 0 || JSON.stringify(draft) !== initialDraftRef.current,
  );

  const updateDraft = (patch: Partial<OrderDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const goNext = () => {
    if (returnToReview && step < STEPS.length - 1) {
      setReturnToReview(false);
      setStep(STEPS.length - 1);
    } else if (step < STEPS.length - 1) {
      setStep((s: number) => s + 1);
    }
  };

  const editStep = (target: number) => {
    setReturnToReview(true);
    setStep(target);
  };

  const goBack = () => {
    if (step === 0) {
      navigation.goBack();
    } else {
      setStep((s: number) => s - 1);
    }
  };

  const renderStep = () => {
    switch (step) {
      case 0:
        return (
          <StepCustomer
            draft={draft}
            onChange={updateDraft}
            onNext={goNext}
            prefilledCustomerId={prefilledCustomerId}
          />
        );
      case 1:
        return (
          <StepGarment draft={draft} onChange={updateDraft} onNext={goNext} />
        );
      case 2:
        return (
          <StepMeasurements draft={draft} onChange={updateDraft} onNext={goNext} />
        );
      case 3:
        return (
          <StepPhotos draft={draft} onChange={updateDraft} onNext={goNext} />
        );
      case 4:
        return (
          <StepDelivery draft={draft} onChange={updateDraft} onNext={goNext} />
        );
      case 5:
        return (
          <StepPayment draft={draft} onChange={updateDraft} onNext={goNext} />
        );
      case 6:
        return (
          <StepReview
            draft={draft}
            onChange={updateDraft}
            onEditStep={editStep}
            onDone={(job) => {
              allowLeave();
              navigation.reset({
                index: 0,
                routes: [
                  {
                    name: 'JobsStack',
                    state: {
                      routes: [
                        { name: 'JobList' },
                        { name: 'JobDetail', params: { jobId: job.id } },
                      ],
                    },
                  },
                ],
              });
              showSuccessMoment({
                kind: 'job_created',
                seed: job.id,
                context: {
                  customerName: job.customerName,
                  garment: job.outfitType,
                  deliveryLabel: formatDeliveryDate(job.deliveryDate),
                },
                actions: [
                  {
                    label: 'View job',
                    icon: 'briefcase-outline',
                    primary: true,
                    onPress: () =>
                      navigation.navigate('JobsStack', {
                        screen: 'JobDetail',
                        params: { jobId: job.id },
                      }),
                  },
                  {
                    label: 'AI Studio',
                    icon: 'sparkles-outline',
                    onPress: () =>
                      navigation.navigate('JobsStack', {
                        screen: 'TailorStudioScreen',
                        params: { jobId: job.id },
                      }),
                  },
                  ...(job.customerPhone
                    ? [{
                        label: 'WhatsApp',
                        icon: 'logo-whatsapp',
                        onPress: () =>
                          Linking.openURL(
                            buildWhatsAppUrl(job.customerPhone!, 'job_created', job)
                          ).catch(() => {}),
                      }]
                    : []),
                  {
                    label: 'Create another',
                    icon: 'add-outline',
                    onPress: () =>
                      navigation.navigate('JobsStack', { screen: 'NewOrderFlow' }),
                  },
                ],
              });
            }}
          />
        );
      default:
        return null;
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* ─── Header ─── */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={goBack}
          accessibilityLabel={step === 0 ? 'Leave new job' : 'Back to previous step'}
          style={styles.backBtn}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <BackIcon size={22} color={Colors.textPrimary} />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} accessibilityRole="header">New job</Text>
          <Text style={styles.headerStep}>
            Step {step + 1} of {STEPS.length} · {STEPS[step]}
          </Text>
        </View>

        <OptionsMenu
          title="New job"
          accessibilityLabel="More options for new job"
          style={{ marginRight: -Spacing.sm, marginTop: 2 }}
          actions={[
            ...(step > 0 ? [{ label: 'Back to previous step', icon: 'chevron-back', onPress: goBack }] : []),
            { label: 'Leave this job', hint: 'Anything typed will be checked before leaving', icon: 'close', destructive: true, onPress: () => navigation.goBack() },
          ]}
        />
      </View>

      {/* ─── Progress Bar ─── */}
      <View style={styles.progressTrack} accessibilityRole="progressbar" accessibilityLabel={`Step ${step + 1} of ${STEPS.length}, ${STEPS[step]}`} accessibilityValue={{ min: 0, max: STEPS.length, now: step + 1 }}>
        <View
          style={[
            styles.progressFill,
            { width: `${((step + 1) / STEPS.length) * 100}%` },
          ]}
        />
      </View>

      {/* ─── Step Content ─── */}
      <View style={styles.content}>{renderStep()}</View>
    </SafeAreaView>
  );
};

export default NewOrderFlow;
