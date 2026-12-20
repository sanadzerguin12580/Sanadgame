import { useColorScheme } from 'react-native';
import { usePrefsStore } from '../store/prefs';

export interface AppColors {
  background: string;
  surface: string;
  surfaceAlt: string;
  primary: string;
  primarySoft: string;
  onPrimary: string;
  text: string;
  textMuted: string;
  border: string;
  bubbleOut: string;
  bubbleOutText: string;
  bubbleIn: string;
  bubbleInText: string;
  inputBg: string;
  danger: string;
  success: string;
  warning: string;
  overlay: string;
  skeleton: string;
  tick: string;
  tickRead: string;
  tabBar: string;
  chip: string;
}

export const lightColors: AppColors = {
  background: '#F4F6F5',
  surface: '#FFFFFF',
  surfaceAlt: '#EEF2F1',
  primary: '#0B7A75',
  primarySoft: '#D7EFEC',
  onPrimary: '#FFFFFF',
  text: '#10201E',
  textMuted: '#5E6E6B',
  border: '#DDE5E3',
  bubbleOut: '#D5F1EC',
  bubbleOutText: '#0F1F1D',
  bubbleIn: '#FFFFFF',
  bubbleInText: '#10201E',
  inputBg: '#EEF2F1',
  danger: '#C62828',
  success: '#1B8A4B',
  warning: '#B26A00',
  overlay: 'rgba(0,0,0,0.45)',
  skeleton: '#E1E7E6',
  tick: '#7C8B89',
  tickRead: '#1C8FE0',
  tabBar: '#FFFFFF',
  chip: '#E3EAE8',
};

export const darkColors: AppColors = {
  background: '#0E1413',
  surface: '#17201F',
  surfaceAlt: '#1F2B29',
  primary: '#3DBDB5',
  primarySoft: '#153B38',
  onPrimary: '#04211F',
  text: '#ECF3F2',
  textMuted: '#9AA9A6',
  border: '#26332F',
  bubbleOut: '#0E4A46',
  bubbleOutText: '#EAF7F5',
  bubbleIn: '#1F2B29',
  bubbleInText: '#ECF3F2',
  inputBg: '#1F2B29',
  danger: '#F26B6B',
  success: '#4CC38A',
  warning: '#F0A94A',
  overlay: 'rgba(0,0,0,0.6)',
  skeleton: '#243230',
  tick: '#8C9B98',
  tickRead: '#5DB9F5',
  tabBar: '#131B1A',
  chip: '#243230',
};

export type ThemeMode = 'light' | 'dark';

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 18, xl: 26, pill: 999 } as const;

export interface AppTheme {
  mode: ThemeMode;
  colors: AppColors;
  isDark: boolean;
  isRTL: boolean;
  /** flexDirection for rows that must respect the language direction. */
  row: 'row' | 'row-reverse';
  textAlign: 'left' | 'right';
  writingDirection: 'ltr' | 'rtl';
}

export function useTheme(): AppTheme {
  const system = useColorScheme();
  const pref = usePrefsStore((state) => state.theme);
  const language = usePrefsStore((state) => state.language);
  const mode: ThemeMode = pref === 'system' ? (system === 'dark' ? 'dark' : 'light') : pref;
  const isRTL = language === 'ar';
  return {
    mode,
    isDark: mode === 'dark',
    colors: mode === 'dark' ? darkColors : lightColors,
    isRTL,
    row: isRTL ? 'row-reverse' : 'row',
    textAlign: isRTL ? 'right' : 'left',
    writingDirection: isRTL ? 'rtl' : 'ltr',
  };
}
