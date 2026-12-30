import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  TextInput,
  Modal,
  Image,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, DrawerActions } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { Typography, Spacing, Radius, Shadow } from '../../constants/theme';
import { MenuIcon } from '../../components/common/Icons';
import { Card, Divider, Button } from '../../components/common/UI';
import { useStore } from '../../context/store';
import { TailorSettings } from '../../types';
import { getInitials, getAvatarColor } from '../../utils/helpers';
import { useTheme } from '../../context/ThemeContext';
import { useBackupActions } from '../../components/backup/useBackupActions';
import { getLastBackupAt } from '../../services/backup/BackupService';
import { persistPhoto } from '../../utils/photoStorage';
import NotificationSettingsCard from '../../components/notifications/NotificationSettingsCard';
import {
  getStudioConfig, setStudioConfig, clearStudioConfig, normalizeWorkerUrl,
} from '../../services/studio/studioConfig';
import { checkHealth, fetchCredits, StudioError } from '../../services/studio/studioClient';
import { AppearanceSelector } from '../../components/common/AppearanceSelector';
import { ActivityIndicator } from 'react-native';

// ─── Constants ────────────────────────────────────────────────────────────────

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const CURRENCIES = [
  { symbol: '₦', label: 'Naira (NGN)' },
  { symbol: '$', label: 'Dollar (USD)' },
  { symbol: '£', label: 'Pound (GBP)' },
  { symbol: '€', label: 'Euro (EUR)' },
  { symbol: 'GH₵', label: 'Cedi (GHS)' },
  { symbol: 'KSh', label: 'Shilling (KES)' },
];

// ─── AccountScreen ─────────────────────────────────────────────────────────────

const AccountScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { jobs, customers, settings, loadSettings, saveSettings } = useStore();
  const { colors: Colors, shadow, isDark } = useTheme();
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const refreshBackup = React.useCallback(() => { getLastBackupAt().then(setLastBackupAt); }, []);
  const { busy: backupBusy, doExport, doRestore } = useBackupActions(refreshBackup);
  useEffect(refreshBackup, [refreshBackup]);
  const [editingProfile, setEditingProfile] = useState(false);
  const [showCurrencyPicker, setShowCurrencyPicker] = useState(false);

  const [form, setForm] = useState<TailorSettings>({
    tailorName: '',
    shopName: '',
    phone: '',
    location: '',
    currency: '₦',
    workDays: '["Mon","Tue","Wed","Thu","Fri","Sat"]',
    defaultApparel: '',
    onboardingComplete: '1',
    profilePhotoUri: '',
  });

  const [formWorkDays, setFormWorkDays] = useState<string[]>(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);

  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.base, paddingVertical: Spacing.md },
    headerTitle: { fontSize: Typography.xl, fontWeight: Typography.bold, color: Colors.textPrimary },
    scroll: { paddingHorizontal: Spacing.base },

    profileCard: { marginBottom: Spacing.xl },
    profileRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
    profileInfo: { flex: 1 },
    profileName: { fontSize: Typography.lg, fontWeight: Typography.bold, color: Colors.textPrimary },
    profileRole: { fontSize: Typography.sm, color: Colors.textSecondary, marginTop: 2 },
    profileLocation: { fontSize: Typography.xs, color: Colors.textTertiary, marginTop: 2 },
    editProfileBtn: {
      paddingVertical: Spacing.sm,
      paddingHorizontal: Spacing.md,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primaryFaint,
    },
    editProfileText: { fontSize: Typography.sm, color: Colors.primary, fontWeight: Typography.semibold },
    statsRow: { flexDirection: 'row' },
    statDivider: { width: 1, backgroundColor: Colors.borderLight },

    workDayRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginBottom: Spacing.sm },
    workDayChip: {
      paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs,
      borderRadius: Radius.full,
      backgroundColor: Colors.background,
      borderWidth: 1.5,
      borderColor: Colors.border,
    },
    workDayChipActive: { borderColor: Colors.primary, backgroundColor: Colors.primaryFaint },
    workDayText: { fontSize: Typography.xs, fontWeight: Typography.semibold, color: Colors.textTertiary },
    workDayTextActive: { color: Colors.primary },
    editScheduleLink: { alignSelf: 'flex-start' },
    editScheduleLinkText: { fontSize: Typography.sm, color: Colors.primary, fontWeight: Typography.medium },

    section: { marginBottom: Spacing.xl },
    sectionLabel: {
      fontSize: Typography.xs,
      fontWeight: Typography.bold,
      color: Colors.textTertiary,
      textTransform: 'uppercase',
      letterSpacing: 1,
      marginBottom: Spacing.sm,
    },
    settingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 14,
      paddingHorizontal: Spacing.base,
    },
    settingLabel: { fontSize: Typography.base, color: Colors.textPrimary, fontWeight: Typography.medium },
    settingSubtitle: { fontSize: Typography.xs, color: Colors.textTertiary, marginTop: 2 },

    planRow: { flexDirection: 'row', alignItems: 'center', marginBottom: Spacing.md },
    planBadge: {
      backgroundColor: Colors.borderLight, paddingHorizontal: 10,
      paddingVertical: 4, borderRadius: Radius.full,
    },
    planBadgeText: { fontSize: Typography.xs, fontWeight: Typography.bold, color: Colors.textSecondary, letterSpacing: 1 },
    planName: { fontSize: Typography.base, fontWeight: Typography.semibold, color: Colors.textPrimary },
    planDesc: { fontSize: Typography.xs, color: Colors.textTertiary, marginTop: 2 },
    upgradeBtn: {
      backgroundColor: Colors.primary, borderRadius: Radius.md,
      paddingVertical: 12, alignItems: 'center',
    },
    upgradeText: { color: Colors.onPrimary, fontSize: Typography.sm, fontWeight: Typography.semibold },

    versionText: {
      textAlign: 'center', fontSize: Typography.xs,
      color: Colors.textTertiary, marginBottom: Spacing.md,
    },

    // Modals
    modalContainer: { flex: 1, backgroundColor: Colors.background },
    modalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.base,
      paddingVertical: Spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: Colors.border,
    },
    modalTitle: { fontSize: Typography.md, fontWeight: Typography.bold, color: Colors.textPrimary },
    modalCancel: { fontSize: Typography.base, color: Colors.textSecondary },
    modalSave: { fontSize: Typography.base, color: Colors.primary, fontWeight: Typography.bold },
    modalScroll: { flex: 1, padding: Spacing.base },

    // Photo section in edit modal
    photoSection: {
      alignItems: 'center',
      marginBottom: Spacing.xl,
      position: 'relative',
    },
    cameraOverlay: {
      position: 'absolute',
      bottom: 28,
      right: '33%',
      width: 28, height: 28, borderRadius: 14,
      backgroundColor: Colors.primary,
      alignItems: 'center', justifyContent: 'center',
      borderWidth: 2, borderColor: Colors.background,
    },
    photoHint: {
      fontSize: Typography.xs,
      color: Colors.textTertiary,
      marginTop: Spacing.sm,
    },
    removePhotoText: {
      fontSize: Typography.sm,
      color: Colors.overdue,
      fontWeight: Typography.medium,
      marginTop: Spacing.xs,
    },

    profileField: { marginBottom: Spacing.lg },
    fieldLabel: {
      fontSize: Typography.sm,
      fontWeight: Typography.semibold,
      color: Colors.textSecondary,
      marginBottom: Spacing.sm,
    },
    fieldInput: {
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      paddingHorizontal: Spacing.base,
      paddingVertical: Spacing.md,
      fontSize: Typography.base,
      color: Colors.textPrimary,
      ...shadow.sm,
    },

    daysRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
    dayChip: {
      paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm,
      borderRadius: Radius.full,
      backgroundColor: Colors.surface,
      borderWidth: 1.5,
      borderColor: Colors.border,
    },
    dayChipActive: { borderColor: Colors.primary, backgroundColor: Colors.primaryFaint },
    dayChipText: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: Colors.textSecondary },
    dayChipTextActive: { color: Colors.primary },

    // Currency modal
    currencyRow: {
      flexDirection: 'row', alignItems: 'center',
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      padding: Spacing.base,
      borderWidth: 2,
      borderColor: 'transparent',
      ...shadow.sm,
      gap: Spacing.md,
      marginBottom: Spacing.sm,
    },
    currencyRowSelected: { borderColor: Colors.primary, backgroundColor: Colors.primaryFaint },
    currencySymbol: { fontSize: Typography.lg, fontWeight: Typography.bold, color: Colors.textPrimary, width: 36 },
    currencyLabel: { flex: 1, fontSize: Typography.base, color: Colors.textSecondary },
  }), [Colors, shadow]);

  useEffect(() => {
    loadSettings();
  }, []);

  useEffect(() => {
    if (settings) {
      setForm({
        tailorName: settings.tailorName || '',
        shopName: settings.shopName || '',
        phone: settings.phone || '',
        location: settings.location || '',
        currency: settings.currency || '₦',
        workDays: settings.workDays || '["Mon","Tue","Wed","Thu","Fri","Sat"]',
        defaultApparel: settings.defaultApparel || '',
        onboardingComplete: settings.onboardingComplete || '1',
        profilePhotoUri: settings.profilePhotoUri || '',
      });
      try {
        setFormWorkDays(JSON.parse(settings.workDays || '["Mon","Tue","Wed","Thu","Fri","Sat"]'));
      } catch {
        setFormWorkDays(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
      }
    }
  }, [settings]);

  const toggleDay = (day: string) => {
    setFormWorkDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const pickPhoto = async () => {
    try {
      if (Platform.OS !== 'web') {
        const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Permission needed', 'Please allow access to your photo library.');
          return;
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });
      if (!result.canceled && result.assets[0]) {
        const uri = await persistPhoto(result.assets[0].uri);
        setForm((f) => ({ ...f, profilePhotoUri: uri }));
      }
    } catch {
      Alert.alert('Could not open photo library', 'Try again or use a different method.');
    }
  };

  const handleSaveProfile = async () => {
    // Partial update only — appearance/notifications/backup keys in the
    // store are preserved by merge semantics, never overwritten stale.
    const updated: Partial<TailorSettings> = {
      ...form,
      workDays: JSON.stringify(formWorkDays),
    };
    await saveSettings(updated);
    setEditingProfile(false);
    Alert.alert('Saved', 'Your profile has been updated.');
  };

  const displayName = settings?.shopName || settings?.tailorName || 'My Shop';
  const displayRole = settings?.tailorName || 'Tailor';
  const displayLocation = settings?.location || 'Nigeria';
  const photoUri = settings?.profilePhotoUri || '';

  const parsedWorkDays: string[] = (() => {
    try { return JSON.parse(settings?.workDays || '[]'); } catch { return []; }
  })();

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <MenuIcon size={22} color={Colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Account</Text>
        <View style={{ width: 22 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {/* ─── Profile Card ─── */}
        <Card style={styles.profileCard}>
          <View style={styles.profileRow}>
            {/* Avatar / Photo */}
            <ProfileAvatar photoUri={photoUri} name={displayName} size={64} Colors={Colors} />

            <View style={styles.profileInfo}>
              <Text style={styles.profileName}>{displayName}</Text>
              <Text style={styles.profileRole}>{displayRole}</Text>
              <Text style={styles.profileLocation}>
                <Ionicons name="location-outline" size={12} color={Colors.textTertiary} />
                {' '}{displayLocation}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => setEditingProfile(true)}
              style={styles.editProfileBtn}
            >
              <Text style={styles.editProfileText}>Edit</Text>
            </TouchableOpacity>
          </View>
          <Divider style={{ marginVertical: Spacing.md }} />
          <View style={styles.statsRow}>
            <StatItem label="Customers" value={String(customers.length)} Colors={Colors} />
            <View style={styles.statDivider} />
            <StatItem label="Total Jobs" value={String(jobs.length)} Colors={Colors} />
            <View style={styles.statDivider} />
            <StatItem
              label="Delivered"
              value={String(jobs.filter((j) => j.status === 'Delivered').length)}
              Colors={Colors}
            />
          </View>
        </Card>

        {/* ─── Work Schedule ─── */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Work Schedule</Text>
          <Card>
            <View style={styles.workDayRow}>
              {DAYS.map((day) => {
                const isActive = parsedWorkDays.includes(day);
                return (
                  <View
                    key={day}
                    style={[styles.workDayChip, isActive && styles.workDayChipActive]}
                  >
                    <Text style={[styles.workDayText, isActive && styles.workDayTextActive]}>
                      {day}
                    </Text>
                  </View>
                );
              })}
            </View>
            <TouchableOpacity
              onPress={() => setEditingProfile(true)}
              style={styles.editScheduleLink}
            >
              <Text style={styles.editScheduleLinkText}>Edit schedule →</Text>
            </TouchableOpacity>
          </Card>
        </View>

        {/* ─── Preferences ─── */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Preferences</Text>
          <Card>
            <Text style={styles.planDesc}>Theme — Light, Dark, or follow your phone. Applies everywhere, immediately.</Text>
            <View style={{ marginTop: Spacing.sm }}>
              <AppearanceSelector />
            </View>
          </Card>
          <Card padding={0} style={{ marginTop: Spacing.md }}>

            <SettingRow
              label="Currency"
              subtitle={`${settings?.currency || '₦'} — tap to change`}
              styles={styles}
              Colors={Colors}
              onPress={() => setShowCurrencyPicker(true)}
            />
          </Card>
        </View>
        {/* ─── Notifications ─── */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Notifications</Text>
          <NotificationSettingsCard />
        </View>

        {/* ─── Tailor Studio pilot ─── */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Tailor Studio Pilot</Text>
          <StudioPilotCard />
        </View>

        {/* ─── Backup & Restore ─── */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Backup & Restore</Text>
          <Card>
            <Text style={styles.planDesc}>
              {lastBackupAt
                ? `Last backup: ${new Date(lastBackupAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}. Your records live on this phone — keep your backup file somewhere safe.`
                : 'No backup yet. Your records live only on this phone. Export one file with all your customers, jobs, measurements and photos, and keep it somewhere safe.'}
            </Text>
            <TouchableOpacity style={[styles.upgradeBtn, { marginTop: Spacing.md }]} activeOpacity={0.85} onPress={doExport} disabled={backupBusy !== null}>
              {backupBusy === 'export'
                ? <ActivityIndicator color={Colors.onPrimary} size="small" />
                : <Text style={styles.upgradeText}>Export backup</Text>}
            </TouchableOpacity>
            <TouchableOpacity style={[styles.upgradeBtn, { marginTop: Spacing.sm, backgroundColor: Colors.primaryFaint }]} activeOpacity={0.85} onPress={doRestore} disabled={backupBusy !== null}>
              {backupBusy === 'restore'
                ? <ActivityIndicator color={Colors.primary} size="small" />
                : <Text style={[styles.upgradeText, { color: Colors.primary }]}>Restore from backup</Text>}
            </TouchableOpacity>
          </Card>
        </View>

        {/* ─── Support ─── */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Support</Text>
          <Card padding={0}>
            <SettingRow label="Help & FAQ" styles={styles} Colors={Colors} onPress={() => navigation.navigate('HelpScreen')} />
            <Divider />
            <SettingRow label="Privacy" subtitle="Where your records live" styles={styles} Colors={Colors} onPress={() => navigation.navigate('PrivacyScreen')} />
          </Card>
        </View>

        <Text style={styles.versionText}>TailorBook v1.0.2 · Made for African tailors</Text>
        <View style={{ height: Spacing.xxxl }} />
      </ScrollView>

      {/* ─── Currency Picker Modal ─── */}
      <Modal visible={showCurrencyPicker} animationType="slide" presentationStyle="pageSheet">
        <SafeAreaView style={styles.modalContainer} edges={['top', 'bottom']}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setShowCurrencyPicker(false)}>
              <Text style={styles.modalCancel}>Cancel</Text>
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Select Currency</Text>
            <View style={{ width: 50 }} />
          </View>
          <ScrollView style={{ flex: 1, padding: Spacing.base }}>
            {CURRENCIES.map((c) => {
              const isSelected = (settings?.currency || '₦') === c.symbol;
              return (
                <TouchableOpacity
                  key={c.symbol}
                  onPress={async () => {
                    await saveSettings({ currency: c.symbol });
                    setShowCurrencyPicker(false);
                  }}
                  style={[styles.currencyRow, isSelected && styles.currencyRowSelected]}
                  activeOpacity={0.8}
                >
                  <Text style={styles.currencySymbol}>{c.symbol}</Text>
                  <Text style={[styles.currencyLabel, isSelected && { color: Colors.primary }]}>
                    {c.label}
                  </Text>
                  {isSelected && <Ionicons name="checkmark-circle" size={20} color={Colors.primary} />}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* ─── Edit Profile Modal ─── */}
      <Modal visible={editingProfile} animationType="slide" presentationStyle="pageSheet">
        <SafeAreaView style={styles.modalContainer} edges={['top', 'bottom']}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setEditingProfile(false)}>
              <Text style={styles.modalCancel}>Cancel</Text>
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Edit Profile</Text>
            <TouchableOpacity onPress={handleSaveProfile}>
              <Text style={styles.modalSave}>Save</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.modalScroll} keyboardShouldPersistTaps="handled">
            {/* ─── Photo Picker ─── */}
            <View style={styles.photoSection}>
              <TouchableOpacity onPress={pickPhoto} activeOpacity={0.85}>
                <ProfileAvatar photoUri={form.profilePhotoUri || ''} name={form.tailorName || displayName} size={88} Colors={Colors} />
                <View style={styles.cameraOverlay}>
                  <Ionicons name="camera" size={16} color={Colors.onPrimary} />
                </View>
              </TouchableOpacity>
              <Text style={styles.photoHint}>Tap to change photo</Text>
              {form.profilePhotoUri ? (
                <TouchableOpacity onPress={() => setForm((f) => ({ ...f, profilePhotoUri: '' }))}>
                  <Text style={styles.removePhotoText}>Remove photo</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            <ProfileField
              label="Your Name"
              placeholder="e.g. Tunde Balogun"
              value={form.tailorName}
              onChangeText={(v) => setForm((f) => ({ ...f, tailorName: v }))}
              styles={styles}
              Colors={Colors}
            />
            <ProfileField
              label="Shop Name"
              placeholder="e.g. Tunde Stitches"
              value={form.shopName}
              onChangeText={(v) => setForm((f) => ({ ...f, shopName: v }))}
              styles={styles}
              Colors={Colors}
            />
            <ProfileField
              label="Phone Number"
              placeholder="e.g. 0811 234 5678"
              value={form.phone}
              onChangeText={(v) => setForm((f) => ({ ...f, phone: v }))}
              keyboardType="phone-pad"
              styles={styles}
              Colors={Colors}
            />
            <ProfileField
              label="Location"
              placeholder="e.g. Lagos, Nigeria"
              value={form.location}
              onChangeText={(v) => setForm((f) => ({ ...f, location: v }))}
              styles={styles}
              Colors={Colors}
            />

            {/* ─── Work Days ─── */}
            <View style={styles.profileField}>
              <Text style={styles.fieldLabel}>Working Days</Text>
              <View style={styles.daysRow}>
                {DAYS.map((day) => {
                  const isOn = formWorkDays.includes(day);
                  return (
                    <TouchableOpacity
                      key={day}
                      onPress={() => toggleDay(day)}
                      activeOpacity={0.8}
                      style={[styles.dayChip, isOn && styles.dayChipActive]}
                    >
                      <Text style={[styles.dayChipText, isOn && styles.dayChipTextActive]}>
                        {day}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
};

// ─── ProfileAvatar ────────────────────────────────────────────────────────────

const ProfileAvatar: React.FC<{ photoUri: string; name: string; size: number; Colors: any }> = ({
  photoUri, name, size, Colors,
}) => {
  const initials = getInitials(name);
  const bgColor = getAvatarColor(name);

  if (photoUri) {
    return (
      <Image
        source={{ uri: photoUri }}
        style={{
          width: size, height: size, borderRadius: size / 2,
          backgroundColor: Colors.border,
        }}
        resizeMode="cover"
      />
    );
  }

  return (
    <View
      style={{
        width: size, height: size, borderRadius: size / 2,
        backgroundColor: bgColor,
        alignItems: 'center', justifyContent: 'center',
      }}
    >
      <Text style={{ color: Colors.onPrimary, fontSize: size * 0.36, fontWeight: Typography.bold }}>
        {initials}
      </Text>
    </View>
  );
};

// ─── Sub-components ───────────────────────────────────────────────────────────

const StatItem: React.FC<{ label: string; value: string; Colors: any }> = ({ label, value, Colors }) => (
  <View style={{ alignItems: 'center', flex: 1 }}>
    <Text style={{ fontSize: Typography.xl, fontWeight: Typography.bold, color: Colors.primary }}>
      {value}
    </Text>
    <Text style={{ fontSize: Typography.xs, color: Colors.textTertiary, marginTop: 2 }}>{label}</Text>
  </View>
);

const SettingRow: React.FC<{
  label: string;
  subtitle?: string;
  onPress?: () => void;
  right?: React.ReactNode;
  styles: any;
  Colors: any;
}> = ({ label, subtitle, onPress, right, styles, Colors }) => (
  <TouchableOpacity
    onPress={onPress}
    style={styles.settingRow}
    activeOpacity={onPress ? 0.7 : 1}
    disabled={!onPress && !right}
  >
    <View style={{ flex: 1 }}>
      <Text style={styles.settingLabel}>{label}</Text>
      {subtitle && <Text style={styles.settingSubtitle}>{subtitle}</Text>}
    </View>
    {right ?? (onPress && <Text style={{ color: Colors.textTertiary, fontSize: 18 }}>›</Text>)}
  </TouchableOpacity>
);

const ProfileField: React.FC<{
  label: string;
  placeholder: string;
  value: string;
  onChangeText: (v: string) => void;
  keyboardType?: any;
  styles: any;
  Colors: any;
}> = ({ label, placeholder, value, onChangeText, keyboardType, styles, Colors }) => {
  const { isDark } = useTheme();
  return (
  <View style={styles.profileField}>
    <Text style={styles.fieldLabel}>{label}</Text>
    <TextInput
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={Colors.primary}
      style={styles.fieldInput}
      placeholder={placeholder}
      placeholderTextColor={Colors.textTertiary}
      value={value}
      onChangeText={onChangeText}
      keyboardType={keyboardType || 'default'}
      autoCapitalize="words"
    />
  </View>
  );
};

// ─── Tailor Studio pilot settings ─────────────────────────────────────────────
// Worker URL + pilot token for AI design samples. Stored by the studio
// config service (never in shop settings/backup). Test connection saves the
// current values first, then checks worker health and remaining samples.

const StudioPilotCard: React.FC = () => {
  const { colors: Colors, shadow, isDark } = useTheme();
  const [workerUrl, setWorkerUrl] = useState('');
  const [pilotToken, setPilotToken] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<'save' | 'clear' | 'test' | null>(null);
  const [status, setStatus] = useState<{ tone: 'ok' | 'warn' | 'error'; text: string } | null>(null);

  const cardStyles = useMemo(() => StyleSheet.create({
    hint: { fontSize: Typography.xs, color: Colors.textTertiary, lineHeight: 17, marginBottom: Spacing.md },
    label: {
      fontSize: Typography.sm, fontWeight: Typography.semibold,
      color: Colors.textSecondary, marginBottom: Spacing.sm, marginTop: Spacing.sm,
    },
    input: {
      backgroundColor: Colors.inputBackground,
      borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.lg,
      paddingHorizontal: Spacing.base, paddingVertical: Spacing.md,
      fontSize: Typography.base, color: Colors.textPrimary,
    },
    statusText: { fontSize: Typography.sm, lineHeight: 19, marginTop: Spacing.md },
    primaryBtn: {
      backgroundColor: Colors.primary, borderRadius: Radius.md,
      paddingVertical: 12, alignItems: 'center', marginTop: Spacing.md, ...shadow.sm,
    },
    primaryBtnText: { color: Colors.onPrimary, fontSize: Typography.sm, fontWeight: Typography.semibold },
    secondaryBtn: {
      backgroundColor: Colors.primaryFaint, borderRadius: Radius.md,
      paddingVertical: 12, alignItems: 'center', marginTop: Spacing.sm,
    },
    secondaryBtnText: { color: Colors.primary, fontSize: Typography.sm, fontWeight: Typography.semibold },
    clearBtn: { paddingVertical: Spacing.sm, alignItems: 'center', marginTop: Spacing.xs },
    clearBtnText: { color: Colors.overdue, fontSize: Typography.sm, fontWeight: Typography.medium },
    btnDisabled: { opacity: 0.4 },
  }), [Colors, shadow]);

  useEffect(() => {
    let live = true;
    getStudioConfig()
      .then((config) => {
        if (!live) return;
        setWorkerUrl(config.workerUrl ?? '');
        setPilotToken(config.pilotToken ?? '');
        setLoaded(true);
      })
      .catch(() => { if (live) setLoaded(true); });
    return () => { live = false; };
  }, []);

  /** Validate + persist the current inputs. Returns normalized URL or null. */
  const persistInputs = async (): Promise<string | null> => {
    const normalized = normalizeWorkerUrl(workerUrl);
    if (!normalized) {
      setStatus({ tone: 'error', text: 'Enter a valid worker URL, for example https://tailor-studio.example.workers.dev' });
      return null;
    }
    if (!pilotToken.trim()) {
      setStatus({ tone: 'error', text: 'Enter the pilot token you were given for Tailor Studio.' });
      return null;
    }
    await setStudioConfig({ workerUrl: normalized, pilotToken: pilotToken.trim() });
    setWorkerUrl(normalized);
    return normalized;
  };

  const handleSave = async () => {
    if (busy) return;
    setBusy('save');
    setStatus(null);
    try {
      const normalized = await persistInputs();
      if (normalized) {
        setStatus({ tone: 'ok', text: 'Saved. Tap Test connection to confirm the worker accepts this token.' });
      }
    } catch {
      setStatus({ tone: 'error', text: 'Could not save the Studio settings on this phone.' });
    } finally {
      setBusy(null);
    }
  };

  const handleTest = async () => {
    if (busy) return;
    setBusy('test');
    setStatus(null);
    try {
      const normalized = await persistInputs();
      if (!normalized) return;
      const health = await checkHealth();
      if (!health.ok) {
        setStatus({
          tone: 'warn',
          text: `Saved, but the worker did not report healthy${health.message ? ` (${health.message})` : ''}. Check the URL and your connection, then test again.`,
        });
        return;
      }
      const credits = await fetchCredits();
      const left = Math.max(0, credits.remainingToday);
      setStatus({
        tone: 'ok',
        text: `Connected. ${left} of ${credits.perTailorCap} samples left today. Open Tailor Studio from the drawer or a job to generate.`,
      });
    } catch (error) {
      const kind = error instanceof StudioError ? error.kind : (error as { kind?: string } | null)?.kind;
      const message =
        kind === 'unauthorized'
          ? 'The worker rejected this pilot token. Check the token and test again.'
          : kind === 'offline'
            ? 'The worker could not be reached. Check the URL and your data or Wi-Fi, then test again.'
            : kind === 'daily_limit'
              ? 'Connected, but today\u2019s sample limit is already used up. More samples unlock tomorrow.'
              : kind === 'not_configured'
                ? 'Add the worker URL and pilot token above, then test again.'
                : error instanceof Error && error.message
                  ? error.message
                  : 'Connection test failed. Check the URL and token, then try again.';
      setStatus({ tone: 'error', text: message });
    } finally {
      setBusy(null);
    }
  };

  const handleClear = () => {
    if (busy) return;
    Alert.alert(
      'Disconnect Tailor Studio?',
      'The worker URL and pilot token will be removed from this phone. Saved design concepts stay.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: async () => {
            setBusy('clear');
            try {
              await clearStudioConfig();
              setWorkerUrl('');
              setPilotToken('');
              setStatus({ tone: 'warn', text: 'Disconnected. Tailor Studio generation is off until you connect again.' });
            } catch {
              setStatus({ tone: 'error', text: 'Could not clear the Studio settings.' });
            } finally {
              setBusy(null);
            }
          },
        },
      ]
    );
  };

  const statusColor =
    status?.tone === 'ok' ? Colors.ready : status?.tone === 'warn' ? Colors.dueSoon : Colors.overdue;

  return (
    <Card>
      <Text style={cardStyles.hint}>
        Connect the design worker to generate AI samples in Tailor Studio. Test connection
        saves these values first. Customer names and phone numbers are never sent to the AI.
      </Text>

      <Text style={cardStyles.label}>Worker URL</Text>
      <TextInput
        style={cardStyles.input}
        placeholder="https://tailor-studio.example.workers.dev"
        placeholderTextColor={Colors.textTertiary}
        selectionColor={Colors.primary}
        keyboardAppearance={isDark ? 'dark' : 'light'}
        value={workerUrl}
        onChangeText={setWorkerUrl}
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        editable={loaded && !busy}
        accessibilityLabel="Tailor Studio worker URL"
      />

      <Text style={cardStyles.label}>Pilot token</Text>
      <TextInput
        style={cardStyles.input}
        placeholder="Paste your pilot token"
        placeholderTextColor={Colors.textTertiary}
        selectionColor={Colors.primary}
        keyboardAppearance={isDark ? 'dark' : 'light'}
        value={pilotToken}
        onChangeText={setPilotToken}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        editable={loaded && !busy}
        accessibilityLabel="Tailor Studio pilot token"
      />

      {status && (
        <Text style={[cardStyles.statusText, { color: statusColor }]} accessibilityLiveRegion="polite">
          {status.text}
        </Text>
      )}

      <TouchableOpacity
        style={[cardStyles.primaryBtn, (!loaded || !!busy) && cardStyles.btnDisabled]}
        activeOpacity={0.85}
        onPress={handleTest}
        disabled={!loaded || !!busy}
        accessibilityRole="button"
        accessibilityLabel="Test Tailor Studio connection"
        accessibilityState={{ disabled: !loaded || !!busy }}
      >
        {busy === 'test'
          ? <ActivityIndicator color={Colors.onPrimary} size="small" />
          : <Text style={cardStyles.primaryBtnText}>Test connection</Text>}
      </TouchableOpacity>
      <TouchableOpacity
        style={[cardStyles.secondaryBtn, (!loaded || !!busy) && cardStyles.btnDisabled]}
        activeOpacity={0.85}
        onPress={handleSave}
        disabled={!loaded || !!busy}
        accessibilityRole="button"
        accessibilityLabel="Save Tailor Studio settings"
        accessibilityState={{ disabled: !loaded || !!busy }}
      >
        {busy === 'save'
          ? <ActivityIndicator color={Colors.primary} size="small" />
          : <Text style={cardStyles.secondaryBtnText}>Save</Text>}
      </TouchableOpacity>
      <TouchableOpacity
        style={[cardStyles.clearBtn, (!loaded || !!busy) && cardStyles.btnDisabled]}
        activeOpacity={0.85}
        onPress={handleClear}
        disabled={!loaded || !!busy}
        accessibilityRole="button"
        accessibilityLabel="Clear Tailor Studio settings"
        accessibilityState={{ disabled: !loaded || !!busy }}
      >
        <Text style={cardStyles.clearBtnText}>Clear / disconnect</Text>
      </TouchableOpacity>
    </Card>
  );
};

export default AccountScreen;
