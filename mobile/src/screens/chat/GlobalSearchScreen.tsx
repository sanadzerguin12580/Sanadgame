import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { ChatDTO, MessageDTO, UserSummary } from '@chat/shared';
import { chatsApi, searchApi } from '../../api/endpoints';
import { Avatar, EmptyState, Header, Screen } from '../../components/ui';
import { useT } from '../../i18n/useT';
import type { RootStackParamList } from '../../navigation/types';
import { useAuthStore } from '../../store/auth';
import { useChatStore } from '../../store/chat';
import { radius, spacing, useTheme } from '../../theme';
import { chatDisplay, previewLabels } from '../../utils/chat';
import { describeMessage } from '../../utils/messages';

type Props = NativeStackScreenProps<RootStackParamList, 'GlobalSearch'>;

interface LocalHit {
  chat: ChatDTO;
  message: MessageDTO;
}

export function GlobalSearchScreen({ navigation }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const myId = useAuthStore((state) => state.user?.id ?? null);
  const chats = useChatStore((state) => state.chats);
  const messagesByChat = useChatStore((state) => state.messagesByChat);
  const labels = useMemo(() => previewLabels(t), [t]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [chatHits, setChatHits] = useState<ChatDTO[]>([]);
  const [userHits, setUserHits] = useState<UserSummary[]>([]);
  const [opening, setOpening] = useState<string | null>(null);

  const trimmed = query.trim();

  const changeQuery = (value: string): void => {
    setQuery(value);
    if (value.trim().length === 0) {
      setChatHits([]);
      setUserHits([]);
      setLoading(false);
    }
  };

  useEffect(() => {
    if (trimmed.length === 0) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      setLoading(true);
      searchApi
        .global(trimmed)
        .then((result) => {
          if (cancelled) return;
          setChatHits(result.chats);
          setUserHits(result.users);
        })
        .catch(() => {
          if (!cancelled) {
            setChatHits([]);
            setUserHits([]);
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmed]);

  /** Message text is not searchable on the server, so search the chats cached on this device. */
  const messageHits = useMemo<LocalHit[]>(() => {
    if (trimmed.length < 2) return [];
    const needle = trimmed.toLowerCase();
    const hits: LocalHit[] = [];
    for (const [chatId, list] of Object.entries(messagesByChat)) {
      const chat = chats.find((item) => item.id === chatId);
      if (!chat) continue;
      for (const message of list) {
        if (message.deletedAt) continue;
        const text = message.payload.text ?? '';
        if (text.toLowerCase().includes(needle)) hits.push({ chat, message });
        if (hits.length >= 40) break;
      }
    }
    return hits.sort((a, b) => b.message.createdAt.localeCompare(a.message.createdAt)).slice(0, 30);
  }, [trimmed, messagesByChat, chats]);

  const openUser = async (user: UserSummary): Promise<void> => {
    setOpening(user.id);
    try {
      const { chat } = await chatsApi.createPrivate(user.id);
      useChatStore.getState().upsertChat(chat);
      navigation.replace('Chat', { chatId: chat.id });
    } catch {
      setOpening(null);
    }
  };

  const empty = trimmed.length > 0 && !loading && chatHits.length === 0 && userHits.length === 0 && messageHits.length === 0;

  return (
    <Screen>
      <Header
        title={t('search')}
        onBack={() => navigation.goBack()}
        right={loading ? <ActivityIndicator color={colors.primary} style={{ marginHorizontal: spacing.sm }} /> : null}
      />
      <View style={{ paddingHorizontal: spacing.md, paddingVertical: spacing.sm }}>
        <View style={{ flexDirection: theme.row, alignItems: 'center', backgroundColor: colors.inputBg, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md }}>
          <Ionicons name="search" size={18} color={colors.textMuted} />
          <TextInput
            value={query}
            onChangeText={changeQuery}
            autoFocus
            placeholder={t('searchPeople')}
            placeholderTextColor={colors.textMuted}
            style={{ flex: 1, color: colors.text, fontSize: 16, paddingVertical: spacing.sm + 2, marginStart: spacing.sm, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}
          />
          {query.length > 0 ? (
            <Pressable onPress={() => changeQuery('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {empty ? (
        <EmptyState icon="search-outline" title={t('noResults')} text={t('noResultsText')} />
      ) : trimmed.length === 0 ? (
        <View style={{ padding: spacing.xl }}>
          <Text style={{ color: colors.textMuted, fontSize: 14, textAlign: 'center', lineHeight: 20, writingDirection: theme.writingDirection }}>{t('addContactHint')}</Text>
        </View>
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: spacing.xxl }}>
          {messageHits.length > 0 ? (
            <>
              <SectionTitle title={t('chatsTitle')} />
              {messageHits.map(({ chat, message }) => {
                const info = chatDisplay(chat, myId, { deletedUser: t('deletedUser'), unknown: t('unknown') });
                return (
                  <Pressable key={message.id} onPress={() => navigation.replace('Chat', { chatId: chat.id, highlightMessageId: message.id })} style={({ pressed }) => ({ flexDirection: theme.row, alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: pressed ? colors.surfaceAlt : 'transparent' })}>
                    <Avatar name={info.avatarName} avatarMediaId={info.avatarMediaId} id={info.peerId ?? chat.id} size={40} />
                    <View style={{ flex: 1, marginHorizontal: spacing.md }}>
                      <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14, textAlign: theme.textAlign }}>{info.title}</Text>
                      <Text numberOfLines={1} style={{ color: colors.textMuted, fontSize: 13, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
                        {describeMessage(message, labels)}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </>
          ) : null}

          {chatHits.length > 0 ? (
            <>
              <SectionTitle title={t('chatsTitle')} />
              {chatHits.map((chat) => {
                const info = chatDisplay(chat, myId, { deletedUser: t('deletedUser'), unknown: t('unknown') });
                return (
                  <Pressable key={chat.id} onPress={() => navigation.replace('Chat', { chatId: chat.id })} style={({ pressed }) => ({ flexDirection: theme.row, alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: pressed ? colors.surfaceAlt : 'transparent' })}>
                    <Avatar name={info.avatarName} avatarMediaId={info.avatarMediaId} id={info.peerId ?? chat.id} size={40} />
                    <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontWeight: '600', fontSize: 15, marginHorizontal: spacing.md, textAlign: theme.textAlign }}>
                      {info.title}
                    </Text>
                  </Pressable>
                );
              })}
            </>
          ) : null}

          {userHits.length > 0 ? (
            <>
              <SectionTitle title={t('contactsOnApp')} />
              {userHits.map((user) => (
                <Pressable key={user.id} onPress={() => void openUser(user)} style={({ pressed }) => ({ flexDirection: theme.row, alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: pressed ? colors.surfaceAlt : 'transparent' })}>
                  <Avatar name={user.name} avatarMediaId={user.avatarMediaId} id={user.id} size={40} showOnline online={user.online} />
                  <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontWeight: '600', fontSize: 15, marginHorizontal: spacing.md, textAlign: theme.textAlign }}>
                    {user.name}
                  </Text>
                  {opening === user.id ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name="chatbubble-outline" size={18} color={colors.primary} />}
                </Pressable>
              ))}
            </>
          ) : null}
        </ScrollView>
      )}
    </Screen>
  );
}

function SectionTitle({ title }: { title: string }) {
  const theme = useTheme();
  return (
    <Text style={{ color: theme.colors.textMuted, fontSize: 12, fontWeight: '700', paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xs, textAlign: theme.textAlign, textTransform: 'uppercase' }}>
      {title}
    </Text>
  );
}

export const globalSearchStyles = StyleSheet.create({});
