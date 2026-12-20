import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { UserSettingsDTO } from '@chat/shared';
import { Header, Screen, errorMessageFor } from '../../components/ui';
import { useT } from '../../i18n/useT';
import type { RootStackParamList } from '../../navigation/types';
import { useAuthStore } from '../../store/auth';
import { spacing, useTheme } from '../../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'NotificationSettings'>;
type ToggleKey = 'pushEnabled' | 'showPreview' | 'storyNotifications' | 'groupNotifications';

export function NotificationSettingsScreen({ navigation }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const user = useAuthStore((state) => state.user);
  const updateSettings = useAuthStore((state) => state.updateSettings);
  const [busy, setBusy] = useState(false);

  const toggle = async (key: ToggleKey, value: boolean): Promise<void> => {
    setBusy(true);
    try {
      await updateSettings({ [key]: value } as Partial<UserSettingsDTO>);
    } catch (error) {
      Alert.alert(t('error'), errorMessageFor(error, t('errorGeneric')));
    } finally {
      setBusy(false);
    }
  };

  const rows: { key: ToggleKey; title: string; subtitle: string }[] = [
    { key: 'pushEnabled', title: t('pushEnabled'), subtitle: t('pushEnabledSubtitle') },
    { key: 'showPreview', title: t('showPreview'), subtitle: t('showPreviewSubtitle') },
    { key: 'storyNotifications', title: t('storyNotifications'), subtitle: t('storyNotificationsSubtitle') },
    { key: 'groupNotifications', title: t('groupNotifications'), subtitle: t('groupNotificationsSubtitle') },
  ];

  return (
    <Screen>
      <Header title={t('settingsNotifications')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={{ paddingBottom: spacing.xxl }}>
        {rows.map((row) => (
          <View key={row.key} style={{ flexDirection: theme.row, alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}>
            <View style={{ flex: 1, marginEnd: spacing.md }}>
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600', textAlign: theme.textAlign }}>{row.title}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 2, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>{row.subtitle}</Text>
            </View>
            <Switch value={user?.settings[row.key] ?? true} onValueChange={(value) => void toggle(row.key, value)} disabled={busy} trackColor={{ true: colors.primary, false: colors.border }} />
          </View>
        ))}
        <Text style={{ color: colors.textMuted, fontSize: 12, lineHeight: 18, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>{t('notificationsAndroidHint')}</Text>
      </ScrollView>
    </Screen>
  );
}

export const notificationSettingsStyles = StyleSheet.create({});
