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
import { Typography, Spacing, Radius, Shadow } from '../../constants/theme';
import { HelpIcon, MenuIcon, BackIcon } from '../../components/common/Icons';
import { Card, Divider } from '../../components/common/UI';
import { useTheme } from '../../context/ThemeContext';

const FAQ_ITEMS = [
  {
    q: 'How do I add a new customer?',
    a: 'Tap "Register New Customer" on the home screen or the + button on the Customers screen. Fill in the name and phone number — that\'s all you need to start.',
  },
  {
    q: 'How do I track job progress?',
    a: 'Open a job and tap "Mark as [Next Status]" to advance it through the pipeline: Pending → Cutting → Sewing → Finishing → Ready → Delivered.',
  },
  {
    q: 'Will I get reminders about delivery dates?',
    a: 'Yes. TailorBook reminds you 7 days, 3 days and 1 day before delivery, on delivery day at 8:00 AM, then daily while a job is overdue. If reminders are not arriving, open Account, then Notifications: allow reminders, tap "Remind me exactly on time", and try a reminder to check.',
  },
  {
    q: 'Can I reuse a customer\'s measurements?',
    a: 'Yes. When creating a job, scroll to the Measurements section and tap "Use existing measurements" to copy a saved set with one tap.',
  },
  {
    q: 'Does the app work without internet?',
    a: 'Your customers, jobs and measurements work fully without internet. Only Tailor Studio design samples need data or Wi-Fi.',
  },
  {
    q: 'How do I add a fabric sample photo?',
    a: 'When creating or editing a job, scroll to "Sample Reference" and tap "Take Photo" or "From Gallery" to attach a reference image.',
  },
  {
    q: 'How do I keep a copy of my records?',
    a: 'Tap "Save a copy" on the home screen, or go to Account, then "Your records". TailorBook makes one file with all your customers, jobs, measurements and photos. Keep it somewhere safe, like your Drive or a WhatsApp chat with yourself.',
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
  const { colors: Colors, shadow} = useTheme();
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.base,
      paddingVertical: Spacing.md,
    },
    headerTitle: { fontSize: Typography.xl, fontWeight: Typography.bold, color: Colors.textPrimary },
    scroll: { paddingHorizontal: Spacing.base },
    heroSection: {
      alignItems: 'center',
      paddingVertical: Spacing.xl,
      marginBottom: Spacing.lg,
    },
    heroIcon: {
      width: 68,
      height: 68,
      borderRadius: 34,
      backgroundColor: Colors.primaryFaint,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: Spacing.md,
    },
    heroTitle: {
      fontSize: Typography.xl,
      fontWeight: Typography.bold,
      color: Colors.textPrimary,
      marginBottom: Spacing.sm,
    },
    heroSubtitle: {
      fontSize: Typography.sm,
      color: Colors.textSecondary,
      textAlign: 'center',
      lineHeight: 20,
    },
    section: { marginBottom: Spacing.xl },
    sectionLabel: {
      fontSize: Typography.xs,
      fontWeight: Typography.bold,
      color: Colors.textTertiary,
      textTransform: 'uppercase',
      letterSpacing: 1,
      marginBottom: Spacing.sm,
    },
    contactRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 12,
      paddingHorizontal: Spacing.base,
      gap: Spacing.md,
    },
    contactIcon: { fontSize: 20 },
    contactLabel: { fontSize: Typography.sm, color: Colors.textSecondary },
    contactValue: { fontSize: Typography.base, fontWeight: Typography.semibold, color: Colors.primary, marginTop: 1 },
    faqList: {
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      overflow: 'hidden',
      ...shadow.sm,
    },
    faqItem: { paddingHorizontal: Spacing.base },
    faqQuestion: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Spacing.md,
    },
    faqQuestionText: {
      flex: 1,
      fontSize: Typography.base,
      fontWeight: Typography.semibold,
      color: Colors.textPrimary,
      paddingRight: Spacing.md,
    },
    faqChevron: {
      fontSize: 20,
      color: Colors.textTertiary,
      fontWeight: Typography.bold,
    },
    faqAnswer: {
      fontSize: Typography.sm,
      color: Colors.textSecondary,
      lineHeight: 22,
      paddingBottom: Spacing.md,
    },
    infoRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: 12,
      paddingHorizontal: Spacing.base,
    },
    infoLabel: { fontSize: Typography.base, color: Colors.textSecondary },
    infoValue: { fontSize: Typography.base, fontWeight: Typography.medium, color: Colors.textPrimary },
    tagline: {
      textAlign: 'center',
      fontSize: Typography.sm,
      color: Colors.textTertiary,
      marginBottom: Spacing.md,
    },
  }), [Colors, shadow]);

  const toggle = (idx: number) => {
    setOpenIndex(openIndex === idx ? null : idx);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TouchableOpacity onPress={() => navigation.navigate('MainTabs')} hitSlop={{ top: 10, bottom: 10, left: 10, right: 6 }} accessibilityLabel="Back to home">
            <BackIcon size={22} color={Colors.textPrimary} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigation.dispatch(DrawerActions.openDrawer())} hitSlop={{ top: 10, bottom: 10, left: 6, right: 10 }} accessibilityLabel="Open menu">
            <MenuIcon size={22} color={Colors.textPrimary} />
          </TouchableOpacity>
        </View>
        <Text style={styles.headerTitle}>Help & Support</Text>
        <View style={{ width: 58 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {/* Hero */}
        <View style={styles.heroSection}>
          <View style={styles.heroIcon}>
            <HelpIcon size={32} color={Colors.primary} />
          </View>
          <Text style={styles.heroTitle}>How can we help?</Text>
          <Text style={styles.heroSubtitle}>
            Find answers to common questions below.
          </Text>
        </View>


        {/* FAQ */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Frequently Asked Questions</Text>
          <View style={styles.faqList}>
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
                >
                  <Text style={styles.faqQuestionText}>{item.q}</Text>
                  <Text
                    style={[
                      styles.faqChevron,
                      openIndex === idx && { transform: [{ rotate: '90deg' }] },
                    ]}
                  >
                    ›
                  </Text>
                </TouchableOpacity>
                {openIndex === idx && (
                  <Text style={styles.faqAnswer}>{item.a}</Text>
                )}
              </View>
            ))}
          </View>
        </View>

        {/* App Info */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>App Info</Text>
          <Card padding={0}>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Version</Text>
              <Text style={styles.infoValue}>1.0.0</Text>
            </View>
            <Divider />
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Build</Text>
              <Text style={styles.infoValue}>MVP Release</Text>
            </View>
            <Divider />
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Storage</Text>
              <Text style={styles.infoValue}>Local Device</Text>
            </View>
            <Divider />
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Notifications</Text>
              <Text style={styles.infoValue}>Local Only</Text>
            </View>
          </Card>
        </View>

        <Text style={styles.tagline}>Made for African tailors</Text>
        <View style={{ height: Spacing.xxxl }} />
      </ScrollView>
    </SafeAreaView>
  );
};

export default HelpScreen;
