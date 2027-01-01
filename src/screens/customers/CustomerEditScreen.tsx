import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useUnsavedGuard } from '../../navigation/useUnsavedGuard';
import { useStore } from '../../context/store';
import { Typography, Spacing, Radius, ScreenLayout } from '../../constants/theme';
import { BackIcon } from '../../components/common/Icons';
import { InputField, Avatar } from '../../components/common/UI';
import { ScreenHeader, PrimaryBar } from '../../components/common/OptionsMenu';
import { isValidName, isValidPhone } from '../../utils/helpers';
import { useTheme } from '../../context/ThemeContext';

const CustomerEditScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { customerId } = route.params || {};

  const { getCustomer, updateCustomer } = useStore();
  const { colors: Colors } = useTheme();
  const existing = getCustomer(customerId);

  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    scroll: { paddingHorizontal: ScreenLayout.gutter, paddingBottom: Spacing.xl },
    avatarSection: {
      alignItems: 'center',
      paddingTop: Spacing.sm,
      paddingBottom: Spacing.xl,
      gap: Spacing.md,
    },
    avatarName: {
      fontSize: Typography.lg,
      fontWeight: Typography.bold,
      color: Colors.textPrimary,
    },
    avatarPlaceholder: {
      fontSize: Typography.sm,
      color: Colors.textTertiary,
    },
    form: { gap: Spacing.xs },
  }), [Colors]);

  const [name, setName] = useState(existing?.name || '');
  const [phone, setPhone] = useState(existing?.phone || '');
  const [notes, setNotes] = useState(existing?.notes || '');
  const [errors, setErrors] = useState<{ name?: string; phone?: string }>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!existing) {
      Alert.alert('Error', 'Customer not found.', [
        { text: 'OK', onPress: () => navigation.goBack() },
      ]);
    }
  }, []);

  const validate = () => {
    const newErrors: { name?: string; phone?: string } = {};
    if (!isValidName(name)) newErrors.name = 'Enter their name (at least 2 letters).';
    if (!isValidPhone(phone)) newErrors.phone = 'Enter a phone number you can reach them on.';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const saveRef = React.useRef<(stay: boolean) => Promise<boolean>>(async () => false);
  const { allowLeave } = useUnsavedGuard(
    navigation,
    () => !!existing && (name !== (existing.name || '') || phone !== (existing.phone || '') || notes !== (existing.notes || '')),
    () => saveRef.current(true),
  );
  const handleSave = async (stay = false): Promise<boolean> => {
    if (!existing) return false;
    if (!validate()) return false;

    setLoading(true);
    try {
      await updateCustomer({
        ...existing,
        name: name.trim(),
        phone: phone.trim(),
        notes: notes.trim() || undefined,
      });
      if (!stay) {
        allowLeave();
        navigation.goBack();
      }
      return true;
    } catch (error) {
      Alert.alert('Error', 'Could not update customer. Please try again.');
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
          title="Edit customer"
          subtitle={existing?.name}
          onBack={() => navigation.goBack()}
          backLabel="Back"
          menuActions={[
            {
              label: 'Undo my changes',
              hint: 'Put back what was saved before',
              icon: 'refresh-outline',
              onPress: () => {
                setName(existing?.name || '');
                setPhone(existing?.phone || '');
                setNotes(existing?.notes || '');
                setErrors({});
              },
            },
          ]}
        />

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.avatarSection}>
            <Avatar name={name || 'N'} size={72} />
            {name ? (
              <Text style={styles.avatarName}>{name}</Text>
            ) : (
              <Text style={styles.avatarPlaceholder}>Enter name below</Text>
            )}
          </View>

          <View style={styles.form}>
            <InputField
              label="Customer name"
              value={name}
              onChangeText={setName}
              placeholder="e.g. Emeka Johnson"
              error={errors.name}
              autoCapitalize="words"
            />
            <InputField
              label="Phone number"
              value={phone}
              onChangeText={setPhone}
              placeholder="e.g. 0803 123 4567"
              keyboardType="phone-pad"
              error={errors.phone}
              autoCapitalize="none"
            />
            <InputField
              label="Notes (optional)"
              value={notes}
              onChangeText={setNotes}
              placeholder="e.g. Prefers loose fits"
              multiline
              numberOfLines={3}
              autoCapitalize="sentences"
            />
          </View>

        </ScrollView>
        <PrimaryBar label="Save changes" onPress={() => void handleSave()} loading={loading} icon="checkmark" />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

export default CustomerEditScreen;
