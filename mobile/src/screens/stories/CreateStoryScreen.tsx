import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { LIMITS, type StoryPrivacy, type UserSummary } from '@chat/shared';
import { storiesApi } from '../../api/endpoints';
import { BottomSheet } from '../../components/BottomSheet';
import { PeopleList } from '../../components/PeopleList';
import { Button, Chip, Header, Screen, errorMessageFor } from '../../components/ui';
import { SheetOption } from '../auth/ProfileSetupScreen';
import { useT } from '../../i18n/useT';
import type { RootStackParamList } from '../../navigation/types';
import { MediaError, pickStoryMedia, uploadPicked, type PickedMedia } from '../../services/media';
import { radius, spacing, useTheme } from '../../theme';
import { STORY_BACKGROUNDS, STORY_FONTS, storyFontStyle, type StoryFontKey } from '../../utils/story';

type Props = NativeStackScreenProps<RootStackParamList, 'CreateStory'>;
type Mode = 'TEXT' | 'IMAGE' | 'VIDEO';

export function CreateStoryScreen({ navigation }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const [mode, setMode] = useState<Mode>('TEXT');
  const [text, setText] = useState('');
  const [background, setBackground] = useState(STORY_BACKGROUNDS[0] ?? '#0B7A75');
  const [font, setFont] = useState<StoryFontKey>('system');
  const [picked, setPicked] = useState<PickedMedia | null>(null);
  const [privacy, setPrivacy] = useState<StoryPrivacy>('ALL_CONTACTS');
  const [selectedUsers, setSelectedUsers] = useState<UserSummary[]>([]);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [posting, setPosting] = useState(false);
  const [progress, setProgress] = useState(0);

  const selectedIds = useMemo(() => selectedUsers.map((user) => user.id), [selectedUsers]);

  const chooseMedia = async (kind: 'image' | 'video'): Promise<void> => {
    try {
      const result = await pickStoryMedia(kind);
      if (result) {
        setPicked(result);
        setMode(kind === 'image' ? 'IMAGE' : 'VIDEO');
      }
    } catch (caught) {
      if (caught instanceof MediaError && caught.code === 'TOO_LARGE') {
        Alert.alert(t('uploadFailed'), kind === 'video' ? t('videoTooLong') : t('photoTooLarge'));
      } else {
        Alert.alert(t('error'), errorMessageFor(caught, t('errorGeneric')));
      }
    }
  };

  const publish = async (): Promise<void> => {
    if (mode === 'TEXT' && text.trim().length === 0) {
      Alert.alert(t('error'), t('storyTextRequired'));
      return;
    }
    if (mode !== 'TEXT' && !picked) return;
    if (privacy === 'SELECTED' && selectedIds.length === 0) {
      setPeopleOpen(true);
      return;
    }
    setPosting(true);
    setProgress(0);
    try {
      let mediaId: string | undefined;
      if (mode !== 'TEXT' && picked) {
        const media = await uploadPicked(picked, 'STORY', {}, (ratio) => setProgress(ratio));
        mediaId = media.id;
      }
      const common = {
        privacy,
        ...(privacy === 'SELECTED' ? { selectedUserIds: selectedIds } : {}),
      };
      if (mode === 'TEXT') {
        await storiesApi.create({ type: 'TEXT', text: text.trim(), backgroundColor: background, fontFamily: font, ...common });
      } else {
        await storiesApi.create({ type: mode, mediaId, ...common });
      }
      Alert.alert(t('storiesTitle'), t('storyPosted'), [{ text: t('ok'), onPress: () => navigation.goBack() }]);
    } catch (caught) {
      Alert.alert(t('error'), errorMessageFor(caught, t('errorGeneric')));
    } finally {
      setPosting(false);
    }
  };

  return (
    <Screen>
      <Header title={t('addStory')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl }} keyboardShouldPersistTaps="handled">
        {/* Mode selector */}
        <View style={{ flexDirection: theme.row, marginBottom: spacing.md }}>
          <Chip label={t('textStory')} selected={mode === 'TEXT'} onPress={() => setMode('TEXT')} />
          <Chip label={t('photoStory')} selected={mode === 'IMAGE'} onPress={() => (picked && mode === 'VIDEO' ? setMode('IMAGE') : void chooseMedia('image'))} />
          <Chip label={t('videoStory')} selected={mode === 'VIDEO'} onPress={() => void chooseMedia('video')} />
        </View>

        {mode === 'TEXT' ? (
          <View style={[styles.preview, { backgroundColor: background }]}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={t('textPlaceholder')}
              placeholderTextColor="rgba(255,255,255,0.7)"
              multiline
              maxLength={LIMITS.STORY_TEXT_MAX}
              style={[{ color: '#FFFFFF', fontSize: 26, fontWeight: '700', textAlign: 'center', minHeight: 180, padding: spacing.lg }, storyFontStyle(font)]}
            />
          </View>
        ) : (
          <View style={[styles.preview, { backgroundColor: colors.surfaceAlt, overflow: 'hidden' }]}>
            {picked ? (
              <Image source={{ uri: picked.uri }} style={{ width: '100%', height: 340 }} resizeMode="cover" />
            ) : (
              <Pressable onPress={() => void chooseMedia(mode === 'IMAGE' ? 'image' : 'video')} style={{ height: 340, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={mode === 'IMAGE' ? 'image-outline' : 'videocam-outline'} size={48} color={colors.primary} />
                <Text style={{ color: colors.text, fontWeight: '600', marginTop: spacing.sm }}>{mode === 'IMAGE' ? t('photoStory') : t('videoStory')}</Text>
              </Pressable>
            )}
            {picked ? (
              <View style={{ flexDirection: theme.row, padding: spacing.sm }}>
                <Button title={t('changePhoto')} variant="secondary" compact onPress={() => void chooseMedia(mode === 'IMAGE' ? 'image' : 'video')} />
              </View>
            ) : null}
          </View>
        )}

        {mode === 'TEXT' ? (
          <>
            <Text style={labelStyle(colors.textMuted, theme.textAlign)}>{t('background')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexDirection: theme.row, paddingBottom: spacing.xs }}>
              {STORY_BACKGROUNDS.map((color) => (
                <Pressable
                  key={color}
                  onPress={() => setBackground(color)}
                  style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: color, marginEnd: spacing.sm, borderWidth: 3, borderColor: background === color ? colors.text : 'transparent' }}
                />
              ))}
            </ScrollView>
            <Text style={labelStyle(colors.textMuted, theme.textAlign)}>{t('font')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexDirection: theme.row }}>
              {STORY_FONTS.map((item) => (
                <Chip key={item.key} label={t(item.labelKey)} selected={font === item.key} onPress={() => setFont(item.key)} />
              ))}
            </ScrollView>
          </>
        ) : null}

        <Text style={labelStyle(colors.textMuted, theme.textAlign)}>{t('privacy')}</Text>
        <View>
          <SheetOption icon="earth-outline" label={t('privacyAll')} selected={privacy === 'ALL_CONTACTS'} onPress={() => setPrivacy('ALL_CONTACTS')} />
          <SheetOption icon="people-outline" label={t('privacySelected')} selected={privacy === 'SELECTED'} onPress={() => setPrivacy('SELECTED')} />
          <SheetOption icon="lock-closed-outline" label={t('privacyOnlyMe')} selected={privacy === 'ONLY_ME'} onPress={() => setPrivacy('ONLY_ME')} />
        </View>
        {privacy === 'SELECTED' ? (
          <View style={{ marginTop: spacing.sm }}>
            {selectedUsers.length > 0 ? (
              <View style={{ flexDirection: theme.row, flexWrap: 'wrap', marginBottom: spacing.xs }}>
                {selectedUsers.map((user) => (
                  <Chip key={user.id} label={`${user.name} ✕`} selected onPress={() => setSelectedUsers((current) => current.filter((item) => item.id !== user.id))} />
                ))}
              </View>
            ) : null}
            <Button title={`${t('selectViewers')} (${selectedUsers.length})`} variant="secondary" compact icon="people-outline" onPress={() => setPeopleOpen(true)} />
          </View>
        ) : null}

        <View style={{ marginTop: spacing.xl }}>
          <Button
            title={posting ? t('sendingStory') : t('addStory')}
            onPress={() => void publish()}
            loading={posting}
            disabled={(mode === 'TEXT' && text.trim().length === 0) || (mode !== 'TEXT' && !picked)}
          />
          {posting && progress > 0 && progress < 1 ? (
            <View style={{ flexDirection: theme.row, alignItems: 'center', marginTop: spacing.sm, justifyContent: 'center' }}>
              <ActivityIndicator size="small" color={colors.primary} style={{ marginEnd: spacing.xs }} />
              <Text style={{ color: colors.textMuted, fontSize: 13 }}>{t('uploading', { percent: Math.round(progress * 100) })}</Text>
            </View>
          ) : null}
        </View>
      </ScrollView>

      <BottomSheet visible={peopleOpen} onClose={() => setPeopleOpen(false)} title={t('selectViewers')} fullHeight>
        {peopleOpen ? (
          <View style={{ flex: 1 }}>
            <PeopleList multi selectedIds={selectedIds} onPick={(user) => setSelectedUsers((current) => (current.some((item) => item.id === user.id) ? current.filter((item) => item.id !== user.id) : [...current, user]))} />
            <View style={{ padding: spacing.lg }}>
              <Button title={t('done')} onPress={() => setPeopleOpen(false)} />
            </View>
          </View>
        ) : null}
      </BottomSheet>
    </Screen>
  );
}

function labelStyle(color: string, align: 'left' | 'right'): { color: string; fontSize: number; fontWeight: '700'; marginTop: number; marginBottom: number; textAlign: 'left' | 'right' } {
  return { color, fontSize: 12, fontWeight: '700', marginTop: spacing.lg, marginBottom: spacing.xs, textAlign: align };
}

const styles = StyleSheet.create({
  preview: {
    borderRadius: radius.lg,
    minHeight: 220,
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
