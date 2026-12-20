import React, { useState } from 'react';
import { Alert, StyleSheet, Text } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { UserSummary } from '@chat/shared';
import { chatsApi } from '../../api/endpoints';
import { PeopleList } from '../../components/PeopleList';
import { Header, Screen, errorMessageFor } from '../../components/ui';
import { useT } from '../../i18n/useT';
import type { RootStackParamList } from '../../navigation/types';
import { useChatStore } from '../../store/chat';
import { useTheme } from '../../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'NewChat'>;

export function NewChatScreen({ navigation }: Props) {
  const t = useT();
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const openChatWith = async (user: UserSummary): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setNotice(user.name);
    try {
      const { chat } = await chatsApi.createPrivate(user.id);
      useChatStore.getState().upsertChat(chat);
      navigation.replace('Chat', { chatId: chat.id });
    } catch (error) {
      Alert.alert(t('error'), errorMessageFor(error, t('errorGeneric')));
      setBusy(false);
      setNotice(null);
    }
  };

  return (
    <Screen>
      <Header
        title={t('newChatTitle')}
        onBack={() => navigation.goBack()}
        right={
          <Text
            onPress={() => navigation.navigate('NewGroup')}
            style={{ color: theme.colors.primary, fontWeight: '700', fontSize: 14, paddingHorizontal: 10 }}
            accessibilityRole="button"
          >
            {t('newGroup')}
          </Text>
        }
      />
      <PeopleList onPick={(user) => void openChatWith(user)} />
      {busy && notice ? (
        <Text style={{ textAlign: 'center', color: theme.colors.textMuted, paddingBottom: 12, fontSize: 13 }}>
          {t('connecting')} · {notice}
        </Text>
      ) : null}
    </Screen>
  );
}

export const newChatStyles = StyleSheet.create({});
