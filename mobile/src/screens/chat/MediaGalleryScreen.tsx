import React, { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { MessageDTO } from '@chat/shared';
import { chatsApi } from '../../api/endpoints';
import { Chip, EmptyState, Header, MediaImage, Screen } from '../../components/ui';
import { useT } from '../../i18n/useT';
import { usePrefsStore } from '../../store/prefs';
import type { RootStackParamList } from '../../navigation/types';
import { spacing, useTheme } from '../../theme';
import { formatListTimestamp } from '../../utils/format';

type Props = NativeStackScreenProps<RootStackParamList, 'MediaGallery'>;

type Tab = 'media' | 'document' | 'audio';

export function MediaGalleryScreen({ navigation, route }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const language = usePrefsStore((state) => state.language);
  const { chatId } = route.params;
  const [tab, setTab] = useState<Tab>('media');
  const [result, setResult] = useState<{ tab: Tab; items: MessageDTO[]; nextCursor: string | null; hasMore: boolean }>({
    tab,
    items: [],
    nextCursor: null,
    hasMore: false,
  });
  const [loadedTab, setLoadedTab] = useState<Tab | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  // Data is tagged with the tab it belongs to, so switching tabs shows the loading state until its page arrives.
  const loading = result.tab !== tab || loadedTab !== tab;
  const items = result.tab === tab ? result.items : [];
  const hasMore = result.tab === tab && result.hasMore;
  const nextCursor = result.tab === tab ? result.nextCursor : null;

  useEffect(() => {
    let cancelled = false;
    chatsApi
      .media(chatId, tab, null)
      .then((page) => {
        if (!cancelled) setResult({ tab, items: page.items, nextCursor: page.nextCursor, hasMore: page.hasMore });
      })
      .catch(() => {
        if (!cancelled) setResult({ tab, items: [], nextCursor: null, hasMore: false });
      })
      .finally(() => {
        if (cancelled) return;
        setLoadedTab(tab);
        setLoadingMore(false);
      });
    return () => {
      cancelled = true;
    };
  }, [chatId, tab]);

  const loadMore = (): void => {
    if (!hasMore || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    chatsApi
      .media(chatId, tab, nextCursor)
      .then((page) => {
        setResult((previous) =>
          previous.tab === tab ? { tab, items: [...previous.items, ...page.items], nextCursor: page.nextCursor, hasMore: page.hasMore } : previous,
        );
      })
      .catch(() => undefined)
      .finally(() => setLoadingMore(false));
  };

  const openMedia = (message: MessageDTO): void => {
    const media = message.payload.media;
    if (!media) return;
    navigation.navigate('ImageViewer', { mediaId: media.mediaId, mime: media.mime, name: media.name, width: media.width, height: media.height });
  };

  const formatSize = (size: number): string => (size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`);

  return (
    <Screen>
      <Header title={t('mediaGallery')} onBack={() => navigation.goBack()} />
      <View style={{ flexDirection: theme.row, paddingHorizontal: spacing.md, paddingVertical: spacing.sm }}>
        <Chip label={t('msgPhoto')} selected={tab === 'media'} onPress={() => setTab('media')} />
        <Chip label={t('msgDocument')} selected={tab === 'document'} onPress={() => setTab('document')} />
        <Chip label={t('msgVoice')} selected={tab === 'audio'} onPress={() => setTab('audio')} />
      </View>
      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} />
      ) : tab === 'media' ? (
        <FlatList
          data={items}
          key="media-grid-3"
          numColumns={3}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: 2, flexGrow: 1, paddingBottom: spacing.xl }}
          onEndReachedThreshold={0.5}
          onEndReached={loadMore}
          ListEmptyComponent={<EmptyState icon="images-outline" title={t('galleryEmpty')} />}
          ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.primary} style={{ marginVertical: spacing.md }} /> : undefined}
          renderItem={({ item }) => {
            const media = item.payload.media;
            if (!media) return null;
            return (
              <Pressable onPress={() => openMedia(item)} style={{ flex: 1 / 3, aspectRatio: 1, margin: 2, borderRadius: 8, overflow: 'hidden', backgroundColor: colors.skeleton }}>
                <MediaImage mediaId={media.mediaId} style={{ width: '100%', height: '100%' }} />
                {item.type === 'VIDEO' ? (
                  <View style={{ position: 'absolute', top: 6, right: 6, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 12, padding: 5 }}>
                    <Ionicons name="play" size={14} color="#FFFFFF" />
                  </View>
                ) : null}
              </Pressable>
            );
          }}
        />
      ) : (
        <FlatList
          data={items}
          key="media-list"
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ flexGrow: 1, paddingBottom: spacing.xl }}
          onEndReachedThreshold={0.5}
          onEndReached={loadMore}
          ListEmptyComponent={<EmptyState icon="document-text-outline" title={t('galleryEmpty')} />}
          ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.primary} style={{ marginVertical: spacing.md }} /> : undefined}
          renderItem={({ item }) => {
            const media = item.payload.media;
            if (!media) return null;
            return (
              <Pressable
                onPress={() => (tab === 'document' ? undefined : openMedia(item))}
                style={({ pressed }) => ({ flexDirection: theme.row, alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: pressed ? colors.surfaceAlt : 'transparent' })}
              >
                <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', marginEnd: spacing.md }}>
                  <Ionicons name={tab === 'audio' ? 'mic' : 'document-text'} size={22} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={{ color: colors.text, fontSize: 15, fontWeight: '600', textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
                    {media.name ?? (tab === 'audio' ? t('msgVoice') : t('msgDocument'))}
                  </Text>
                  <Text style={{ color: colors.textMuted, fontSize: 12, textAlign: theme.textAlign }}>
                    {formatSize(media.size)} · {formatListTimestamp(item.createdAt, language, new Date(), t('yesterday'))}
                  </Text>
                </View>
              </Pressable>
            );
          }}
        />
      )}
    </Screen>
  );
}
