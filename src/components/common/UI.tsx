import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  TextInput,
  ViewStyle,
  ImageStyle,
  TextStyle,
  Image,
} from 'react-native';
import { Typography, Spacing, Radius, Opacity, BorderWidth, IconSize, TouchTarget, CardLayout } from '../../constants/theme';
import { getInitials, getAvatarColor } from '../../utils/helpers';
import { useTheme } from '../../context/ThemeContext';

// ─── Primary Button ───────────────────────────────────────────────────────────

interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  disabled?: boolean;
  icon?: React.ReactNode;
  style?: ViewStyle;
  fullWidth?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  icon,
  style,
  fullWidth = true,
}) => {
  const { colors: Colors, shadow } = useTheme();
  const isDisabled = disabled || loading;

  const styles = useMemo(() => StyleSheet.create({
    btn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: Radius.lg,
      minHeight: TouchTarget.minimum,
    },
    btnFullWidth: { width: '100%' },
    btnDisabled: { opacity: Opacity.disabled },
    btnIcon: { marginRight: Spacing.sm },

    btn_primary: {
      backgroundColor: Colors.primary,
      ...shadow.sm,
    },
    btn_secondary: {
      backgroundColor: Colors.primaryFaint,
    },
    btn_ghost: {
      backgroundColor: 'transparent',
    },
    btn_danger: {
      backgroundColor: Colors.overdueLight,
    },

    btn_sm: { paddingVertical: Spacing.sm, paddingHorizontal: Spacing.md, borderRadius: Radius.md },
    btn_md: { paddingVertical: 15, paddingHorizontal: Spacing.lg, minHeight: 52 },
    btn_lg: { paddingVertical: 17, paddingHorizontal: Spacing.xl, minHeight: 56 },

    btnText: {
      fontWeight: Typography.semibold,
      letterSpacing: 0.2,
    },
    btnText_primary: { color: Colors.onPrimary },
    btnText_secondary: { color: Colors.primary },
    btnText_ghost: { color: Colors.primary },
    btnText_danger: { color: Colors.overdue },

    btnText_sm: { fontSize: Typography.sm },
    btnText_md: { fontSize: Typography.base },
    btnText_lg: { fontSize: Typography.md, fontWeight: Typography.bold },
  }), [Colors, shadow]);

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={isDisabled}
      activeOpacity={Opacity.pressed}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={[
        styles.btn,
        styles[`btn_${variant}`],
        styles[`btn_${size}`],
        fullWidth && styles.btnFullWidth,
        isDisabled && styles.btnDisabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={variant === 'primary' ? Colors.onPrimary : Colors.primary}
        />
      ) : (
        <>
          {icon && <View style={styles.btnIcon}>{icon}</View>}
          <Text style={[styles.btnText, styles[`btnText_${variant}`], styles[`btnText_${size}`]]}>
            {label}
          </Text>
        </>
      )}
    </TouchableOpacity>
  );
};

// ─── Avatar ───────────────────────────────────────────────────────────────────

interface AvatarProps {
  name: string;
  size?: number;
  photoUri?: string;
  style?: ViewStyle;
}

export const Avatar: React.FC<AvatarProps> = ({ name, size = 44, photoUri, style }) => {
  const { colors: Colors } = useTheme();
  const initials = getInitials(name);
  const bgColor = getAvatarColor(name);

  if (photoUri) {
    return (
      <Image
        source={{ uri: photoUri }}
        style={[
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: Colors.border,
          },
          style as ImageStyle | undefined,
        ]}
        resizeMode="cover"
      />
    );
  }

  return (
    <View
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: bgColor,
          alignItems: 'center',
          justifyContent: 'center',
        },
        style,
      ]}
    >
      <Text
        style={{
          color: Colors.onPrimary,
          fontSize: size * 0.38,
          fontWeight: Typography.bold,
          letterSpacing: 0.5,
        }}
      >
        {initials}
      </Text>
    </View>
  );
};

// ─── Status Badge ─────────────────────────────────────────────────────────────

import { getJobStatusConfig } from '../../constants/theme';
import { JobStatus } from '../../types';

interface StatusBadgeProps {
  status: JobStatus;
  size?: 'sm' | 'md';
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, size = 'md' }) => {
  const { colors: Colors } = useTheme();
  // Recomputed on every render from the live palette — never stale, no memo
  // needed since getJobStatusConfig is a cheap pure object literal build.
  const config = getJobStatusConfig(Colors)[status];
  return (
    <View
      style={{
        backgroundColor: config.bgColor,
        paddingHorizontal: size === 'sm' ? 8 : 10,
        paddingVertical: size === 'sm' ? 3 : 5,
        borderRadius: Radius.full,
        minHeight: 24,
        justifyContent: 'center',
      }}
    >
      <Text
        numberOfLines={1}
        style={{
          color: config.color,
          // Improvement #13: 12px not 11px — readable in compact lists
          fontSize: size === 'sm' ? 12 : Typography.sm,
          fontWeight: Typography.bold,
          letterSpacing: 0.2,
        }}
      >
        {config.label}
      </Text>
    </View>
  );
};

// ─── Section Header ───────────────────────────────────────────────────────────

interface SectionHeaderProps {
  title: string;
  action?: { label: string; onPress: () => void };
  style?: ViewStyle;
}

export const SectionHeader: React.FC<SectionHeaderProps> = ({ title, action, style }) => {
  const { colors: Colors } = useTheme();
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, style]}>
      <Text style={{ fontSize: Typography.sm, fontWeight: Typography.bold, letterSpacing: 0.8, textTransform: 'uppercase', color: Colors.textTertiary }}>
        {title}
      </Text>
      {action && (
        <TouchableOpacity onPress={action.onPress} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel={action.label} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ fontSize: Typography.sm, color: Colors.primary, fontWeight: Typography.semibold }}>
            {action.label}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

// ─── Card ─────────────────────────────────────────────────────────────────────

interface CardProps {
  children: React.ReactNode;
  style?: ViewStyle;
  onPress?: () => void;
  padding?: number;
}

export const Card: React.FC<CardProps> = ({ children, style, onPress, padding = Spacing.base }) => {
  const { colors: Colors, shadow, isDark } = useTheme();

  const content = (
    <View
      style={[
        {
          // Dark mode: a lighter fill reads as "raised" far better than a
          // shadow alone against a near-black background (surfaceElevated
          // was defined but never used anywhere — this is its first consumer).
          backgroundColor: isDark ? Colors.surfaceElevated : Colors.surface,
          borderRadius: CardLayout.featureRadius,
          padding,
          ...shadow.sm,
        },
        style,
      ]}
    >
      {children}
    </View>
  );

  if (onPress) {
    return (
      <TouchableOpacity
        onPress={onPress}
        activeOpacity={Opacity.pressed}
        accessibilityRole="button"
      >
        {content}
      </TouchableOpacity>
    );
  }
  return content;
};

// ─── Text Input ───────────────────────────────────────────────────────────────

interface InputProps {
  label?: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  keyboardType?: 'default' | 'phone-pad' | 'numeric' | 'decimal-pad';
  multiline?: boolean;
  numberOfLines?: number;
  icon?: React.ReactNode;
  error?: string;
  style?: ViewStyle;
  maxLength?: number;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
}

export const InputField: React.FC<InputProps> = ({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType = 'default',
  multiline = false,
  numberOfLines = 1,
  icon,
  error,
  style,
  maxLength,
  autoCapitalize = 'words',
}) => {
  const { colors: Colors, isDark } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={[{ marginBottom: Spacing.md }, style]}>
      {label && (
        <Text
          style={{
            fontSize: Typography.sm,
            fontWeight: Typography.semibold,
            color: Colors.textSecondary,
            marginBottom: Spacing.xs,
          }}
        >
          {label}
        </Text>
      )}
      <View
        style={{
          flexDirection: 'row',
          alignItems: multiline ? 'flex-start' : 'center',
          backgroundColor: Colors.inputBackground,
          borderRadius: Radius.lg,
          // Visible boundary always (WCAG non-text contrast / affordance);
          // focus ring in primary, error in overdue — never color alone,
          // the error text below names the problem.
          borderWidth: error || focused ? 1.5 : 1,
          borderColor: error ? Colors.overdue : focused ? Colors.primary : Colors.border,
          paddingHorizontal: Spacing.md,
          paddingVertical: multiline ? Spacing.md : 0,
          minHeight: multiline ? 90 : 52,
        }}
      >
        {icon && <View style={{ marginRight: Spacing.sm, paddingTop: multiline ? 2 : 0 }}>{icon}</View>}
        <TextInput
          accessibilityLabel={label || placeholder}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={Colors.textTertiary}
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={Colors.primary}
          keyboardType={keyboardType}
          multiline={multiline}
          numberOfLines={multiline ? numberOfLines : undefined}
          maxLength={maxLength}
          autoCapitalize={autoCapitalize}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          returnKeyType={multiline ? 'default' : 'done'}
          style={{
            flex: 1,
            fontSize: Typography.base,
            color: Colors.textPrimary,
            paddingVertical: multiline ? 0 : 14,
            textAlignVertical: multiline ? 'top' : 'center',
          }}
        />
      </View>
      {error && (
        <Text accessibilityLiveRegion="polite" style={{ fontSize: Typography.xs, color: Colors.overdue, marginTop: 4 }}>{error}</Text>
      )}
    </View>
  );
};

// ─── Empty State ──────────────────────────────────────────────────────────────

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  action?: { label: string; onPress: () => void };
}

export const EmptyState: React.FC<EmptyStateProps> = ({ icon, title, subtitle, action }) => {
  const { colors: Colors } = useTheme();
  return (
    <View
      style={{ alignItems: 'center', paddingVertical: Spacing.xxxl, paddingHorizontal: Spacing.xl }}
      accessible
      accessibilityRole="text"
      accessibilityLabel={subtitle ? `${title}. ${subtitle}` : title}
    >
      <View
        style={{
          width: 72,
          height: 72,
          borderRadius: 36,
          backgroundColor: Colors.primaryFaint,
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: Spacing.lg,
        }}
        importantForAccessibility="no-hide-descendants"
      >
        {icon}
      </View>
      <Text
        style={{
          fontSize: Typography.lg,
          fontWeight: Typography.bold,
          color: Colors.textPrimary,
          textAlign: 'center',
          marginBottom: Spacing.sm,
        }}
      >
        {title}
      </Text>
      {subtitle && (
        <Text
          style={{
            fontSize: Typography.sm,
            color: Colors.textSecondary,
            textAlign: 'center',
            lineHeight: 20,
            marginBottom: action ? Spacing.lg : 0,
          }}
        >
          {subtitle}
        </Text>
      )}
      {action && (
        <Button label={action.label} onPress={action.onPress} variant="primary" fullWidth={false} />
      )}
    </View>
  );
};

// ─── Chip / Quick Select ──────────────────────────────────────────────────────

interface ChipProps {
  label: string;
  selected: boolean;
  onPress: () => void;
  color?: string;
  style?: ViewStyle;
}

export const Chip: React.FC<ChipProps> = ({
  label,
  selected,
  onPress,
  color,
  style,
}) => {
  const { colors: Colors } = useTheme();
  const activeColor = color ?? Colors.primary;
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={Opacity.pressed}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={[
        {
          minHeight: TouchTarget.minimum,
          justifyContent: 'center',
          paddingHorizontal: Spacing.md,
          paddingVertical: Spacing.sm,
          borderRadius: Radius.full,
          backgroundColor: selected ? activeColor : Colors.surface,
          marginRight: Spacing.sm,
          marginBottom: Spacing.sm,
        },
        style,
      ]}
    >
      <Text
        numberOfLines={1}
        style={{
          fontSize: Typography.sm,
          fontWeight: selected ? Typography.semibold : Typography.regular,
          color: selected ? Colors.onPrimary : Colors.textSecondary,
        }}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
};

// ─── Divider ──────────────────────────────────────────────────────────────────

export const Divider: React.FC<{ style?: ViewStyle }> = ({ style }) => {
  const { colors: Colors } = useTheme();
  return <View style={[{ height: 1, backgroundColor: Colors.divider }, style]} />;
};

// ─── Loading Screen ───────────────────────────────────────────────────────────

export const LoadingScreen: React.FC<{ message?: string }> = ({ message }) => {
  const { colors: Colors } = useTheme();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.background }}>
      <ActivityIndicator size="large" color={Colors.primary} />
      {message && (
        <Text style={{ marginTop: Spacing.md, color: Colors.textSecondary, fontSize: Typography.sm }}>
          {message}
        </Text>
      )}
    </View>
  );
};

// ─── Row Item ────────────────────────────────────────────────────────────────

interface RowItemProps {
  label: string;
  value?: string;
  onPress?: () => void;
  icon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  style?: ViewStyle;
  valueStyle?: TextStyle;
}

export const RowItem: React.FC<RowItemProps> = ({
  label,
  value,
  onPress,
  icon,
  rightIcon,
  style,
  valueStyle,
}) => {
  const { colors: Colors } = useTheme();

  const content = (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          paddingVertical: Spacing.md,
          minHeight: 56,
          borderBottomWidth: 1,
          borderBottomColor: Colors.borderLight,
        },
        style,
      ]}
    >
      {icon && <View style={{ marginRight: Spacing.md }}>{icon}</View>}
      <Text style={{ flex: 1, fontSize: Typography.base, color: Colors.textSecondary }}>{label}</Text>
      {value && (
        <Text
          style={[
            { fontSize: Typography.base, color: Colors.textPrimary, fontWeight: Typography.medium },
            valueStyle,
          ]}
        >
          {value}
        </Text>
      )}
      {rightIcon || (onPress && <ChevronRightIconInline />)}
    </View>
  );

  if (onPress) {
    return (
      <TouchableOpacity onPress={onPress} activeOpacity={Opacity.pressed} accessibilityRole="button" accessibilityLabel={value ? `${label}, ${value}` : label}>
        {content}
      </TouchableOpacity>
    );
  }
  return content;
};

const ChevronRightIconInline = () => {
  const { colors: Colors } = useTheme();
  return (
    <View style={{ marginLeft: 8 }}>
      <Text style={{ color: Colors.textTertiary, fontSize: 18 }}>›</Text>
    </View>
  );
};
