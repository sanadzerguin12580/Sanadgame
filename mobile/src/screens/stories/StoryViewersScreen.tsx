import React, { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import type { StoryViewerDTO } from '@chat/shared';
import { storiesApi } from '../../api/endpoints';
import { Avatar, EmptyState, Header, Screen } from '../../components/ui';
import { useT } from '../../i18n/useT';
import { usePrefsStore } from '../../store/prefs';
import type { RootStackParamList } from '../../navigation/types';
import { spacing, useTheme } from '../../theme';
import { formatListTimestamp } from '../../utils/format';

type Props = NativeStackScreenProps<RootStackParamList, 'StoryViewers'>;

export function StoryViewersScreen({ navigation, route }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const language = usePrefsStore((state) => state.language);
  const { storyId } = route.params;
  const [viewers, setViewers] = useState<StoryViewerDTO[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    storiesApi
      .viewers(storyId)
      .then(({ viewers: list }) => {
        if (!cancelled) setViewers(list);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [storyId]);

  return (
    <Screen>
      <Header title={`${t('viewersTitle')} · ${viewers.length}`} onBack={() => navigation.goBack()} />
      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxl }} />
      ) : (
        <FlatList
          data={viewers}
          keyExtractor={(item) => item.user.id}
          contentContainerStyle={{ flexGrow: 1, paddingVertical: spacing.sm }}
          ListEmptyComponent={<EmptyState icon="eye-outline" title={t('noViewers')} />}
          renderItem={({ item }) => (
            <View style={{ flexDirection: theme.row, alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm + 2 }}>
              <Avatar name={item.user.name || t('unknown')} avatarMediaId={item.user.avatarMediaId} id={item.user.id} size={44} />
              <View style={{ flex: 1, marginHorizontal: spacing.md }}>
                <Text numberOfLines={1} style={{ color: colors.text, fontSize: 15, fontWeight: '600', textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
                  {item.user.name || t('unknown')}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12, textAlign: theme.textAlign }}>{formatListTimestamp(item.viewedAt, language, new Date(), t('yesterday'))}</Text>
              </View>
              <Ionicons name="eye-outline" size={18} color={colors.textMuted} />
            </View>
          )}
        />
      )}
    </Screen>
  );
}

export const storyViewersStyles = StyleSheet.create({});
