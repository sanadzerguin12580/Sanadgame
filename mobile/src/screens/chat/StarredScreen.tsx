import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { MessageDTO } from '@chat/shared';
import { messagesApi } from '../../api/endpoints';
import { Avatar, EmptyState, Header, LoadingView, Screen } from '../../components/ui';
import { useT } from '../../i18n/useT';
import { usePrefsStore } from '../../store/prefs';
import type { RootStackParamList } from '../../navigation/types';
import { spacing, useTheme } from '../../theme';
import { previewLabels } from '../../utils/chat';
import { formatListTimestamp } from '../../utils/format';
import { describeMessage } from '../../utils/messages';

type Props = NativeStackScreenProps<RootStackParamList, 'Starred'>;

export function StarredScreen({ navigation }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const language = usePrefsStore((state) => state.language);
  const [messages, setMessages] = useState<MessageDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const labels = useMemo(() => previewLabels(t), [t]);

  const load = useCallback(async (): Promise<void> => {
    try {
      const result = await messagesApi.starred();
      setMessages(result.messages);
    } catch {
      // keep the previous list when offline
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    messagesApi
      .starred()
      .then((result) => {
        if (!cancelled) setMessages(result.messages);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <Screen>
      <Header title={t('starredMessages')} onBack={() => navigation.goBack()} />
      {loading ? (
        <LoadingView />
      ) : (
        <FlatList
          data={messages}
          keyExtractor={(item) => item.id}
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void load();
          }}
          contentContainerStyle={{ flexGrow: 1, paddingVertical: spacing.sm }}
          ListEmptyComponent={<EmptyState icon="star-outline" title={t('noStarred')} text={t('noStarredText')} />}
          renderItem={({ item }) => (
            <Pressable
              onPress={() => navigation.navigate('Chat', { chatId: item.chatId, highlightMessageId: item.id })}
              style={({ pressed }) => ({ flexDirection: theme.row, alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: pressed ? colors.surfaceAlt : 'transparent' })}
            >
              <Avatar name={item.sender?.name ?? t('unknown')} avatarMediaId={item.sender?.avatarMediaId ?? null} id={item.senderId} size={42} />
              <View style={{ flex: 1, marginHorizontal: spacing.md }}>
                <View style={{ flexDirection: theme.row, alignItems: 'center' }}>
                  <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontWeight: '700', fontSize: 15, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
                    {item.sender?.name ?? t('unknown')}
                  </Text>
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>{formatListTimestamp(item.createdAt, language, new Date(), t('yesterday'))}</Text>
                </View>
                <Text numberOfLines={2} style={{ color: colors.textMuted, fontSize: 14, marginTop: 2, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
                  {describeMessage(item, labels)}
                </Text>
              </View>
              <Ionicons name="star" size={16} color={colors.warning} />
            </Pressable>
          )}
        />
      )}
    </Screen>
  );
}

export const starredStyles = StyleSheet.create({});
