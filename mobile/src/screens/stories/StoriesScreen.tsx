import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps } from '@react-navigation/native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { StoryGroupDTO } from '@chat/shared';
import { storiesApi } from '../../api/endpoints';
import { Avatar, EmptyState, Header, MediaImage, Screen } from '../../components/ui';
import { useT } from '../../i18n/useT';
import type { MainTabParamList, RootStackParamList } from '../../navigation/types';
import { subscribeSocket } from '../../services/socket';
import { useAuthStore } from '../../store/auth';
import { spacing, useTheme } from '../../theme';
import { shortAge } from '../../utils/story';

type Props = CompositeScreenProps<BottomTabScreenProps<MainTabParamList, 'StoriesTab'>, NativeStackScreenProps<RootStackParamList>>;

export function StoriesScreen({ navigation }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const myId = useAuthStore((state) => state.user?.id ?? null);
  const [groups, setGroups] = useState<StoryGroupDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    try {
      const { groups: next } = await storiesApi.feed();
      setGroups(next);
    } catch {
      // offline: keep the previous feed
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    storiesApi
      .feed()
      .then(({ groups: next }) => {
        if (!cancelled) setGroups(next);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
      const offNew = subscribeSocket('story:new', () => void load());
      const offDeleted = subscribeSocket('story:deleted', () => void load());
      const offViewed = subscribeSocket('story:viewed', () => void load());
      return () => {
        offNew();
        offDeleted();
        offViewed();
      };
    }, [load]),
  );

  const { mine, recent, viewed } = useMemo(() => {
    const mineGroup = groups.find((group) => group.user.id === myId) ?? null;
    const others = groups.filter((group) => group.user.id !== myId);
    return {
      mine: mineGroup,
      recent: others.filter((group) => !group.allViewed),
      viewed: others.filter((group) => group.allViewed),
    };
  }, [groups, myId]);

  const renderGroup = ({ item }: { item: StoryGroupDTO }) => {
    const first = item.stories[0];
    const thumbMedia = first?.media?.kind === 'IMAGE' || first?.media?.kind === 'VIDEO' ? first.media : null;
    return (
      <Pressable onPress={() => navigation.navigate('StoryViewer', { userId: item.user.id })} style={({ pressed }) => [{ flexDirection: theme.row, alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm + 2 }, { opacity: pressed ? 0.7 : 1 }]}>
        <View style={{ width: 62, height: 62, borderRadius: 31, borderWidth: 2.5, borderColor: item.allViewed ? colors.border : colors.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Avatar name={item.user.name || t('unknown')} avatarMediaId={item.user.avatarMediaId} id={item.user.id} size={52} />
        </View>
        <View style={{ flex: 1, marginHorizontal: spacing.md }}>
          <Text numberOfLines={1} style={{ color: colors.text, fontSize: 16, fontWeight: '700', textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
            {item.user.name || t('unknown')}
          </Text>
          <Text style={{ color: colors.textMuted, fontSize: 13, textAlign: theme.textAlign }}>
            {shortAge(item.latestAt)} · {t('viewersCount', { count: item.stories.length })}
          </Text>
        </View>
        <View style={{ width: 44, height: 44, borderRadius: 10, overflow: 'hidden', backgroundColor: colors.skeleton, alignItems: 'center', justifyContent: 'center' }}>
          {thumbMedia ? <MediaImage mediaId={thumbMedia.mediaId} style={{ width: '100%', height: '100%' }} /> : <Text style={{ fontSize: 22 }}>{first?.text ? first.text.slice(0, 1) : '📝'}</Text>}
        </View>
      </Pressable>
    );
  };

  return (
    <Screen>
      <Header
        title={t('storiesTitle')}
        right={
          <Pressable testID="story-add-button" onPress={() => navigation.navigate('CreateStory')} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('addStory')} style={{ padding: spacing.sm }}>
            <Ionicons name="add-circle-outline" size={25} color={colors.primary} />
          </Pressable>
        }
      />
      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxl }} />
      ) : (
        <FlatList
          data={[...recent, ...viewed]}
          keyExtractor={(item) => item.user.id}
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void load();
          }}
          contentContainerStyle={{ flexGrow: 1, paddingBottom: spacing.xxl }}
          ListHeaderComponent={
            <View>
              <Pressable
                onPress={() => (mine ? navigation.navigate('StoryViewer', { userId: myId ?? '' }) : navigation.navigate('CreateStory'))}
                style={({ pressed }) => ({ flexDirection: theme.row, alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: pressed ? colors.surfaceAlt : 'transparent' })}
              >
                <View style={{ width: 62, height: 62, borderRadius: 31, borderWidth: mine ? 2.5 : 0, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
                  <Avatar name={useAuthStore.getState().user?.name ?? '?'} avatarMediaId={useAuthStore.getState().user?.avatarMediaId ?? null} id={myId ?? 'me'} size={52} />
                </View>
                <View style={{ flex: 1, marginHorizontal: spacing.md }}>
                  <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700', textAlign: theme.textAlign }}>{t('myStory')}</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 13, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>{mine ? t('viewersCount', { count: mine.stories.length }) : t('addStory')}</Text>
                </View>
                <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name={mine ? 'eye-outline' : 'add'} size={20} color={colors.onPrimary} />
                </View>
              </Pressable>
              {recent.length > 0 ? <SectionLabel title={t('recentStories')} /> : null}
              {[...recent, ...viewed].length === 0 ? (
                <View style={{ paddingTop: spacing.xxl }}>
                  <EmptyState icon="aperture-outline" title={t('noStories')} text={t('noStoriesText')} />
                </View>
              ) : null}
            </View>
          }
          renderItem={({ item, index }) => (
            <View>
              {index === recent.length && viewed.length > 0 ? <SectionLabel title={t('viewedStories')} /> : null}
              {renderGroup({ item })}
            </View>
          )}
        />
      )}
    </Screen>
  );
}

function SectionLabel({ title }: { title: string }) {
  const theme = useTheme();
  return (
    <Text style={{ color: theme.colors.textMuted, fontSize: 12, fontWeight: '700', paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xs, textAlign: theme.textAlign, textTransform: 'uppercase' }}>
      {title}
    </Text>
  );
}

export const storiesStyles = StyleSheet.create({});
