import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { useFocusEffect } from '@react-navigation/native';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { ChatDTO, NoteDTO } from '@chat/shared';
import { notesApi } from '../../api/endpoints';
import { BottomSheet } from '../../components/BottomSheet';
import { Avatar, EmptyState, Header, Screen } from '../../components/ui';
import { SheetOption } from '../auth/ProfileSetupScreen';
import { useT } from '../../i18n/useT';
import type { MainTabParamList, RootStackParamList } from '../../navigation/types';
import { subscribeSocket } from '../../services/socket';
import { useAuthStore } from '../../store/auth';
import { useChatStore } from '../../store/chat';
import { usePrefsStore } from '../../store/prefs';
import { radius, spacing, useTheme } from '../../theme';
import { chatDisplay } from '../../utils/chat';
import { formatListTimestamp } from '../../utils/format';
import { sortChats } from '../../utils/messages';

type Props = CompositeScreenProps<BottomTabScreenProps<MainTabParamList, 'NotesTab'>, NativeStackScreenProps<RootStackParamList>>;

function noteSnippet(note: NoteDTO): string {
  const textItem = note.items.find((item) => item.type === 'TEXT' && item.text);
  if (textItem?.text) return textItem.text;
  const image = note.items.some((item) => item.type === 'IMAGE');
  const audio = note.items.some((item) => item.type === 'AUDIO');
  if (image && audio) return '🖼️ 🎤';
  if (image) return '🖼️';
  if (audio) return '🎤';
  return '';
}

export function NotesScreen({ navigation }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const language = usePrefsStore((state) => state.language);
  const myId = useAuthStore((state) => state.user?.id ?? null);
  const chats = useChatStore((state) => state.chats);
  const [notes, setNotes] = useState<NoteDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [actionNote, setActionNote] = useState<NoteDTO | null>(null);
  const [shareNote, setShareNote] = useState<NoteDTO | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string): void => {
    setToast(message);
    setTimeout(() => setToast((current) => (current === message ? null : current)), 1800);
  }, []);

  const load = useCallback(async (search: string): Promise<void> => {
    try {
      const { notes: list } = await notesApi.list(search.trim());
      setNotes(list);
    } catch {
      // keep the previous notes when offline
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(query), query.trim().length === 0 ? 0 : 300);
    return () => clearTimeout(timer);
  }, [query, load]);

  useFocusEffect(
    useCallback(() => {
      void load(query);
      const off = subscribeSocket('note:changed', () => void load(query));
      return off;
       
    }, [load, query]),
  );

  const shareToChat = async (note: NoteDTO, chat: ChatDTO): Promise<void> => {
    setShareNote(null);
    if (note.items.length === 0) {
      showToast(t('noteNothingToShare'));
      return;
    }
    try {
      await notesApi.share(note.id, chat.id);
      showToast(t('noteShareSuccess'));
    } catch {
      showToast(t('errorGeneric'));
    }
  };

  const togglePin = async (note: NoteDTO): Promise<void> => {
    setActionNote(null);
    try {
      const { note: updated } = await notesApi.update(note.id, { isPinned: !note.isPinned });
      setNotes((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    } catch {
      showToast(t('errorGeneric'));
    }
  };

  const shareChats = sortChats(chats.filter((chat) => !chat.isArchived));

  return (
    <Screen>
      <Header
        title={t('notesTitle')}
        right={
          <Pressable testID="note-add-button" onPress={() => navigation.navigate('NoteEditor')} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('newNote')} style={{ padding: spacing.sm }}>
            <Ionicons name="add-circle-outline" size={25} color={colors.primary} />
          </Pressable>
        }
      />
      <View style={{ paddingHorizontal: spacing.md, paddingVertical: spacing.sm }}>
        <View style={{ flexDirection: theme.row, alignItems: 'center', backgroundColor: colors.inputBg, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md }}>
          <Ionicons name="search" size={18} color={colors.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t('searchNotes')}
            placeholderTextColor={colors.textMuted}
            style={{ flex: 1, color: colors.text, fontSize: 15, paddingVertical: spacing.sm + 2, marginStart: spacing.sm, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}
          />
        </View>
      </View>
      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxl }} />
      ) : (
        <FlatList
          data={notes}
          keyExtractor={(item) => item.id}
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void load(query);
          }}
          contentContainerStyle={{ flexGrow: 1, paddingHorizontal: spacing.md, paddingBottom: spacing.xxl }}
          ListEmptyComponent={<EmptyState icon="document-text-outline" title={query.trim().length > 0 ? t('noResults') : t('notesEmpty')} text={query.trim().length > 0 ? t('notesNoResults') : t('notesEmptyText')} />}
          ListFooterComponent={notes.length > 0 ? <Text style={{ color: colors.textMuted, fontSize: 12, textAlign: 'center', paddingVertical: spacing.lg, paddingHorizontal: spacing.xl, writingDirection: theme.writingDirection }}>{t('notesHint')}</Text> : undefined}
          renderItem={({ item }) => (
            <Pressable
              onPress={() => navigation.navigate('NoteEditor', { noteId: item.id })}
              onLongPress={() => setActionNote(item)}
              delayLongPress={300}
              style={({ pressed }) => ({
                backgroundColor: pressed ? colors.surfaceAlt : colors.surface,
                borderRadius: radius.lg,
                borderWidth: 1,
                borderColor: colors.border,
                padding: spacing.md,
                marginBottom: spacing.sm,
              })}
            >
              <View style={{ flexDirection: theme.row, alignItems: 'center' }}>
                <Ionicons name={item.isPinned ? 'pin' : 'document-text-outline'} size={16} color={item.isPinned ? colors.primary : colors.textMuted} style={{ marginEnd: spacing.xs }} />
                <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 16, fontWeight: '700', textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
                  {item.title || t('newNote')}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>{formatListTimestamp(item.updatedAt, language, new Date(), t('yesterday'))}</Text>
              </View>
              {noteSnippet(item) ? (
                <Text numberOfLines={2} style={{ color: colors.textMuted, fontSize: 14, marginTop: spacing.xs, lineHeight: 20, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
                  {noteSnippet(item)}
                </Text>
              ) : null}
              <View style={{ flexDirection: theme.row, alignItems: 'center', marginTop: spacing.sm }}>
                {item.items.filter((entry) => entry.type === 'IMAGE').length > 0 ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginEnd: spacing.md }}>
                    <Ionicons name="image-outline" size={14} color={colors.textMuted} />
                    <Text style={{ color: colors.textMuted, fontSize: 12, marginStart: 3 }}>{item.items.filter((entry) => entry.type === 'IMAGE').length}</Text>
                  </View>
                ) : null}
                {item.items.filter((entry) => entry.type === 'AUDIO').length > 0 ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginEnd: spacing.md }}>
                    <Ionicons name="mic-outline" size={14} color={colors.textMuted} />
                    <Text style={{ color: colors.textMuted, fontSize: 12, marginStart: 3 }}>{item.items.filter((entry) => entry.type === 'AUDIO').length}</Text>
                  </View>
                ) : null}
                <View style={{ flex: 1 }} />
                <Pressable onPress={() => setShareNote(item)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('shareNote')} style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Ionicons name="share-social-outline" size={16} color={colors.primary} />
                  <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '600', marginStart: 4 }}>{t('shareToChat')}</Text>
                </Pressable>
              </View>
            </Pressable>
          )}
        />
      )}

      {toast ? (
        <View style={{ position: 'absolute', bottom: 24, alignSelf: 'center', backgroundColor: colors.text, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: 999 }}>
          <Text style={{ color: colors.background, fontSize: 13, fontWeight: '600' }}>{toast}</Text>
        </View>
      ) : null}

      <BottomSheet visible={actionNote !== null} onClose={() => setActionNote(null)} title={actionNote?.title || t('notesTitle')}>
        {actionNote ? (
          <View>
            <SheetOption
              icon="create-outline"
              label={t('editNote')}
              onPress={() => {
                const target = actionNote;
                setActionNote(null);
                navigation.navigate('NoteEditor', { noteId: target.id });
              }}
            />
            <SheetOption
              icon="share-social-outline"
              label={t('shareNote')}
              onPress={() => {
                const target = actionNote;
                setActionNote(null);
                setShareNote(target);
              }}
            />
            <SheetOption icon={actionNote.isPinned ? 'pin-outline' : 'pin'} label={actionNote.isPinned ? t('unpinNote') : t('pinNote')} onPress={() => void togglePin(actionNote)} />
            <SheetOption
              icon="trash-outline"
              label={t('deleteNote')}
              destructive
              onPress={() => {
                const target = actionNote;
                setActionNote(null);
                 
                void (async () => {
                  try {
                    await notesApi.remove(target.id);
                    setNotes((current) => current.filter((item) => item.id !== target.id));
                  } catch {
                    showToast(t('errorGeneric'));
                  }
                })();
              }}
            />
          </View>
        ) : null}
      </BottomSheet>

      <BottomSheet visible={shareNote !== null} onClose={() => setShareNote(null)} title={t('shareToChat')} fullHeight>
        {shareNote ? (
          shareChats.length === 0 ? (
            <EmptyState icon="chatbubbles-outline" title={t('noChatsToForward')} />
          ) : (
            <FlatList
              data={shareChats}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => {
                const info = chatDisplay(item, myId, { deletedUser: t('deletedUser'), unknown: t('unknown') });
                return (
                  <Pressable
                    onPress={() => void shareToChat(shareNote, item)}
                    style={({ pressed }) => ({ flexDirection: theme.row, alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: pressed ? colors.surfaceAlt : 'transparent' })}
                  >
                    <Avatar name={info.avatarName} avatarMediaId={info.avatarMediaId} id={info.peerId ?? item.id} size={42} />
                    <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 15, fontWeight: '600', marginHorizontal: spacing.md, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
                      {info.title}
                    </Text>
                    <Ionicons name="send-outline" size={18} color={colors.primary} />
                  </Pressable>
                );
              }}
            />
          )
        ) : null}
      </BottomSheet>
    </Screen>
  );
}

export const notesStyles = StyleSheet.create({});
