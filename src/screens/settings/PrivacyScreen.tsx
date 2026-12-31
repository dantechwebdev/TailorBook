import React, { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, DrawerActions } from '@react-navigation/native';
import { Typography, Spacing } from '../../constants/theme';
import { MenuIcon, BackIcon } from '../../components/common/Icons';
import { Card } from '../../components/common/UI';
import { useTheme } from '../../context/ThemeContext';

// In-app privacy statement for the offline v1. Accurate by construction:
// there is no account, no server, and no analytics in this version.

const POINTS: Array<{ title: string; body: string }> = [
  {
    title: 'Your records stay on this phone',
    body: 'Your customers, measurements, jobs, prices and photos live on this phone. There is no account to create and no password to remember.',
  },
  {
    title: 'Tailor Studio designs',
    body: 'When you make design samples, only the outfit brief — and any outfit or fabric photo you add — is sent to make the samples. Customer names and phone numbers are never sent.',
  },
  {
    title: 'Keep your saved copy private',
    body: 'The copy you save contains your full record book, including customer phone numbers and photos. Anyone who gets that file can read it. Keep it somewhere private — for example your own Drive or a chat with yourself.',
  },
  {
    title: 'Deleting the app deletes the records',
    body: 'If you remove TailorBook or lose this phone without a saved copy kept somewhere else, your records cannot be brought back. Save a copy regularly, especially after busy days.',
  },
  {
    title: 'Messages you send',
    body: 'When you tap a WhatsApp or call button, TailorBook hands the message or number to WhatsApp or your phone app. What happens there is covered by those apps, not TailorBook.',
  },
];

const PrivacyScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { colors: Colors } = useTheme();
  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    header: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: Spacing.base, paddingVertical: Spacing.md,
    },
    headerTitle: { fontSize: Typography.xl, fontWeight: Typography.bold, color: Colors.textPrimary },
    scroll: { paddingHorizontal: Spacing.base, paddingBottom: Spacing.xxxl },
    intro: {
      fontSize: Typography.base, color: Colors.textSecondary,
      lineHeight: 22, marginBottom: Spacing.lg,
    },
    point: { marginBottom: Spacing.md },
    pointTitle: {
      fontSize: Typography.base, fontWeight: Typography.bold,
      color: Colors.textPrimary, marginBottom: Spacing.xs,
    },
    pointBody: { fontSize: Typography.sm, color: Colors.textSecondary, lineHeight: 20 },
  }), [Colors]);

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
        <Text style={styles.headerTitle}>Privacy</Text>
        <View style={{ width: 58 }} />
      </View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        <Text style={styles.intro}>
          TailorBook is your private record book. Here is exactly where your information goes:
        </Text>
        {POINTS.map((p) => (
          <Card key={p.title} style={styles.point}>
            <Text style={styles.pointTitle}>{p.title}</Text>
            <Text style={styles.pointBody}>{p.body}</Text>
          </Card>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
};

export default PrivacyScreen;
