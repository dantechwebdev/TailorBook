import React, { useState, useEffect, useMemo } from 'react';
import { SvgIcon } from '../../../components/common/Icons';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  FlatList,
} from 'react-native';
import { Typography, Spacing, Radius, ScreenLayout } from '../../../constants/theme';
import { Avatar } from '../../../components/common/UI';
import ContactPickerButton from '../../../components/common/ContactPickerButton';
import { useStore } from '../../../context/store';
import { useTheme } from '../../../context/ThemeContext';
import { Customer } from '../../../types';
import { OrderDraft } from './index';

interface Props {
  draft: OrderDraft;
  onChange: (patch: Partial<OrderDraft>) => void;
  onNext: () => void;
  prefilledCustomerId?: string;
}

const StepCustomer: React.FC<Props> = ({ draft, onChange, onNext, prefilledCustomerId }) => {
  const { customers, getCustomer } = useStore();
  const { colors: Colors, shadow, isDark } = useTheme();
  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [search, setSearch] = useState('');
  const [newName, setNewName] = useState(draft.newCustomerName);
  const [newPhone, setNewPhone] = useState(draft.newCustomerPhone);

  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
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
    searchBox: {
      marginHorizontal: ScreenLayout.gutter,
      marginBottom: Spacing.md,
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      ...shadow.sm,
    },
    searchInput: {
      paddingHorizontal: ScreenLayout.gutter,
      paddingVertical: Spacing.md,
      fontSize: Typography.base,
      color: Colors.textPrimary,
    },
    list: { flex: 1, paddingHorizontal: Spacing.base },
    customerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      padding: Spacing.md,
      marginBottom: Spacing.sm,
      gap: Spacing.md,
      ...shadow.sm,
    },
    customerRowSelected: {
      borderWidth: 2,
      borderColor: Colors.primary,
      backgroundColor: Colors.primaryFaint,
    },
    customerInfo: { flex: 1 },
    customerName: { fontSize: Typography.base, fontWeight: Typography.semibold, color: Colors.textPrimary },
    customerPhone: { fontSize: Typography.sm, color: Colors.textSecondary, marginTop: 2 },
    checkCircle: {
      width: 26, height: 26, borderRadius: 13,
      backgroundColor: Colors.primary,
      alignItems: 'center', justifyContent: 'center',
    },
    emptySearch: { padding: Spacing.xxl, alignItems: 'center' },
    emptySearchText: { fontSize: Typography.base, color: Colors.textSecondary },
    labelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: Spacing.sm,
    },
    inputGroup: { paddingHorizontal: ScreenLayout.gutter, marginBottom: Spacing.lg },
    inputLabel: {
      fontSize: Typography.sm,
      fontWeight: Typography.semibold,
      color: Colors.textSecondary,
    },
    input: {
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      paddingHorizontal: ScreenLayout.gutter,
      paddingVertical: Spacing.md,
      fontSize: Typography.base,
      color: Colors.textPrimary,
      ...shadow.sm,
    },
    footer: {
      flexDirection: 'row',
      gap: Spacing.md,
      paddingHorizontal: ScreenLayout.gutter,
      paddingTop: Spacing.md,
      paddingBottom: Spacing.lg,
      backgroundColor: Colors.background,
    },
    ghostBtn: {
      flex: 1,
      paddingVertical: Spacing.md,
      borderRadius: Radius.lg,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: ScreenLayout.primaryMinHeight,
    },
    ghostBtnText: { fontSize: Typography.base, color: Colors.textSecondary, fontWeight: Typography.medium },
    nextBtn: {
      flex: 2,
      backgroundColor: Colors.primary,
      minHeight: ScreenLayout.primaryMinHeight,
      borderRadius: Radius.lg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    nextBtnDisabled: { backgroundColor: Colors.border },
    nextBtnText: { fontSize: Typography.base, color: Colors.onPrimary, fontWeight: Typography.bold },
  }), [Colors, shadow]);

  useEffect(() => {
    if (prefilledCustomerId) {
      const c = getCustomer(prefilledCustomerId);
      if (c) {
        onChange({ customer: c, isNewCustomer: false });
      }
    }
  }, [prefilledCustomerId]);

  const filtered = search.trim()
    ? customers.filter(
        (c) =>
          c.name.toLowerCase().includes(search.toLowerCase()) ||
          c.phone.includes(search)
      )
    : customers;

  const selectCustomer = (c: Customer) => {
    onChange({ customer: c, isNewCustomer: false });
    onNext();
  };

  const canProceed =
    mode === 'existing'
      ? !!draft.customer
      : newName.trim().length > 1 && newPhone.trim().length >= 7;

  const handleNext = () => {
    if (mode === 'new') {
      onChange({
        isNewCustomer: true,
        customer: null,
        newCustomerName: newName.trim(),
        newCustomerPhone: newPhone.trim(),
      });
    }
    onNext();
  };

  // ─── Mode: Existing ───────────────────────────────────────────────────────
  if (mode === 'existing') {
    return (
      <View style={styles.container}>
        <View style={styles.promptBlock}>
          <Text style={styles.question}>Who is this job for?</Text>
        </View>

        <View style={styles.searchBox}>
          <TextInput
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={Colors.primary}
            style={styles.searchInput}
            placeholder="Search by name or phone..."
            placeholderTextColor={Colors.textTertiary}
            value={search}
            onChangeText={setSearch}
            autoFocus
          />
        </View>

        <FlatList
          data={filtered}
          keyExtractor={(c) => c.id}
          style={styles.list}
          contentContainerStyle={{ paddingBottom: 120 }}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            <TouchableOpacity
              onPress={() => setMode('new')}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Add a new customer"
              style={[styles.customerRow, { backgroundColor: Colors.primaryFaint }]}
            >
              <View style={styles.checkCircle}>
                <SvgIcon name="person-add-outline" size={16} color={Colors.onPrimary} />
              </View>
              <View style={styles.customerInfo}>
                <Text style={[styles.customerName, { color: Colors.primary }]}>New customer</Text>
                <Text style={styles.customerPhone}>Add name and phone</Text>
              </View>
            </TouchableOpacity>
          }
          renderItem={({ item: c }) => {
            const selected = draft.customer?.id === c.id;
            return (
              <TouchableOpacity
                onPress={() => selectCustomer(c)}
                activeOpacity={0.8}
                style={[styles.customerRow, selected && styles.customerRowSelected]}
              >
                <Avatar name={c.name} size={44} />
                <View style={styles.customerInfo}>
                  <Text style={[styles.customerName, selected && { color: Colors.primary }]}>
                    {c.name}
                  </Text>
                  <Text style={styles.customerPhone}>{c.phone}</Text>
                </View>
                {selected && (
                  <View style={styles.checkCircle}>
                    <SvgIcon name="checkmark" size={14} color={Colors.onPrimary} />
                  </View>
                )}
              </TouchableOpacity>
            );
          }}
          ListEmptyComponent={
            <View style={styles.emptySearch}>
              <Text style={styles.emptySearchText}>
                {search.trim() ? 'No customer matches that search' : 'No customers yet — add the first above'}
              </Text>
            </View>
          }
        />

        <View style={styles.footer}>
          <Text style={styles.ghostBtnText}>Tap a customer to continue</Text>
        </View>
      </View>
    );
  }

  // ─── Mode: New ────────────────────────────────────────────────────────────
  return (
    <ScrollView style={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.promptBlock}>
        <Text style={styles.question}>New customer details</Text>
        <Text style={styles.subtitle}>Measurements come next, while they are with you</Text>
      </View>

      <View style={styles.inputGroup}>
        <Text style={styles.inputLabel}>Full Name *</Text>
        <TextInput
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={Colors.primary}
          style={styles.input}
          placeholder="e.g. Amaka Obi"
          placeholderTextColor={Colors.textTertiary}
          value={newName}
          onChangeText={setNewName}
          autoCapitalize="words"
          autoFocus
        />
      </View>

      <View style={styles.inputGroup}>
        <View style={styles.labelRow}>
          <Text style={styles.inputLabel}>Phone Number *</Text>
          <ContactPickerButton
            onSelect={(name, phone) => {
              if (name && !newName) setNewName(name);
              setNewPhone(phone);
            }}
          />
        </View>
        <TextInput
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={Colors.primary}
          style={styles.input}
          placeholder="e.g. 0811 234 5678"
          placeholderTextColor={Colors.textTertiary}
          value={newPhone}
          onChangeText={setNewPhone}
          keyboardType="phone-pad"
        />
      </View>

      <View style={styles.footer}>
        <TouchableOpacity onPress={() => setMode('existing')} style={styles.ghostBtn}>
          <Text style={styles.ghostBtnText}>Back</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={handleNext}
          disabled={!canProceed}
          style={[styles.nextBtn, !canProceed && styles.nextBtnDisabled]}
        >
          <Text style={styles.nextBtnText}>Continue</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
};

export default StepCustomer;
