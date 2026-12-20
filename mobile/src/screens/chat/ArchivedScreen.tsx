import React, { useEffect, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { chatsApi } from '../../api/endpoints';
import { BottomSheet } from '../../components/BottomSheet';
import { ChatListItem } from '../../components/ChatListItem';
import { EmptyState, Screen, Header } from '../../components/ui';
import { SheetOption } from '../auth/ProfileSetupScreen';
import type { ChatDTO } from '@chat/shared';
import { useT } from '../../i18n/useT';
import type { RootStackParamList } from '../../navigation/types';
import { useChatStore } from '../../store/chat';
import { spacing, useTheme } from '../../theme';
import { sortChats } from '../../utils/messages';

type Props = NativeStackScreenProps<RootStackParamList, 'Archived'>;

export function ArchivedScreen({ navigation }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const chats = useChatStore((state) => state.chats);
  const patchChatLocal = useChatStore((state) => state.patchChatLocal);
  const [actionChat, setActionChat] = useState<ChatDTO | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    void useChatStore.getState().refreshChats();
  }, []);

  const archived = sortChats(chats.filter((chat) => chat.isArchived));

  const unarchive = async (chat: ChatDTO): Promise<void> => {
    setActionChat(null);
    try {
      const { chat: updated } = await chatsApi.updateSettings(chat.id, { isArchived: false });
      patchChatLocal(chat.id, updated);
    } catch {
      // stays archived; the user can retry
    }
  };

  const refresh = async (): Promise<void> => {
    setRefreshing(true);
    await useChatStore.getState().refreshChats();
    setRefreshing(false);
  };

  return (
    <Screen>
      <Header title={t('archived')} onBack={() => navigation.goBack()} />
      <FlatList
        data={archived}
        keyExtractor={(item) => item.id}
        refreshing={refreshing}
        onRefresh={() => void refresh()}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: spacing.xl }}
        ListEmptyComponent={<EmptyState icon="archive-outline" title={t('noArchived')} text={t('noArchivedText')} />}
        renderItem={({ item }) => <ChatListItem chat={item} onPress={() => navigation.navigate('Chat', { chatId: item.id })} onLongPress={() => setActionChat(item)} />}
      />
      <BottomSheet visible={actionChat !== null} onClose={() => setActionChat(null)} title={t('archived')}>
        {actionChat ? (
          <View>
            <SheetOption icon="archive-outline" label={t('unarchiveChat')} onPress={() => void unarchive(actionChat)} />
            <SheetOption
              icon="chatbubble-outline"
              label={t('startChat')}
              onPress={() => {
                const target = actionChat;
                setActionChat(null);
                navigation.navigate('Chat', { chatId: target.id });
              }}
            />
          </View>
        ) : null}
      </BottomSheet>
      <Text style={{ height: 0, color: colors.text }} />
    </Screen>
  );
}

export const archivedStyles = StyleSheet.create({});
