import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { StickerPackDTO } from '@chat/shared';
import { stickersApi } from '../../api/endpoints';
import { BottomSheet } from '../../components/BottomSheet';
import { Button, Chip, EmptyState, Header, MediaImage, Screen, TextField, errorMessageFor } from '../../components/ui';
import { useT } from '../../i18n/useT';
import type { RootStackParamList } from '../../navigation/types';
import { MediaError, pickStickerImage, uploadPicked } from '../../services/media';
import { spacing, useTheme } from '../../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'StickerCreator'>;

export function StickerCreatorScreen({ navigation }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const [packs, setPacks] = useState<StickerPackDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPackId, setSelectedPackId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newPackOpen, setNewPackOpen] = useState(false);
  const [packName, setPackName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      const { packs: list } = await stickersApi.packs();
      setPacks(list);
      setSelectedPackId((current) => {
        const own = list.filter((pack) => pack.isOwn);
        if (current && own.some((pack) => pack.id === current)) return current;
        return own[0]?.id ?? null;
      });
    } catch {
      // keep the previous packs when offline
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    stickersApi
      .packs()
      .then(({ packs: list }) => {
        if (cancelled) return;
        setPacks(list);
        setSelectedPackId((current) => {
          const own = list.filter((pack) => pack.isOwn);
          if (current && own.some((pack) => pack.id === current)) return current;
          return own[0]?.id ?? null;
        });
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const ownPacks = useMemo(() => packs.filter((pack) => pack.isOwn), [packs]);
  const selectedPack = ownPacks.find((pack) => pack.id === selectedPackId) ?? null;

  const createPack = async (): Promise<void> => {
    const name = packName.trim();
    if (name.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const { pack } = await stickersApi.createPack(name);
      setNewPackOpen(false);
      setPackName('');
      setPacks((current) => [...current, pack]);
      setSelectedPackId(pack.id);
    } catch (caught) {
      setError(errorMessageFor(caught, t('errorGeneric')));
    } finally {
      setBusy(false);
    }
  };

  const addSticker = async (): Promise<void> => {
    setError(null);
    let packId = selectedPackId;
    try {
      setBusy(true);
      if (!packId) {
        // No custom pack yet: create one automatically.
        const { pack } = await stickersApi.createPack(t('myStickers'));
        setPacks((current) => [...current, pack]);
        setSelectedPackId(pack.id);
        packId = pack.id;
      }
      const picked = await pickStickerImage();
      if (!picked) return;
      const media = await uploadPicked(picked, 'STICKER');
      await stickersApi.addSticker({ packId, mediaId: media.id, name: picked.name });
      await load();
    } catch (caught) {
      if (caught instanceof MediaError && caught.code === 'PERMISSION') setError(t('permissionMessage'));
      else if (caught instanceof MediaError && caught.code === 'TOO_LARGE') setError(t('errorTooLarge'));
      else setError(errorMessageFor(caught, t('errorGeneric')));
    } finally {
      setBusy(false);
    }
  };

  const removeSticker = (stickerId: string, name: string | null): void => {
    Alert.alert(t('deleteSticker'), t('deleteStickerConfirm'), [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('delete'),
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await stickersApi.deleteSticker(stickerId);
              await load();
            } catch (caught) {
              Alert.alert(t('error'), errorMessageFor(caught, t('errorGeneric')));
            }
          })();
        },
      },
    ]);
    void name;
  };

  return (
    <Screen>
      <Header title={t('myStickers')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={{ paddingBottom: spacing.xxl }}>
        <Text style={{ color: colors.textMuted, fontSize: 13, lineHeight: 19, paddingHorizontal: spacing.lg, paddingTop: spacing.md, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>{t('stickerHint')}</Text>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.md, flexDirection: theme.row }}>
          <Chip label={`+ ${t('newPack')}`} onPress={() => { setPackName(''); setError(null); setNewPackOpen(true); }} />
          {ownPacks.map((pack) => (
            <Chip key={pack.id} label={`${pack.name} (${pack.stickers.length})`} selected={pack.id === selectedPackId} onPress={() => setSelectedPackId(pack.id)} />
          ))}
        </ScrollView>

        {error ? <Text style={{ color: colors.danger, fontSize: 13, paddingHorizontal: spacing.lg, marginBottom: spacing.sm, textAlign: theme.textAlign }}>{error}</Text> : null}

        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxl }} />
        ) : !selectedPack ? (
          <EmptyState icon="happy-outline" title={t('myStickers')} text={t('packEmptyHint')} action={<Button title={t('createSticker')} onPress={() => void addSticker()} loading={busy} icon="add" />} />
        ) : selectedPack.stickers.length === 0 ? (
          <EmptyState icon="happy-outline" title={t('packEmpty')} text={t('packEmptyHint')} action={<Button title={t('addSticker')} onPress={() => void addSticker()} loading={busy} icon="add" />} />
        ) : (
          <FlatList
            data={selectedPack.stickers}
            key="own-stickers-3"
            numColumns={3}
            scrollEnabled={false}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{ paddingHorizontal: spacing.md }}
            renderItem={({ item }) => (
              <View style={{ flex: 1 / 3, aspectRatio: 1, padding: spacing.xs }}>
                <View style={{ flex: 1, backgroundColor: colors.surfaceAlt, borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                  {item.media ? <MediaImage mediaId={item.media.mediaId} style={{ width: '100%', height: '100%' }} contentFit="contain" /> : <Text style={{ fontSize: 44 }}>{item.builtinEmoji ?? '🙂'}</Text>}
                </View>
                {item.media ? (
                  <Pressable onPress={() => removeSticker(item.id, item.name)} hitSlop={8} style={{ position: 'absolute', top: 4, right: 4, width: 26, height: 26, borderRadius: 13, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="close" size={16} color="#FFFFFF" />
                  </Pressable>
                ) : null}
              </View>
            )}
          />
        )}

        {selectedPack && selectedPack.stickers.length > 0 ? (
          <View style={{ paddingHorizontal: spacing.lg, marginTop: spacing.md }}>
            <Button title={t('addSticker')} onPress={() => void addSticker()} loading={busy} icon="add" />
          </View>
        ) : null}
      </ScrollView>

      <BottomSheet visible={newPackOpen} onClose={() => setNewPackOpen(false)} title={t('newPack')}>
        <View style={{ paddingHorizontal: spacing.xl, paddingTop: spacing.sm }}>
          <TextField label={t('packName')} value={packName} onChangeText={setPackName} placeholder={t('packNamePlaceholder')} maxLength={40} autoFocus error={error ?? undefined} />
          <Button title={t('createGroup')} onPress={() => void createPack()} loading={busy} disabled={packName.trim().length === 0} />
          <Pressable
            onPress={() => void addSticker()}
            style={{ flexDirection: theme.row, alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.md }}
          >
            <Ionicons name="images-outline" size={18} color={colors.primary} style={{ marginEnd: spacing.xs }} />
            <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 14 }}>{t('createSticker')}</Text>
          </Pressable>
        </View>
      </BottomSheet>
    </Screen>
  );
}

export const stickerCreatorStyles = StyleSheet.create({});
