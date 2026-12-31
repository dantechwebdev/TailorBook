import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, DrawerActions } from '@react-navigation/native';
import { useStore } from '../../context/store';
import { Typography, Spacing, Radius, JOB_STATUSES, CardLayout, ScreenLayout } from '../../constants/theme';
import { SearchIcon, JobsIcon, ChevronRightIcon, MenuIcon } from '../../components/common/Icons';
import { OptionsMenu, FloatingPrimary } from '../../components/common/OptionsMenu';
import { Avatar, StatusBadge, Chip, EmptyState } from '../../components/common/UI';
import { formatDeliveryDate, getDeliveryUrgency } from '../../utils/helpers';
import { Job, JobStatus } from '../../types';
import { useTheme } from '../../context/ThemeContext';

type SortKey = 'urgency' | 'date_asc' | 'date_desc' | 'name_asc';

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'urgency',   label: 'Urgency (overdue first)' },
  { key: 'date_asc',  label: 'Delivery date ↑ (earliest)' },
  { key: 'date_desc', label: 'Delivery date ↓ (latest)' },
  { key: 'name_asc',  label: 'Customer name A–Z' },
];

const URGENCY_ORDER = { overdue: 0, today: 1, soon: 2, normal: 3 } as const;

function sortJobs(jobs: Job[], key: SortKey): Job[] {
  const list = [...jobs];
  switch (key) {
    case 'urgency':
      return list.sort((a, b) => {
        const ua = URGENCY_ORDER[getDeliveryUrgency(a.deliveryDate)];
        const ub = URGENCY_ORDER[getDeliveryUrgency(b.deliveryDate)];
        if (ua !== ub) return ua - ub;
        return a.deliveryDate.localeCompare(b.deliveryDate);
      });
    case 'date_asc':
      return list.sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
    case 'date_desc':
      return list.sort((a, b) => b.deliveryDate.localeCompare(a.deliveryDate));
    case 'name_asc':
      return list.sort((a, b) => a.customerName.localeCompare(b.customerName));
  }
}

const JobListScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { jobs } = useStore();
  const { colors: Colors, shadow, isDark } = useTheme();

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
    headerTitle: {
      fontSize: ScreenLayout.titleSize,
      lineHeight: ScreenLayout.titleLineHeight,
      fontWeight: Typography.extrabold,
      letterSpacing: -0.4,
      color: Colors.textPrimary,
    },
    headerSub: { fontSize: Typography.base, color: Colors.textSecondary, marginTop: 2 },
    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: Colors.surface,
      borderRadius: Radius.full,
      marginHorizontal: ScreenLayout.gutter,
      marginBottom: Spacing.md,
      paddingHorizontal: Spacing.base,
      minHeight: 52,
      gap: Spacing.sm,
    },
    searchInput: {
      flex: 1,
      fontSize: Typography.base,
      color: Colors.textPrimary,
      padding: 0,
    },
    filtersRow: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 52,
      marginBottom: Spacing.sm,
    },
    filterScroll: { flex: 1 },
    filterList: {
      paddingHorizontal: ScreenLayout.gutter,
      gap: Spacing.sm,
    },
    list: {
      paddingHorizontal: ScreenLayout.gutter,
      paddingBottom: 160,
      flexGrow: 1,
    },
    jobCard: {
      // A row, not a card: hairline rhythm, content carries the screen.
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 76,
      paddingVertical: Spacing.md,
      gap: Spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: Colors.borderLight,
    },
    jobInfo: { flex: 1, gap: 3, justifyContent: 'center' },
    jobRight: { minWidth: 84, alignItems: 'flex-end', justifyContent: 'center', gap: Spacing.xs },
    jobName: {
      fontSize: Typography.base, lineHeight: CardLayout.titleLineHeight,
      fontWeight: Typography.semibold,
      color: Colors.textPrimary,
    },
    jobDate: {
      fontSize: Typography.xs, lineHeight: CardLayout.subtitleLineHeight,
      color: Colors.textSecondary,
      fontWeight: Typography.medium,
    },
  }), [Colors, shadow]);

  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<JobStatus | 'All'>('All');
  const [sortKey, setSortKey] = useState<SortKey>('urgency');

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();

    let list = jobs.filter((j) => {
      const matchesSearch =
        !q ||
        j.customerName.toLowerCase().includes(q) ||
        j.outfitType.toLowerCase().includes(q) ||
        (j.fabric || '').toLowerCase().includes(q) ||
        (j.style || '').toLowerCase().includes(q) ||
        (j.notes || '').toLowerCase().includes(q) ||
        j.status.toLowerCase().includes(q);

      const matchesStatus = filterStatus === 'All' || j.status === filterStatus;

      return matchesSearch && matchesStatus;
    });

    return sortJobs(list, sortKey);
  }, [jobs, search, filterStatus, sortKey]);

  const currentSortLabel = SORT_OPTIONS.find((o) => o.key === sortKey)?.label ?? '';

  const renderItem = ({ item }: { item: Job }) => {
    const urgency = getDeliveryUrgency(item.deliveryDate);
    return (
      <TouchableOpacity
        onPress={() => navigation.navigate('JobDetail', { jobId: item.id })}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`${item.customerName}'s ${item.outfitType}, ${item.status}, due ${formatDeliveryDate(item.deliveryDate)}`}
        style={styles.jobCard}
      >
        <Avatar name={item.customerName} size={42} />
        <View style={styles.jobInfo}>
          <Text style={styles.jobName} numberOfLines={1}>
            {item.customerName}'s {item.outfitType}
          </Text>
          <Text
            numberOfLines={1}
            style={[
              styles.jobDate,
              urgency === 'overdue' && { color: Colors.overdue },
              urgency === 'today' && { color: Colors.overdue },
              urgency === 'soon' && { color: Colors.dueSoon },
            ]}
          >
            Due: {formatDeliveryDate(item.deliveryDate)}{urgency === 'overdue' ? ' · Overdue' : ''}
          </Text>
        </View>
        <View style={styles.jobRight}>
          <StatusBadge status={item.status} size="sm" />
          <ChevronRightIcon size={14} color={Colors.textTertiary} />
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* ─── Header: menu, big title, sort + filters behind ⋯ ─── */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel="Open menu"
          style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -Spacing.sm, marginTop: 2 }}
        >
          <MenuIcon size={22} color={Colors.textPrimary} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle} accessibilityRole="header">Jobs</Text>
          <Text style={styles.headerSub}>
            {filteredJobs.length} {filteredJobs.length === 1 ? 'job' : 'jobs'}
            {filterStatus !== 'All' ? ` · ${filterStatus}` : ''}
            {sortKey !== 'urgency' ? ` · ${currentSortLabel}` : ''}
          </Text>
        </View>
        <OptionsMenu
          title="Sort jobs by"
          accessibilityLabel="Sort and filter jobs"
          style={{ marginRight: -Spacing.sm, marginTop: 2 }}
          actions={[
            ...SORT_OPTIONS.map((opt) => ({
              label: opt.label,
              icon: 'swap-vertical-outline',
              selected: sortKey === opt.key,
              onPress: () => setSortKey(opt.key),
            })),
            ...(search || filterStatus !== 'All'
              ? [{ label: 'Show all jobs', hint: 'Clear search and status filter', icon: 'list-outline', onPress: () => { setSearch(''); setFilterStatus('All'); } }]
              : []),
          ]}
        />
      </View>

      {/* ─── Search ─── */}
      <View style={styles.searchWrap}>
        <SearchIcon size={18} color={Colors.textTertiary} />
        <TextInput
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={Colors.primary}
          value={search}
          onChangeText={setSearch}
          placeholder="Search jobs"
          accessibilityLabel="Search jobs by name, garment or fabric"
          placeholderTextColor={Colors.textTertiary}
          style={styles.searchInput}
          autoCapitalize="words"
          clearButtonMode="while-editing"
        />
      </View>

      {/* ─── Filters Row ─── */}
      <View style={styles.filtersRow}>
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={['All', ...JOB_STATUSES] as (JobStatus | 'All')[]}
          keyExtractor={(item) => item}
          contentContainerStyle={styles.filterList}
          renderItem={({ item }) => (
            <Chip
              label={item}
              selected={filterStatus === item}
              onPress={() => setFilterStatus(item)}
            />
          )}
          style={styles.filterScroll}
        />

      </View>

      {/* ─── List ─── */}
      <FlatList
        data={filteredJobs}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        
        ListEmptyComponent={
          <EmptyState
            icon={<JobsIcon size={32} color={Colors.primary} />}
            title={search || filterStatus !== 'All' ? 'No jobs found' : 'No jobs yet'}
            subtitle={
              search
                ? 'Try a different search, or show all jobs from the options.'
                : filterStatus !== 'All'
                ? `No ${filterStatus} jobs`
                : 'Create your first job to get started'
            }
            action={
              !search && filterStatus === 'All'
                ? {
                    label: 'New order',
                    onPress: () => navigation.navigate('NewOrderFlow', {}),
                  }
                : undefined
            }
          />
        }
      />

      <FloatingPrimary label="New order" onPress={() => navigation.navigate('NewOrderFlow', {})} />
    </SafeAreaView>
  );
};

export default JobListScreen;
