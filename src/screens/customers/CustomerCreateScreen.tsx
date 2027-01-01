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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useUnsavedGuard } from '../../navigation/useUnsavedGuard';
import { useStore } from '../../context/store';
import { Typography, Spacing, Radius, ScreenLayout } from '../../constants/theme';
import { BackIcon, CustomersIcon } from '../../components/common/Icons';
import { InputField, Avatar } from '../../components/common/UI';
import { ScreenHeader, PrimaryBar } from '../../components/common/OptionsMenu';
import ContactPickerButton from '../../components/common/ContactPickerButton';
import { showSuccessMoment } from '../../components/success/SuccessMoment';
import { isValidName, isValidPhone, getAvatarColor } from '../../utils/helpers';
import { useTheme } from '../../context/ThemeContext';

const CustomerCreateScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { addCustomer } = useStore();
  const { colors: Colors } = useTheme();

  const styles = useMemo(() => StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: Colors.background,
    },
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
    form: {
      gap: Spacing.xs,
    },
    hint: {
      textAlign: 'center',
      fontSize: Typography.xs,
      color: Colors.textTertiary,
      marginTop: Spacing.md,
      lineHeight: 18,
    },
  }), [Colors]);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<{ name?: string; phone?: string }>({});
  const [loading, setLoading] = useState(false);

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
    () => !!(name.trim() || phone.trim() || notes.trim()),
    () => saveRef.current(true),
  );
  // stay=true is the unsaved-guard "Save first": persist only, no
  // navigation — the guard replays the leave action once. Returning
  // false (validation) keeps the tailor on this form.
  const handleSave = async (stay = false): Promise<boolean> => {
    if (!validate()) return false;
    setLoading(true);
    try {
      const customer = await addCustomer({
        name: name.trim(),
        phone: phone.trim(),
        notes: notes.trim() || undefined,
        avatar: getAvatarColor(name.trim()),
      });

      if (stay) return true;
      allowLeave();
      navigation.navigate('CustomerDetail', { customerId: customer.id });
      showSuccessMoment({
        kind: 'customer_added',
        seed: customer.id,
        context: { customerName: customer.name },
        actions: [
          {
            label: 'New job',
            icon: 'briefcase-outline',
            primary: true,
            onPress: () =>
              navigation.navigate('NewOrderFlow', { customerId: customer.id }),
          },
          {
            label: 'View customer',
            icon: 'person-outline',
            onPress: () =>
              navigation.navigate('CustomerDetail', { customerId: customer.id }),
          },
        ],
      });
      return true;
    } catch (error) {
      Alert.alert('Error', 'Could not save customer. Please try again.');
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
          title="Add customer"
          subtitle="Name and phone number are all you need."
          onBack={() => navigation.goBack()}
          backLabel="Back"
          menuActions={[
            {
              label: 'Clear the form',
              hint: 'Start again with empty boxes',
              icon: 'trash-outline',
              destructive: true,
              onPress: () => { setName(''); setPhone(''); setNotes(''); setErrors({}); },
            },
          ]}
        />

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          {/* ─── Avatar Preview ─── */}
          <View style={styles.avatarSection}>
            <Avatar name={name || 'N'} size={72} />
            {name ? (
              <Text style={styles.avatarName}>{name}</Text>
            ) : (
              <Text style={styles.avatarPlaceholder}>Enter name below</Text>
            )}
          </View>

          {/* ─── Form ─── */}
          <View style={styles.form}>
            <InputField
              label="Customer name"
              value={name}
              onChangeText={setName}
              placeholder="e.g. Emeka Johnson"
              error={errors.name}
              autoCapitalize="words"
            />

            <View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                <Text style={{ fontSize: 14, color: Colors.textSecondary, fontWeight: '600' }}>Phone number</Text>
                <ContactPickerButton
                  onSelect={(contactName, contactPhone) => {
                    if (contactName && !name) setName(contactName);
                    setPhone(contactPhone);
                  }}
                />
              </View>
              <InputField
                value={phone}
                onChangeText={setPhone}
                placeholder="e.g. 0803 123 4567"
                keyboardType="phone-pad"
                error={errors.phone}
                autoCapitalize="none"
              />
            </View>

            <InputField
              label="Notes (optional)"
              value={notes}
              onChangeText={setNotes}
              placeholder="e.g. Prefers loose fits, allergic to certain fabrics"
              multiline
              numberOfLines={3}
              autoCapitalize="sentences"
            />
          </View>

          <Text style={styles.hint}>
            After saving, you can start their first order straight away.
          </Text>
        </ScrollView>
        <PrimaryBar label="Save customer" onPress={() => void handleSave()} loading={loading} icon="checkmark" />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

export default CustomerCreateScreen;
