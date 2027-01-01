import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, DrawerActions } from '@react-navigation/native';
import { Typography, Spacing, ScreenLayout } from '../../constants/theme';
import { SvgIcon } from '../../components/common/Icons';
import { ScreenHeader } from '../../components/common/OptionsMenu';
import Constants from 'expo-constants';
import { useTheme } from '../../context/ThemeContext';

const FAQ_ITEMS = [
  {
    q: 'How do I add a new customer?',
    a: 'Tap "Add customer" on the Customers screen. Fill in the name and phone number — that\'s all you need to start.',
  },
  {
    q: 'How do I track job progress?',
    a: 'Open a job and tap the big button at the bottom to move it on: Pending, Cutting, Sewing, Finishing, Ready, then Delivered. To jump to any stage, tap the dots at the top right and choose "Change status".',
  },
  {
    q: 'Will I get reminders about delivery dates?',
    a: 'Yes. TailorBook alerts you about pending jobs at the rhythm you choose in Account, then Notifications — every morning by default, more often as delivery day gets close, and alerts stop when a job is ready or delivered. You can also set a different rhythm for one job from its options menu. If reminders are not arriving, open Account, then Notifications: allow reminders, tap "Remind me exactly on time", and try a reminder to check.',
  },
  {
    q: 'Can I reuse a customer\'s measurements?',
    a: 'Yes. In a new job, the Measurements step lets you pick a saved set. On the Measurements screen, open "Use an earlier set" to copy one.',
  },
  {
    q: 'Does the app work without internet?',
    a: 'Your customers, jobs and measurements work fully without internet. Only AI Studio design samples need data or Wi-Fi.',
  },
  {
    q: 'How do I add a fabric sample photo?',
    a: 'When creating or editing a job, use the Sample photo section: "Take photo" or "From gallery". Tap the photo afterwards for more options.',
  },
  {
    q: 'How do I keep a copy of my records?',
    a: 'Go to Account, then "Your records", and tap "Save a copy". TailorBook makes one file with all your customers, jobs, measurements and photos. Keep it somewhere safe, like your Drive or a WhatsApp chat with yourself.',
  },
  {
    q: 'I changed phones. How do I get my records back?',
    a: 'Install TailorBook on the new phone, finish the welcome setup, then go to Account, then "Your records", tap "Bring back my records" and pick your saved file. Your full record book comes back.',
  },
  {
    q: 'Can multiple tailors use one phone?',
    a: 'TailorBook keeps one record book per phone, with no accounts. Everyone using the phone sees the same records.',
  },
];

const HelpScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { colors: Colors } = useTheme();
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    scroll: { paddingHorizontal: ScreenLayout.gutter, paddingBottom: Spacing.xxxl },
    section: { marginBottom: ScreenLayout.sectionGap },
    sectionLabel: {
      fontSize: Typography.xs,
      fontWeight: Typography.bold,
      color: Colors.textTertiary,
      textTransform: 'uppercase',
      letterSpacing: 1,
      marginBottom: Spacing.sm,
    },
    faqItem: {},
    faqQuestion: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: ScreenLayout.optionsRowMinHeight,
      paddingVertical: Spacing.sm,
      gap: Spacing.md,
    },
    faqQuestionText: {
      flex: 1,
      fontSize: Typography.base,
      fontWeight: Typography.semibold,
      color: Colors.textPrimary,
      paddingRight: Spacing.md,
    },
    faqAnswer: {
      fontSize: Typography.base,
      color: Colors.textSecondary,
      lineHeight: 23,
      paddingBottom: Spacing.lg,
      paddingRight: Spacing.xl,
    },
    infoRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      minHeight: 52,
      borderBottomWidth: 1,
      borderBottomColor: Colors.borderLight,
    },
    infoLabel: { fontSize: Typography.base, color: Colors.textSecondary },
    infoValue: { fontSize: Typography.base, fontWeight: Typography.medium, color: Colors.textPrimary },
    tagline: {
      textAlign: 'center',
      fontSize: Typography.sm,
      color: Colors.textTertiary,
      marginBottom: Spacing.md,
    },
  }), [Colors]);

  const toggle = (idx: number) => {
    setOpenIndex(openIndex === idx ? null : idx);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title="Help"
        subtitle="Answers to the questions tailors ask most."
        onBack={() => navigation.navigate('MainTabs')}
        backLabel="Back to home"
        menuActions={[
          { label: 'Privacy', icon: 'lock-closed-outline', onPress: () => navigation.navigate('PrivacyScreen') },
          { label: 'Account', icon: 'person-outline', onPress: () => navigation.navigate('AccountScreen') },
          { label: 'Open menu', icon: 'menu-outline', onPress: () => navigation.dispatch(DrawerActions.openDrawer()) },
        ]}
      />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {/* FAQ */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Common questions</Text>
          <View>
            {FAQ_ITEMS.map((item, idx) => (
              <View
                key={idx}
                style={[
                  styles.faqItem,
                  idx < FAQ_ITEMS.length - 1 && { borderBottomWidth: 1, borderBottomColor: Colors.borderLight },
                ]}
              >
                <TouchableOpacity
                  onPress={() => toggle(idx)}
                  activeOpacity={0.8}
                  style={styles.faqQuestion}
                  accessibilityRole="button"
                  accessibilityLabel={item.q}
                  accessibilityState={{ expanded: openIndex === idx }}
                >
                  <Text style={styles.faqQuestionText}>{item.q}</Text>
                  <SvgIcon
                    name={openIndex === idx ? 'chevron-up-outline' : 'chevron-down-outline'}
                    size={20}
                    color={Colors.textTertiary}
                  />
                </TouchableOpacity>
                {openIndex === idx && (
                  <Text style={styles.faqAnswer}>{item.a}</Text>
                )}
              </View>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>About this app</Text>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Version</Text>
            <Text style={styles.infoValue}>{Constants.expoConfig?.version ?? ''}</Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Your records</Text>
            <Text style={styles.infoValue}>Kept on this phone</Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Reminders</Text>
            <Text style={styles.infoValue}>From this phone</Text>
          </View>
        </View>

        <Text style={styles.tagline}>Made for African tailors</Text>
      </ScrollView>
    </SafeAreaView>
  );
};

export default HelpScreen;
