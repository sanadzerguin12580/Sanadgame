import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { useFocusEffect } from '@react-navigation/native';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CallDTO, CallType, UserSummary } from '@chat/shared';
import { BottomSheet } from '../../components/BottomSheet';
import { PeopleList } from '../../components/PeopleList';
import { Avatar, EmptyState, Header, Screen , errorMessageFor } from '../../components/ui';
import { SheetOption } from '../auth/ProfileSetupScreen';
import { useT } from '../../i18n/useT';
import type { MainTabParamList, RootStackParamList } from '../../navigation/types';
import { subscribeSocket } from '../../services/socket';
import { WebRtcUnavailableError } from '../../services/webrtc';
import { useAuthStore } from '../../store/auth';
import { useCallsStore } from '../../store/calls';
import { usePrefsStore } from '../../store/prefs';
import { spacing, useTheme } from '../../theme';
import { formatCallDuration, formatListTimestamp } from '../../utils/format';

type Props = CompositeScreenProps<BottomTabScreenProps<MainTabParamList, 'CallsTab'>, NativeStackScreenProps<RootStackParamList>>;

export function CallsScreen(_props: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const language = usePrefsStore((state) => state.language);
  const myId = useAuthStore((state) => state.user?.id ?? null);
  const history = useCallsStore((state) => state.history);
  const historyLoaded = useCallsStore((state) => state.historyLoaded);
  const loadHistory = useCallsStore((state) => state.loadHistory);
  const startCall = useCallsStore((state) => state.startCall);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [target, setTarget] = useState<UserSummary | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useFocusEffect(
    useCallback(() => {
      const off = subscribeSocket('call:ended', () => void loadHistory());
      return off;
    }, [loadHistory]),
  );

  const call = async (user: UserSummary, type: CallType): Promise<void> => {
    setTarget(null);
    setPickerOpen(false);
    setStarting(true);
    try {
      await startCall(user.id, type);
    } catch (error) {
      if (error instanceof WebRtcUnavailableError) Alert.alert(t('webrtcUnavailable'), t('webrtcUnavailableText'));
      else Alert.alert(t('callFailed'), errorMessageFor(error, t('errorGeneric')));
    } finally {
      setStarting(false);
    }
  };

  const otherOf = (entry: CallDTO): { user: UserSummary | undefined; outgoing: boolean } => {
    const outgoing = entry.callerId === myId;
    return { user: outgoing ? entry.callee : entry.caller, outgoing };
  };

  const labelFor = (entry: CallDTO): { text: string; color: string; icon: 'arrow-up' | 'arrow-down' | 'call' | 'close' | 'videocam' } => {
    const { outgoing } = otherOf(entry);
    const missed = !outgoing && (entry.status === 'MISSED' || entry.status === 'DECLINED');
    if (entry.status === 'MISSED') return { text: t('callMissed'), color: colors.danger, icon: 'arrow-down' };
    if (entry.status === 'DECLINED') return { text: t('callDeclined'), color: missed ? colors.danger : colors.textMuted, icon: outgoing ? 'arrow-up' : 'arrow-down' };
    if (entry.status === 'CANCELLED') return { text: t('callCancelled'), color: colors.textMuted, icon: 'arrow-up' };
    if (entry.status === 'FAILED') return { text: t('callFailed'), color: colors.danger, icon: 'close' };
    if (entry.status === 'ENDED' || entry.status === 'ANSWERED') return { text: formatCallDuration(entry.durationSeconds), color: colors.textMuted, icon: outgoing ? 'arrow-up' : 'arrow-down' };
    if (entry.status === 'RINGING') return { text: outgoing ? t('calling') : t('ringing'), color: colors.textMuted, icon: outgoing ? 'arrow-up' : 'arrow-down' };
    return { text: '', color: colors.textMuted, icon: 'call' };
  };

  return (
    <Screen>
      <Header
        title={t('callsTitle')}
        right={
          <Pressable onPress={() => setPickerOpen(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('callAgain')} style={{ padding: spacing.sm }}>
            {starting ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name="call-outline" size={23} color={colors.primary} />}
          </Pressable>
        }
      />
      {!historyLoaded ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxl }} />
      ) : (
        <FlatList
          data={history}
          keyExtractor={(item) => item.id}
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void loadHistory().finally(() => setRefreshing(false));
          }}
          contentContainerStyle={{ flexGrow: 1, paddingVertical: spacing.sm }}
          ListEmptyComponent={<EmptyState icon="call-outline" title={t('noCalls')} text={t('noCallsText')} />}
          renderItem={({ item }) => {
            const { user } = otherOf(item);
            const info = labelFor(item);
            return (
              <Pressable
                onPress={() => (user ? void call(user, item.type) : undefined)}
                style={({ pressed }) => ({ flexDirection: theme.row, alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm + 2, backgroundColor: pressed ? colors.surfaceAlt : 'transparent' })}
              >
                <Avatar name={user?.name ?? t('unknown')} avatarMediaId={user?.avatarMediaId ?? null} id={user?.id ?? item.id} size={46} />
                <View style={{ flex: 1, marginHorizontal: spacing.md }}>
                  <Text numberOfLines={1} style={{ color: info.color === colors.danger ? colors.danger : colors.text, fontSize: 16, fontWeight: '700', textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
                    {user?.name ?? t('unknown')}
                  </Text>
                  <View style={{ flexDirection: theme.row, alignItems: 'center', marginTop: 2 }}>
                    <Ionicons name={item.type === 'VIDEO' ? 'videocam-outline' : info.icon} size={14} color={info.color} style={{ marginEnd: 4 }} />
                    <Text style={{ color: info.color, fontSize: 13 }}>
                      {info.text} · {formatListTimestamp(item.createdAt, language, new Date(), t('yesterday'))}
                    </Text>
                  </View>
                </View>
                <Ionicons name={item.type === 'VIDEO' ? 'videocam' : 'call'} size={20} color={colors.primary} />
              </Pressable>
            );
          }}
        />
      )}

      <BottomSheet visible={pickerOpen} onClose={() => setPickerOpen(false)} title={target ? t('callAgain') : t('newChatTitle')} fullHeight>
        {target ? (
          <View>
            <SheetOption icon="call-outline" label={t('callVoice')} onPress={() => void call(target, 'VOICE')} />
            <SheetOption icon="videocam-outline" label={t('callVideo')} onPress={() => void call(target, 'VIDEO')} />
            <SheetOption icon="close-outline" label={t('cancel')} onPress={() => setTarget(null)} />
          </View>
        ) : (
          <PeopleList onPick={(user) => setTarget(user)} />
        )}
      </BottomSheet>
    </Screen>
  );
}

export const callsStyles = StyleSheet.create({});
