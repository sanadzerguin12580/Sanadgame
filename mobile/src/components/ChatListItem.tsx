import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ChatDTO } from '@chat/shared';
import { useT } from '../i18n/useT';
import { usePrefsStore } from '../store/prefs';
import { useChatStore } from '../store/chat';
import { useAuthStore } from '../store/auth';
import { radius, spacing, useTheme } from '../theme';
import { chatDisplay, previewLabels } from '../utils/chat';
import { formatListTimestamp } from '../utils/format';
import { deliveryStatus, describeMessage } from '../utils/messages';
import { Avatar, Badge } from './ui';

export function ChatListItem({
  chat,
  onPress,
  onLongPress,
  onAvatarPress,
}: {
  chat: ChatDTO;
  onPress: () => void;
  onLongPress?: () => void;
  onAvatarPress?: () => void;
}) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const language = usePrefsStore((state) => state.language);
  const myId = useAuthStore((state) => state.user?.id ?? null);
  const typing = useChatStore((state) => state.typingByChat[chat.id]);
  const presence = useChatStore((state) => state.presence);

  const display = useMemo(() => chatDisplay(chat, myId, { deletedUser: t('deletedUser'), unknown: t('unknown') }), [chat, myId, t]);
  const labels = useMemo(() => previewLabels(t), [t]);

  // Wall clock for "today/yesterday" timestamps, refreshed once a minute.
  const [nowTs, setNowTs] = useState(0);
  useEffect(() => {
    const first = setTimeout(() => setNowTs(Date.now()), 0);
    const timer = setInterval(() => setNowTs(Date.now()), 60000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);

  // Typing entries carry an expiry timestamp; refresh the view when the next one expires.
  const [typingClock, setTypingClock] = useState(0);
  useEffect(() => {
    if (!typing) return undefined;
    const expiries = Object.values(typing);
    if (expiries.length === 0) return undefined;
    const delay = Math.max(0, Math.min(...expiries) - Date.now());
    const timer = setTimeout(() => setTypingClock(Date.now()), delay + 50);
    return () => clearTimeout(timer);
  }, [typing]);

  const typingNames = useMemo(() => {
    if (!typing) return [];
    return Object.entries(typing)
      .filter(([, expiry]) => expiry > typingClock)
      .map(([userId]) => chat.members.find((member) => member.userId === userId)?.user.name.split(' ')[0] ?? '');
  }, [typing, chat.members, typingClock]);

  const last = chat.lastMessage;
  const isMine = Boolean(last && myId && last.senderId === myId);
  const status = last && isMine ? deliveryStatus(last, chat, myId ?? '') : null;
  const text = last ? describeMessage(last, labels) : '';
  const peerPresence = display.peerId ? presence[display.peerId] : undefined;
  const showOnline = Boolean(display.peerId && peerPresence?.online);

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={({ pressed }) => [
        styles.row,
        { flexDirection: theme.row, backgroundColor: pressed ? colors.surfaceAlt : colors.surface },
      ]}
    >
      <Pressable onPress={onAvatarPress} disabled={!onAvatarPress} hitSlop={6}>
        <Avatar name={display.avatarName} avatarMediaId={display.avatarMediaId} id={display.peerId ?? chat.id} size={52} showOnline={chat.type === 'PRIVATE'} online={showOnline} />
      </Pressable>
      <View style={{ flex: 1, marginHorizontal: spacing.md }}>
        <View style={{ flexDirection: theme.row, alignItems: 'center' }}>
          <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 16, fontWeight: '700', textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
            {display.title}
          </Text>
          <Text style={{ color: chat.unreadCount > 0 ? colors.primary : colors.textMuted, fontSize: 12, fontWeight: chat.unreadCount > 0 ? '700' : '500', marginStart: spacing.sm }}>
            {formatListTimestamp(chat.updatedAt, language, new Date(nowTs), t('yesterday'))}
          </Text>
        </View>
        <View style={{ flexDirection: theme.row, alignItems: 'center', marginTop: 3 }}>
          {typingNames.length > 0 ? (
            <Text numberOfLines={1} style={{ flex: 1, color: colors.primary, fontSize: 14, fontStyle: 'italic', textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
              {typingNames.length > 1 ? t('typingNames', { names: typingNames.join(', ') }) : `${display.peer?.name.split(' ')[0] ?? typingNames[0]} ${t('typing')}`}
            </Text>
          ) : (
            <View style={{ flex: 1, flexDirection: theme.row, alignItems: 'center' }}>
              {status === 'read' ? <Ionicons name="checkmark-done" size={16} color={colors.tickRead} style={{ marginEnd: 3 }} /> : null}
              {status === 'delivered' ? <Ionicons name="checkmark-done" size={16} color={colors.tick} style={{ marginEnd: 3 }} /> : null}
              {status === 'sent' ? <Ionicons name="checkmark" size={16} color={colors.tick} style={{ marginEnd: 3 }} /> : null}
              {status === 'sending' ? <Ionicons name="time-outline" size={14} color={colors.tick} style={{ marginEnd: 3 }} /> : null}
              {status === 'failed' ? <Ionicons name="alert-circle" size={14} color={colors.danger} style={{ marginEnd: 3 }} /> : null}
              <Text numberOfLines={1} style={{ flex: 1, color: colors.textMuted, fontSize: 14, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
                {isMine && text ? `${t('youPrefix')}${text}` : text}
              </Text>
            </View>
          )}
          {chat.isMuted ? <Ionicons name="notifications-off" size={14} color={colors.textMuted} style={{ marginStart: spacing.xs }} /> : null}
          {chat.isPinned ? <Ionicons name="pin" size={14} color={colors.textMuted} style={{ marginStart: spacing.xs }} /> : null}
          {chat.unreadCount > 0 ? (
            <View style={{ marginStart: spacing.xs }}>
              <Badge count={chat.unreadCount} color={chat.isMuted ? colors.textMuted : colors.primary} />
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
});
