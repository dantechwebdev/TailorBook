import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useStore } from '../../context/store';
import { Typography, Spacing, Radius, ScreenLayout } from '../../constants/theme';
import { BackIcon, PhoneIcon, BriefcasePlusIcon, SvgIcon, ChevronRightIcon } from '../../components/common/Icons';
import { Avatar, StatusBadge, EmptyState } from '../../components/common/UI';
import { ScreenHeader, CollapsibleSection, PrimaryBar } from '../../components/common/OptionsMenu';
import { formatPhone, formatDeliveryDate } from '../../utils/helpers';
import { Job } from '../../types';
import { getJobStatusConfig } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';

const CustomerDetailScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { customerId } = route.params;

  const { getCustomer, getJobsByCustomer, getMeasurementsByCustomer, deleteCustomer, jobs: allJobs, measurements: allMeasurements } = useStore();
  const { colors: Colors, shadow} = useTheme();

  const styles = useMemo(() => StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: Colors.background,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.base,
      paddingVertical: Spacing.md,
    },
    scroll: {
      paddingHorizontal: ScreenLayout.gutter,
    },
    profileCard: {
      marginBottom: ScreenLayout.sectionGap,
    },
    profileTop: {
      flexDirection: 'row',
      gap: Spacing.md,
      marginBottom: Spacing.lg,
    },
    profileInfo: {
      flex: 1,
      gap: 4,
    },
    contactRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.md,
      flexWrap: 'wrap',
      marginTop: 2,
    },
    phoneRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 44,
    },
    phoneText: {
      fontSize: Typography.base,
      color: Colors.primary,
      fontWeight: Typography.medium,
    },
    waBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 44,
      paddingHorizontal: Spacing.sm,
    },
    waBtnText: {
      fontSize: Typography.sm,
      color: Colors.whatsapp,
      fontWeight: Typography.semibold,
    },
    notesText: {
      fontSize: Typography.xs,
      color: Colors.textTertiary,
      lineHeight: 18,
      marginTop: 2,
    },
    statsRow: {
      flexDirection: 'row',
      paddingTop: Spacing.lg,
    },
    statDivider: {
      width: 1,
      backgroundColor: Colors.borderLight,
    },
    section: {
      marginBottom: ScreenLayout.sectionGap,
    },
    sectionHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: Spacing.md,
    },
    sectionTitle: {
      fontSize: Typography.sm,
      fontWeight: Typography.bold,
      letterSpacing: 0.8,
      textTransform: 'uppercase',
      color: Colors.textTertiary,
    },
    addMeasurementText: {
      fontSize: Typography.sm,
      color: Colors.primary,
      fontWeight: Typography.semibold,
    },
    measureRowHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.md,
    },
    jobList: {},
    jobRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: Spacing.md,
      minHeight: 64,
      gap: Spacing.md,
    },
    jobRowLeft: {
      flex: 1,
    },
    jobRowName: {
      fontSize: Typography.base,
      fontWeight: Typography.semibold,
      color: Colors.textPrimary,
    },
    jobRowDate: {
      fontSize: Typography.xs,
      color: Colors.textSecondary,
      marginTop: 2,
    },
  }), [Colors, shadow]);

  const customer = getCustomer(customerId);
  const jobs = useMemo(() => getJobsByCustomer(customerId), [customerId, allJobs]);
  const measurements = useMemo(() => getMeasurementsByCustomer(customerId), [customerId, allMeasurements]);

  if (!customer) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back" hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} style={{ minWidth: 44, minHeight: 44, justifyContent: 'center' }}>
            <BackIcon size={22} color={Colors.textPrimary} />
          </TouchableOpacity>
        </View>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: Colors.textSecondary }}>Customer not found.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const handleCall = () => {
    Linking.openURL(`tel:${customer.phone}`);
  };

  const handleWhatsApp = () => {
    const phone = customer.whatsappPhone || customer.phone;
    if (!phone) {
      Alert.alert('No phone number', 'This customer has no phone number saved.');
      return;
    }
    const clean = phone.replace(/[\s\-()]/g, '').replace(/^0/, '234').replace(/^\+/, '');
    Linking.openURL(`https://wa.me/${clean}`).catch(() => {
      Alert.alert('WhatsApp not available', 'Could not open WhatsApp.');
    });
  };

  const handleDelete = () => {
    Alert.alert(
      'Delete Customer',
      `Remove ${customer.name} and all their jobs? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await deleteCustomer(customerId);
            navigation.goBack();
          },
        },
      ]
    );
  };

  const activeJobs = jobs.filter((j) => j.status !== 'Delivered');
  const completedJobs = jobs.filter((j) => j.status === 'Delivered');

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title={customer.name}
        subtitle={`${formatPhone(customer.phone)} · ${jobs.length} job${jobs.length !== 1 ? 's' : ''}${activeJobs.length ? ` · ${activeJobs.length} active` : ''}`}
        onBack={() => navigation.goBack()}
        backLabel="Back to customers"
        menuTitle={customer.name}
        menuActions={[
          { label: 'Edit customer', icon: 'create-outline', onPress: () => navigation.navigate('CustomerEdit', { customerId }) },
          { label: 'Call', hint: formatPhone(customer.phone), icon: 'call-outline', onPress: handleCall },
          { label: 'WhatsApp', icon: 'logo-whatsapp', onPress: handleWhatsApp },
          { label: 'Add measurements', icon: 'ruler-outline', onPress: () => navigation.navigate('MeasurementForm', { customerId, jobId: undefined }) },
          { label: 'AI Studio', hint: `Make design samples for ${customer.name.split(' ')[0]}`, icon: 'sparkles-outline', onPress: () => navigation.navigate('TailorStudioScreen', { customerId }) },
          { label: 'Go home', icon: 'list-outline', onPress: () => navigation.navigate('HomeTab') },
          { label: 'Delete customer', hint: 'Removes them and all their jobs', icon: 'trash-outline', destructive: true, onPress: handleDelete },
        ]}
      />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {/* ─── Profile Card ─── */}
        <View style={styles.profileCard}>
          <View style={styles.profileTop}>
            <Avatar name={customer.name} size={68} />
            <View style={styles.profileInfo}>
              <View style={styles.contactRow}>
              <TouchableOpacity onPress={handleCall} style={styles.phoneRow} accessibilityRole="button" accessibilityLabel={`Call ${customer.name}`} >
                <PhoneIcon size={14} color={Colors.primary} />
                <Text style={styles.phoneText}>{formatPhone(customer.phone)}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleWhatsApp} style={styles.waBtn} accessibilityRole="button" accessibilityLabel={`WhatsApp ${customer.name}`}>
                <SvgIcon name="logo-whatsapp" size={13} color={Colors.whatsapp} />
                <Text style={styles.waBtnText}>WhatsApp</Text>
              </TouchableOpacity>
            </View>
              {customer.notes ? (
                <Text style={styles.notesText} numberOfLines={2}>{customer.notes}</Text>
              ) : null}
            </View>
          </View>

          {/* Stats */}
          <View style={styles.statsRow}>
            <StatItem label="Total Jobs" value={String(jobs.length)} Colors={Colors} />
            <View style={styles.statDivider} />
            <StatItem label="Active" value={String(activeJobs.length)} color={Colors.primary} Colors={Colors} />
            <View style={styles.statDivider} />
            <StatItem label="Delivered" value={String(completedJobs.length)} color={Colors.ready} Colors={Colors} />
          </View>
        </View>

        {/* ─── Active Jobs ─── */}
        {activeJobs.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Active jobs</Text>
            <View style={styles.jobList}>
              {activeJobs.map((job, idx) => (
                <JobRow
                  key={job.id}
                  job={job}
                  last={idx === activeJobs.length - 1}
                  onPress={() => navigation.navigate('JobDetail', { jobId: job.id })}
                  styles={styles}
                  Colors={Colors}
                />
              ))}
            </View>
          </View>
        )}

        {/* ─── Measurements ─── */}
        {measurements.length > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Measurements</Text>
              <TouchableOpacity
                onPress={() => navigation.navigate('MeasurementForm', { customerId, jobId: undefined })}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Add measurements"
                style={{ minHeight: 44, justifyContent: 'center' }}
              >
                <Text style={styles.addMeasurementText}>Add</Text>
              </TouchableOpacity>
            </View>
            {measurements.map((m) => (
              <TouchableOpacity
                key={m.id}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={`Edit ${m.label || m.template} measurements`}
                onPress={() => navigation.navigate('MeasurementForm', {
                  customerId,
                  jobId: undefined,
                  existingMeasurementId: m.id,
                })}
                style={{ paddingVertical: Spacing.md, borderBottomWidth: 1, borderBottomColor: Colors.borderLight }}
              >
                <View>
                  <View style={styles.measureRowHeader}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: Typography.semibold, color: Colors.textPrimary }}>
                        {m.label || m.template}
                      </Text>
                      <Text style={{ fontSize: Typography.xs, color: Colors.textTertiary, marginTop: 2 }}>
                        {Object.keys(m.data).length} fields · {new Date(m.createdAt).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}
                      </Text>
                    </View>
                    <ChevronRightIcon size={16} color={Colors.textTertiary} />
                  </View>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* ─── Delivered Jobs ─── */}
        {completedJobs.length > 0 && (
          <CollapsibleSection title="Delivered" subtitle={`${completedJobs.length} finished job${completedJobs.length !== 1 ? 's' : ''}`} icon="checkmark-done-outline" style={styles.section}>
            <View style={styles.jobList}>
              {completedJobs.map((job, idx) => (
                <JobRow
                  key={job.id}
                  job={job}
                  last={idx === completedJobs.length - 1}
                  onPress={() => navigation.navigate('JobDetail', { jobId: job.id })}
                  styles={styles}
                  Colors={Colors}
                />
              ))}
            </View>
          </CollapsibleSection>
        )}

        {jobs.length === 0 && (
          <EmptyState
            icon={<BriefcasePlusIcon size={32} color={Colors.primary} />}
            title="No jobs yet"
            subtitle={`Start ${customer.name.split(' ')[0]}'s first order when you're ready.`}
            action={{
              label: 'New job',
              onPress: () => navigation.navigate('JobsStack', {
                screen: 'NewOrderFlow',
                params: { customerId },
              }),
            }}
          />
        )}

        <View style={{ height: Spacing.xl }} />
      </ScrollView>
      <PrimaryBar
        label={`New job for ${customer.name.split(' ')[0]}`}
        icon="add-outline"
        onPress={() => navigation.navigate('JobsStack', { screen: 'NewOrderFlow', params: { customerId } })}
      />
    </SafeAreaView>
  );
};

const StatItem: React.FC<{ label: string; value: string; color?: string; Colors: any }> = ({
  label,
  value,
  color,
  Colors,
}) => (
  <View style={{ alignItems: 'center', flex: 1 }}>
    <Text style={{ fontSize: Typography.xl, fontWeight: Typography.bold, color: color ?? Colors.textPrimary }}>{value}</Text>
    <Text style={{ fontSize: Typography.xs, color: Colors.textTertiary, marginTop: 2 }}>{label}</Text>
  </View>
);

const JobRow: React.FC<{ job: Job; last: boolean; onPress: () => void; styles: any; Colors: any }> = ({
  job,
  last,
  onPress,
  styles,
  Colors,
}) => {
  // Derived from the live palette passed down as a prop — never stale.
  const config = getJobStatusConfig(Colors)[job.status];
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={`${job.outfitType}, ${config.label}, due ${formatDeliveryDate(job.deliveryDate)}`}
      style={[
        styles.jobRow,
        !last && { borderBottomWidth: 1, borderBottomColor: Colors.borderLight },
      ]}
    >
      <View style={styles.jobRowLeft}>
        <Text style={styles.jobRowName}>{job.outfitType}</Text>
        <Text style={styles.jobRowDate}>Due: {formatDeliveryDate(job.deliveryDate)}</Text>
      </View>
      <StatusBadge status={job.status} size="sm" />
    </TouchableOpacity>
  );
};

export default CustomerDetailScreen;
