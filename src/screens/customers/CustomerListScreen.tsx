import React, { useState, useCallback, useMemo } from 'react';
import {
  View, Text, FlatList, TouchableOpacity,
  StyleSheet, TextInput, RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, DrawerActions } from '@react-navigation/native';
import { useStore } from '../../context/store';
import { Typography, Spacing, Radius, getJobStatusConfig, CardLayout, ScreenLayout } from '../../constants/theme';
import { jobDisplayState } from '../../utils/jobModel';
import { SearchIcon, CustomersIcon, ChevronRightIcon, MenuIcon } from '../../components/common/Icons';
import { OptionsMenu, FloatingPrimary } from '../../components/common/OptionsMenu';
import { Avatar, EmptyState } from '../../components/common/UI';
import { formatPhone, formatNaira } from '../../utils/helpers';
import { Customer, Job } from '../../types';
import * as db from '../../utils/database';
import { useTheme } from '../../context/ThemeContext';

const CustomerListScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { customers, refreshCustomers, getJobsByCustomer, settings } = useStore();
  const currency = settings?.currency || '₦';
  const { colors: C, shadow, isDark } = useTheme();
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [searchResults, setSearchResults] = useState<Customer[] | null>(null);
  const styles = useMemo(() => makeStyles(C, shadow), [C, shadow]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refreshCustomers();
    setRefreshing(false);
  }, [refreshCustomers]);

  const handleSearch = async (text: string) => {
    setSearch(text);
    if (!text.trim()) { setSearchResults(null); return; }
    setSearchResults(await db.searchCustomers(text.trim()));
  };

  const displayList = searchResults ?? customers;

  const renderItem = useCallback(({ item }: { item: Customer }) => {
    const jobs = getJobsByCustomer(item.id);
    const activeJobs = jobs.filter((j: Job) => j.status !== 'Delivered');
    const mostUrgent = activeJobs[0];
    const totalBalance = activeJobs.reduce((s: number, j: Job) => s + (j.balance || 0), 0);
    // Recomputed from the live palette on every theme change (C is a hook dep below)
    const statusConfig = getJobStatusConfig(C);

    return (
      <TouchableOpacity
        onPress={() => navigation.navigate('CustomerDetail', { customerId: item.id })}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`${item.name}, ${jobs.length} job${jobs.length !== 1 ? 's' : ''}${totalBalance > 0 ? `, ${formatNaira(totalBalance, currency)} outstanding` : ''}`}
        style={styles.card}
      >
        <Avatar name={item.name} size={46} />
        <View style={styles.info}>
          <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
          <Text style={styles.phone} numberOfLines={1}>{formatPhone(item.phone)}</Text>
          {/* Improvement #4 — most urgent active job shown inline */}
          {mostUrgent ? (
            <View style={styles.jobPreview}>
              <View style={[styles.jobDot, { backgroundColor: statusConfig[mostUrgent.status]?.color ?? C.primary }]} />
              <Text style={styles.jobPreviewText} numberOfLines={1}>
                {mostUrgent.outfitType} · {jobDisplayState(mostUrgent.status)}
              </Text>
            </View>
          ) : jobs.length > 0 ? (
            <Text style={styles.allDoneText} numberOfLines={1}>All jobs delivered</Text>
          ) : (
            <Text style={styles.allDoneText} numberOfLines={1}>{'\u00A0'}</Text>
          )}
        </View>
        <View style={styles.right}>
          <View style={[styles.countBadge, jobs.length === 0 && styles.slotHidden]}>
            <Text style={styles.countText} numberOfLines={1}>{jobs.length} job{jobs.length !== 1 ? 's' : ''}</Text>
          </View>
          <Text style={[styles.balance, totalBalance <= 0 && styles.slotHidden]} numberOfLines={1}>
            {totalBalance > 0 ? formatNaira(totalBalance, currency) : '\u00A0'}
          </Text>
          <ChevronRightIcon size={16} color={C.textTertiary} />
        </View>
      </TouchableOpacity>
    );
  }, [getJobsByCustomer, navigation, styles, C]);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.dispatch(DrawerActions.openDrawer())} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Open menu" style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -Spacing.sm, marginTop: 2 }}>
          <MenuIcon size={22} color={C.textPrimary} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle} accessibilityRole="header">Customers</Text>
          <Text style={styles.headerSub}>{displayList.length} {displayList.length === 1 ? 'person' : 'people'}{search ? ` matching “${search}”` : ''}</Text>
        </View>
        <OptionsMenu
          title="Customers"
          accessibilityLabel="More options for Customers"
          style={{ marginRight: -Spacing.sm, marginTop: 2 }}
          actions={[
            { label: 'New job', hint: 'Start a job for someone', icon: 'briefcase-outline', onPress: () => navigation.navigate('NewOrderFlow', {}) },
            ...(search ? [{ label: 'Show everyone', hint: 'Clear the search', icon: 'people-outline', onPress: () => handleSearch('') }] : []),
          ]}
        />
      </View>

      <View style={styles.searchWrap}>
        <SearchIcon size={18} color={C.textTertiary} />
        <TextInput
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={C.primary}
          value={search} onChangeText={handleSearch}
          placeholder="Search customers" placeholderTextColor={C.textTertiary} accessibilityLabel="Search customers by name or phone"
          style={styles.searchInput} autoCapitalize="words"
        />
      </View>

      <FlatList
        data={displayList}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        initialNumToRender={12} maxToRenderPerBatch={8} windowSize={5}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.primary} colors={[C.primary]} progressBackgroundColor={C.surface} />}
        
        ListEmptyComponent={
          <EmptyState
            icon={<CustomersIcon size={36} color={C.primary} />}
            title={search ? 'No customers found' : 'Your customer book is empty'}
            subtitle={
              search
                ? `No match for "${search}". Try a phone number instead.`
                : 'Every job starts with a customer. Add your first one to get going.'
            }
            action={search ? { label: 'Clear search', onPress: () => setSearch('') } : { label: 'Add customer', onPress: () => navigation.navigate('CustomerCreate') }}
          />
        }
      />
      <FloatingPrimary label="Add customer" icon="person-add-outline" onPress={() => navigation.navigate('CustomerCreate')} />
    </SafeAreaView>
  );
};

function makeStyles(C: any, shadow: any) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: C.background },
    header: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: ScreenLayout.gutter, paddingTop: ScreenLayout.headerTop, paddingBottom: Spacing.md, gap: Spacing.sm },
    headerTitle: { fontSize: ScreenLayout.titleSize, lineHeight: ScreenLayout.titleLineHeight, fontWeight: Typography.extrabold, letterSpacing: -0.4, color: C.textPrimary },
    headerSub: { fontSize: Typography.base, color: C.textSecondary, marginTop: 2 },
    searchWrap: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.surface, borderRadius: Radius.full, marginHorizontal: ScreenLayout.gutter, marginBottom: Spacing.md, paddingHorizontal: Spacing.base, minHeight: 52, gap: Spacing.sm },
    searchInput: { flex: 1, fontSize: Typography.base, color: C.textPrimary, padding: 0 },
    list: { paddingHorizontal: ScreenLayout.gutter, paddingBottom: 160, flexGrow: 1 },
    card: { flexDirection: 'row', alignItems: 'center', minHeight: 88, paddingVertical: Spacing.md, gap: Spacing.md, borderBottomWidth: 1, borderBottomColor: C.borderLight },
    info: { flex: 1, gap: 2, justifyContent: 'center' },
    name: { fontSize: Typography.base, lineHeight: CardLayout.titleLineHeight, fontWeight: Typography.semibold, color: C.textPrimary },
    phone: { fontSize: Typography.sm, lineHeight: 18, color: C.textSecondary },
    jobPreview: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3, minHeight: CardLayout.subtitleLineHeight },
    jobDot: { width: 6, height: 6, borderRadius: 3 },
    jobPreviewText: { fontSize: Typography.xs, lineHeight: CardLayout.subtitleLineHeight, color: C.textSecondary, fontWeight: Typography.medium, flex: 1 },
    allDoneText: { fontSize: Typography.xs, lineHeight: CardLayout.subtitleLineHeight, minHeight: CardLayout.subtitleLineHeight, color: C.ready, fontWeight: Typography.medium, marginTop: 3 },
    right: { minWidth: 72, alignItems: 'flex-end', justifyContent: 'center', gap: Spacing.xs },
    slotHidden: { opacity: 0 },
    countBadge: { minHeight: 24, justifyContent: 'center' },
    countText: { fontSize: Typography.xs, color: C.textTertiary, fontWeight: Typography.semibold },
    balance: { fontSize: Typography.xs, lineHeight: CardLayout.subtitleLineHeight, minHeight: CardLayout.subtitleLineHeight, color: C.overdue, fontWeight: Typography.semibold },
  });
}

export default CustomerListScreen;
