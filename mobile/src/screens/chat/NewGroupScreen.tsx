import React, { useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { LIMITS, type UserSummary } from '@chat/shared';
import { chatsApi } from '../../api/endpoints';
import { PeopleList } from '../../components/PeopleList';
import { Button, Chip, Header, Screen, TextField, errorMessageFor } from '../../components/ui';
import { useT } from '../../i18n/useT';
import type { RootStackParamList } from '../../navigation/types';
import { useChatStore } from '../../store/chat';
import { spacing, useTheme } from '../../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'NewGroup'>;

export function NewGroupScreen({ navigation }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<UserSummary[]>([]);
  const [creating, setCreating] = useState(false);
  const selectedIds = useMemo(() => selected.map((user) => user.id), [selected]);

  const toggle = (user: UserSummary): void => {
    setSelected((current) => (current.some((item) => item.id === user.id) ? current.filter((item) => item.id !== user.id) : [...current, user]));
  };

  const create = async (): Promise<void> => {
    const trimmed = name.trim();
    if (trimmed.length === 0 || selectedIds.length === 0) return;
    setCreating(true);
    try {
      const { chat } = await chatsApi.createGroup({ name: trimmed, memberIds: selectedIds });
      useChatStore.getState().upsertChat(chat);
      navigation.replace('Chat', { chatId: chat.id });
    } catch (error) {
      Alert.alert(t('error'), errorMessageFor(error, t('errorGeneric')));
    } finally {
      setCreating(false);
    }
  };

  return (
    <Screen>
      <Header title={t('newGroup')} onBack={() => navigation.goBack()} />
      <View style={{ paddingHorizontal: spacing.xl, paddingTop: spacing.md }}>
        <TextField label={t('groupName')} value={name} onChangeText={setName} placeholder={t('groupNamePlaceholder')} maxLength={LIMITS.GROUP_NAME_MAX} />
      </View>
      {selected.length > 0 ? (
        <View>
          <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '700', paddingHorizontal: spacing.xl, marginBottom: spacing.xs, textAlign: theme.textAlign }}>
            {t('selectedCount', { count: selected.length })}
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.xl, flexDirection: theme.row }}>
            {selected.map((user) => (
              <Chip key={user.id} label={`${user.name} ✕`} selected onPress={() => toggle(user)} />
            ))}
          </ScrollView>
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <PeopleList onPick={toggle} selectedIds={selectedIds} multi excludeIds={[]} />
      </View>
      <View style={{ padding: spacing.lg }}>
        <Button title={t('createGroup')} onPress={() => void create()} loading={creating} disabled={name.trim().length === 0 || selectedIds.length === 0} />
      </View>
    </Screen>
  );
}

export const newGroupStyles = StyleSheet.create({});
