import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import type { GifDTO, StickerDTO, StickerPackDTO } from '@chat/shared';
import { stickersApi } from '../api/endpoints';
import { translate } from '../i18n';
import { useT } from '../i18n/useT';
import { spacing, useTheme } from '../theme';
import { Chip, MediaImage } from './ui';

interface Props {
  visible: boolean;
  onPickEmoji: (emoji: string) => void;
  onPickSticker: (sticker: StickerDTO) => void;
  onPickGif: (gif: GifDTO) => void;
}

/** Sticker packs (system emoji, favorites, recents, custom packs) and GIF search. */
export function StickerPicker({ visible, onPickEmoji, onPickSticker, onPickGif }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const [tab, setTab] = useState<'stickers' | 'gifs'>('stickers');
  const [packs, setPacks] = useState<StickerPackDTO[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [packId, setPackId] = useState<string>('recent');
  const [query, setQuery] = useState('');
  const [gifQuery, setGifQuery] = useState('');
  const [gifs, setGifs] = useState<GifDTO[]>([]);
  const [gifNext, setGifNext] = useState<string | null>(null);
  const [gifLoading, setGifLoading] = useState(false);
  const [gifError, setGifError] = useState<string | null>(null);
  const [gifTouched, setGifTouched] = useState(false);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    stickersApi
      .packs()
      .then((result) => {
        if (!cancelled) setPacks(result.packs);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [visible]);

  const loadGifs = async (q: string, append: boolean, pos?: string | null): Promise<void> => {
    setGifLoading(true);
    setGifError(null);
    try {
      const result = await stickersApi.searchGifs(q, pos ?? null);
      setGifs((previous) => (append ? [...previous, ...result.results] : result.results));
      setGifNext(result.next);
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : '';
      if (append) setGifs((previous) => previous);
      else setGifs([]);
      setGifError(code === 'PROVIDER_UNAVAILABLE' ? t('gifProviderMissing') : t('errorGeneric'));
    } finally {
      setGifLoading(false);
    }
  };

  useEffect(() => {
    if (!visible || tab !== 'gifs') return undefined;
    const timer = setTimeout(() => {
      setGifTouched(true);
      void loadGifs(gifQuery.trim(), false);
    }, gifQuery.length === 0 ? 0 : 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, tab, gifQuery]);

  const allStickers = useMemo(() => packs.flatMap((pack) => pack.stickers), [packs]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list: StickerDTO[];
    if (packId === 'recent') list = allStickers.filter((sticker) => sticker.isRecent);
    else if (packId === 'favorites') list = allStickers.filter((sticker) => sticker.isFavorite);
    else list = packs.find((pack) => pack.id === packId)?.stickers ?? [];
    if (q.length === 0) return list;
    return allStickers.filter((sticker) => {
      const haystack = `${sticker.name ?? ''} ${sticker.emoji ?? ''} ${sticker.tags.join(' ')} ${sticker.builtinEmoji ?? ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [allStickers, packs, packId, query]);

  if (!visible) return null;

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: theme.row, alignItems: 'center', paddingHorizontal: spacing.md, paddingTop: spacing.xs }}>
        <Pressable onPress={() => setTab('stickers')} style={{ marginEnd: spacing.lg, paddingBottom: spacing.xs, borderBottomWidth: 2, borderBottomColor: tab === 'stickers' ? colors.primary : 'transparent' }}>
          <Text style={{ color: tab === 'stickers' ? colors.primary : colors.textMuted, fontWeight: '700', fontSize: 15 }}>{t('stickers')}</Text>
        </Pressable>
        <Pressable onPress={() => setTab('gifs')} style={{ paddingBottom: spacing.xs, borderBottomWidth: 2, borderBottomColor: tab === 'gifs' ? colors.primary : 'transparent' }}>
          <Text style={{ color: tab === 'gifs' ? colors.primary : colors.textMuted, fontWeight: '700', fontSize: 15 }}>{t('gifs')}</Text>
        </Pressable>
      </View>

      {tab === 'stickers' ? (
        <View style={{ flex: 1 }}>
          <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.sm }}>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={t('searchStickers')}
              placeholderTextColor={colors.textMuted}
              style={{ backgroundColor: colors.inputBg, color: colors.text, borderRadius: 12, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: 15, borderWidth: 1, borderColor: colors.border, textAlign: theme.textAlign }}
            />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.md, paddingVertical: spacing.sm, flexDirection: theme.row }}>
            <Chip label={t('stickerRecent')} selected={packId === 'recent'} onPress={() => setPackId('recent')} />
            <Chip label={`⭐ ${t('stickerFavorites')}`} selected={packId === 'favorites'} onPress={() => setPackId('favorites')} />
            {packs.map((pack) => (
              <Chip key={pack.id} label={pack.name} selected={packId === pack.id} onPress={() => setPackId(pack.id)} />
            ))}
          </ScrollView>
          {!loaded && packs.length === 0 ? (
            <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} />
          ) : (
            <FlatList
              data={shown}
              key="stickers-4"
              numColumns={4}
              keyExtractor={(item) => item.id}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingHorizontal: spacing.sm, paddingBottom: spacing.xl }}
              ListEmptyComponent={
                <Text style={{ color: colors.textMuted, textAlign: 'center', padding: spacing.xl }}>
                  {query.trim().length > 0 ? t('noStickers') : packId === 'recent' ? t('noRecent') : packId === 'favorites' ? t('noFavorites') : t('noStickers')}
                </Text>
              }
              renderItem={({ item }) => (
                <Pressable onPress={() => (item.builtinEmoji ? onPickEmoji(item.builtinEmoji) : onPickSticker(item))} style={({ pressed }) => ({ flex: 1 / 4, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1, padding: spacing.xs })}>
                  {item.builtinEmoji ? (
                    <Text style={{ fontSize: 46 }}>{item.builtinEmoji}</Text>
                  ) : item.media ? (
                    <MediaImage mediaId={item.media.mediaId} style={{ width: '100%', height: '100%' }} contentFit="contain" />
                  ) : (
                    <Ionicons name="happy-outline" size={36} color={colors.textMuted} />
                  )}
                </Pressable>
              )}
            />
          )}
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.sm }}>
            <TextInput
              value={gifQuery}
              onChangeText={setGifQuery}
              placeholder={t('gifSearchPlaceholder')}
              placeholderTextColor={colors.textMuted}
              returnKeyType="search"
              onSubmitEditing={() => void loadGifs(gifQuery.trim(), false)}
              style={{ backgroundColor: colors.inputBg, color: colors.text, borderRadius: 12, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: 15, borderWidth: 1, borderColor: colors.border, textAlign: theme.textAlign }}
            />
          </View>
          {gifError ? (
            <Text style={{ color: colors.danger, textAlign: 'center', padding: spacing.xl }}>{gifError}</Text>
          ) : (
            <FlatList
              data={gifs}
              key="gifs-2"
              numColumns={2}
              keyExtractor={(item) => item.id}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ padding: spacing.sm, paddingBottom: spacing.xl }}
              onEndReachedThreshold={0.4}
              onEndReached={() => {
                if (gifNext && !gifLoading) void loadGifs(gifQuery.trim(), true, gifNext);
              }}
              ListEmptyComponent={
                gifLoading || !gifTouched ? (
                  <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} />
                ) : (
                  <Text style={{ color: colors.textMuted, textAlign: 'center', padding: spacing.xl }}>{t('noGifs')}</Text>
                )
              }
              ListFooterComponent={gifLoading && gifs.length > 0 ? <ActivityIndicator color={colors.primary} style={{ marginVertical: spacing.md }} /> : undefined}
              renderItem={({ item }) => (
                <Pressable onPress={() => onPickGif(item)} style={({ pressed }) => ({ flex: 1 / 2, height: 110, margin: 3, borderRadius: 10, overflow: 'hidden', backgroundColor: colors.skeleton, opacity: pressed ? 0.6 : 1 })}>
                  <Image source={{ uri: item.previewUrl }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={100} />
                </Pressable>
              )}
            />
          )}
        </View>
      )}
    </View>
  );
}

export function stickerAccessibilityLabel(sticker: StickerDTO): string {
  return sticker.name ?? sticker.emoji ?? translate('msgSticker');
}
