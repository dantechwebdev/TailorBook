import React, { createContext, useContext, useCallback, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { LightColors, DarkColors, ColorPalette, AppearanceMode, getShadow, ShadowTokens } from '../constants/theme';
import { normalizeAppearance, resolveIsDark } from '../utils/themeLogic';
import { useStore } from './store';

// ─── Theme Context ─────────────────────────────────────────────────────────────
// The user's explicit selection (light/dark) always wins over the OS scheme,
// on every screen and across restarts. Only 'system' follows the OS, live.
// Appearance persists in SQLite settings and is hydrated settings-first at
// boot (store.initialize) before any themed surface paints.

interface ThemeContextValue {
  colors: ColorPalette;
  shadow: ShadowTokens;
  isDark: boolean;
  appearance: AppearanceMode;
  /** True once persisted settings have loaded — gate themed paint on this. */
  hydrated: boolean;
  setAppearance: (mode: AppearanceMode) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  colors: LightColors,
  shadow: getShadow(false),
  isDark: false,
  appearance: 'system',
  hydrated: false,
  setAppearance: () => {},
});

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const settings = useStore((s) => s.settings);
  const isInitialized = useStore((s) => s.isInitialized);
  const saveSettings = useStore((s) => s.saveSettings);
  const systemScheme = useColorScheme();

  const appearance = normalizeAppearance(settings?.appearance);
  const isDark = resolveIsDark(appearance, systemScheme);
  const colors: ColorPalette = isDark ? DarkColors : LightColors;
  const shadow = useMemo(() => getShadow(isDark), [isDark]);

  const setAppearance = useCallback(
    (mode: AppearanceMode) => {
      // Partial update: only the appearance key changes, nothing else can
      // be dropped or resurrected stale. Applies instantly via the store.
      saveSettings({ appearance: mode });
    },
    [saveSettings]
  );

  const value = useMemo<ThemeContextValue>(
    () => ({ colors, shadow, isDark, appearance, hydrated: isInitialized, setAppearance }),
    [colors, shadow, isDark, appearance, isInitialized, setAppearance]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
