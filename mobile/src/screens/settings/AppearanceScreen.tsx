import React from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { LanguageCode, ThemePreference } from '@chat/shared';
import { Header, Screen } from '../../components/ui';
import { SheetOption } from '../auth/ProfileSetupScreen';
import { SUPPORTED_LANGUAGES, translate } from '../../i18n';
import { useT } from '../../i18n/useT';
import type { RootStackParamList } from '../../navigation/types';
import { useAuthStore } from '../../store/auth';
import { usePrefsStore } from '../../store/prefs';
import { spacing, useTheme } from '../../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Appearance'>;

export function AppearanceScreen({ navigation }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const prefTheme = usePrefsStore((state) => state.theme);
  const language = usePrefsStore((state) => state.language);
  const setTheme = usePrefsStore((state) => state.setTheme);
  const setLanguage = usePrefsStore((state) => state.setLanguage);
  const updateSettings = useAuthStore((state) => state.updateSettings);

  const chooseTheme = (value: ThemePreference): void => {
    void setTheme(value);
    void updateSettings({ theme: value }).catch(() => undefined);
  };

  const chooseLanguage = (value: LanguageCode): void => {
    void setLanguage(value);
    void updateSettings({ language: value }).catch(() => undefined);
  };

  const themes: { key: ThemePreference; labelKey: 'themeSystem' | 'themeLight' | 'themeDark'; icon: 'phone-portrait-outline' | 'sunny-outline' | 'moon-outline' }[] = [
    { key: 'system', labelKey: 'themeSystem', icon: 'phone-portrait-outline' },
    { key: 'light', labelKey: 'themeLight', icon: 'sunny-outline' },
    { key: 'dark', labelKey: 'themeDark', icon: 'moon-outline' },
  ];

  return (
    <Screen>
      <Header title={t('settingsAppearance')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={{ paddingBottom: spacing.xxl }}>
        <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '700', paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xs, textAlign: theme.textAlign, textTransform: 'uppercase' }}>{t('theme')}</Text>
        {themes.map((item) => (
          <SheetOption key={item.key} icon={item.icon} label={t(item.labelKey)} selected={prefTheme === item.key} onPress={() => chooseTheme(item.key)} />
        ))}

        <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '700', paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: spacing.xs, textAlign: theme.textAlign, textTransform: 'uppercase' }}>{t('language')}</Text>
        {SUPPORTED_LANGUAGES.map((item) => (
          <SheetOption key={item.code} icon="language-outline" label={item.nativeName} selected={language === item.code} onPress={() => chooseLanguage(item.code)} />
        ))}
        <Text style={{ color: colors.textMuted, fontSize: 12, lineHeight: 18, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>{t('languageSubtitle')} · {translate('languageRestartHint')}</Text>
      </ScrollView>
    </Screen>
  );
}

export const appearanceStyles = StyleSheet.create({});
