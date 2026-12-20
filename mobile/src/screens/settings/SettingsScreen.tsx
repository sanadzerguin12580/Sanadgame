import React from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { useFocusEffect } from '@react-navigation/native';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Avatar, Divider, Header, Row, Screen } from '../../components/ui';
import { APP_VERSION } from '../../config';
import { useT } from '../../i18n/useT';
import type { MainTabParamList, RootStackParamList } from '../../navigation/types';
import { useAuthStore } from '../../store/auth';
import { spacing, useTheme } from '../../theme';

type Props = CompositeScreenProps<BottomTabScreenProps<MainTabParamList, 'SettingsTab'>, NativeStackScreenProps<RootStackParamList>>;

function useRefreshUserOnFocus(load: () => void): void {
  useFocusEffect(
    React.useCallback(() => {
      load();
    }, [load]),
  );
}

export function SettingsScreen({ navigation }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const deleteAccount = useAuthStore((state) => state.deleteAccount);
  const hydrateUser = (): void => {
    // refresh the profile from the server when the tab regains focus
    void import('../../api/endpoints').then(({ usersApi }) => usersApi.me().then(({ user: fresh }) => useAuthStore.getState().setUser(fresh)).catch(() => undefined));
  };
  useRefreshUserOnFocus(hydrateUser);

  const confirmLogout = (): void => {
    Alert.alert(t('logout'), t('logoutConfirm'), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('logout'), style: 'destructive', onPress: () => void logout() },
    ]);
  };

  const confirmDelete = (): void => {
    Alert.alert(t('deleteAccount'), t('deleteAccountWarning'), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('deleteAccount'), style: 'destructive', onPress: () => void deleteAccount().catch(() => Alert.alert(t('error'), t('errorNetwork'))) },
    ]);
  };

  return (
    <Screen>
      <Header title={t('settingsTitle')} />
      <ScrollView contentContainerStyle={{ paddingBottom: spacing.xxl }}>
        <Pressable
          onPress={() => navigation.navigate('Profile')}
          style={({ pressed }) => ({ flexDirection: theme.row, alignItems: 'center', padding: spacing.lg, backgroundColor: pressed ? colors.surfaceAlt : colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border })}
        >
          <Avatar name={user?.name ?? '?'} avatarMediaId={user?.avatarMediaId ?? null} id={user?.id ?? 'me'} size={64} />
          <View style={{ flex: 1, marginHorizontal: spacing.md }}>
            <Text numberOfLines={1} style={{ color: colors.text, fontSize: 19, fontWeight: '800', textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
              {user?.name || t('yourName')}
            </Text>
            {user?.bio ? (
              <Text numberOfLines={2} style={{ color: colors.textMuted, fontSize: 13, marginTop: 2, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
                {user.bio}
              </Text>
            ) : null}
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2, textAlign: theme.textAlign, writingDirection: 'ltr' }}>{user?.phone ?? ''}</Text>
          </View>
          <Ionicons name="create-outline" size={20} color={colors.textMuted} />
        </Pressable>

        <View style={{ height: spacing.sm }} />
        <Row icon="person-circle-outline" title={t('settingsProfile')} subtitle={t('settingsProfileSubtitle')} onPress={() => navigation.navigate('Profile')} />
        <Divider inset={68} />
        <Row icon="lock-closed-outline" title={t('settingsPrivacy')} subtitle={t('settingsPrivacySubtitle')} onPress={() => navigation.navigate('Privacy')} />
        <Divider inset={68} />
        <Row icon="notifications-outline" title={t('settingsNotifications')} subtitle={t('settingsNotificationsSubtitle')} onPress={() => navigation.navigate('NotificationSettings')} />
        <Divider inset={68} />
        <Row icon="color-palette-outline" title={t('settingsAppearance')} subtitle={t('settingsAppearanceSubtitle')} onPress={() => navigation.navigate('Appearance')} />
        <Divider inset={68} />
        <Row icon="ban-outline" title={t('settingsBlocked')} subtitle={t('settingsBlockedSubtitle')} onPress={() => navigation.navigate('Blocked')} />
        <Divider inset={68} />
        <Row icon="happy-outline" title={t('myStickers')} onPress={() => navigation.navigate('StickerCreator')} />

        <View style={{ height: spacing.sm }} />
        <Row icon="log-out-outline" title={t('logout')} subtitle={t('settingsLogoutSubtitle')} onPress={confirmLogout} destructive />
        <Divider inset={68} />
        <Row icon="trash-outline" title={t('deleteAccount')} subtitle={t('settingsDeleteSubtitle')} onPress={confirmDelete} destructive />

        <View style={{ height: spacing.sm }} />
        <Row
          icon="information-circle-outline"
          title={t('settingsAbout')}
          right={<Text style={{ color: colors.textMuted, fontSize: 12 }}>{t('version', { version: APP_VERSION })}</Text>}
        />
        <Text style={{ color: colors.textMuted, fontSize: 12, lineHeight: 18, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>{t('aboutText')}</Text>
      </ScrollView>
    </Screen>
  );
}

export const settingsStyles = StyleSheet.create({});
