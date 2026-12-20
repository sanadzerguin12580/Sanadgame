import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { StoryDTO, StoryGroupDTO } from '@chat/shared';
import { storiesApi } from '../../api/endpoints';
import { Avatar, IconButton, MediaImage, errorMessageFor } from '../../components/ui';
import { API_URL } from '../../config';
import { useT } from '../../i18n/useT';
import type { RootStackParamList } from '../../navigation/types';
import { useAuthStore } from '../../store/auth';
import { spacing, useTheme } from '../../theme';
import { shortAge, storyFontStyle } from '../../utils/story';

type Props = NativeStackScreenProps<RootStackParamList, 'StoryViewer'>;

const IMAGE_DURATION_MS = 5000;
const TEXT_DURATION_MS = 6000;

function StoryVideo({ mediaId, token }: { mediaId: string; token: string }) {
  const player = useVideoPlayer({ uri: `${API_URL}/api/media/${mediaId}`, headers: { Authorization: `Bearer ${token}` } }, (instance) => {
    instance.loop = true;
    instance.play();
  });
  return <VideoView player={player} style={StyleSheet.absoluteFill} nativeControls={false} contentFit="contain" />;
}

export function StoryViewerScreen({ navigation, route }: Props) {
  const t = useT();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const token = useAuthStore((state) => state.tokens?.accessToken);
  const { userId } = route.params;
  const [group, setGroup] = useState<StoryGroupDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [index, setIndex] = useState(0);
  const [progress, setProgress] = useState<{ storyId: string; ratio: number }>({ storyId: '', ratio: 0 });
  const [reply, setReply] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [sendingReply, setSendingReply] = useState(false);
  const startedAtRef = useRef(0);
  const durationRef = useRef(IMAGE_DURATION_MS);
  const viewedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    storiesApi
      .feed()
      .then(({ groups }) => {
        if (cancelled) return;
        const found = groups.find((item) => item.user.id === userId) ?? null;
        setGroup(found);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const stories = useMemo(() => group?.stories ?? [], [group]);
  const story: StoryDTO | undefined = stories[index];
  const isMine = Boolean(story?.isMine);
  const storyId = story?.id;
  // Progress is tagged with its story, so a newly shown story starts at 0% without a reset effect.
  const shownProgress = storyId && progress.storyId === storyId ? progress.ratio : 0;

  const goNext = useCallback((): void => {
    setIndex((current) => {
      if (current + 1 < stories.length) return current + 1;
      navigation.goBack();
      return current;
    });
  }, [navigation, stories.length]);

  const goPrev = (): void => {
    if (index > 0) setIndex(index - 1);
    else {
      startedAtRef.current = Date.now();
      setProgress({ storyId: storyId ?? '', ratio: 0 });
    }
  };

  // Register a view and (re)start the progress timer whenever the shown story changes.
  useEffect(() => {
    if (!storyId || !story) return undefined;
    startedAtRef.current = Date.now();
    const duration = story.type === 'VIDEO' ? Math.max(3000, Math.min(30_000, story.media?.durationMs ?? 15_000)) : story.type === 'TEXT' ? TEXT_DURATION_MS : IMAGE_DURATION_MS;
    durationRef.current = duration;
    if (!isMine && !viewedRef.current.has(storyId)) {
      viewedRef.current.add(storyId);
      void storiesApi.view(storyId).catch(() => undefined);
    }
    const timer = setInterval(() => {
      const ratio = Math.min(1, (Date.now() - startedAtRef.current) / durationRef.current);
      setProgress({ storyId, ratio });
      if (ratio >= 1) goNext();
    }, 50);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyId]);

  const deleteStory = (): void => {
    if (!story) return;
    Alert.alert(t('deleteStory'), t('deleteStoryConfirm'), [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('delete'),
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await storiesApi.remove(story.id);
              setGroup((current) => {
                if (!current) return current;
                const remaining = current.stories.filter((item) => item.id !== story.id);
                if (remaining.length === 0) {
                  navigation.goBack();
                  return null;
                }
                setIndex((value) => Math.min(value, remaining.length - 1));
                return { ...current, stories: remaining };
              });
            } catch (error) {
              Alert.alert(t('error'), errorMessageFor(error, t('errorGeneric')));
            }
          })();
        },
      },
    ]);
  };

  const sendReply = async (): Promise<void> => {
    const text = reply.trim();
    if (!text || !story || sendingReply) return;
    setSendingReply(true);
    try {
      await storiesApi.reply(story.id, text);
      setReply('');
      setToast(t('replySent'));
      setTimeout(() => setToast(null), 1800);
    } catch (error) {
      Alert.alert(t('error'), errorMessageFor(error, t('errorGeneric')));
    } finally {
      setSendingReply(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.screen, { alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator color="#FFFFFF" size="large" />
      </View>
    );
  }

  if (!group || !story) {
    return (
      <View style={[styles.screen, { alignItems: 'center', justifyContent: 'center', padding: spacing.xl, paddingTop: insets.top }]}>
        <Text style={{ color: '#FFFFFF', fontSize: 17, fontWeight: '700', textAlign: 'center', marginBottom: spacing.lg }}>{t('storyNotFound')}</Text>
        <Pressable onPress={() => navigation.goBack()} style={{ backgroundColor: 'rgba(255,255,255,0.2)', paddingHorizontal: spacing.xl, paddingVertical: spacing.sm, borderRadius: 999 }}>
          <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>{t('closeStory')}</Text>
        </Pressable>
      </View>
    );
  }

  const storyText = story.text ?? '';

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      {/* Background */}
      {story.type === 'TEXT' ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: story.backgroundColor ?? '#0B7A75', alignItems: 'center', justifyContent: 'center', padding: spacing.xl }]}>
          <Text style={[{ color: '#FFFFFF', fontSize: 32, fontWeight: '700', textAlign: 'center', lineHeight: 42 }, storyFontStyle(story.fontFamily)]}>{storyText}</Text>
        </View>
      ) : story.type === 'VIDEO' && story.media ? (
        token ? (
          <View style={StyleSheet.absoluteFill}>
            <StoryVideo mediaId={story.media.mediaId} token={token} />
          </View>
        ) : null
      ) : story.media ? (
        <View style={StyleSheet.absoluteFill}>
          <MediaImage mediaId={story.media.mediaId} style={StyleSheet.absoluteFill} contentFit="contain" />
        </View>
      ) : null}

      {/* Tap zones */}
      <Pressable onPress={goPrev} style={{ position: 'absolute', top: insets.top + 80, bottom: 100, left: 0, width: '30%' }} accessibilityLabel="Previous story" />
      <Pressable onPress={goNext} style={{ position: 'absolute', top: insets.top + 80, bottom: 100, right: 0, width: '70%' }} accessibilityLabel="Next story" />

      {/* Header */}
      <View style={{ paddingHorizontal: spacing.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xs }}>
          {stories.map((item, itemIndex) => (
            <View key={item.id} style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)', marginHorizontal: 2, overflow: 'hidden' }}>
              <View style={{ width: `${itemIndex < index ? 100 : itemIndex === index ? Math.round(shownProgress * 100) : 0}%`, height: '100%', backgroundColor: '#FFFFFF' }} />
            </View>
          ))}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.xs }}>
          <Avatar name={group.user.name || t('unknown')} avatarMediaId={group.user.avatarMediaId} id={group.user.id} size={36} />
          <View style={{ flex: 1, marginHorizontal: spacing.sm }}>
            <Text numberOfLines={1} style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 14 }}>
              {group.user.name || t('unknown')}
            </Text>
            <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 12 }}>{shortAge(story.createdAt)}</Text>
          </View>
          {isMine ? (
            <>
              <Pressable onPress={() => navigation.navigate('StoryViewers', { storyId: story.id })} style={{ flexDirection: 'row', alignItems: 'center', padding: spacing.xs }} accessibilityRole="button" accessibilityLabel={t('viewersTitle')}>
                <Ionicons name="eye-outline" size={20} color="#FFFFFF" />
                <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '600', marginStart: 4 }}>{story.viewCount ?? 0}</Text>
              </Pressable>
              <IconButton name="trash-outline" color="#FFFFFF" size={20} onPress={deleteStory} accessibilityLabel={t('deleteStory')} />
            </>
          ) : null}
          <IconButton name="close" color="#FFFFFF" size={24} onPress={() => navigation.goBack()} accessibilityLabel={t('closeStory')} />
        </View>
      </View>

      {/* Caption + reply */}
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingBottom: insets.bottom + spacing.sm, paddingHorizontal: spacing.md }}>
        {story.caption ? (
          <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '600', textAlign: 'center', backgroundColor: 'rgba(0,0,0,0.35)', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: 14, marginBottom: spacing.sm, overflow: 'hidden' }}>{story.caption}</Text>
        ) : null}
        {toast ? (
          <View style={{ alignSelf: 'center', backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: spacing.lg, paddingVertical: spacing.xs, borderRadius: 999, marginBottom: spacing.sm }}>
            <Text style={{ color: '#FFFFFF', fontSize: 13 }}>{toast}</Text>
          </View>
        ) : null}
        {!isMine ? (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <TextInput
              value={reply}
              onChangeText={setReply}
              placeholder={t('replyToStory')}
              placeholderTextColor="rgba(255,255,255,0.75)"
              style={{ flex: 1, borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)', borderRadius: 999, color: '#FFFFFF', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, fontSize: 15, backgroundColor: 'rgba(0,0,0,0.25)' }}
              returnKeyType="send"
              onSubmitEditing={() => void sendReply()}
              maxLength={1000}
            />
            <Pressable onPress={() => void sendReply()} disabled={reply.trim().length === 0 || sendingReply} style={{ marginStart: spacing.sm, width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(255,255,255,0.25)', alignItems: 'center', justifyContent: 'center', opacity: reply.trim().length === 0 ? 0.5 : 1 }}>
              <Ionicons name="send" size={19} color="#FFFFFF" />
            </Pressable>
          </View>
        ) : null}
      </KeyboardAvoidingView>
      <Text style={{ height: 0, color: theme.colors.text }} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000000' },
});
