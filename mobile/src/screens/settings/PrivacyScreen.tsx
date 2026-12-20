import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { LastSeenPrivacy } from '@chat/shared';
import { Header, Screen, errorMessageFor } from '../../components/ui';
import { SheetOption } from '../auth/ProfileSetupScreen';
import { useT } from '../../i18n/useT';
import type { RootStackParamList } from '../../navigation/types';
import { useAuthStore } from '../../store/auth';
import { spacing, useTheme } from '../../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Privacy'>;

export function PrivacyScreen({ navigation }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const user = useAuthStore((state) => state.user);
  const updateProfile = useAuthStore((state) => state.updateProfile);
  const updateSettings = useAuthStore((state) => state.updateSettings);
  const [busy, setBusy] = useState(false);

  const chooseLastSeen = async (value: LastSeenPrivacy): Promise<void> => {
    if (user?.lastSeenPrivacy === value) return;
    setBusy(true);
    try {
      await updateProfile({ lastSeenPrivacy: value });
    } catch (error) {
      Alert.alert(t('error'), errorMessageFor(error, t('errorGeneric')));
    } finally {
      setBusy(false);
    }
  };

  const toggleReceipts = async (value: boolean): Promise<void> => {
    setBusy(true);
    try {
      await updateSettings({ readReceiptsEnabled: value });
    } catch (error) {
      Alert.alert(t('error'), errorMessageFor(error, t('errorGeneric')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header title={t('settingsPrivacy')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={{ paddingBottom: spacing.xxl }}>
        <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '700', paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xs, textAlign: theme.textAlign, textTransform: 'uppercase' }}>
          {t('lastSeenPrivacy')}
        </Text>
        <SheetOption icon="earth-outline" label={t('lastSeenEverybody')} selected={user?.lastSeenPrivacy === 'EVERYBODY'} onPress={() => void chooseLastSeen('EVERYBODY')} />
        <SheetOption icon="people-outline" label={t('lastSeenContacts')} selected={user?.lastSeenPrivacy === 'CONTACTS'} onPress={() => void chooseLastSeen('CONTACTS')} />
        <SheetOption icon="lock-closed-outline" label={t('lastSeenNobody')} selected={user?.lastSeenPrivacy === 'NOBODY'} onPress={() => void chooseLastSeen('NOBODY')} />

        <View style={{ height: spacing.md }} />
        <View style={{ flexDirection: theme.row, alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: colors.surface }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600', textAlign: theme.textAlign }}>{t('readReceipts')}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 2, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>{t('readReceiptsSubtitle')}</Text>
          </View>
          <Switch value={user?.settings.readReceiptsEnabled ?? true} onValueChange={(value) => void toggleReceipts(value)} disabled={busy} trackColor={{ true: colors.primary, false: colors.border }} />
        </View>
        <Text style={{ color: colors.textMuted, fontSize: 12, lineHeight: 18, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>{t('privacyNote')}</Text>
      </ScrollView>
    </Screen>
  );
}

export const privacyStyles = StyleSheet.create({});
