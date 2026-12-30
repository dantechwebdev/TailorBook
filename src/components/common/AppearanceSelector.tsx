import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { AppearanceMode, Typography, Spacing, Radius } from '../../constants/theme';

const OPTIONS: { label: string; value: AppearanceMode; icon: string }[] = [
  { label: 'Light', value: 'light', icon: 'sunny-outline' },
  { label: 'Dark', value: 'dark', icon: 'moon-outline' },
  { label: 'System', value: 'system', icon: 'phone-portrait-outline' },
];

/**
 * Explicit Light / Dark / System choice — replaces the old cycle-toggle
 * switch whose on/off state lied about the actual selection. `onDrawer`
 * renders the variant for the always-dark drawer surface.
 */
export const AppearanceSelector: React.FC<{ onDrawer?: boolean }> = ({ onDrawer }) => {
  const { colors: C, appearance, setAppearance } = useTheme();
  const trackBg = onDrawer ? C.drawerActive : C.background;
  const idleText = onDrawer ? C.drawerTextMuted : C.textSecondary;
  return (
    <View
      style={[styles.row, { backgroundColor: trackBg, borderColor: onDrawer ? C.drawerDivider : C.border }]}
      accessibilityRole="radiogroup"
      accessibilityLabel="Theme"
    >
      {OPTIONS.map((opt) => {
        const selected = appearance === opt.value;
        return (
          <TouchableOpacity
            key={opt.value}
            onPress={() => setAppearance(opt.value)}
            activeOpacity={0.8}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={`${opt.label} theme`}
            style={[
              styles.option,
              selected && { backgroundColor: C.primary },
            ]}
          >
            <Ionicons
              name={opt.icon as any}
              size={16}
              color={selected ? C.onPrimary : idleText}
            />
            <Text
              style={[
                styles.label,
                { color: selected ? C.onPrimary : idleText },
                selected && styles.labelSelected,
              ]}
            >
              {opt.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: 3,
    gap: 3,
  },
  option: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.sm,
    minHeight: 40,
  },
  label: { fontSize: Typography.sm, fontWeight: Typography.medium },
  labelSelected: { fontWeight: Typography.bold },
});
