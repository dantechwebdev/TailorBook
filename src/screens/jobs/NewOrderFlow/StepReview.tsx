import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Typography, Spacing, Radius, ScreenLayout } from '../../../constants/theme';
import { computeBalance, formatMoney } from '../../../utils/money';
import { attachableMeasurementId } from '../../../utils/garmentLogic';
import { useTheme } from '../../../context/ThemeContext';
import { useStore } from '../../../context/store';
import { OrderDraft } from './index';
import { Job } from '../../../types';
import { format } from 'date-fns';
import { composeDelivery, deliveryTimeLabel } from '../../../utils/jobModel';

interface Props {
  draft: OrderDraft;
  onChange: (patch: Partial<OrderDraft>) => void;
  onDone: (job: Job) => void;
  onEditStep?: (step: number) => void;
}

function formatDate(iso: string): string {
  if (!iso) return '—';
  try { return format(new Date(iso), 'EEE, d MMM yyyy'); } catch { return iso; }
}

const StepReview: React.FC<Props> = ({ draft, onDone, onEditStep }) => {
  const { addCustomer, addJob, addMeasurement, settings, saveSettings, measurements } = useStore();
  const currency = settings?.currency || '₦';
  const { colors: Colors, shadow} = useTheme();
  const [isCreating, setIsCreating] = useState(false);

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
    card: {
      marginHorizontal: ScreenLayout.gutter,
    },
    reviewSection: { marginBottom: Spacing.lg },
    reviewSectionTitle: {
      fontSize: Typography.sm,
      fontWeight: Typography.bold,
      color: Colors.textTertiary,
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      marginBottom: Spacing.sm,
    },
    reviewRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: 5,
    },
    reviewLabel: { fontSize: Typography.sm, color: Colors.textSecondary },
    reviewValue: {
      fontSize: Typography.sm,
      fontWeight: Typography.semibold,
      color: Colors.textPrimary,
      textAlign: 'right',
      flex: 1,
      marginLeft: Spacing.md,
    },
    newBadge: {
      marginTop: 6,
      backgroundColor: Colors.primaryFaint,
      borderRadius: Radius.sm,
      paddingHorizontal: Spacing.sm,
      paddingVertical: 4,
      alignSelf: 'flex-start',
    },
    newBadgeText: { fontSize: Typography.xs, color: Colors.primary, fontWeight: Typography.medium },
    divider: { height: 1, backgroundColor: Colors.borderLight, marginVertical: Spacing.md },
    notesText: { fontSize: Typography.sm, color: Colors.textSecondary, lineHeight: 20 },
    footer: {
      paddingHorizontal: ScreenLayout.gutter,
      paddingTop: Spacing.xl,
      paddingBottom: Spacing.xxl,
      alignItems: 'center',
    },
    createBtn: {
      width: '100%',
      backgroundColor: Colors.primary,
      minHeight: ScreenLayout.primaryMinHeight,
      justifyContent: 'center',
      borderRadius: Radius.lg,
      alignItems: 'center',
      ...shadow.md,
    },
    createBtnLoading: { opacity: 0.7 },
    createBtnText: {
      fontSize: Typography.lg,
      fontWeight: Typography.bold,
      color: Colors.onPrimary,
      letterSpacing: 0.3,
    },
    footerHint: {
      fontSize: Typography.xs,
      color: Colors.textTertiary,
      marginTop: Spacing.md,
      textAlign: 'center',
    },
  }), [Colors, shadow]);

  const customerName = draft.isNewCustomer
    ? draft.newCustomerName
    : draft.customer?.name || '—';
  const customerPhone = draft.isNewCustomer
    ? draft.newCustomerPhone
    : draft.customer?.phone || '';

  const price = parseFloat(draft.price.replace(/,/g, '')) || 0;
  const deposit = parseFloat(draft.deposit.replace(/,/g, '')) || 0;
  const balance = computeBalance(price, deposit);

  const hasMeasurements = !!(draft.measurementId || draft.draftMeasurement);
  const photoCount = draft.photoUris?.length || 0;

  const handleCreate = async () => {
    setIsCreating(true);
    try {
      let resolvedCustomer = draft.customer;

      if (draft.isNewCustomer) {
        resolvedCustomer = await addCustomer({
          name: draft.newCustomerName,
          phone: draft.newCustomerPhone,
          notes: '',
        });
      }

      if (!resolvedCustomer) {
        Alert.alert('Error', 'Customer not found. Please go back and select a customer.');
        setIsCreating(false);
        return;
      }

      // Never attach another customer's saved set, even if the draft went stale.
      let resolvedMeasurementId = attachableMeasurementId(
        draft.measurementId || undefined, resolvedCustomer.id, measurements);
      if (!resolvedMeasurementId && draft.draftMeasurement) {
        const m = await addMeasurement({
          customerId: resolvedCustomer.id,
          template: draft.draftMeasurement.template,
          data: draft.draftMeasurement.data,
          label: draft.draftMeasurement.label,
        });
        resolvedMeasurementId = m.id;
      }

      const job = await addJob({
        customerId: resolvedCustomer.id,
        customerName: resolvedCustomer.name,
        customerPhone: resolvedCustomer.phone,
        outfitType: draft.outfitType as any,
        style: draft.style || undefined,
        fabric: draft.fabric || undefined,
        deliveryDate: composeDelivery(draft.deliveryDate, draft.deliveryTimeChoice, draft.deliveryExactHour),
        deliveryType: draft.deliveryType,
        deliveryAddress: draft.deliveryAddress || undefined,
        price,
        deposit,
        balance,
        status: 'Pending',
        measurementId: resolvedMeasurementId,
        photoUris: draft.photoUris?.length ? draft.photoUris : undefined,
        notes: draft.notes || undefined,
      });


      onDone(job);
    } catch (err) {
      Alert.alert('Error', 'Failed to create job. Please try again.');
      setIsCreating(false);
    }
  };

  // ─── Sub-components ───────────────────────────────────────────────────────────

  const ReviewSection: React.FC<{ title: string; step: number; children: React.ReactNode }> = ({ title, step, children }) => (
    <View style={styles.reviewSection}>
      <TouchableOpacity
        onPress={() => onEditStep?.(step)}
        disabled={!onEditStep}
        accessibilityRole="button"
        accessibilityLabel={`Edit ${title}`}
        style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44 }}
      >
        <Text style={styles.reviewSectionTitle}>{title}</Text>
        {onEditStep ? <Text style={{ fontSize: Typography.sm, fontWeight: Typography.semibold, color: Colors.primary }}>Edit</Text> : null}
      </TouchableOpacity>
      {children}
    </View>
  );

  const ReviewRow: React.FC<{
    label: string;
    value: string;
    valueColor?: string;
    bold?: boolean;
  }> = ({ label, value, valueColor = Colors.textPrimary, bold }) => (
    <View style={styles.reviewRow}>
      <Text style={styles.reviewLabel}>{label}</Text>
      <Text
        style={[
          styles.reviewValue,
          { color: valueColor },
          bold && { fontWeight: Typography.bold, fontSize: Typography.md },
        ]}
      >
        {value}
      </Text>
    </View>
  );

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.promptBlock}>
        <Text style={styles.question}>Check the job</Text>
        <Text style={styles.subtitle}>Tap Edit on anything that needs changing.</Text>
      </View>

      {/* ─── Summary Card ─── */}
      <View style={styles.card}>
        <ReviewSection title="Customer" step={0}>
          <ReviewRow label="Name" value={customerName} />
          {customerPhone ? <ReviewRow label="Phone" value={customerPhone} /> : null}
          {draft.isNewCustomer && (
            <View style={styles.newBadge}>
              <Text style={styles.newBadgeText}>New customer — will be saved</Text>
            </View>
          )}
        </ReviewSection>

        <View style={styles.divider} />

        <ReviewSection title="Garment" step={1}>
          <ReviewRow label="Type" value={draft.outfitType || '—'} />
          {draft.style ? <ReviewRow label="Style" value={draft.style} /> : null}
          {draft.fabric ? <ReviewRow label="Fabric" value={draft.fabric} /> : null}
          <ReviewRow
            label="Photos"
            value={photoCount > 0 ? `${photoCount} photo${photoCount > 1 ? 's' : ''} attached` : 'None'}
            valueColor={photoCount > 0 ? Colors.ready : Colors.textTertiary}
          />
        </ReviewSection>

        <View style={styles.divider} />

        <ReviewSection title="Measurements" step={2}>
          {hasMeasurements ? (
            <ReviewRow
              label="Status"
              value={draft.draftMeasurement ? `Recorded (${draft.draftMeasurement.label})` : 'Selected from saved'}
              valueColor={Colors.ready}
            />
          ) : (
            <ReviewRow label="Status" value="Not recorded — add later" valueColor={Colors.textTertiary} />
          )}
        </ReviewSection>

        <View style={styles.divider} />

        <ReviewSection title="Delivery" step={4}>
          <ReviewRow label="Due date" value={formatDate(draft.deliveryDate)} />
          <ReviewRow
            label="Method"
            value={draft.deliveryType === 'waybill' ? 'Waybill' : 'Pickup from shop'}
          />
          {draft.deliveryType === 'waybill' && draft.deliveryAddress ? (
            <ReviewRow label="Destination" value={draft.deliveryAddress} />
          ) : null}
          <ReviewRow
            label="Delivery time"
            value={deliveryTimeLabel(composeDelivery(draft.deliveryDate, draft.deliveryTimeChoice, draft.deliveryExactHour))}
          />
        </ReviewSection>

        <View style={styles.divider} />

        <ReviewSection title="Payment" step={5}>
          <ReviewRow label="Total price" value={formatMoney(price, currency)} />
          <ReviewRow label="Deposit" value={formatMoney(deposit, currency)} valueColor={Colors.ready} />
          <View style={styles.divider} />
          <ReviewRow
            label="Balance due"
            value={formatMoney(balance, currency)}
            valueColor={balance > 0 ? Colors.overdue : Colors.ready}
            bold
          />
        </ReviewSection>

        {draft.notes ? (
          <>
            <View style={styles.divider} />
            <ReviewSection title="Notes" step={1}>
              <Text style={styles.notesText}>{draft.notes}</Text>
            </ReviewSection>
          </>
        ) : null}
      </View>

      {/* ─── Create Button ─── */}
      <View style={styles.footer}>
        <TouchableOpacity
          onPress={handleCreate}
          disabled={isCreating}
          accessibilityRole="button"
          accessibilityLabel="Create job"
          accessibilityState={{ disabled: isCreating, busy: isCreating }}
          activeOpacity={0.88}
          style={[styles.createBtn, isCreating && styles.createBtnLoading]}
        >
          {isCreating ? (
            <ActivityIndicator color={Colors.onPrimary} />
          ) : (
            <Text style={styles.createBtnText}>Create job</Text>
          )}
        </TouchableOpacity>
        <Text style={styles.footerHint}>The job will appear in your Jobs list straight away.</Text>
      </View>
    </ScrollView>
  );
};

export default StepReview;
