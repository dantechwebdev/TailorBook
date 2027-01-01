import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  Image,
  Modal,
  Linking,
  Platform,
  TextInput,
  Switch,
  Animated,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute, useFocusEffect } from '@react-navigation/native';
import { parseISO, subDays, isAfter, isBefore, format } from 'date-fns';
import { useSpringScale, useEntrance, useShimmerPress } from '../../utils/animations';
import { useStore } from '../../context/store';
import { useTheme } from '../../context/ThemeContext';
import {
  Typography,
  Spacing,
  Radius,
  Shadow,
  getJobStatusConfig,
  JOB_STATUSES,
  ColorPalette,
  ShadowTokens,
  CardLayout,
  TouchTarget,
  ScreenLayout,
} from '../../constants/theme';
import { BackIcon, CheckIcon, SvgIcon, OutfitIcon } from '../../components/common/Icons';
import { Avatar, StatusBadge, Button } from '../../components/common/UI';
import { ScreenHeader, OptionsMenu, OptionsSheet, CollapsibleSection } from '../../components/common/OptionsMenu';
import { ShareDesignSheet, ShareDesignTarget } from '../../components/studio/ShareDesignSheet';
import {
  isDesignImage,
  planApproval,
  resolveApprovedDesign,
  sortJobImages,
} from '../../services/studio/approvalLogic';
import { formatDeliveryDate, formatDate, formatDateTime, formatNaira, getDeliveryUrgency, getFirstName } from '../../utils/helpers';
import { JobStatus, JobReminder, JobImage } from '../../types';
import * as db from '../../utils/database';
import {
  buildWhatsAppUrl,
  buildMessageText,
  buildDirectChatUrl,
  WhatsAppMessageType,
} from '../../utils/whatsapp';
import { REMINDER_PRESETS, computeReminderDate } from '../../utils/notifications/presets';
import { BOOST_OPTIONS, BoostFrequency, activeBoosts, boostLabel, dayKey, deliveryDayLabel, deliveryTimeLabel, isPendingJob, jobDisplayState } from '../../utils/jobModel';
import { useAIContext } from '../../services/ai/context/ContextEngine';
import { showSuccessMoment } from '../../components/success/SuccessMoment';

// ─── Improvement #15 — haptic feedback (graceful no-op if expo-haptics not installed) ─────
let Haptics: any = null;
try { Haptics = require('expo-haptics'); } catch {}
const hapticLight = () => { try { Haptics?.impactAsync?.(Haptics.ImpactFeedbackStyle?.Light); } catch {} };
function reminderStatusMessage(status: string): string {
  if (status === 'permission-denied') return 'Reminders are blocked for TailorBook on this phone. Allow them in Account, then Notifications, and this reminder will be set for you.';
  if (status === 'disabled') return 'Job reminders are turned off in Account, then Notifications. Turn them on and this reminder will be set for you.';
  return 'The phone did not accept this reminder. Open Account, then Notifications, and tap "Check my reminders".';
}
const hapticSuccess = () => { try { Haptics?.notificationAsync?.(Haptics.NotificationFeedbackType?.Success); } catch {} };


// ─── Design gallery category labels ───────────────────────────────────────────
const JOB_IMAGE_LABELS: Record<string, string> = {
  approved_design: 'Approved design',
  ai_concept: 'AI concept',
  reference: 'Reference',
  customer_photo: 'Customer photo',
  production_photo: 'Production',
  final_delivery: 'Final delivery',
};

// ─── Auto-reminder schedule (derived from delivery date) ──────────────────────


// ─── Next Step Config ─────────────────────────────────────────────────────────

const STATUS_ORDER: JobStatus[] = [
  'Pending', 'Cutting', 'Sewing', 'Finishing', 'Ready', 'Delivered',
];

function getNextStep(status: JobStatus, deliveryType: 'pickup' | 'waybill'): { label: string; icon: string } | null {
  if (status === 'Ready') return { label: deliveryType === 'waybill' ? 'Mark dispatched' : 'Mark delivered', icon: 'checkmark-done-outline' };
  if (status === 'Delivered') return null;
  return { label: 'Work done', icon: 'checkmark-circle-outline' };
}
function getNextStatus(status: JobStatus): JobStatus | null {
  if (status === 'Ready') return 'Delivered';
  if (status === 'Delivered') return null;
  return 'Ready';
}

// ─── WhatsApp Preview State ───────────────────────────────────────────────────

interface WaPreview {
  visible: boolean;
  type: WhatsAppMessageType;
  messageText: string;
  url: string;
  recipientName: string;
  phone: string;
}

// ─── JobDetailScreen ──────────────────────────────────────────────────────────

const JobDetailScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { jobId } = route.params;

  const {
    getJob, getCustomer, updateJobStatus, deleteJob,
    getMeasurementsByCustomer, settings,
    addJobReminder, removeJobReminder, getJobReminders,
    hasRecurringOverdueReminder, setRecurringOverdueReminder, saveSettings,
  } = useStore();

  const job = getJob(jobId);
  const customer = job ? getCustomer(job.customerId) : null;
  const currency = settings?.currency || '₦';
  const customReminders = (job ? getJobReminders(jobId) : [])
    .filter((r) => !r.isRecurringOverdue)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));

  // ── AI Context Engine registration ──────────────────────────────────────
  // Every tool the assistant can run on this screen (estimate fabric, send
  // WhatsApp, generate an invoice, etc.) reads this live context instead of
  // asking the tailor which job/customer they mean.
  const allCustomerMeasurements = customer ? getMeasurementsByCustomer(customer.id) : [];
  useAIContext({
    screen: 'JobDetail',
    job: job ?? undefined,
    customer: customer ?? undefined,
    measurements: allCustomerMeasurements,
  });

  // ── Theme — live palette, reactive to Light/Dark/System instantly ──────
  const { colors: Colors, isDark, shadow} = useTheme();
  const styles = useMemo(() => createStyles(Colors, isDark, shadow), [Colors, isDark, shadow]);
  const statusConfig = useMemo(() => getJobStatusConfig(Colors), [Colors]);

  // ── Entrance animations ────────────────────────────────────────────────
  const heroAnim    = useEntrance(0,   10);  // hero card slides up first
  const contentAnim = useEntrance(120, 8);   // sections follow

  // ── Status badge scale — pulses on milestone ───────────────────────────
  const { style: badgeScaleStyle, pulse: pulseBadge } = useSpringScale(1, 1, 0);

  // ─── Core state
  const [showStatusPicker, setShowStatusPicker] = useState(false);
  const [showAlertFrequency, setShowAlertFrequency] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);
  const [waPreview, setWaPreview] = useState<WaPreview | null>(null);

  // ─── Reminder state
  const [showAddReminder, setShowAddReminder] = useState(false);
  const [reminderMode, setReminderMode] = useState<'regular' | 'one'>('regular');
  const [specificDayOffset, setSpecificDayOffset] = useState(1);
  const [reminderDaysBefore, setReminderDaysBefore] = useState(3);
  const [reminderRepeatEvery, setReminderRepeatEvery] = useState(0);
  const [specificDate, setSpecificDate] = useState('');
  const [specificHour, setSpecificHour] = useState(8);
  const [reminderLabel, setReminderLabel] = useState('');
  const [addingReminder, setAddingReminder] = useState(false);
  const [selectedPresetKey, setSelectedPresetKey] = useState(REMINDER_PRESETS[REMINDER_PRESETS.length - 4]?.key ?? REMINDER_PRESETS[0].key);
  const [overdueToggleLoading, setOverdueToggleLoading] = useState(false);

  const selectedPreset = REMINDER_PRESETS.find((p) => p.key === selectedPresetKey) ?? REMINDER_PRESETS[0];
  const overdueReminderOn = hasRecurringOverdueReminder(jobId);

  // ─── Design gallery (job_images: approved designs + other categories) ───
  // Reloaded on focus so a sample approved in AI Studio shows here as
  // soon as the tailor comes back. Approved designs sort first.
  const [jobImages, setJobImages] = useState<JobImage[]>([]);
  const [shareTarget, setShareTarget] = useState<ShareDesignTarget | null>(null);
  const [galleryImage, setGalleryImage] = useState<JobImage | null>(null);
  const loadJobImages = useCallback(async () => {
    const images = await db.getJobImages(jobId).catch(() => [] as JobImage[]);
    setJobImages(sortJobImages(images));
    return images;
  }, [jobId]);
  useFocusEffect(
    useCallback(() => {
      loadJobImages();
    }, [loadJobImages])
  );

  // Share a picture saved on this job (approved design first). The
  // share sheet attaches the picture; pick WhatsApp there.
  const shareJobImage = useCallback((image: JobImage) => {
    if (!job) return;
    setShareTarget({
      uri: image.uri,
      customerName: job.customerName,
      outfitType: job.outfitType,
      shopName: settings?.shopName || undefined,
      kind: image.category === 'approved_design' || image.category === 'ai_concept'
        ? 'design'
        : 'picture',
    });
  }, [job, settings?.shopName]);
  const approvedDesign = resolveApprovedDesign(jobImages);

  const doApproveDesign = useCallback(async (image: JobImage) => {
    try {
      await db.setApprovedJobImage(jobId, image.id);
      await loadJobImages();
      if (job) {
        showSuccessMoment({
          kind: 'design_approved',
          seed: image.id,
          context: { customerName: job.customerName, garment: job.outfitType },
          actions: [
            {
              label: 'Share picture',
              icon: 'logo-whatsapp',
              primary: true,
              onPress: () => shareJobImage({ ...image, category: 'approved_design', isApproved: true }),
            },
            { label: 'Done', icon: 'checkmark-circle-outline', onPress: () => {} },
          ],
        });
      }
    } catch {
      Alert.alert('Could not approve', 'Something went wrong saving the approval. Please try again.');
    }
  }, [jobId, loadJobImages, job, shareJobImage]);

  const handleApproveDesign = useCallback((image: JobImage) => {
    const plan = planApproval(jobImages, image.id);
    if (plan.alreadyApproved) return;
    if (plan.replaces) {
      Alert.alert(
        'Replace approved design?',
        'This job already has an approved design. Lock this one as the chosen design instead?',
        [
          { text: 'Keep approved', style: 'cancel' },
          { text: 'Replace', onPress: () => { doApproveDesign(image); } },
        ]
      );
      return;
    }
    doApproveDesign(image);
  }, [jobImages, doApproveDesign]);

  const handleRemoveApproval = useCallback((image: JobImage) => {
    Alert.alert(
      'Remove approval?',
      'This job will have no chosen design. The picture stays on the job.',
      [
        { text: 'Keep approved', style: 'cancel' },
        {
          text: 'Remove approval',
          style: 'destructive',
          onPress: async () => {
            try {
              await db.clearApprovedJobImage(jobId, image.id);
              await loadJobImages();
            } catch {
              Alert.alert('Could not remove approval', 'Please try again.');
            }
          },
        },
      ]
    );
  }, [jobId, loadJobImages]);

  const handleToggleOverdueReminder = async (value: boolean) => {
    setOverdueToggleLoading(true);
    try {
      await setRecurringOverdueReminder(jobId, value);
    } finally {
      setOverdueToggleLoading(false);
    }
  };

  // ─── Computed reminder preview date
  const computedReminderDate = useMemo<Date | null>(() => {
    if (!job) return null;
    if (reminderMode === 'one') {
      const d = new Date();
      d.setDate(d.getDate() + specificDayOffset);
      d.setHours(specificHour, 0, 0, 0);
      return d;
    }
    return null;
  }, [reminderMode, specificDayOffset, specificHour, job]);

  // ─── Repeat-generated dates (preview)
  const repeatGeneratedDates = useMemo<Date[]>(() => {
    if (!job || reminderRepeatEvery === 0) return [];
    try {
      const deliveryDate = parseISO(job.deliveryDate);
      const dates: Date[] = [];
      let d = reminderDaysBefore;
      while (d >= 0) {
        const date = subDays(deliveryDate, d);
        date.setHours(8, 0, 0, 0);
        dates.push(new Date(date));
        d -= reminderRepeatEvery;
        if (d < 0) break;
      }
      return dates;
    } catch { return []; }
  }, [job, reminderMode, reminderDaysBefore, reminderRepeatEvery]);

  if (!job) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()}>
            <BackIcon size={22} color={Colors.textPrimary} />
          </TouchableOpacity>
        </View>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: Colors.textSecondary }}>Job not found.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const urgency = getDeliveryUrgency(job.deliveryDate);
  const nextStep = getNextStep(job.status, job.deliveryType || 'pickup');
  const nextStatus = getNextStatus(job.status);
  const measurements = job.measurementId
    ? getMeasurementsByCustomer(job.customerId).find((m) => m.id === job.measurementId)
    : null;

  // ─── Handlers

  const handleStatusChange = async (newStatus: JobStatus) => {
    setStatusLoading(true);
    setShowStatusPicker(false);
    hapticLight(); // #15 — immediate tactile response on status tap
    await updateJobStatus(job.id, newStatus);
    if (newStatus === 'Ready' || newStatus === 'Delivered') {
      hapticSuccess(); // #15 — celebratory pulse for key milestones
      pulseBadge();   // badge scale animation on milestone
    }
    setStatusLoading(false);
    const stageKind = {
      Ready: 'ready_pickup',
      Delivered: 'job_delivered',
    } as const;
    const kind = stageKind[newStatus as keyof typeof stageKind];
    if (kind) {
      showSuccessMoment({
        kind,
        seed: `${job.id}:${newStatus}`,
        context: {
          customerName: job.customerName,
          garment: job.outfitType,
          deliveryLabel: formatDeliveryDate(job.deliveryDate),
          balanceLabel: job.balance > 0 ? formatNaira(job.balance, currency) : undefined,
        },
        actions: [
          ...(newStatus === 'Ready' && job.customerPhone
            ? [{
                label: 'WhatsApp customer',
                icon: 'logo-whatsapp',
                primary: true,
                onPress: () =>
                  Linking.openURL(
                    buildWhatsAppUrl(
                      job.customerPhone!,
                      job.deliveryType === 'waybill' ? 'ready_waybill' : 'ready_pickup',
                      job
                    )
                  ).catch(() => {}),
              }]
            : []),
          {
            label: 'Back to job',
            icon: 'briefcase-outline',
            primary: newStatus !== 'Ready' || !job.customerPhone,
            onPress: () => {},
          },
        ],
      });
    }
  };

  const handleNextStep = () => {
    if (!nextStatus || !nextStep) return;
    Alert.alert(
      nextStep.label,
      `Move this job to "${nextStatus}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Confirm', onPress: () => handleStatusChange(nextStatus) },
      ]
    );
  };

  const handleDelete = () => {
    Alert.alert(
      'Delete Order',
      `Remove ${job.outfitType} for ${job.customerName}? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await deleteJob(job.id);
            navigation.goBack();
          },
        },
      ]
    );
  };

  const handleWhatsApp = (msgType: WhatsAppMessageType) => {
    const phone = customer?.phone || job.customerPhone || '';
    if (!phone) {
      Alert.alert('No phone number', 'This customer has no phone number saved.');
      return;
    }
    const messageText = buildMessageText(msgType, job, currency);
    const url = buildWhatsAppUrl(phone, msgType, job, currency);
    setWaPreview({
      visible: true,
      type: msgType,
      messageText,
      url,
      recipientName: getFirstName(job.customerName),
      phone,
    });
  };

  const handleConfirmSend = () => {
    if (!waPreview?.url) return;
    Linking.openURL(waPreview.url).catch(() => {
      Alert.alert('WhatsApp not available', 'Could not open WhatsApp. Make sure it is installed on your device.');
    });
    setWaPreview(null);
  };

  const handleDeleteReminder = async (reminderId: string) => {
    Alert.alert(
      'Delete Reminder',
      'Remove this reminder?',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => removeJobReminder(reminderId) },
      ]
    );
  };

  const handleSaveReminder = async () => {
    if (addingReminder) return;
    setAddingReminder(true);
    try {
      if (reminderMode === 'one' && selectedPresetKey !== 'chosen-day') {
        const date = computeReminderDate(parseISO(job.deliveryDate), selectedPreset.minutesBefore);
        if (!isAfter(date, new Date())) {
          Alert.alert('Date has passed', 'This reminder date is already in the past. Choose a shorter time before delivery.');
          return;
        }
        const label = reminderLabel || selectedPreset.label;
        const result = await addJobReminder(job.id, date, label, selectedPreset.minutesBefore);
        if (result && result.status !== 'scheduled') {
          Alert.alert('Reminder saved, but not scheduled', reminderStatusMessage(result.status));
        }
      } else if (reminderMode === 'one') {
        // Chosen day + time, picked with plain chips — no typed dates.
        const date = new Date();
        date.setDate(date.getDate() + specificDayOffset);
        date.setHours(specificHour, 0, 0, 0);
        if (!isAfter(date, new Date())) {
          Alert.alert('That time has passed', 'Choose a later day or time.');
          return;
        }
        const result = await addJobReminder(job.id, date, reminderLabel);
        if (result && result.status !== 'scheduled') {
          Alert.alert('Reminder saved, but not scheduled', reminderStatusMessage(result.status));
        }
      }

      // Reset modal
      setShowAddReminder(false);
      setReminderLabel('');
      setReminderDaysBefore(3);
      setReminderRepeatEvery(0);
      setSpecificDate('');
      setSpecificHour(8);
      setReminderMode('regular');
      setSelectedPresetKey(REMINDER_PRESETS[REMINDER_PRESETS.length - 4]?.key ?? REMINDER_PRESETS[0].key);
    } finally {
      setAddingReminder(false);
    }
  };

  const primaryWaType: WhatsAppMessageType =
    job.status === 'Ready'
      ? job.deliveryType === 'waybill' ? 'ready_waybill' : 'ready_pickup'
      : job.status === 'Delivered'
      ? 'delivery_complete'
      : 'job_created';

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* ─── Header: back, big title, everything else behind ⋯ ─── */}
      <ScreenHeader
        title={`${getFirstName(job.customerName)}'s ${job.outfitType}`}
        subtitle={`${jobDisplayState(job.status)} · ${deliveryDayLabel(job.deliveryDate)} · ${deliveryTimeLabel(job.deliveryDate)}${job.balance > 0 ? ` · ${formatNaira(job.balance, currency)} to collect` : ''}`}
        onBack={() => navigation.goBack()}
        backLabel="Back to jobs"
        menuTitle={`${job.customerName} · ${job.outfitType}`}
        menuActions={[
          { label: 'Edit job', icon: 'create-outline', onPress: () => navigation.navigate('JobEdit', { jobId }) },
          { label: 'AI Studio', hint: `Make design samples for this ${job.outfitType.toLowerCase()}`, icon: 'sparkles-outline', onPress: () => navigation.navigate('TailorStudioScreen', { jobId, customerId: job.customerId }) },
          ...(approvedDesign
            ? [{ label: 'Share design picture', hint: `Send ${getFirstName(job.customerName)} the saved design`, icon: 'logo-whatsapp', onPress: () => shareJobImage(approvedDesign) }]
            : []),
          { label: 'Job summary', icon: 'document-text-outline', onPress: () => setShowSummary(true) },
          { label: 'Boost alerts today', hint: 'More alerts about this job, today only', icon: 'time-outline', onPress: () => setShowAlertFrequency(true) },
          { label: 'WhatsApp: order confirmation', icon: 'logo-whatsapp', onPress: () => handleWhatsApp('job_created') },
          { label: job.deliveryType === 'waybill' ? 'WhatsApp: ready to dispatch' : 'WhatsApp: ready for pickup', icon: 'logo-whatsapp', onPress: () => handleWhatsApp(primaryWaType) },
          ...(job.balance > 0 ? [{ label: 'WhatsApp: payment reminder', hint: `Balance ${formatNaira(job.balance, currency)}`, icon: 'logo-whatsapp', onPress: () => handleWhatsApp('payment_reminder') }] : []),
          { label: 'WhatsApp: delivery complete', icon: 'logo-whatsapp', onPress: () => handleWhatsApp('delivery_complete') },
          { label: `New job for ${getFirstName(job.customerName)}`, icon: 'briefcase-outline', onPress: () => navigation.navigate('NewOrderFlow', { customerId: job.customerId }) },
          { label: 'Go home', icon: 'list-outline', onPress: () => navigation.navigate('HomeTab') },
          { label: 'Delete job', hint: 'This cannot be undone', icon: 'trash-outline', destructive: true, onPress: handleDelete },
        ]}
      />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>

        {/* ─── Contextual Notify Banner (Ready) ─── */}
        {job.status === 'Ready' && (
          <TouchableOpacity onPress={() => handleWhatsApp(primaryWaType)} activeOpacity={0.88} style={styles.notifyBanner} accessibilityRole="button" accessibilityLabel={`WhatsApp ${getFirstName(job.customerName)} that the order is ready`}>
            <View style={styles.notifyBannerLeft}>
              <SvgIcon name="logo-whatsapp" size={22} color={Colors.whatsapp} />
              <View style={{ flex: 1 }}>
                <Text style={styles.notifyBannerTitle}>
                  Notify {getFirstName(job.customerName)} — order is ready!
                </Text>
                <Text style={styles.notifyBannerSub}>
                  {job.deliveryType === 'waybill' ? 'Send dispatch notice via WhatsApp' : 'Send pickup notice via WhatsApp'}
                </Text>
              </View>
            </View>
            <SvgIcon name="chevron-forward" size={18} color={Colors.whatsapp} />
          </TouchableOpacity>
        )}

        {/* ─── Hero — slides up on mount ─── */}
        <Animated.View style={heroAnim.style}>
        <View style={styles.heroCard}>
          <View style={styles.heroTop}>
            <View style={styles.heroLeft}>
              {job.style ? <Text style={styles.outfitStyle}>{job.style}</Text> : null}
              <TouchableOpacity
                onPress={() => navigation.navigate('CustomerDetail', { customerId: job.customerId })}
                style={styles.customerLink}
                accessibilityRole="button"
                accessibilityLabel={`Open ${job.customerName}'s profile`}
              >
                <Avatar name={job.customerName} size={24} />
                <Text style={styles.customerLinkText}>{job.customerName}</Text>
              </TouchableOpacity>
            </View>
            {job.photoUris?.[0] ? (
              <Image source={{ uri: job.photoUris[0] }} style={styles.sampleThumb} />
            ) : (
              <View style={styles.samplePlaceholder}>
                <OutfitIcon outfitType={job.outfitType} size={44} color={Colors.primary} />
              </View>
            )}
          </View>

          <View style={styles.heroBadgeRow}>
            {/* Status badge with scale pulse on milestone ─── */}
            <Animated.View style={badgeScaleStyle}>
              <StatusBadge status={job.status} />
            </Animated.View>
            <View style={[styles.deliveryTypeChip, job.deliveryType === 'waybill' ? { backgroundColor: Colors.cuttingLight } : { backgroundColor: Colors.readyLight }]}>
              <SvgIcon
                name={job.deliveryType === 'waybill' ? 'cube-outline' : 'storefront-outline'}
                size={11}
                color={job.deliveryType === 'waybill' ? Colors.cutting : Colors.ready}
              />
              <Text style={[styles.deliveryTypeText, { color: job.deliveryType === 'waybill' ? Colors.cutting : Colors.ready }]}>
                {job.deliveryType === 'waybill' ? 'Waybill' : 'Pickup'}
              </Text>
            </View>
            <View style={[
              styles.deliveryChip,
              urgency === 'overdue' && { backgroundColor: Colors.overdueLight },
              urgency === 'today'   && { backgroundColor: Colors.overdueLight },
              urgency === 'soon'    && { backgroundColor: Colors.dueSoonLight },
            ]}>
              <SvgIcon
                name="calendar-outline" size={11}
                color={urgency === 'overdue' || urgency === 'today' ? Colors.overdue : urgency === 'soon' ? Colors.dueSoon : Colors.textSecondary}
              />
              <Text style={[styles.deliveryChipText, urgency === 'overdue' && { color: Colors.overdue }, urgency === 'today' && { color: Colors.overdue }, urgency === 'soon' && { color: Colors.dueSoon }]}>
                {formatDeliveryDate(job.deliveryDate)}
              </Text>
            </View>
          </View>

          {job.deliveryType === 'waybill' && job.deliveryAddress && (
            <View style={styles.destinationRow}>
              <Text style={styles.destinationLabel}>Destination: </Text>
              <Text style={styles.destinationValue}>{job.deliveryAddress}</Text>
            </View>
          )}
        </View>
        </Animated.View>

        {/* ─── Approved design: the one locked chosen design, expanded ─── */}
        {approvedDesign && (
          <View style={styles.section}>
            <View style={styles.approvedHeader}>
              <Text style={styles.sectionTitle}>Approved design</Text>
              <View style={styles.approvedBadge}>
                <SvgIcon name="checkmark" size={12} color={Colors.onPrimary} />
                <Text style={styles.approvedBadgeText}>Locked for this job</Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={() => setGalleryImage(approvedDesign)}
              activeOpacity={0.92}
              accessibilityRole="button"
              accessibilityLabel="Approved design — picture options"
            >
              <Image source={{ uri: approvedDesign.uri }} style={styles.approvedImage} resizeMode="cover" />
            </TouchableOpacity>
            <View style={styles.approvedActions}>
              <TouchableOpacity
                onPress={() => shareJobImage(approvedDesign)}
                activeOpacity={0.88}
                style={styles.approvedShareBtn}
                accessibilityRole="button"
                accessibilityLabel={`Share approved design with ${getFirstName(job.customerName)}`}
                accessibilityHint="Opens the share list with the picture attached. Pick WhatsApp there."
              >
                <SvgIcon name="logo-whatsapp" size={20} color={Colors.onPrimary} />
                <Text style={styles.approvedShareText}>Share picture</Text>
              </TouchableOpacity>
              <OptionsMenu
                title="Approved design"
                accessibilityLabel="Approved design options"
                actions={[
                  {
                    label: 'Share picture',
                    hint: 'Pick WhatsApp — picture attached',
                    icon: 'logo-whatsapp',
                    onPress: () => shareJobImage(approvedDesign),
                  },
                  {
                    label: 'Open AI Studio',
                    hint: 'Approve a different sample to change it',
                    icon: 'sparkles-outline',
                    onPress: () => navigation.navigate('TailorStudioScreen', { jobId, customerId: job.customerId }),
                  },
                  {
                    label: 'Remove approval',
                    hint: 'This job will have no chosen design',
                    icon: 'close-circle',
                    destructive: true,
                    onPress: () => handleRemoveApproval(approvedDesign),
                  },
                ]}
              />
            </View>
          </View>
        )}

        {/* ─── Design gallery (approved design first) ─── */}
        {jobImages.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Design Gallery</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {jobImages.map((image) => {
                const isApproved = approvedDesign?.id === image.id;
                return (
                <View key={image.id} style={styles.galleryItem}>
                  <TouchableOpacity
                    onPress={() => setGalleryImage(image)}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel={`${isApproved ? 'Approved design' : (JOB_IMAGE_LABELS[image.category] ?? 'Design image')} — picture options`}
                  >
                    <Image source={{ uri: image.uri }} style={styles.galleryThumb} resizeMode="cover" />
                    <Text style={styles.galleryLabel} numberOfLines={2}>
                      {isApproved ? 'Approved' : (JOB_IMAGE_LABELS[image.category] ?? 'Design')}
                    </Text>
                  </TouchableOpacity>
                  {isApproved ? (
                    <View style={styles.galleryApprovedBadge}>
                      <SvgIcon name="checkmark" size={12} color={Colors.onPrimary} />
                    </View>
                  ) : null}
                  <TouchableOpacity
                    onPress={() => shareJobImage(image)}
                    activeOpacity={0.85}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    style={styles.galleryShareBtn}
                    accessibilityRole="button"
                    accessibilityLabel={`Share ${JOB_IMAGE_LABELS[image.category] ?? 'design'} picture with ${getFirstName(job.customerName)}`}
                  >
                    <SvgIcon name="share-outline" size={16} color={Colors.onPrimary} />
                  </TouchableOpacity>
                </View>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* ─── All content sections — enter 120ms after hero ─── */}
        <Animated.View style={contentAnim.style}>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Delivery</Text>
          <InfoRow label="Registered" value={formatDate(job.createdAt)} colors={Colors} styles={styles} />
          <InfoRow label="Delivery" value={`${deliveryDayLabel(job.deliveryDate)} · ${deliveryTimeLabel(job.deliveryDate)}`} colors={Colors} styles={styles} />
          <InfoRow label="Type" value={job.deliveryType === 'waybill' ? 'Waybill' : 'Pickup'} last colors={Colors} styles={styles} />
          {job.status === 'Pending' && (
            <TouchableOpacity onPress={() => handleStatusChange('Cutting')} accessibilityRole="button" accessibilityLabel="Mark started"
              style={{ minHeight: 48, justifyContent: 'center' }}>
              <Text style={{ color: Colors.primary, fontWeight: Typography.semibold, fontSize: Typography.base }}>Started</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* ─── Payment ─── */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Money</Text>
          <View>
            <PaymentRow label="Total price"      value={formatNaira(job.price, currency)} colors={Colors} styles={styles} />
            <PaymentRow label="Deposit paid"     value={formatNaira(job.deposit, currency)} valueColor={Colors.ready} colors={Colors} styles={styles} />
            <View style={styles.paymentDivider} />
            <PaymentRow label="Balance remaining" value={formatNaira(job.balance, currency)} valueColor={job.balance > 0 ? Colors.overdue : Colors.ready} bold colors={Colors} styles={styles} />
          </View>
          {job.balance > 0 && (
            <TouchableOpacity
              onPress={() => handleWhatsApp('payment_reminder')}
              accessibilityRole="button"
              accessibilityLabel={`WhatsApp ${getFirstName(job.customerName)} a payment reminder for ${formatNaira(job.balance, currency)}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 48, marginTop: Spacing.xs }}
            >
              <SvgIcon name="logo-whatsapp" size={20} color={Colors.whatsapp} />
              <Text style={{ fontSize: Typography.base, fontWeight: Typography.semibold, color: Colors.whatsappText }}>
                Remind {getFirstName(job.customerName)} about the balance
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* ─── Details, measurements, notes — folded away until needed ─── */}
        <CollapsibleSection
          title="Details"
          subtitle={[job.fabric, measurements ? 'Measurements saved' : null, job.notes ? 'Has notes' : null].filter(Boolean).join(' · ') || 'Fabric, dates and notes'}
          icon="document-text-outline"
          style={styles.section}
        >
            {job.fabric && <InfoRow label="Fabric"   value={job.fabric} colors={Colors} styles={styles} />}
            <InfoRow label="Created"  value={formatDate(job.createdAt)} colors={Colors} styles={styles} />
            <InfoRow label="Delivery" value={formatDeliveryDate(job.deliveryDate)} last colors={Colors} styles={styles} />

        {/* ─── Measurements ─── */}
        {measurements && (
          <View style={{ marginTop: Spacing.lg }}>
            <Text style={styles.sectionTitle}>Measurements</Text>
            <View>
              <Text style={{ fontSize: Typography.sm, color: Colors.textTertiary, marginBottom: Spacing.md }}>
                {measurements.label || measurements.template}
              </Text>
              {Object.entries(measurements.data).map(([key, value]) => (
                <View key={key} style={styles.measureRow}>
                  <Text style={styles.measureKey}>{key}</Text>
                  <Text style={styles.measureValue}>{value}"</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* ─── Notes ─── */}
        {job.notes && (
          <View style={{ marginTop: Spacing.lg }}>
            <Text style={styles.sectionTitle}>Notes</Text>
            <View>
              <Text style={{ fontSize: Typography.base, color: Colors.textSecondary, lineHeight: 22 }}>
                {job.notes}
              </Text>
            </View>
          </View>
        )}

        </CollapsibleSection>

        {/* ─── Reminders ─── */}
        <CollapsibleSection
          title="Reminders"
          subtitle={
            !isPendingJob(job.status)
              ? 'Alerts stopped — job complete'
              : activeBoosts(settings?.jobBoosts)[jobId]
                ? `${boostLabel(activeBoosts(settings?.jobBoosts)[jobId].frequency)} today`
                : 'In the daily morning alert'
          }
          icon="notifications-outline"
          style={styles.section}
        >
          <View>
            {/* Custom reminders */}
            {(job.status === 'Ready' || job.status === 'Delivered' ? [] : customReminders).map((r, idx) => {
              const date = new Date(r.scheduledAt);
              const isPast = isBefore(date, new Date());
              return (
                <View key={r.id}>
                  <View style={[styles.reminderRow, isPast && styles.reminderRowPast]}>
                    <View style={[styles.reminderIconWrap, { backgroundColor: isPast ? Colors.borderLight : Colors.dueSoonLight }]}>
                      <SvgIcon
                        name={isPast ? 'checkmark' : 'notifications-outline'}
                        size={14}
                        color={isPast ? Colors.textTertiary : Colors.dueSoon}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.reminderLabel, isPast && { color: Colors.textTertiary }]}>
                        {r.label || 'Custom reminder'}
                      </Text>
                      <Text style={styles.reminderDate}>
                        {format(date, 'EEE d MMM')} at {format(date, 'h:mm a')}
                      </Text>
                    </View>
                    {[0, 24 * 60, 3 * 24 * 60, 7 * 24 * 60].includes(r.minutesBeforeDelivery ?? -1) && (
                      <View style={styles.reminderAutoTag}>
                        <Text style={styles.reminderAutoText}>Auto</Text>
                      </View>
                    )}
                    <OptionsMenu
                      title={r.label || 'Reminder'}
                      accessibilityLabel={`Options for reminder ${r.label || ''}`}
                      actions={[{ label: 'Delete reminder', icon: 'trash-outline', destructive: true, onPress: () => handleDeleteReminder(r.id) }]}
                    />
                  </View>
                  {idx < customReminders.length - 1 && <View style={styles.waDivider} />}
                </View>
              );
            })}

            {isPendingJob(job.status) && (
              <TouchableOpacity onPress={() => setShowAlertFrequency(true)} style={styles.addReminderBtn} accessibilityRole="button" accessibilityLabel="Boost alerts today">
                <SvgIcon name="notifications-outline" size={18} color={Colors.primary} />
                <Text style={styles.addReminderText}>Boost alerts today</Text>
              </TouchableOpacity>
            )}
          </View>

        </CollapsibleSection>

        <View style={{ height: 120 }} />
        </Animated.View>
      </ScrollView>

      {/* ─── Bottom bar: the one next step ─── */}
      <View style={styles.bottomBar}>
        {nextStep ? (
          <TouchableOpacity
            onPress={handleNextStep}
            disabled={statusLoading}
            activeOpacity={0.88}
            accessibilityRole="button"
            accessibilityLabel={nextStep.label}
            accessibilityState={{ disabled: statusLoading, busy: statusLoading }}
            style={[styles.nextStepBtn, statusLoading && { opacity: 0.7 }]}
          >
            <SvgIcon name={nextStep.icon} size={20} color={Colors.onPrimary} />
            <Text style={styles.nextStepText}>{nextStep.label}</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={() => navigation.navigate('NewOrderFlow', { customerId: job.customerId })}
            activeOpacity={0.88}
            accessibilityRole="button"
            accessibilityLabel={`Delivered. Start another order for ${getFirstName(job.customerName)}`}
            style={styles.nextStepBtn}
          >
            <SvgIcon name="add-outline" size={20} color={Colors.onPrimary} />
            <Text style={styles.nextStepText}>New job for {getFirstName(job.customerName)}</Text>
          </TouchableOpacity>
        )}
      </View>

      <ShareDesignSheet target={shareTarget} onClose={() => setShareTarget(null)} />
      <OptionsSheet
        visible={!!galleryImage}
        onClose={() => setGalleryImage(null)}
        title={galleryImage
          ? (approvedDesign?.id === galleryImage.id
              ? 'Approved design'
              : (JOB_IMAGE_LABELS[galleryImage.category] ?? 'Design'))
          : undefined}
        actions={galleryImage ? [
          ...(isDesignImage(galleryImage) && approvedDesign?.id !== galleryImage.id
            ? [{
                label: 'Approve design',
                hint: approvedDesign
                  ? 'Lock this one instead of the approved design'
                  : 'Lock as this job\'s chosen design',
                icon: 'checkmark-circle-outline',
                onPress: () => handleApproveDesign(galleryImage),
              }]
            : []),
          {
            label: 'Share picture',
            hint: 'Pick WhatsApp — picture attached',
            icon: 'logo-whatsapp',
            onPress: () => shareJobImage(galleryImage),
          },
          ...(approvedDesign?.id === galleryImage.id
            ? [{
                label: 'Remove approval',
                hint: 'This job will have no chosen design',
                icon: 'close-circle',
                destructive: true,
                onPress: () => handleRemoveApproval(galleryImage),
              }]
            : []),
          {
            label: 'Open AI Studio',
            hint: `Make more samples for this ${job.outfitType.toLowerCase()}`,
            icon: 'sparkles-outline',
            onPress: () => navigation.navigate('TailorStudioScreen', { jobId, customerId: job.customerId }),
          },
        ] : []}
      />

      {/* ─── WhatsApp Message Preview Modal ─── */}
      {waPreview && (
        <Modal visible={waPreview.visible} transparent animationType="slide" presentationStyle="overFullScreen" onRequestClose={() => setWaPreview(null)}>
          <View style={styles.modalOverlay}>
            <View style={[styles.modalSheet, styles.previewSheet]}>
              <View style={styles.modalHandle} />
              <View style={styles.previewHeader}>
                <SvgIcon name="logo-whatsapp" size={28} color={Colors.whatsapp} />
                <View style={{ flex: 1, marginLeft: Spacing.md }}>
                  <Text style={styles.previewTitle}>Preview message</Text>
                  <Text style={styles.previewRecipient}>To: {waPreview.recipientName} · {waPreview.phone}</Text>
                </View>
              </View>
              <View style={styles.previewBubbleWrap}>
                <ScrollView showsVerticalScrollIndicator={false}>
                  <View style={styles.previewBubble}>
                    <Text style={styles.previewBubbleText}>{waPreview.messageText}</Text>
                  </View>
                </ScrollView>
              </View>
              <TouchableOpacity onPress={handleConfirmSend} style={styles.sendWaBtn} activeOpacity={0.85}>
                <SvgIcon name="logo-whatsapp" size={18} color={Colors.onPrimary} />
                <Text style={styles.sendWaBtnText}>Open in WhatsApp</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setWaPreview(null)} style={styles.cancelPreviewBtn}>
                <Text style={styles.cancelPreviewText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      )}

      {/* ─── Add Custom Reminder Modal ─── */}
      <Modal visible={showAddReminder} transparent animationType="slide" presentationStyle="overFullScreen" onRequestClose={() => setShowAddReminder(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, styles.reminderSheet]}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle}>Boost alerts today</Text>

            {/* Mode selector: regular alerts until complete, or one reminder */}
            <View style={styles.modeTabRow}>
              <TouchableOpacity
                onPress={() => setReminderMode('regular')}
                style={[styles.modeTab, reminderMode === 'regular' && styles.modeTabActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: reminderMode === 'regular' }}
              >
                <Text style={[styles.modeTabText, reminderMode === 'regular' && styles.modeTabTextActive]}>
                  Alert me regularly
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setReminderMode('one')}
                style={[styles.modeTab, reminderMode === 'one' && styles.modeTabActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: reminderMode === 'one' }}
              >
                <Text style={[styles.modeTabText, reminderMode === 'one' && styles.modeTabTextActive]}>
                  One reminder
                </Text>
              </TouchableOpacity>
            </View>

            {reminderMode === 'regular' ? (
              <>
                <Text style={styles.reminderSubTitle}>This job is in your daily morning alert.</Text>
                <View style={styles.chipRow}>
                  {BOOST_OPTIONS.map((option) => {
                    const boosts = activeBoosts(settings?.jobBoosts);
                    const selected = boosts[jobId]?.frequency === option.key;
                    return (
                      <TouchableOpacity key={option.key}
                        style={[styles.chip, selected && styles.chipActive]}
                        accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={option.label}
                        onPress={async () => {
                          await saveSettings({ jobBoosts: JSON.stringify({ ...boosts, [jobId]: { date: dayKey(new Date()), frequency: option.key } }) });
                          setShowAddReminder(false);
                        }}>
                        <Text style={[styles.chipText, selected && styles.chipTextActive]}>{option.label} today</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            ) : (
              <>
                <Text style={styles.reminderSubTitle}>Before delivery</Text>
                <View style={styles.chipRow}>
                  {REMINDER_PRESETS.map((preset) => (
                    <TouchableOpacity
                      key={preset.key}
                      style={[styles.chip, selectedPresetKey === preset.key && styles.chipActive]}
                      onPress={() => setSelectedPresetKey(preset.key)}
                    >
                      <Text style={[styles.chipText, selectedPresetKey === preset.key && styles.chipTextActive]}>
                        {preset.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                  <TouchableOpacity
                    style={[styles.chip, selectedPresetKey === 'chosen-day' && styles.chipActive]}
                    onPress={() => setSelectedPresetKey('chosen-day')}
                  >
                    <Text style={[styles.chipText, selectedPresetKey === 'chosen-day' && styles.chipTextActive]}>
                      On a day I choose
                    </Text>
                  </TouchableOpacity>
                </View>
                {selectedPresetKey === 'chosen-day' && (
                  <>
                    <Text style={styles.reminderSubTitle}>Which day?</Text>
                    <View style={styles.chipRow}>
                      {[
                        { label: 'Today', offset: 0 },
                        { label: 'Tomorrow', offset: 1 },
                        { label: 'In 2 days', offset: 2 },
                        { label: 'In 3 days', offset: 3 },
                        { label: 'In 1 week', offset: 7 },
                      ].map((option) => (
                        <TouchableOpacity
                          key={option.label}
                          onPress={() => setSpecificDayOffset(option.offset)}
                          style={[styles.chip, specificDayOffset === option.offset && styles.chipActive]}
                        >
                          <Text style={[styles.chipText, specificDayOffset === option.offset && styles.chipTextActive]}>
                            {option.label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <Text style={styles.reminderSubTitle}>What time?</Text>
                    <View style={styles.chipRow}>
                      {[6, 7, 8, 9, 10, 12, 15, 17].map((h) => (
                        <TouchableOpacity
                          key={h}
                          onPress={() => setSpecificHour(h)}
                          style={[styles.chip, specificHour === h && styles.chipActive]}
                        >
                          <Text style={[styles.chipText, specificHour === h && styles.chipTextActive]}>
                            {h < 12 ? `${h}am` : h === 12 ? '12pm' : `${h - 12}pm`}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    {computedReminderDate && (
                      <View style={styles.reminderPreviewBox}>
                        <Text style={styles.reminderPreviewText}>
                          Will remind on: {format(computedReminderDate, 'EEE d MMM')} at {format(computedReminderDate, 'h:mm a')}
                        </Text>
                      </View>
                    )}
                  </>
                )}
              </>
            )}

            <Text style={styles.reminderSubTitle}>Label (optional)</Text>
            <TextInput
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={Colors.primary}
              style={styles.reminderInput}
              value={reminderLabel}
              onChangeText={setReminderLabel}
              placeholder="e.g. Check stitching before delivery"
              placeholderTextColor={Colors.textTertiary}
              maxLength={60}
            />

            {reminderMode === 'one' && (
            <TouchableOpacity
              onPress={handleSaveReminder}
              disabled={addingReminder}
              style={[styles.addReminderSaveBtn, addingReminder && { opacity: 0.7 }]}
            >
              <SvgIcon name="notifications-outline" size={16} color={Colors.onPrimary} />
              <Text style={styles.addReminderSaveBtnText}>
                {addingReminder ? 'Saving…' : 'Add Reminder'}
              </Text>
            </TouchableOpacity>
            )}

            <TouchableOpacity onPress={() => setShowAddReminder(false)} style={styles.cancelPreviewBtn}>
              <Text style={styles.cancelPreviewText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>


      {/* ─── Boost alerts today ─── */}
      <Modal visible={showAlertFrequency} transparent animationType="slide" presentationStyle="overFullScreen" onRequestClose={() => setShowAlertFrequency(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle}>Boost alerts today</Text>
            {(() => {
              const boosts = activeBoosts(settings?.jobBoosts);
              const current = boosts[jobId]?.frequency;
              const choose = async (freq: BoostFrequency | null) => {
                const next = { ...boosts };
                if (freq) next[jobId] = { date: dayKey(new Date()), frequency: freq }; else delete next[jobId];
                await saveSettings({ jobBoosts: JSON.stringify(next) });
                setShowAlertFrequency(false);
              };
              const row = (label: string, selected: boolean, onPress: () => void) => (
                <TouchableOpacity key={label} onPress={onPress}
                  style={[styles.statusOption, selected && { backgroundColor: Colors.primaryFaint }]}
                  activeOpacity={0.8} accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={label}>
                  <Text style={[styles.statusOptionText, { flex: 1 }, selected && { color: Colors.primary, fontWeight: Typography.bold }]}>{label}</Text>
                  {selected && <CheckIcon size={16} color={Colors.primary} />}
                </TouchableOpacity>
              );
              return (<>
                {row('Daily alert only', !current, () => choose(null))}
                {BOOST_OPTIONS.map((o) => row(o.label, current === o.key, () => choose(o.key)))}
              </>);
            })()}
            <Button label="Cancel" onPress={() => setShowAlertFrequency(false)} variant="ghost" style={{ marginTop: Spacing.md }} />
          </View>
        </View>
      </Modal>

      {/* ─── Summary Sheet ─── */}
      <Modal visible={showSummary} transparent animationType="slide" presentationStyle="overFullScreen">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, styles.summarySheet]}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle}>Job Summary</Text>
            <ScrollView showsVerticalScrollIndicator={false}>
              <SummaryItem label="Customer" value={job.customerName} styles={styles} />
              <SummaryItem label="Outfit"   value={`${job.outfitType}${job.style ? ' · ' + job.style : ''}`} styles={styles} />
              <SummaryItem label="State"   value={jobDisplayState(job.status)} styles={styles} />
              <SummaryItem label="Delivery" value={`${job.deliveryType === 'waybill' ? 'Waybill' : 'Pickup'} · ${deliveryDayLabel(job.deliveryDate)} · ${deliveryTimeLabel(job.deliveryDate)}`} styles={styles} />
              {job.deliveryAddress && <SummaryItem label="Destination" value={job.deliveryAddress} styles={styles} />}
              <SummaryItem label="Price"   value={formatNaira(job.price, currency)} styles={styles} />
              <SummaryItem label="Deposit" value={formatNaira(job.deposit, currency)} styles={styles} />
              <SummaryItem label="Balance" value={formatNaira(job.balance, currency)} valueColor={job.balance > 0 ? Colors.overdue : Colors.ready} styles={styles} />
              {job.fabric && <SummaryItem label="Fabric" value={job.fabric} styles={styles} />}
              {job.notes  && <SummaryItem label="Notes"  value={job.notes} styles={styles} />}
            </ScrollView>
            <Button label="Close" onPress={() => setShowSummary(false)} variant="ghost" style={{ marginTop: Spacing.md }} />
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

// ─── Sub-components ───────────────────────────────────────────────────────────

const STATUS_PIPELINE: JobStatus[] = ['Pending', 'Cutting', 'Sewing', 'Finishing', 'Ready', 'Delivered'];

// ─── Improvement #3 — Tappable Inline Status Rail with animated fill ─────────

const StatusRail: React.FC<{
  currentStatus: JobStatus;
  onChangeStatus: (s: JobStatus) => void;
  loading: boolean;
  colors: ColorPalette;
  styles: ReturnType<typeof createStyles>;
}> = ({ currentStatus, onChangeStatus, loading, colors, styles }) => {
  const currentIdx = STATUS_PIPELINE.indexOf(currentStatus);
  const statusConfig = useMemo(() => getJobStatusConfig(colors), [colors]);

  // Animated fill progress (0 → 1 across the full rail width)
  const fillProgress = useRef(new Animated.Value(0)).current;

  // Dot scale for the active stage — pulses when status changes
  const dotScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    // Animate fill to current position
    Animated.timing(fillProgress, {
      toValue: currentIdx / Math.max(STATUS_PIPELINE.length - 1, 1),
      duration: 340,
      useNativeDriver: false, // drives width %
    }).start();

    // Pulse the active dot
    Animated.sequence([
      Animated.spring(dotScale, { toValue: 1.35, useNativeDriver: true, tension: 120, friction: 5 }),
      Animated.spring(dotScale, { toValue: 1,    useNativeDriver: true, tension: 80,  friction: 8 }),
    ]).start();
  }, [currentIdx]);

  return (
    <View>
      {/* Rail track */}
      <View style={styles.railTrack}>
        {/* Animated filled segment */}
        <Animated.View
          style={[
            styles.railFilled,
            {
              backgroundColor: colors.ready,
              width: fillProgress.interpolate({
                inputRange: [0, 1],
                outputRange: ['0%', '100%'],
              }),
            },
          ]}
        />
      </View>

      {/* Dots row — rendered over the track */}
      <View style={styles.rail}>
        {STATUS_PIPELINE.map((s, idx) => {
          const config    = statusConfig[s];
          const isPast    = idx < currentIdx;
          const isCurrent = idx === currentIdx;
          const isFuture  = idx > currentIdx;

          return (
            <TouchableOpacity
              key={s}
              onPress={() => !loading && onChangeStatus(s as JobStatus)}
              disabled={loading || isCurrent}
              activeOpacity={0.7}
              style={styles.railStep}
              accessibilityLabel={`Set status to ${s}`}
            >
              {/* Dot */}
              <Animated.View
                style={[
                  styles.railDot,
                  isPast    && { backgroundColor: colors.ready, borderColor: colors.ready },
                  isCurrent && {
                    backgroundColor: config.color,
                    borderColor: config.color,
                    width: 18, height: 18, borderRadius: 9,
                    transform: [{ scale: dotScale }],
                  },
                  isFuture  && { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                {isPast && <CheckIcon size={8} color={colors.onPrimary} strokeWidth={3} />}
                {isCurrent && (
                  <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.onPrimary }} />
                )}
              </Animated.View>

              {/* Label */}
              <Text style={[
                styles.railLabel,
                isCurrent && { color: config.color, fontWeight: Typography.bold },
                isFuture  && { color: colors.textTertiary },
              ]}>
                {s}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={styles.railHint}>Tap any stage to update</Text>
    </View>
  );
};

const PaymentRow: React.FC<{
  label: string; value: string; valueColor?: string; bold?: boolean;
  colors: ColorPalette; styles: ReturnType<typeof createStyles>;
}> = ({
  label, value, valueColor, bold = false, colors, styles,
}) => (
  <View style={styles.paymentRow}>
    <Text style={styles.paymentLabel}>{label}</Text>
    <Text style={[styles.paymentValue, { color: valueColor ?? colors.textPrimary }, bold && { fontWeight: Typography.bold, fontSize: Typography.md }]}>{value}</Text>
  </View>
);

const InfoRow: React.FC<{
  label: string; value: string; last?: boolean;
  colors: ColorPalette; styles: ReturnType<typeof createStyles>;
}> = ({ label, value, last, colors, styles }) => (
  <View style={[styles.infoRow, !last && { borderBottomWidth: 1, borderBottomColor: colors.borderLight }]}>
    <Text style={styles.infoLabel}>{label}</Text>
    <Text style={styles.infoValue}>{value}</Text>
  </View>
);

const SummaryItem: React.FC<{
  label: string; value: string; valueColor?: string;
  styles: ReturnType<typeof createStyles>;
}> = ({ label, value, valueColor, styles }) => (
  <View style={styles.summaryRow}>
    <Text style={styles.summaryLabel}>{label}</Text>
    <Text style={[styles.summaryValue, valueColor ? { color: valueColor } : null]}>{value}</Text>
  </View>
);

// ─── Styles ───────────────────────────────────────────────────────────────────
// Theme-reactive factory. Called via useMemo(() => createStyles(Colors), [Colors])
// inside JobDetailScreen so it re-evaluates instantly on Light/Dark/System change.

const createStyles = (Colors: ColorPalette, isDark: boolean, shadow: ShadowTokens) => StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.base, paddingVertical: Spacing.md },
  scroll: { paddingHorizontal: ScreenLayout.gutter, paddingBottom: Spacing.xxxl },

  // WhatsApp-tinted notify banner — background/text adapt per theme; brand green stays fixed
  notifyBanner: { flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.readyLight, borderRadius: Radius.lg, paddingHorizontal: Spacing.base, paddingVertical: Spacing.md, marginBottom: Spacing.xl, gap: Spacing.md, minHeight: 64 },
  notifyBannerLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  notifyBannerTitle: { fontSize: Typography.base, fontWeight: Typography.bold, color: Colors.ready },
  notifyBannerSub: { fontSize: Typography.xs, color: Colors.textSecondary, marginTop: 2 },

  heroCard: { marginBottom: ScreenLayout.sectionGap },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: Spacing.md },
  heroLeft: { flex: 1, paddingRight: Spacing.md },
  outfitStyle: { fontSize: Typography.sm, color: Colors.textSecondary, marginBottom: Spacing.sm },
  customerLink: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.sm },
  customerLinkText: { fontSize: Typography.sm, color: Colors.primary, fontWeight: Typography.medium },
  sampleThumb: { width: 90, height: 110, borderRadius: Radius.md, resizeMode: 'cover' },
  samplePlaceholder: { width: 90, height: 110, borderRadius: Radius.md, backgroundColor: Colors.borderLight, alignItems: 'center', justifyContent: 'center' },

  // ─── Status Rail track + animated fill ───────────────────────────────────
  railTrack: {
    position: 'absolute',
    top: 22, // vertically centered on dots
    left: '8%',
    right: '8%',
    height: 2,
    backgroundColor: Colors.border,
    borderRadius: 1,
    overflow: 'hidden',
  },
  railFilled: {
    height: '100%',
    borderRadius: 1,
  },

  // ─── Improvement #3 — Status Rail ─────────────────────────────────────────
  rail: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  railStep: {
    alignItems: 'center',
    gap: 5,
    minWidth: 44,
    minHeight: 48,
    justifyContent: 'center',
  },
  railDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  railLabel: {
    fontSize: 9,
    fontWeight: Typography.medium,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  railHint: {
    fontSize: Typography.xs,
    color: Colors.textTertiary,
    textAlign: 'center',
    marginTop: Spacing.xs,
    marginBottom: Spacing.sm,
    fontStyle: 'italic',
  },
  heroBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.sm, flexWrap: 'wrap' },
  deliveryTypeChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.full },
  deliveryTypeText: { fontSize: Typography.xs, fontWeight: Typography.semibold },
  deliveryChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.full, backgroundColor: Colors.borderLight },
  deliveryChipText: { fontSize: Typography.xs, fontWeight: Typography.semibold, color: Colors.textSecondary },
  destinationRow: { flexDirection: 'row', marginTop: Spacing.sm },
  destinationLabel: { fontSize: Typography.sm, color: Colors.textSecondary },
  destinationValue: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: Colors.textPrimary },

  section: { marginBottom: ScreenLayout.sectionGap },
  sectionTitle: { fontSize: Typography.sm, fontWeight: Typography.bold, letterSpacing: 0.8, textTransform: 'uppercase', color: Colors.textTertiary, marginBottom: Spacing.md },


  paymentRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: Spacing.sm },
  paymentLabel: { fontSize: Typography.sm, color: Colors.textSecondary },
  paymentValue: { fontSize: Typography.base, fontWeight: Typography.semibold, color: Colors.textPrimary },
  paymentDivider: { height: 1, backgroundColor: Colors.borderLight, marginVertical: Spacing.sm },

  infoRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: Spacing.md },
  infoLabel: { fontSize: Typography.sm, color: Colors.textSecondary },
  infoValue: { fontSize: Typography.sm, fontWeight: Typography.medium, color: Colors.textPrimary },

  measureRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
  measureKey: { fontSize: Typography.sm, color: Colors.textSecondary, textTransform: 'capitalize' },
  measureValue: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: Colors.textPrimary },

  // Reminders
  reminderRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: Spacing.sm, gap: Spacing.md, minHeight: 56 },
  reminderRowPast: { opacity: 0.55 },
  reminderIconWrap: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  reminderLabel: { fontSize: Typography.sm, fontWeight: Typography.medium, color: Colors.textPrimary },
  reminderDate: { fontSize: Typography.xs, color: Colors.textSecondary, marginTop: 2 },
  reminderAutoTag: { backgroundColor: Colors.borderLight, paddingHorizontal: 8, paddingVertical: 2, borderRadius: Radius.full },
  reminderAutoText: { fontSize: 10, color: Colors.textTertiary, fontWeight: Typography.medium },
  addReminderBtn: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 48, paddingVertical: Spacing.sm },
  addReminderText: { fontSize: Typography.sm, color: Colors.primary, fontWeight: Typography.semibold },
  overdueToggleRow: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.md,
    paddingVertical: Spacing.md, marginTop: Spacing.sm, minHeight: 56,
  },
  overdueToggleLabel: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: Colors.textPrimary },
  overdueToggleSub: { fontSize: Typography.xs, color: Colors.textSecondary, marginTop: 2 },

  // WhatsApp rows
  // WhatsApp mint tints via theme tokens
  waDivider: { height: 1, backgroundColor: Colors.borderLight },


  bottomBar: { paddingHorizontal: ScreenLayout.gutter, paddingBottom: Platform.OS === 'ios' ? 24 : Spacing.base, paddingTop: Spacing.md, backgroundColor: Colors.background },
  nextStepBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary, minHeight: ScreenLayout.primaryMinHeight, borderRadius: Radius.lg, gap: Spacing.sm },
  nextStepText: { fontSize: Typography.base, fontWeight: Typography.bold, color: Colors.onPrimary },

  modalOverlay: { flex: 1, backgroundColor: Colors.overlay, justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: Colors.background, borderTopLeftRadius: Radius.xl, borderTopRightRadius: Radius.xl, padding: Spacing.base, paddingBottom: 32 },
  modalHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: Colors.border, alignSelf: 'center', marginBottom: Spacing.lg },
  modalTitle: { fontSize: Typography.lg, fontWeight: Typography.bold, color: Colors.textPrimary, marginBottom: Spacing.lg },

  previewSheet: { maxHeight: '85%' },
  previewHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: Spacing.lg },
  previewTitle: { fontSize: Typography.base, fontWeight: Typography.bold, color: Colors.textPrimary },
  previewRecipient: { fontSize: Typography.xs, color: Colors.textSecondary, marginTop: 2 },
  previewBubbleWrap: { maxHeight: 220, marginBottom: Spacing.lg },
  previewBubble: { backgroundColor: Colors.readyLight, borderRadius: Radius.lg, borderTopLeftRadius: 4, padding: Spacing.base },
  previewBubbleText: { fontSize: Typography.base, color: Colors.whatsappText, lineHeight: 22 },
  sendWaBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.whatsapp, borderRadius: Radius.lg, paddingVertical: Spacing.md + 2, gap: Spacing.sm, marginBottom: Spacing.md },
  sendWaBtnText: { fontSize: Typography.base, fontWeight: Typography.bold, color: Colors.onPrimary },
  cancelPreviewBtn: { alignItems: 'center', paddingVertical: Spacing.sm },
  cancelPreviewText: { fontSize: Typography.base, color: Colors.textSecondary },

  // Add Reminder modal
  reminderSheet: { maxHeight: '90%' },
  modeTabRow: { flexDirection: 'row', backgroundColor: Colors.borderLight, borderRadius: Radius.md, padding: 3, marginBottom: Spacing.lg },
  modeTab: { flex: 1, paddingVertical: Spacing.sm, alignItems: 'center', borderRadius: Radius.sm },
  modeTabActive: { backgroundColor: Colors.surface, ...shadow.sm },
  modeTabText: { fontSize: Typography.sm, color: Colors.textSecondary, fontWeight: Typography.medium },
  modeTabTextActive: { color: Colors.textPrimary, fontWeight: Typography.bold },
  reminderSubTitle: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: Colors.textSecondary, marginBottom: Spacing.sm, marginTop: Spacing.md },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  chip: { minHeight: TouchTarget.minimum, justifyContent: 'center', paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, borderRadius: Radius.full, borderWidth: 1.5, borderColor: Colors.border, backgroundColor: Colors.surface },
  chipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  chipText: { fontSize: Typography.sm, color: Colors.textSecondary, fontWeight: Typography.medium },
  chipTextActive: { color: Colors.onPrimary, fontWeight: Typography.bold },
  reminderPreviewBox: { marginTop: Spacing.md, backgroundColor: Colors.primaryFaint, borderRadius: Radius.md, padding: Spacing.md },
  reminderPreviewText: { fontSize: Typography.sm, color: Colors.primary, lineHeight: 20 },
  reminderInput: { borderWidth: 1.5, borderColor: Colors.border, borderRadius: Radius.md, paddingHorizontal: Spacing.md, paddingVertical: Platform.OS === 'ios' ? Spacing.md : Spacing.sm, fontSize: Typography.base, color: Colors.textPrimary, backgroundColor: Colors.surface },
  addReminderSaveBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary, borderRadius: Radius.lg, paddingVertical: Spacing.md + 2, gap: Spacing.sm, marginTop: Spacing.lg },
  addReminderSaveBtnText: { fontSize: Typography.base, fontWeight: Typography.bold, color: Colors.onPrimary },

  statusOption: { flexDirection: 'row', alignItems: 'center', paddingVertical: Spacing.md, paddingHorizontal: Spacing.base, borderRadius: Radius.md, marginBottom: 4, gap: Spacing.md },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  statusOptionText: { flex: 1, fontSize: Typography.base, color: Colors.textPrimary },

  galleryItem: { marginRight: CardLayout.rowGap, width: 84, alignSelf: 'stretch', position: 'relative' },
  galleryShareBtn: { position: 'absolute', top: Spacing.xs, right: Spacing.xs, width: 32, height: 32, borderRadius: Radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.whatsapp },
  galleryApprovedBadge: { position: 'absolute', top: Spacing.xs, left: Spacing.xs, width: 22, height: 22, borderRadius: Radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.whatsapp },
  approvedHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
  approvedBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: Colors.whatsapp, borderRadius: Radius.full, paddingHorizontal: Spacing.sm, paddingVertical: 4 },
  approvedBadgeText: { fontSize: Typography.xs, fontWeight: Typography.semibold, color: Colors.onPrimary },
  approvedImage: { width: '100%', height: 340, borderRadius: Radius.lg, backgroundColor: Colors.borderLight, marginTop: Spacing.sm },
  approvedActions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.md },
  approvedShareBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.sm, minHeight: 48, backgroundColor: Colors.whatsapp, borderRadius: Radius.lg, paddingVertical: Spacing.md },
  approvedShareText: { fontSize: Typography.base, fontWeight: Typography.semibold, color: Colors.onPrimary },
  galleryThumb: { width: 84, aspectRatio: CardLayout.mediaAspectRatio, borderRadius: Radius.md, backgroundColor: Colors.borderLight },
  galleryLabel: { fontSize: Typography.xs, lineHeight: CardLayout.subtitleLineHeight, minHeight: CardLayout.subtitleLineHeight * 2, color: Colors.textSecondary, marginTop: Spacing.xs, textAlign: 'center' },

  summarySheet: { maxHeight: '75%' },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: Spacing.sm, borderBottomWidth: 1, borderBottomColor: Colors.borderLight },
  summaryLabel: { fontSize: Typography.sm, color: Colors.textSecondary },
  summaryValue: { fontSize: Typography.sm, fontWeight: Typography.medium, color: Colors.textPrimary, maxWidth: '60%', textAlign: 'right' },
});

export default JobDetailScreen;
