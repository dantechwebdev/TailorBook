/**
 * OptionsMenu + ScreenHeader + CollapsibleSection — the declutter kit.
 *
 * Reginald (2026-12-31): "Reclaim spaces and don't clutter everywhere with
 * buttons. Hide them in options… make the app breathe but powerful."
 *
 * Rules this file enforces (UI/UX Pro Max quick-reference):
 *  - primary-action: one dominant CTA per screen; everything else is
 *    subordinate and lives behind the top-right ⋯ overflow sheet
 *    (overflow-menu) or a collapsed section (progressive-disclosure).
 *  - destructive-emphasis: destructive rows sit apart, in danger colour,
 *    never as standing buttons.
 *  - touch-target-size / touch-spacing: every row ≥56dp, trigger ≥44dp,
 *    ≥8dp between targets.
 *  - aria-labels / gesture-alternative: the ⋯ trigger is a real, labelled
 *    button — long-press is only ever a shortcut, never the only way in.
 *  - whitespace-balance / spacing-scale: ScreenHeader gives every screen
 *    the same anatomy — quiet back, big title, quiet subtitle, ⋯ —
 *    on the shared 20dp gutter / 32dp section rhythm (ScreenLayout).
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ViewStyle,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import {
  Typography,
  Spacing,
  Radius,
  Opacity,
  ScreenLayout,
} from '../../constants/theme';
import { BottomSheet } from './BottomSheet';
import { AppIconButton } from './AppIconButton';
import { BackIcon, SvgIcon } from './Icons';

export interface OptionAction {
  /** Plain-language label, e.g. "Share receipt". */
  label: string;
  /** One quiet line under the label saying what happens. */
  hint?: string;
  /** SvgIcon name (see Icons.tsx). */
  icon?: string;
  onPress: () => void;
  destructive?: boolean;
  disabled?: boolean;
  /** Shows a tick and announces the selected state. */
  selected?: boolean;
}

// ─── The sheet itself (controlled — for long-press / contextual menus) ───────

interface OptionsSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  actions: OptionAction[];
}

export const OptionsSheet: React.FC<OptionsSheetProps> = ({
  visible,
  onClose,
  title,
  actions,
}) => {
  const { colors: C } = useTheme();
  const visibleActions = actions.filter(Boolean);
  const firstDestructive = visibleActions.findIndex((a) => a.destructive);

  const run = (action: OptionAction) => {
    onClose();
    // Let the sheet finish leaving before the action opens anything of its
    // own (another sheet, a confirm dialog, a share sheet) — two modals
    // fighting is how actions silently vanish on iOS.
    setTimeout(action.onPress, 240);
  };

  return (
    <BottomSheet visible={visible} onClose={onClose}>
      {title ? (
        <Text
          style={{
            fontSize: Typography.lg,
            fontWeight: Typography.bold,
            color: C.textPrimary,
            marginBottom: Spacing.sm,
          }}
          numberOfLines={2}
        >
          {title}
        </Text>
      ) : null}
      {visibleActions.map((action, i) => {
        const tint = action.destructive ? C.overdue : C.textPrimary;
        return (
          <View key={`${action.label}-${i}`}>
            {i === firstDestructive && i > 0 ? (
              <View
                style={{
                  height: 1,
                  backgroundColor: C.borderLight,
                  marginVertical: Spacing.sm,
                }}
              />
            ) : null}
            <TouchableOpacity
              onPress={() => run(action)}
              disabled={action.disabled}
              activeOpacity={Opacity.pressed}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              accessibilityHint={action.hint}
              accessibilityState={{
                disabled: !!action.disabled,
                selected: !!action.selected,
              }}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: Spacing.md,
                minHeight: ScreenLayout.optionsRowMinHeight,
                paddingVertical: Spacing.sm,
                opacity: action.disabled ? Opacity.disabled : 1,
              }}
            >
              {action.icon ? (
                <View
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: Radius.full,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: action.destructive
                      ? C.overdueLight
                      : C.primaryFaint,
                  }}
                >
                  <SvgIcon
                    name={action.icon}
                    size={20}
                    color={action.destructive ? C.overdue : C.primary}
                  />
                </View>
              ) : null}
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontSize: Typography.base,
                    fontWeight: Typography.semibold,
                    color: tint,
                    lineHeight: 20,
                  }}
                >
                  {action.label}
                </Text>
                {action.hint ? (
                  <Text
                    style={{
                      fontSize: Typography.sm,
                      color: C.textSecondary,
                      lineHeight: 18,
                      marginTop: 1,
                    }}
                  >
                    {action.hint}
                  </Text>
                ) : null}
              </View>
              {action.selected ? (
                <SvgIcon name="checkmark" size={20} color={C.primary} />
              ) : null}
            </TouchableOpacity>
          </View>
        );
      })}
      <View style={{ height: Spacing.sm }} />
    </BottomSheet>
  );
};

// ─── Self-contained ⋯ trigger + sheet ────────────────────────────────────────

interface OptionsMenuProps {
  actions: OptionAction[];
  /** Sheet heading, usually the thing the actions act on. */
  title?: string;
  accessibilityLabel?: string;
  /** Custom trigger content; defaults to the ⋯ dots. */
  trigger?: React.ReactNode;
  style?: ViewStyle;
}

export const OptionsMenu: React.FC<OptionsMenuProps> = ({
  actions,
  title,
  accessibilityLabel = 'More options',
  trigger,
  style,
}) => {
  const { colors: C } = useTheme();
  const [open, setOpen] = useState(false);
  if (actions.length === 0) return null;
  return (
    <>
      <AppIconButton
        onPress={() => setOpen(true)}
        accessibilityLabel={accessibilityLabel}
        style={style}
        icon={
          trigger ?? (
            <SvgIcon name="ellipsis-vertical" size={22} color={C.textPrimary} />
          )
        }
      />
      <OptionsSheet
        visible={open}
        onClose={() => setOpen(false)}
        title={title}
        actions={actions}
      />
    </>
  );
};

// ─── ScreenHeader — one anatomy for every screen ─────────────────────────────
// [back]  Big title                    [right] [⋯]
//         quiet subtitle

interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  backLabel?: string;
  /** Secondary actions, hidden behind ⋯. */
  menuActions?: OptionAction[];
  menuTitle?: string;
  menuLabel?: string;
  /** One extra quiet control before the ⋯ (e.g. a bell). Keep it to one. */
  right?: React.ReactNode;
  style?: ViewStyle;
}

export const ScreenHeader: React.FC<ScreenHeaderProps> = ({
  title,
  subtitle,
  onBack,
  backLabel = 'Back',
  menuActions,
  menuTitle,
  menuLabel,
  right,
  style,
}) => {
  const { colors: C } = useTheme();
  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'flex-start',
          paddingHorizontal: ScreenLayout.gutter,
          paddingTop: ScreenLayout.headerTop,
          paddingBottom: ScreenLayout.headerBottom,
          gap: Spacing.sm,
        },
        style,
      ]}
    >
      {onBack ? (
        <AppIconButton
          onPress={onBack}
          accessibilityLabel={backLabel}
          style={{ marginLeft: -Spacing.sm, marginTop: 2 }}
          icon={<BackIcon size={22} color={C.textPrimary} />}
        />
      ) : null}
      <View style={{ flex: 1, paddingTop: 2 }}>
        <Text
          style={{
            fontSize: ScreenLayout.titleSize,
            lineHeight: ScreenLayout.titleLineHeight,
            fontWeight: Typography.extrabold,
            color: C.textPrimary,
            letterSpacing: -0.4,
          }}
          numberOfLines={2}
          accessibilityRole="header"
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            style={{
              fontSize: Typography.base,
              lineHeight: ScreenLayout.subtitleLineHeight,
              color: C.textSecondary,
              marginTop: 2,
            }}
            numberOfLines={2}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
      {menuActions && menuActions.length > 0 ? (
        <OptionsMenu
          actions={menuActions}
          title={menuTitle ?? title}
          accessibilityLabel={menuLabel ?? `More options for ${title}`}
          style={{ marginRight: -Spacing.sm, marginTop: 2 }}
        />
      ) : null}
    </View>
  );
};

// ─── CollapsibleSection — progressive disclosure for secondary content ───────

interface CollapsibleSectionProps {
  title: string;
  subtitle?: string;
  icon?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
  style?: ViewStyle;
}

export const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  title,
  subtitle,
  icon,
  defaultOpen = false,
  children,
  style,
}) => {
  const { colors: C } = useTheme();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <View style={style}>
      <TouchableOpacity
        onPress={() => setOpen((v) => !v)}
        activeOpacity={Opacity.pressed}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityHint={subtitle}
        accessibilityState={{ expanded: open }}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: Spacing.md,
          minHeight: ScreenLayout.optionsRowMinHeight,
          paddingVertical: Spacing.sm,
        }}
      >
        {icon ? <SvgIcon name={icon} size={20} color={C.primary} /> : null}
        <View style={{ flex: 1 }}>
          <Text
            style={{
              fontSize: Typography.md,
              fontWeight: Typography.bold,
              color: C.textPrimary,
              lineHeight: 21,
            }}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              style={{
                fontSize: Typography.sm,
                color: C.textSecondary,
                lineHeight: 18,
                marginTop: 1,
              }}
              numberOfLines={1}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
        <SvgIcon
          name={open ? 'chevron-up-outline' : 'chevron-down-outline'}
          size={20}
          color={C.textTertiary}
        />
      </TouchableOpacity>
      {open ? <View style={{ paddingTop: Spacing.sm }}>{children}</View> : null}
    </View>
  );
};

// ─── PrimaryBar — the one dominant action, pinned where the thumb rests ──────

interface PrimaryBarProps {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  icon?: string;
  /** Quiet text under the button, e.g. a total. */
  caption?: string;
}

export const PrimaryBar: React.FC<PrimaryBarProps> = ({
  label,
  onPress,
  disabled,
  loading,
  icon,
  caption,
}) => {
  const { colors: C, shadow } = useTheme();
  const insets = useSafeAreaInsets();
  const isDisabled = disabled || loading;
  return (
    <View
      style={{
        paddingHorizontal: ScreenLayout.gutter,
        paddingTop: Spacing.md,
        paddingBottom: Math.max(insets.bottom, Spacing.base),
        backgroundColor: C.background,
      }}
    >
      {caption ? (
        <Text
          style={{
            fontSize: Typography.sm,
            color: C.textSecondary,
            textAlign: 'center',
            marginBottom: Spacing.sm,
          }}
        >
          {caption}
        </Text>
      ) : null}
      <TouchableOpacity
        onPress={onPress}
        disabled={isDisabled}
        activeOpacity={Opacity.pressed}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: Spacing.sm,
          minHeight: ScreenLayout.primaryMinHeight,
          borderRadius: Radius.lg,
          backgroundColor: C.primary,
          opacity: isDisabled ? Opacity.disabled : 1,
          ...shadow.md,
        }}
      >
        {loading ? (
          <ActivityIndicator color={C.onPrimary} />
        ) : (
          <>
            {icon ? <SvgIcon name={icon} size={20} color={C.onPrimary} /> : null}
            <Text
              style={{
                fontSize: Typography.md,
                fontWeight: Typography.bold,
                color: C.onPrimary,
              }}
            >
              {label}
            </Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );
};

// ─── FloatingPrimary — the one creation action on a list screen ──────────────
// A labelled pill above the tab bar (never icon-only: nav-label-icon), so the
// header can stay quiet and the list itself is the content.

interface FloatingPrimaryProps {
  label: string;
  onPress: () => void;
  icon?: string;
}

export const FloatingPrimary: React.FC<FloatingPrimaryProps> = ({
  label,
  onPress,
  icon = 'add-outline',
}) => {
  const { colors: C, shadow } = useTheme();
  return (
    <View
      style={{
        position: 'absolute',
        bottom: 88,
        alignSelf: 'center',
      }}
    >
      <TouchableOpacity
        onPress={onPress}
        activeOpacity={Opacity.pressed}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: Spacing.sm,
          minHeight: ScreenLayout.primaryMinHeight,
          paddingHorizontal: Spacing.xl,
          borderRadius: Radius.full,
          backgroundColor: C.primary,
          ...shadow.lg,
        }}
      >
        <SvgIcon name={icon} size={22} color={C.onPrimary} />
        <Text
          style={{
            fontSize: Typography.base,
            fontWeight: Typography.bold,
            color: C.onPrimary,
          }}
        >
          {label}
        </Text>
      </TouchableOpacity>
    </View>
  );
};
