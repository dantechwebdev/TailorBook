import React, { useEffect, useRef } from 'react';
import { Animated, Easing, View, Text, Pressable, StyleSheet } from 'react-native';
import { createDrawerNavigator } from '@react-navigation/drawer';
import { createStackNavigator } from '@react-navigation/stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';
import { useStore } from '../context/store';
import { Typography, Spacing, Radius, Motion } from '../constants/theme';
import { useReducedMotion } from '../utils/animations';

// ─── Screens ──────────────────────────────────────────────────────────────────
import HomeScreen from '../screens/home/HomeScreen';
import CustomerListScreen from '../screens/customers/CustomerListScreen';
import CustomerDetailScreen from '../screens/customers/CustomerDetailScreen';
import CustomerCreateScreen from '../screens/customers/CustomerCreateScreen';
import CustomerEditScreen from '../screens/customers/CustomerEditScreen';
import JobListScreen from '../screens/jobs/JobListScreen';
import JobDetailScreen from '../screens/jobs/JobDetailScreen';
import NewOrderFlow from '../screens/jobs/NewOrderFlow/index';
import JobEditScreen from '../screens/jobs/JobEditScreen';
import MeasurementFormScreen from '../screens/measurements/MeasurementFormScreen';
import NotificationsScreen from '../screens/notifications/NotificationsScreen';
import ScheduleScreen from '../screens/schedule/ScheduleScreen';
import AccountScreen from '../screens/settings/AccountScreen';
import HelpScreen from '../screens/settings/HelpScreen';
import PrivacyScreen from '../screens/settings/PrivacyScreen';
import FinancialsScreen from '../screens/financials/FinancialsScreen';
import ScratchPadScreen from '../screens/scratchpad/ScratchPadScreen';
import TailorStudioScreen from '../screens/tailorstudio/TailorStudioScreen';
import DrawerContent from '../components/common/DrawerContent';

// ─── Tab Icons ─────────────────────────────────────────────────────────────────
import {
  HomeIcon, JobsIcon, CustomersIcon, CalendarIcon, NotificationsIcon,
} from '../components/common/Icons';

// ─── Navigator instances ───────────────────────────────────────────────────────
const Drawer = createDrawerNavigator();
const Tab = createBottomTabNavigator();
const HomeStack = createStackNavigator();
const CustomerStack = createStackNavigator();
const JobStack = createStackNavigator();
const ScheduleStack = createStackNavigator();

// Screen transition: fade + short slide, 260ms ease-out (motion tokens).
// Transform + opacity only; the previous screen dims a touch for depth.
const fadeSlideInterpolator = ({ current, next, layouts }: any) => {
  const progress = Animated.add(
    current.progress,
    next ? next.progress : 0
  );
  return {
    cardStyle: {
      opacity: current.progress.interpolate({
        inputRange: [0, 1],
        outputRange: [0, 1],
      }),
      transform: [
        {
          translateX: current.progress.interpolate({
            inputRange: [0, 1],
            outputRange: [Math.min(32, layouts.screen.width * 0.08), 0],
          }),
        },
      ],
    },
    overlayStyle: {
      opacity: progress.interpolate({
        inputRange: [0, 1, 2],
        outputRange: [0, 0.08, 0.08],
      }),
    },
  };
};

const stackScreenOptions = {
  headerShown: false,
  cardStyle: { backgroundColor: 'transparent' },
  gestureEnabled: true,
  animationEnabled: true,
  cardStyleInterpolator: fadeSlideInterpolator,
  transitionSpec: {
    open: {
      animation: 'timing' as const,
      config: {
        duration: Motion.duration.screen,
        easing: Easing.bezier(...Motion.easing.enter),
      },
    },
    close: {
      animation: 'timing' as const,
      config: {
        duration: Motion.duration.fast,
        easing: Easing.bezier(...Motion.easing.exit),
      },
    },
  },
};

// ─── Stack Navigators ──────────────────────────────────────────────────────────

const HomeStackNav = () => (
  <HomeStack.Navigator screenOptions={stackScreenOptions}>
    <HomeStack.Screen name="Home" component={HomeScreen} />
  </HomeStack.Navigator>
);

const CustomerStackNav = () => (
  <CustomerStack.Navigator screenOptions={stackScreenOptions}>
    <CustomerStack.Screen name="CustomerList" component={CustomerListScreen} />
    <CustomerStack.Screen name="CustomerDetail" component={CustomerDetailScreen} />
    <CustomerStack.Screen name="CustomerCreate" component={CustomerCreateScreen} />
    <CustomerStack.Screen name="CustomerEdit" component={CustomerEditScreen} />
    <CustomerStack.Screen name="NewOrderFlow" component={NewOrderFlow} />
    <CustomerStack.Screen name="JobDetail" component={JobDetailScreen} />
    <CustomerStack.Screen name="MeasurementForm" component={MeasurementFormScreen} />
    {/* Params: { jobId?: string; customerId?: string } */}
    <CustomerStack.Screen name="TailorStudioScreen" component={TailorStudioScreen} />
  </CustomerStack.Navigator>
);

const JobStackNav = () => (
  <JobStack.Navigator screenOptions={stackScreenOptions}>
    <JobStack.Screen name="JobList" component={JobListScreen} />
    <JobStack.Screen name="JobDetail" component={JobDetailScreen} />
    <JobStack.Screen name="NewOrderFlow" component={NewOrderFlow} />
    <JobStack.Screen name="JobEdit" component={JobEditScreen} />
    <JobStack.Screen name="CustomerDetail" component={CustomerDetailScreen} />
    <JobStack.Screen name="MeasurementForm" component={MeasurementFormScreen} />
    {/* Params: { jobId?: string; customerId?: string } */}
    <JobStack.Screen name="TailorStudioScreen" component={TailorStudioScreen} />
  </JobStack.Navigator>
);

const ScheduleStackNav = () => (
  <ScheduleStack.Navigator screenOptions={stackScreenOptions}>
    <ScheduleStack.Screen name="Schedule" component={ScheduleScreen} />
    <ScheduleStack.Screen name="JobDetail" component={JobDetailScreen} />
    <ScheduleStack.Screen name="TailorStudioScreen" component={TailorStudioScreen} />
  </ScheduleStack.Navigator>
);

// Tab micro-interaction: icon settles at 1.08 with a growing indicator
// pill when focused — spring, no bounce, still under reduced motion.
const TabMicro: React.FC<{ focused: boolean; children: React.ReactNode }> = ({
  focused,
  children,
}) => {
  const { colors: C } = useTheme();
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(focused ? 1.08 : 1)).current;
  const pill = useRef(new Animated.Value(focused ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) {
      scale.setValue(focused ? 1.08 : 1);
      pill.setValue(focused ? 1 : 0);
      return;
    }
    Animated.parallel([
      Animated.spring(scale, {
        toValue: focused ? 1.08 : 1, useNativeDriver: true, ...Motion.spring,
      }),
      Animated.timing(pill, {
        toValue: focused ? 1 : 0,
        duration: Motion.duration.fast,
        easing: Easing.bezier(...Motion.easing.enter),
        useNativeDriver: true,
      }),
    ]).start();
  }, [focused, reduced, scale, pill]);
  return (
    <View style={{ alignItems: 'center' }}>
      <Animated.View
        style={[
          tabStyles.activePill,
          {
            backgroundColor: C.primaryFaint,
            opacity: pill,
            transform: [{ scaleX: pill }],
          },
        ]}
      />
      <Animated.View style={{ transform: [{ scale }] }}>{children}</Animated.View>
    </View>
  );
};

// ─── Custom Tab Bar ────────────────────────────────────────────────────────────
// Built from scratch so it matches TailorBook's design system exactly.

const TabBar: React.FC<any> = ({ state, descriptors, navigation }) => {
  const { colors: C, shadow} = useTheme();
  const { unreadNotificationCount } = useStore();
  const insets = useSafeAreaInsets();

  const TABS = [
    { name: 'HomeTab',        label: 'Home',      Icon: HomeIcon },
    { name: 'JobsStack',      label: 'Jobs',       Icon: JobsIcon },
    { name: 'CustomersStack', label: 'Customers',  Icon: CustomersIcon },
    { name: 'ScheduleTab',    label: 'Schedule',   Icon: CalendarIcon },
    { name: 'NotificationsScreen', label: 'Alerts', Icon: NotificationsIcon },
  ];

  return (
    <View style={[tabStyles.bar, {
      backgroundColor: C.surface,
      borderTopColor: C.border,
      paddingBottom: insets.bottom || Spacing.sm,
      ...shadow.lg,
      elevation: 12,
    }]}>
      {TABS.map((tab, index) => {
        const isFocused = state.index === index;
        const { Icon } = tab;
        const hasNotifBadge = tab.name === 'NotificationsScreen' && unreadNotificationCount > 0;

        const onPress = () => {
          const event = navigation.emit({ type: 'tabPress', target: state.routes[index]?.key, canPreventDefault: true });
          if (event.defaultPrevented) return;
          if (!isFocused) {
            navigation.navigate(tab.name);
          } else {
            // Re-tapping the current tab returns to its first screen —
            // never stranded deep in a stack.
            const roots: Record<string, string> = {
              HomeTab: 'Home', JobsStack: 'JobList',
              CustomersStack: 'CustomerList', ScheduleTab: 'Schedule',
            };
            const root = roots[tab.name];
            if (root) navigation.navigate(tab.name, { screen: root });
          }
        };

        return (
          <View key={tab.name} style={tabStyles.tabItem}>
            <View style={tabStyles.tabTouch}>
              <TabMicro focused={isFocused}>
                <Icon
                  size={22}
                  color={isFocused ? C.primary : C.textTertiary}
                  strokeWidth={isFocused ? 2.2 : 1.6}
                />
              </TabMicro>
              <Text style={[tabStyles.tabLabel, { color: isFocused ? C.primary : C.textTertiary }]}>
                {tab.label}
              </Text>
              {hasNotifBadge && (
                <View style={[tabStyles.badge, { backgroundColor: C.overdue }]}>
                  <Text style={[tabStyles.badgeText, { color: C.onPrimary }]}>
                    {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
                  </Text>
                </View>
              )}
            </View>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={onPress}
              accessibilityRole="tab"
              accessibilityLabel={hasNotifBadge ? `${tab.label}, ${unreadNotificationCount} unread` : tab.label}
              accessibilityState={{ selected: isFocused }}
            />
          </View>
        );
      })}
    </View>
  );
};

const tabStyles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingTop: Spacing.sm,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    position: 'relative',
  },
  tabTouch: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: Spacing.xs,
    gap: 3,
    minWidth: 60,
    minHeight: 48,
  },
  activePill: {
    position: 'absolute',
    top: -6,
    width: 32,
    height: 3,
    borderRadius: 2,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: Typography.medium,
    letterSpacing: 0.2,
  },
  badge: {
    position: 'absolute',
    top: 0,
    right: 4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: Typography.bold,
  },
});

// ─── Bottom Tab Navigator ──────────────────────────────────────────────────────

const MainTabs: React.FC = () => (
  <Tab.Navigator
    tabBar={(props) => <TabBar {...props} />}
    screenOptions={{ headerShown: false }}
  >
    <Tab.Screen name="HomeTab" component={HomeStackNav} />
    <Tab.Screen name="JobsStack" component={JobStackNav} />
    <Tab.Screen name="CustomersStack" component={CustomerStackNav} />
    <Tab.Screen name="ScheduleTab" component={ScheduleStackNav} />
    <Tab.Screen name="NotificationsScreen" component={NotificationsScreen} />
  </Tab.Navigator>
);

// ─── Root Drawer (secondary navigation — wraps the tabs) ───────────────────────
// The drawer stays for Financials, ScratchPad, Tailor Studio, Account, Help.
// Tailor Studio is registered in the drawer with no params, and in the
// Job/Customer/Schedule stacks with { jobId, customerId } so designs can
// scope to a job. It connects automatically — no setup for the tailor.
// Auth and Subscription screens exist in the repo but are intentionally
// NOT registered: TailorBook is free while testing, with no paywall.
// The four primary screens live in the tab bar.

const AppNavigator: React.FC = () => {
  const { colors: C } = useTheme();
  return (
  <Drawer.Navigator
    drawerContent={(props) => <DrawerContent {...props} />}
    screenOptions={{
      headerShown: false,
      drawerType: 'slide',
      drawerStyle: { width: 280, backgroundColor: C.drawerBg },
      overlayColor: C.overlay,
      swipeEdgeWidth: 40,
    }}
  >
    {/* Primary — shown via tab bar */}
    <Drawer.Screen name="MainTabs"          component={MainTabs} />
    {/* Secondary — accessible only from drawer */}
    <Drawer.Screen name="FinancialsScreen"  component={FinancialsScreen} />
    <Drawer.Screen name="ScratchPadScreen"  component={ScratchPadScreen} />
    <Drawer.Screen name="TailorStudioScreen" component={TailorStudioScreen} />
    <Drawer.Screen name="AccountScreen"     component={AccountScreen} />
    <Drawer.Screen name="HelpScreen"        component={HelpScreen} />
    <Drawer.Screen name="PrivacyScreen"     component={PrivacyScreen} />
  </Drawer.Navigator>
  );
};

export default AppNavigator;
