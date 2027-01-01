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
    q: 'How do jobs work?',
    a: 'Jobs sit in delivery order. Expand one to see details, adjust delivery, or boost alerts for today. Open the job and choose Pending, Finished or Delivered at the bottom — Finished stops the alerts. Only Pending jobs are alerted.',
  },
  {
    q: 'Will I get reminders about delivery dates?',
    a: 'Yes. One morning alert lists your pending jobs in delivery order — top three in the popup, tap to open Jobs. Alerts stop when a job is ready or delivered.',
  },
  {
    q: 'How often will TailorBook alert me?',
    a: 'Once each morning by default, on your working days. For a pressing job, expand it in Jobs and boost alerts for today only — tomorrow it returns to the daily alert. You can pause the daily alert for a few days, or turn it off, in Account, then Notifications, or from the Jobs options.',
  },
  {
    q: 'What are quiet hours?',
    a: 'Hours when TailorBook stays silent, like 9pm to 7am, so reminders never wake you. Pick your quiet hours in Account, then Notifications, or choose None to hear alerts at any hour.',
  },
  {
    q: 'Why did one alert list several jobs?',
    a: 'The morning alert shows your top three pending jobs, then "+N more". Tap it to open Jobs, where every job sits in delivery order.',
  },
  {
    q: 'Reminders are late or not arriving. What do I check?',
    a: 'Open Account, then Notifications. Reminders must be allowed, and the status line says how many are set on this phone. Tap "Remind me exactly on time" and allow it, or your phone may deliver reminders late. If they arrive silently, turn sound on for Job alerts in phone settings. Tap "Try a reminder in 10 seconds" to check firing, and "Check my reminders" to set anything missing again.',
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
    a: 'In a new job, the Photos step takes fabric and reference photos. Editing a job also lets you change its first photo.',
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
    q: 'What does a free account unlock?',
    a: 'A safe copy of your records online and more AI Studio samples. Using another phone and sharing with staff are being prepared. Everything on this phone stays free while we test, account or not — no card needed.',
  },
  {
    q: 'What is the safe copy online?',
    a: 'With an account, TailorBook keeps a copy of your records online and saves changes by itself when you have internet. Account shows whether you are saved online or waiting. Keep your own saved copy file too — that is still the surest way to move phones today.',
  },
  {
    q: 'Safe copy online, or my own saved copy file?',
    a: 'Both protect you, differently. The safe copy online (with an account) updates by itself. Your own saved copy file (Account, then "Your records") is one file you keep wherever you like, and it works with no account. Keeping both is safest.',
  },
  {
    q: 'Can multiple tailors use one phone?',
    a: 'Yes — everyone using this phone sees the same record book. Sharing with staff on their own phones is being prepared.',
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
        subtitle="Answers in plain words."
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
