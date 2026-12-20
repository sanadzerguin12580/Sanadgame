import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { useNetInfo } from '@react-native-community/netinfo';
import { chatsApi } from '../api/endpoints';
import { BottomSheet } from '../components/BottomSheet';
import { ChatListItem } from '../components/ChatListItem';
import { Banner, EmptyState, Header, Row, Screen, errorMessageFor } from '../components/ui';
import { SheetOption } from './auth/ProfileSetupScreen';
import { useT } from '../i18n/useT';
import type { MainTabParamList , RootStackParamList } from '../navigation/types';
import { useChatStore } from '../store/chat';
import { spacing, useTheme } from '../theme';
import { sortChats } from '../utils/messages';
import type { ChatDTO } from '@chat/shared';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

type Props = BottomTabScreenProps<MainTabParamList, 'ChatsTab'>;
type ChatsProps = CompositeScreenProps<Props, NativeStackScreenProps<RootStackParamList>>;

function useToast(): { toast: string | null; showToast: (message: string) => void } {
  const [toast, setToast] = useState<string | null>(null);
  const showToast = (message: string): void => {
    setToast(message);
    setTimeout(() => setToast((current) => (current === message ? null : current)), 1800);
  };
  return { toast, showToast };
}

export function ChatsScreen({ navigation }: ChatsProps) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const netInfo = useNetInfo();
  const chats = useChatStore((state) => state.chats);
  const loadChats = useChatStore((state) => state.loadChats);
  const refreshChats = useChatStore((state) => state.refreshChats);
  const patchChatLocal = useChatStore((state) => state.patchChatLocal);
  const markRead = useChatStore((state) => state.markRead);
  const [actionChat, setActionChat] = useState<ChatDTO | null>(null);
  const [muteChat, setMuteChat] = useState<ChatDTO | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const { toast, showToast } = useToast();

  useEffect(() => {
    void loadChats();
  }, [loadChats]);

  useFocusEffect(
    useCallback(() => {
      const timer = setInterval(() => {
        void refreshChats();
      }, 60_000);
      return () => clearInterval(timer);
    }, [refreshChats]),
  );

  const visibleChats = sortChats(chats.filter((chat) => !chat.isArchived));
  const archivedCount = chats.filter((chat) => chat.isArchived).length;
  const offline = netInfo.isConnected === false;

  const onRefresh = async (): Promise<void> => {
    setRefreshing(true);
    await refreshChats();
    setRefreshing(false);
  };

  const updateSettings = async (chatId: string, body: Parameters<typeof chatsApi.updateSettings>[1], toastText: string): Promise<void> => {
    setActionChat(null);
    try {
      const { chat } = await chatsApi.updateSettings(chatId, body);
      patchChatLocal(chatId, chat);
      showToast(toastText);
    } catch (caught) {
      showToast(errorMessageFor(caught, t('errorGeneric')));
    }
  };

  const applyMute = async (chat: ChatDTO, until: '8h' | '1w' | 'forever' | 'off'): Promise<void> => {
    setMuteChat(null);
    if (until === 'off') {
      await updateSettings(chat.id, { isMuted: false, mutedUntil: null }, t('unmute'));
      return;
    }
    const duration = until === '8h' ? 8 * 3600 * 1000 : until === '1w' ? 7 * 24 * 3600 * 1000 : 10 * 365 * 24 * 3600 * 1000;
    await updateSettings(chat.id, { isMuted: true, mutedUntil: new Date(Date.now() + duration).toISOString() }, t('muteChat'));
  };

  return (
    <Screen>
      <Header
        title={t('chatsTitle')}
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Pressable testID="chats-search-button" onPress={() => navigation.navigate('GlobalSearch')} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('search')} style={{ padding: spacing.sm }}>
              <Ionicons name="search" size={23} color={colors.text} />
            </Pressable>
            <Pressable testID="chats-new-button" onPress={() => setNewOpen(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('newChat')} style={{ padding: spacing.sm }}>
              <Ionicons name="add-circle-outline" size={25} color={colors.primary} />
            </Pressable>
          </View>
        }
      />
      {offline ? <Banner text={t('offlineBanner')} color={colors.warning} icon="cloud-offline-outline" /> : null}
      <FlatList
        data={visibleChats}
        keyExtractor={(item) => item.id}
        refreshing={refreshing}
        onRefresh={() => void onRefresh()}
        contentContainerStyle={{ paddingBottom: spacing.xxl, flexGrow: 1 }}
        ListHeaderComponent={
          archivedCount > 0 ? (
            <Row
              icon="archive-outline"
              title={t('archived')}
              right={
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={{ color: colors.textMuted, fontSize: 13, marginEnd: 4 }}>{archivedCount}</Text>
                  <Ionicons name={theme.isRTL ? 'chevron-back' : 'chevron-forward'} size={18} color={colors.textMuted} />
                </View>
              }
              onPress={() => navigation.navigate('Archived')}
            />
          ) : undefined
        }
        ListEmptyComponent={
          <EmptyState
            icon="chatbubbles-outline"
            title={t('chatsEmptyTitle')}
            text={t('chatsEmptyText')}
            action={
              <Pressable onPress={() => setNewOpen(true)} style={{ backgroundColor: colors.primary, paddingHorizontal: spacing.xl, paddingVertical: spacing.md, borderRadius: 18 }}>
                <Text style={{ color: colors.onPrimary, fontWeight: '700', fontSize: 15 }}>{t('newChat')}</Text>
              </Pressable>
            }
          />
        }
        renderItem={({ item }) => (
          <ChatListItem
            chat={item}
            onPress={() => navigation.navigate('Chat', { chatId: item.id })}
            onLongPress={() => setActionChat(item)}
            onAvatarPress={item.type === 'GROUP' ? () => navigation.navigate('GroupInfo', { chatId: item.id }) : undefined}
          />
        )}
      />

      {toast ? (
        <View style={{ position: 'absolute', bottom: 24, alignSelf: 'center', backgroundColor: colors.text, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: 999 }}>
          <Text style={{ color: colors.background, fontSize: 13, fontWeight: '600' }}>{toast}</Text>
        </View>
      ) : null}

      <BottomSheet visible={actionChat !== null} onClose={() => setActionChat(null)} title={actionChat ? t('chatsTitle') : undefined}>
        {actionChat ? (
          <View>
            <SheetOption
              icon={actionChat.isPinned ? 'pin-outline' : 'pin'}
              label={actionChat.isPinned ? t('unpinChat') : t('pinChat')}
              onPress={() => void updateSettings(actionChat.id, { isPinned: !actionChat.isPinned }, actionChat.isPinned ? t('unpinChat') : t('pinChat'))}
            />
            <SheetOption
              icon={actionChat.isMuted ? 'notifications-outline' : 'notifications-off-outline'}
              label={actionChat.isMuted ? t('unmuteChat') : t('muteChat')}
              onPress={() => {
                const target = actionChat;
                setActionChat(null);
                if (target.isMuted) void applyMute(target, 'off');
                else setMuteChat(target);
              }}
            />
            <SheetOption
              icon="archive-outline"
              label={t('archiveChat')}
              onPress={() => {
                const target = actionChat;
                setActionChat(null);
                void updateSettings(target.id, { isArchived: true }, t('archiveChat'));
              }}
            />
            {actionChat.unreadCount > 0 ? (
              <SheetOption
                icon="checkmark-done-outline"
                label={t('read')}
                onPress={() => {
                  const target = actionChat;
                  setActionChat(null);
                  void markRead(target.id);
                }}
              />
            ) : null}
          </View>
        ) : null}
      </BottomSheet>

      <BottomSheet visible={muteChat !== null} onClose={() => setMuteChat(null)} title={t('muteChat')}>
        {muteChat ? (
          <View>
            <SheetOption icon="time-outline" label={t('mute8h')} onPress={() => void applyMute(muteChat, '8h')} />
            <SheetOption icon="calendar-outline" label={t('mute1w')} onPress={() => void applyMute(muteChat, '1w')} />
            <SheetOption icon="notifications-off-outline" label={t('muteForever')} onPress={() => void applyMute(muteChat, 'forever')} />
          </View>
        ) : null}
      </BottomSheet>

      <BottomSheet visible={newOpen} onClose={() => setNewOpen(false)} title={t('newChat')}>
        <SheetOption
          icon="person-add-outline"
          label={t('newChat')}
          onPress={() => {
            setNewOpen(false);
            navigation.navigate('NewChat');
          }}
        />
        <SheetOption
          icon="people-outline"
          label={t('newGroup')}
          onPress={() => {
            setNewOpen(false);
            navigation.navigate('NewGroup');
          }}
        />
      </BottomSheet>
    </Screen>
  );
}

export const chatsStyles = StyleSheet.create({});
