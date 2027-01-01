import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView, Image, Animated,
} from 'react-native';
import { DrawerContentComponentProps } from '@react-navigation/drawer';
import { Typography, Spacing, Radius, ScreenLayout, Motion } from '../../constants/theme';
import {
  HomeIcon, AccountIcon, HelpIcon,
  ReportsIcon, NotepadIcon, SparkleIcon, Logo, SvgIcon,
} from './Icons';
import { useStore } from '../../context/store';
import { useTheme } from '../../context/ThemeContext';
import { AppearanceSelector } from './AppearanceSelector';
import { getInitials, getAvatarColor } from '../../utils/helpers';
import Constants from 'expo-constants';
import { AccountSession } from '../../services/account/accountLogic';
import { loadSession, signOut } from '../../services/account/accountService';
import { fetchFlags } from '../../services/flags/flagsService';
import { enterEasing, useReducedMotion } from '../../utils/animations';

const DrawerContent: React.FC<DrawerContentComponentProps> = (props) => {
  const { navigation, state } = props;
  const { unreadNotificationCount, overdueJobs, dueToday, settings } = useStore();
  const { colors: C, shadow } = useTheme();
  const styles = useMemo(() => makeStyles(C), [C]);

  // Real session from SecureStore — never a fake signed-in state.
  const [session, setSession] = useState<AccountSession | null>(null);
  const [pilot, setPilot] = useState(false);
  // Profile options: small dropdown anchored to the profile area,
  // floating over the drawer menu — pushes nothing down.
  const [profileOpen, setProfileOpen] = useState(false);
  const [headerBottom, setHeaderBottom] = useState(152);
  const profileAnim = useRef(new Animated.Value(0)).current;
  const reducedMotion = useReducedMotion();
  useEffect(() => {
    Animated.timing(profileAnim, {
      toValue: profileOpen ? 1 : 0,
      duration: reducedMotion ? 0 : Motion.duration.base,
      easing: enterEasing,
      useNativeDriver: true,
    }).start();
  }, [profileOpen, profileAnim, reducedMotion]);
  const refreshSession = useCallback(async () => {
    setSession(await loadSession().catch(() => null));
    fetchFlags().then((f) => setPilot(!!f.pilotCohort)).catch(() => {});
  }, []);
  useEffect(() => {
    void refreshSession();
    const unsub = (navigation as any).addListener?.('focus', refreshSession);
    return unsub;
  }, [navigation, refreshSession]);

  const shopName   = settings?.shopName   || 'My Shop';
  const tailorName = settings?.tailorName || 'Tailor';
  const photoUri   = settings?.profilePhotoUri || '';

  // Improvement #11 — jobs needing attention shown in drawer header
  const attentionCount = (overdueJobs?.length ?? 0) + (dueToday?.length ?? 0);

  const navItems = [
    { key: 'MainTabs',          label: 'Home',    Icon: HomeIcon },
    { key: 'FinancialsScreen',  label: 'Money',   Icon: ReportsIcon },
    { key: 'ScratchPadScreen',  label: 'Notes',  Icon: NotepadIcon },
    { key: 'TailorStudioScreen', label: 'AI Studio', Icon: SparkleIcon },
    { key: 'AccountScreen',     label: 'Account',      Icon: AccountIcon },
    { key: 'HelpScreen',        label: 'Help',         Icon: HelpIcon },
    { key: 'PrivacyScreen',     label: 'Privacy',      Icon: (p: any) => <SvgIcon name="lock-closed-outline" size={p.size} color={p.color} /> },
  ];

  const currentRoute = state.routeNames[state.index];

  return (
    <View style={styles.container}>
      {/* ─── Header: profile = account context ─── */}
      <TouchableOpacity
        style={styles.header}
        onLayout={(e) => setHeaderBottom(e.nativeEvent.layout.y + e.nativeEvent.layout.height)}
        onPress={() => setProfileOpen((open) => !open)}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={session ? `Account, signed in as ${session.user.email}` : 'Account, on this phone only. Log in or create account'}
        accessibilityState={{ expanded: profileOpen }}
      >
        <View style={styles.avatarWrap}>
          {photoUri ? (
            <Image source={{ uri: photoUri }} style={styles.avatarPhoto} resizeMode="cover" />
          ) : (
            <DrawerAvatar name={shopName} size={44} C={C} />
          )}
        </View>
        <View style={styles.headerText}>
          <Text style={styles.shopName} numberOfLines={1}>{shopName}</Text>
          <Text style={styles.shopRole} numberOfLines={1}>
            {session
              ? `${session.user.displayName || tailorName} · ${session.user.email}`
              : tailorName}
          </Text>
          <Text style={styles.accountState} numberOfLines={1}>
            {session ? (pilot ? 'Signed in · Free early access' : 'Signed in · Free while testing') : 'Not signed in'}
          </Text>
          {attentionCount > 0 && (
            <Text style={styles.attentionText}>
              {attentionCount} job{attentionCount !== 1 ? 's' : ''} need attention
            </Text>
          )}
        </View>
        <Animated.View style={{ transform: [{ rotate: profileAnim.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '90deg'] }) }] }}>
          <SvgIcon name="chevron-forward" size={18} color={C.drawerTextMuted} />
        </Animated.View>
      </TouchableOpacity>
      {/* ─── Profile dropdown: anchored fly-out over the menu ─── */}
      {profileOpen && (
        <TouchableOpacity
          style={styles.profileBackdrop}
          activeOpacity={1}
          onPress={() => setProfileOpen(false)}
          accessibilityRole="button"
          accessibilityLabel="Close account options"
        />
      )}
      <Animated.View
        style={[
          styles.profileFlyout,
          shadow.lg,
          {
            top: headerBottom + 4,
            opacity: profileAnim,
            transform: [
              { translateY: profileAnim.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) },
              { scale: profileAnim.interpolate({ inputRange: [0, 1], outputRange: [0.98, 1] }) },
            ],
          },
        ]}
        pointerEvents={profileOpen ? 'auto' : 'none'}
        accessibilityElementsHidden={!profileOpen}
        importantForAccessibility={profileOpen ? 'auto' : 'no-hide-descendants'}
      >
        <View style={styles.profileFlyoutInner}>
          {(session ? [
            { label: 'Account', destructive: false,
              onPress: () => { setProfileOpen(false); navigation.navigate('AccountScreen'); } },
            { label: 'Log out', destructive: true,
              onPress: async () => { setProfileOpen(false); await signOut(); setSession(null); } },
          ] : [
            { label: 'Log in', destructive: false,
              onPress: () => { setProfileOpen(false); navigation.navigate('AccountScreen', { authMode: 'signIn' }); } },
            { label: 'Create account', destructive: false,
              onPress: () => { setProfileOpen(false); navigation.navigate('AccountScreen', { authMode: 'create' }); } },
          ]).map((action, index) => (
            <TouchableOpacity
              key={action.label}
              style={[styles.profileAction, index > 0 && styles.profileActionDivider]}
              onPress={action.onPress}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={action.label}
            >
              <Text style={[styles.profileActionLabel, action.destructive && styles.profileActionDestructive]} numberOfLines={1}>
                {action.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </Animated.View>
      {/* ─── Nav Items ─── */}
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.navList}>
        {navItems.map(({ key, label, Icon }) => {
          const isActive = currentRoute === key;
          const iconColor = isActive ? C.primaryLight : C.drawerTextMuted;
          return (
            <TouchableOpacity
              key={key}
              onPress={() => navigation.navigate(key)}
              activeOpacity={0.8}
              style={[styles.navItem, isActive && styles.navItemActive]}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected: isActive }}
            >
              <Icon size={20} color={iconColor} />
              <Text style={[styles.navLabel, isActive && styles.navLabelActive]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* ─── Footer ─── */}
      <View style={styles.footer}>
        <Text style={styles.themeLabel}>Theme</Text>
        <View style={{ marginBottom: Spacing.md }}>
          <AppearanceSelector onDrawer />
        </View>
        <View style={styles.brandRow}>
          <Logo size={20} variant="white" />
          <Text style={styles.footerText}>TailorBook v{Constants.expoConfig?.version ?? ''}</Text>
        </View>
        <Text style={styles.footerSub}>Your records stay on this phone</Text>
      </View>
    </View>
  );
};

const DrawerAvatar: React.FC<{ name: string; size: number; C: any }> = ({ name, size, C }) => {
  const initials = getInitials(name);
  const bg = getAvatarColor(name);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: C.onPrimary, fontSize: size * 0.36, fontWeight: Typography.bold }}>{initials}</Text>
    </View>
  );
};

function makeStyles(C: any) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: C.drawerBg },
    header: {
      paddingTop: 64, paddingBottom: Spacing.md, minHeight: 44, paddingHorizontal: ScreenLayout.gutter,
      flexDirection: 'row', alignItems: 'center', gap: Spacing.md,
    },
    brandRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    avatarWrap: { width: 44, height: 44, borderRadius: 22, overflow: 'hidden', backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
    avatarPhoto: { width: 44, height: 44 },
    headerText: { flex: 1 },
    shopName: { color: C.drawerText, fontSize: Typography.md, fontWeight: Typography.bold },
    shopRole: { color: C.drawerTextMuted, fontSize: Typography.sm, marginTop: 2 },
    accountState: { color: C.drawerTextMuted, fontSize: Typography.xs, marginTop: 2 },
    attentionText: { color: C.drawerAttention, fontSize: Typography.xs, fontWeight: Typography.semibold, marginTop: 2 },
    profileBackdrop: {
      position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 9,
    },
    // ~30% of drawer width, floored so "Create account" stays readable;
    // anchored to the profile's right edge, floating over the menu.
    profileFlyout: {
      position: 'absolute', right: ScreenLayout.gutter, width: 168, zIndex: 10,
      borderRadius: Radius.md, backgroundColor: C.drawerActive,
      borderWidth: 1, borderColor: C.drawerDivider, overflow: 'hidden',
    },
    profileFlyoutInner: {},
    profileAction: {
      justifyContent: 'center', minHeight: 44,
      paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm,
    },
    profileActionDivider: { borderTopWidth: 1, borderTopColor: C.drawerDivider },
    profileActionLabel: { fontSize: Typography.sm, color: C.drawerText, fontWeight: Typography.medium },
    profileActionDestructive: { color: C.drawerAttention },
    navList: { paddingVertical: Spacing.sm, paddingHorizontal: Spacing.md },
    navItem: {
      flexDirection: 'row', alignItems: 'center', minHeight: ScreenLayout.optionsRowMinHeight,
      paddingHorizontal: Spacing.md, borderRadius: Radius.lg, marginBottom: 4, gap: Spacing.md,
    },
    navItemActive: { backgroundColor: C.drawerActive },
    navLabel: { flex: 1, fontSize: Typography.base, color: C.drawerTextMuted, fontWeight: Typography.medium },
    navLabelActive: { color: C.drawerText, fontWeight: Typography.semibold },
    themeLabel: { color: C.drawerText, fontSize: Typography.base, fontWeight: Typography.semibold, marginBottom: Spacing.sm },
    footer: { paddingHorizontal: ScreenLayout.gutter, paddingTop: Spacing.lg, paddingBottom: 32 },
    footerText: { color: C.drawerTextMuted, fontSize: Typography.xs, fontWeight: Typography.medium },
    footerSub: { color: C.drawerMutedFaint, fontSize: 10, marginTop: 2 },
  });
}

export default DrawerContent;
