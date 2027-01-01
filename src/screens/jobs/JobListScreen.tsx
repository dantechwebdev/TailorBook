import React, { useState, useMemo, useEffect, useRef } from 'react';
import { View, Text, FlatList, TouchableOpacity, StyleSheet, TextInput, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, DrawerActions, useRoute } from '@react-navigation/native';
import { useStore } from '../../context/store';
import { Typography, Spacing, Radius, ScreenLayout } from '../../constants/theme';
import { SearchIcon, JobsIcon, MenuIcon, ChevronDownIcon } from '../../components/common/Icons';
import { FloatingPrimary, OptionsMenu } from '../../components/common/OptionsMenu';
import { Avatar, Chip, EmptyState } from '../../components/common/UI';
import { formatNaira } from '../../utils/helpers';
import { Job } from '../../types';
import { useTheme } from '../../context/ThemeContext';
import {
  BOOST_OPTIONS, BoostFrequency, activeBoosts, boostLabel, composeDelivery, dayKey,
  deliveryDayLabel, deliveryTimeChoiceOf, deliveryTimeLabel, isPendingJob, jobDisplayState, pauseUntilFromDays,
  parseDeliveryDateTime, sortByDelivery, DELIVERY_TIME_OPTIONS, DeliveryTimeChoice,
} from '../../utils/jobModel';
import { buildDirectChatUrl } from '../../utils/whatsapp';

type Filter = 'Pending' | 'Ready' | 'Delivered' | 'All';
const FILTERS: Filter[] = ['Pending', 'Ready', 'Delivered', 'All'];
const DATE_SHIFTS = [
  { label: 'Today', days: null as number | null },
  { label: 'Tomorrow', days: 1 },
  { label: '+3 days', days: 3 },
  { label: '+1 week', days: 7 },
];

const JobListScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { jobs, settings, saveSettings, updateJob, updateJobStatus } = useStore();
  const currency = settings?.currency || '₦';
  const { colors: Colors, isDark } = useTheme();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('Pending');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const listRef = useRef<FlatList<Job>>(null);
  const boosts = useMemo(() => activeBoosts(settings.jobBoosts), [settings.jobBoosts]);

  useEffect(() => {
    const id = route.params?.expandJobId;
    if (id) { setFilter('All'); setExpandedId(id); }
  }, [route.params?.expandJobId]);

  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    header: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: ScreenLayout.gutter, paddingTop: ScreenLayout.headerTop, paddingBottom: Spacing.md, gap: Spacing.sm },
    headerTitle: { fontSize: ScreenLayout.titleSize, lineHeight: ScreenLayout.titleLineHeight, fontWeight: Typography.extrabold, letterSpacing: -0.4, color: Colors.textPrimary },
    headerSub: { fontSize: Typography.base, color: Colors.textSecondary, marginTop: 2 },
    searchWrap: { flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.surface, borderRadius: Radius.full, marginHorizontal: ScreenLayout.gutter, marginBottom: Spacing.md, paddingHorizontal: Spacing.base, minHeight: 52, gap: Spacing.sm },
    searchInput: { flex: 1, fontSize: Typography.base, color: Colors.textPrimary, padding: 0 },
    filterList: { paddingHorizontal: ScreenLayout.gutter, gap: Spacing.sm, paddingBottom: Spacing.sm, alignItems: 'center' },
    list: { paddingHorizontal: ScreenLayout.gutter, paddingBottom: 160, gap: Spacing.md },
    card: { backgroundColor: Colors.surface, borderRadius: Radius.lg, padding: Spacing.base, borderWidth: 1, borderColor: Colors.borderLight },
    cardTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 56 },
    jobName: { fontSize: Typography.base, fontWeight: Typography.semibold, color: Colors.textPrimary },
    meta: { fontSize: Typography.sm, color: Colors.textSecondary, marginTop: 2 },
    alertPill: { fontSize: Typography.xs, fontWeight: Typography.semibold, color: Colors.primary },
    overdue: { color: Colors.overdue, fontWeight: Typography.semibold },
    expanded: { marginTop: Spacing.md, gap: Spacing.md, borderTopWidth: 1, borderTopColor: Colors.borderLight, paddingTop: Spacing.md },
    row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 32 },
    label: { fontSize: Typography.sm, color: Colors.textSecondary },
    value: { fontSize: Typography.base, fontWeight: Typography.semibold, color: Colors.textPrimary },
    sectionLabel: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: Colors.textPrimary },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
    primaryBtn: { minHeight: 52, borderRadius: Radius.full, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
    primaryBtnText: { color: Colors.onPrimary, fontSize: Typography.base, fontWeight: Typography.bold },
    quietBtn: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
    quietBtnText: { fontSize: Typography.base, fontWeight: Typography.semibold, color: Colors.primary },
  }), [Colors]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = jobs.filter((j) => {
      const state = jobDisplayState(j.status);
      const matchesFilter = filter === 'All' || (filter === 'Pending' ? isPendingJob(j.status) : state === filter);
      const matchesSearch = !q || [j.customerName, j.outfitType, j.fabric || '', j.notes || '']
        .some((v) => v.toLowerCase().includes(q));
      return matchesFilter && matchesSearch;
    });
    return sortByDelivery(list);
  }, [jobs, search, filter]);

  const pendingCount = jobs.filter((j) => isPendingJob(j.status)).length;

  // Notification tap: bring the expanded job on screen, not just open it
  // somewhere down the list.
  useEffect(() => {
    const id = route.params?.expandJobId;
    if (!id) return;
    const index = visible.findIndex((j) => j.id === id);
    if (index < 0) return;
    const timer = setTimeout(() => {
      listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.1 });
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.params?.expandJobId, visible.length]);

  const setBoost = async (job: Job, frequency: BoostFrequency | null) => {
    const next = { ...boosts };
    if (frequency) next[job.id] = { date: dayKey(new Date()), frequency };
    else delete next[job.id];
    await saveSettings({ jobBoosts: JSON.stringify(next) });
  };

  const adjustDelivery = async (job: Job, patch: { shiftDays?: number; toToday?: boolean; choice?: DeliveryTimeChoice; type?: 'pickup' | 'waybill' }) => {
    const current = parseDeliveryDateTime(job.deliveryDate);
    const target = patch.toToday ? new Date() : new Date(current);
    if (patch.shiftDays) target.setDate(target.getDate() + patch.shiftDays);
    const dateOnly = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;
    const choice = patch.choice ?? deliveryTimeChoiceOf(job.deliveryDate);
    await updateJob({
      ...job,
      deliveryDate: composeDelivery(dateOnly, choice, current.getHours()),
      deliveryType: patch.type ?? job.deliveryType,
    });
  };

  const renderItem = ({ item }: { item: Job }) => {
    const expanded = expandedId === item.id;
    const state = jobDisplayState(item.status);
    const boost = boosts[item.id];
    const overdue = isPendingJob(item.status) && parseDeliveryDateTime(item.deliveryDate).getTime() < Date.now();
    const registered = new Date(item.createdAt).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
    return (
      <View style={styles.card}>
        <TouchableOpacity
          onPress={() => setExpandedId(expanded ? null : item.id)}
          activeOpacity={0.8} accessibilityRole="button" accessibilityState={{ expanded }}
          accessibilityLabel={`${item.customerName}'s ${item.outfitType}, delivery ${deliveryDayLabel(item.deliveryDate)} ${deliveryTimeLabel(item.deliveryDate)}`}
          style={styles.cardTop}
        >
          <Avatar name={item.customerName} size={44} />
          <View style={{ flex: 1 }}>
            <Text style={styles.jobName} numberOfLines={1}>{item.customerName}'s {item.outfitType}</Text>
            <Text style={[styles.meta, overdue && styles.overdue]} numberOfLines={1}>
              Registered {registered} · Due {deliveryDayLabel(item.deliveryDate).replace(' · overdue','')} {deliveryTimeLabel(item.deliveryDate).split(' · ').pop()}
            </Text>
            <Text style={styles.meta} numberOfLines={1}>
              {item.deliveryType === 'waybill' ? 'Waybill' : 'Pickup'} · {state}
              {isPendingJob(item.status) ? ` · ${boost ? `${boostLabel(boost.frequency)} today` : 'Daily alert'}` : ''}
            </Text>
          </View>
          <ChevronDownIcon size={18} color={Colors.textTertiary} />
        </TouchableOpacity>

        {expanded && (
          <View style={styles.expanded}>
            <View style={styles.row}><Text style={styles.label}>Balance</Text><Text style={styles.value}>{formatNaira(item.balance, currency)}</Text></View>
            {!!item.fabric && <View style={styles.row}><Text style={styles.label}>Fabric</Text><Text style={styles.value}>{item.fabric}</Text></View>}
            {!!item.notes && <Text style={styles.meta}>{item.notes}</Text>}

            {isPendingJob(item.status) && (
              <>
                <Text style={styles.sectionLabel}>Alert me about this job today</Text>
                <View style={styles.chips}>
                  <Chip label="Daily only" selected={!boost} onPress={() => setBoost(item, null)} />
                  {BOOST_OPTIONS.map((o) => (
                    <Chip key={o.key} label={o.label} selected={boost?.frequency === o.key} onPress={() => setBoost(item, o.key)} />
                  ))}
                </View>
                <Text style={styles.sectionLabel}>Adjust delivery</Text>
                <View style={styles.chips}>
                  {DATE_SHIFTS.map((s) => (
                    <Chip key={s.label} label={s.label} selected={false} onPress={() => adjustDelivery(item, s.days === null ? { toToday: true } : { shiftDays: s.days })} />
                  ))}
                </View>
                <View style={styles.chips}>
                  {DELIVERY_TIME_OPTIONS.filter((o) => o.key !== 'exact').map((o) => (
                    <Chip key={o.key} label={o.label} selected={deliveryTimeChoiceOf(item.deliveryDate) === o.key}
                      onPress={() => adjustDelivery(item, { choice: o.key })} />
                  ))}
                  <Chip label="Pickup" selected={item.deliveryType === 'pickup'} onPress={() => adjustDelivery(item, { type: 'pickup' })} />
                  <Chip label="Waybill" selected={item.deliveryType === 'waybill'} onPress={() => adjustDelivery(item, { type: 'waybill' })} />
                </View>
                <TouchableOpacity style={styles.primaryBtn} accessibilityRole="button"
                  onPress={() => updateJobStatus(item.id, 'Ready')}>
                  <Text style={styles.primaryBtnText}>Work done</Text>
                </TouchableOpacity>
                {state === 'Pending' && (
                  <TouchableOpacity style={styles.quietBtn} accessibilityRole="button"
                    onPress={() => updateJobStatus(item.id, 'Cutting')}>
                    <Text style={styles.quietBtnText}>Started</Text>
                  </TouchableOpacity>
                )}
              </>
            )}
            {state === 'Ready' && (
              <TouchableOpacity style={styles.primaryBtn} accessibilityRole="button"
                onPress={() => updateJobStatus(item.id, 'Delivered')}>
                <Text style={styles.primaryBtnText}>Delivered</Text>
              </TouchableOpacity>
            )}
            {!!item.customerPhone && (
              <TouchableOpacity style={styles.quietBtn} accessibilityRole="button"
                onPress={() => Linking.openURL(buildDirectChatUrl(item.customerPhone!))}>
                <Text style={styles.quietBtnText}>Message {item.customerName.split(' ')[0]} on WhatsApp</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.quietBtn} accessibilityRole="button"
              onPress={() => navigation.navigate('JobDetail', { jobId: item.id })}>
              <Text style={styles.quietBtnText}>Full details</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
          accessibilityRole="button" accessibilityLabel="Open menu"
          style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -Spacing.sm, marginTop: 2 }}>
          <MenuIcon size={22} color={Colors.textPrimary} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle} accessibilityRole="header">Jobs</Text>
          <Text style={styles.headerSub}>{pendingCount} pending · in delivery order</Text>
        </View>
        <OptionsMenu title="Jobs" accessibilityLabel="Jobs options"
          style={{ marginRight: -Spacing.sm, marginTop: 2 }}
          actions={[
            { label: 'New job', icon: 'add-outline', onPress: () => navigation.navigate('NewOrderFlow', {}) },
            { label: settings.dailyReminderEnabled === '0' ? 'Turn daily alert on' : 'Turn daily alert off', icon: 'notifications-outline',
              onPress: () => saveSettings({ dailyReminderEnabled: settings.dailyReminderEnabled === '0' ? '1' : '0' }) },
            { label: 'Pause 2 days', icon: 'time-outline', onPress: () => saveSettings({ dailyReminderPauseUntil: pauseUntilFromDays(2) }) },
            { label: 'Pause 3 days', icon: 'time-outline', onPress: () => saveSettings({ dailyReminderPauseUntil: pauseUntilFromDays(3) }) },
            { label: 'Pause 1 week', icon: 'time-outline', onPress: () => saveSettings({ dailyReminderPauseUntil: pauseUntilFromDays(7) }) },
            ...(settings.dailyReminderPauseUntil ? [{ label: 'Resume daily alert', icon: 'refresh-outline', onPress: () => saveSettings({ dailyReminderPauseUntil: '' }) }] : []),
          ]} />
      </View>
      <View style={styles.searchWrap}>
        <SearchIcon size={18} color={Colors.textTertiary} />
        <TextInput keyboardAppearance={isDark ? 'dark' : 'light'} selectionColor={Colors.primary}
          value={search} onChangeText={setSearch} placeholder="Search jobs"
          accessibilityLabel="Search jobs" placeholderTextColor={Colors.textTertiary}
          style={styles.searchInput} autoCapitalize="words" clearButtonMode="while-editing" />
      </View>
      <FlatList horizontal showsHorizontalScrollIndicator={false} data={FILTERS}
        keyExtractor={(i) => i} contentContainerStyle={styles.filterList}
        renderItem={({ item }) => <Chip label={item} selected={filter === item} onPress={() => setFilter(item)} />} />
      <FlatList ref={listRef} data={visible} keyExtractor={(i) => i.id} renderItem={renderItem}
        onScrollToIndexFailed={(info) => listRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: true })}
        contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <EmptyState icon={<JobsIcon size={32} color={Colors.primary} />}
            title={search ? 'No jobs found' : filter === 'Pending' ? 'No pending jobs' : `No ${filter.toLowerCase()} jobs`}
            subtitle={search ? 'Try a different search.' : 'New jobs land here, in delivery order.'}
            action={!search && filter === 'Pending' ? { label: 'New job', onPress: () => navigation.navigate('NewOrderFlow', {}) } : undefined} />
        } />
      {/* Hidden while a job is expanded: the floating pill would sit on
          top of the Adjust delivery chips. New job stays in the header
          options above, so nobody is stranded. */}
      {!expandedId && (
        <FloatingPrimary label="New job" onPress={() => navigation.navigate('NewOrderFlow', {})} />
      )}
    </SafeAreaView>
  );
};

export default JobListScreen;
