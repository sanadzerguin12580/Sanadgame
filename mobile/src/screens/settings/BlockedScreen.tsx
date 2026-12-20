import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { UserSummary } from '@chat/shared';
import { usersApi } from '../../api/endpoints';
import { Avatar, EmptyState, Header, Screen, errorMessageFor } from '../../components/ui';
import { useT } from '../../i18n/useT';
import type { RootStackParamList } from '../../navigation/types';
import { spacing, useTheme } from '../../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Blocked'>;

export function BlockedScreen({ navigation }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    usersApi
      .blocked()
      .then((result) => {
        if (!cancelled) setUsers(result.users);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const unblock = async (user: UserSummary): Promise<void> => {
    try {
      await usersApi.unblock(user.id);
      setUsers((current) => current.filter((item) => item.id !== user.id));
    } catch (error) {
      Alert.alert(t('error'), errorMessageFor(error, t('errorGeneric')));
    }
  };

  return (
    <Screen>
      <Header title={t('settingsBlocked')} onBack={() => navigation.goBack()} />
      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxl }} />
      ) : (
        <FlatList
          data={users}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ flexGrow: 1, paddingVertical: spacing.sm }}
          ListEmptyComponent={<EmptyState icon="ban-outline" title={t('noBlocked')} text={t('noBlockedText')} />}
          renderItem={({ item }) => (
            <View style={{ flexDirection: theme.row, alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm + 2 }}>
              <Avatar name={item.name || t('unknown')} avatarMediaId={item.avatarMediaId} id={item.id} size={44} />
              <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 15, fontWeight: '600', marginHorizontal: spacing.md, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
                {item.name || t('unknown')}
              </Text>
              <Pressable onPress={() => void unblock(item)} style={({ pressed }) => ({ borderWidth: 1, borderColor: colors.primary, borderRadius: 999, paddingHorizontal: spacing.md, paddingVertical: spacing.xs + 2, opacity: pressed ? 0.6 : 1 })}>
                <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '700' }}>{t('unblock')}</Text>
              </Pressable>
            </View>
          )}
        />
      )}
    </Screen>
  );
}

export const blockedStyles = StyleSheet.create({});
