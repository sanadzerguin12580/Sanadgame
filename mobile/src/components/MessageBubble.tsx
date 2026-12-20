import React, { useMemo } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ChatDTO, MessageDTO } from '@chat/shared';
import { useT } from '../i18n/useT';
import { usePrefsStore } from '../store/prefs';
import { useChatStore } from '../store/chat';
import { radius, spacing, useTheme } from '../theme';
import { previewLabels, previewText } from '../utils/chat';
import { formatClockTime } from '../utils/format';
import { deliveryStatus } from '../utils/messages';
import type { OutboxItem } from '../store/types';
import { MediaImage } from './ui';
import { VoiceNote } from './VoiceNote';

export interface MessageBubbleProps {
  message: MessageDTO;
  chat: ChatDTO;
  myId: string;
  isGroup: boolean;
  onLongPress: (message: MessageDTO) => void;
  onOpenMedia?: (message: MessageDTO) => void;
  onRetry?: (item: OutboxItem) => void;
  onDiscard?: (item: OutboxItem) => void;
  onToggleReaction?: (message: MessageDTO, emoji: string) => void;
  onPressReply?: (messageId: string) => void;
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(0)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function MetaRow({ message, myId, chat, outboxItem, colors, isRTL }: { message: MessageDTO; myId: string; chat: ChatDTO; outboxItem?: OutboxItem; colors: ReturnType<typeof useTheme>['colors']; isRTL: boolean }) {
  const t = useT();
  const language = usePrefsStore((state) => state.language);
  const isMine = message.senderId === myId;
  const status = isMine ? deliveryStatus(message, chat, myId) : 'sent';
  const failed = Boolean(outboxItem?.error);
  return (
    <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'flex-end', marginTop: 2 }}>
      {message.editedAt && !message.deletedAt ? <Text style={{ color: colors.textMuted, fontSize: 11, marginEnd: 4 }}>{t('edited')}</Text> : null}
      <Text style={{ color: colors.textMuted, fontSize: 11 }}>{formatClockTime(message.createdAt, language)}</Text>
      {isMine && !message.id.startsWith('local:') ? (
        <Ionicons
          name={status === 'read' ? 'checkmark-done' : status === 'delivered' ? 'checkmark-done' : 'checkmark'}
          size={15}
          color={status === 'read' ? colors.tickRead : colors.tick}
          style={{ marginStart: 3 }}
        />
      ) : null}
      {isMine && message.id.startsWith('local:') ? (
        <Ionicons name={failed ? 'alert-circle' : 'time-outline'} size={14} color={failed ? colors.danger : colors.tick} style={{ marginStart: 3 }} />
      ) : null}
    </View>
  );
}

export function MessageBubble({ message, chat, myId, isGroup, onLongPress, onOpenMedia, onRetry, onDiscard, onToggleReaction, onPressReply }: MessageBubbleProps) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const outboxItem = useChatStore((state) => (message.id.startsWith('local:') ? state.outbox.find((item) => item.clientId === message.clientId) : undefined));
  const labels = useMemo(() => previewLabels(t), [t]);

  const isMine = message.senderId === myId;
  const deleted = Boolean(message.deletedAt);
  const sticker = message.type === 'STICKER';
  const bg = sticker ? 'transparent' : isMine ? colors.bubbleOut : colors.bubbleIn;
  const fg = sticker ? colors.text : isMine ? colors.bubbleOutText : colors.bubbleInText;
  const failed = Boolean(outboxItem?.error);
  const pending = Boolean(outboxItem) && !failed;

  const senderName = message.sender?.name ?? '';
  const alignSelf = isMine ? (theme.isRTL ? 'flex-start' : 'flex-end') : theme.isRTL ? 'flex-end' : 'flex-start';
  const senderColor = isMine ? colors.primary : '#3E6FB0';

  const media = message.payload.media;
  const imageRatio = media?.width && media?.height ? Math.max(0.65, Math.min(1.9, media.width / media.height)) : 1.2;

  const reactions = useMemo(() => {
    const grouped = new Map<string, { count: number; mine: boolean }>();
    for (const reaction of message.reactions) {
      const entry = grouped.get(reaction.emoji) ?? { count: 0, mine: false };
      entry.count += 1;
      if (reaction.userId === myId) entry.mine = true;
      grouped.set(reaction.emoji, entry);
    }
    return Array.from(grouped.entries());
  }, [message.reactions, myId]);

  const renderBody = (): React.ReactNode => {
    if (deleted) {
      return (
        <Text style={{ color: colors.textMuted, fontStyle: 'italic', fontSize: 14 }}>
          <Ionicons name="ban-outline" size={14} color={colors.textMuted} /> {t('msgDeleted')}
        </Text>
      );
    }
    switch (message.type) {
      case 'TEXT':
        return <Text style={{ color: fg, fontSize: 16, lineHeight: 22, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>{message.payload.text ?? ''}</Text>;
      case 'IMAGE': {
        if (!media) return null;
        return (
          <View>
            <Pressable onPress={() => onOpenMedia?.(message)} accessibilityRole="imagebutton">
              <MediaImage mediaId={media.mediaId} style={{ width: 220, height: 220 / imageRatio, borderRadius: radius.md }} contentFit="cover" />
            </Pressable>
            {message.payload.text ? (
              <Text style={{ color: fg, fontSize: 15, marginTop: spacing.xs, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>{message.payload.text}</Text>
            ) : null}
          </View>
        );
      }
      case 'VIDEO': {
        if (!media) return null;
        return (
          <View>
            <Pressable onPress={() => onOpenMedia?.(message)} accessibilityRole="button">
              <MediaImage mediaId={media.mediaId} style={{ width: 220, height: 220 / imageRatio, borderRadius: radius.md }} contentFit="cover" />
              <View style={styles.playOverlay}>
                <View style={styles.playCircle}>
                  <Ionicons name="play" size={28} color="#FFFFFF" />
                </View>
              </View>
            </Pressable>
            {message.payload.text ? (
              <Text style={{ color: fg, fontSize: 15, marginTop: spacing.xs, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>{message.payload.text}</Text>
            ) : null}
          </View>
        );
      }
      case 'AUDIO':
        return media ? <VoiceNote media={media} /> : <Text style={{ color: colors.textMuted }}>{t('playbackError')}</Text>;
      case 'DOCUMENT': {
        if (!media) return null;
        return (
          <View style={{ flexDirection: theme.row, alignItems: 'center', minWidth: 190 }}>
            <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', marginEnd: spacing.sm }}>
              <Ionicons name="document-text" size={22} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text numberOfLines={2} style={{ color: fg, fontSize: 14, fontWeight: '600', textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
                {media.name ?? t('msgDocument')}
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>{formatBytes(media.size)}</Text>
            </View>
          </View>
        );
      }
      case 'LOCATION': {
        const location = message.payload.location;
        if (!location) return null;
        const openMap = (): void => {
          const url = `https://maps.google.com/?q=${location.latitude},${location.longitude}`;
          void Linking.openURL(url).catch(() => undefined);
        };
        return (
          <Pressable onPress={openMap} style={{ minWidth: 190 }}>
            <View style={{ flexDirection: theme.row, alignItems: 'center' }}>
              <Ionicons name="location" size={22} color={colors.primary} style={{ marginEnd: spacing.xs }} />
              <Text style={{ color: fg, fontSize: 14, fontWeight: '600', flex: 1, textAlign: theme.textAlign }}>{location.address ?? t('msgLocation')}</Text>
            </View>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
              {location.latitude.toFixed(5)}, {location.longitude.toFixed(5)}
            </Text>
            <Text style={{ color: colors.primary, fontSize: 12, marginTop: 4 }}>Google Maps</Text>
          </Pressable>
        );
      }
      case 'CONTACT': {
        const contact = message.payload.contact;
        if (!contact) return null;
        return (
          <View style={{ flexDirection: theme.row, alignItems: 'center', minWidth: 190 }}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', marginEnd: spacing.sm }}>
              <Ionicons name="person" size={20} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: fg, fontSize: 15, fontWeight: '600', textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>{contact.name}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 13, writingDirection: 'ltr', textAlign: theme.textAlign }}>{contact.phone}</Text>
            </View>
          </View>
        );
      }
      case 'STICKER': {
        const payload = message.payload.sticker;
        if (!payload) return null;
        if (payload.builtinEmoji) return <Text style={{ fontSize: 64, lineHeight: 76 }}>{payload.builtinEmoji}</Text>;
        if (payload.media) return <MediaImage mediaId={payload.media.mediaId} style={{ width: 130, height: 130 }} contentFit="contain" />;
        return <Text style={{ fontSize: 48 }}>🙂</Text>;
      }
      default:
        return null;
    }
  };

  const preview = message.replyTo;

  return (
    <View style={{ alignItems: alignSelf, marginVertical: 3, marginHorizontal: spacing.sm, maxWidth: '82%' }}>
      <Pressable
        onLongPress={() => onLongPress(message)}
        delayLongPress={300}
        onPress={undefined}
        style={[
          styles.bubble,
          sticker ? styles.stickerBubble : null,
          {
            backgroundColor: bg,
            borderTopStartRadius: radius.md,
            borderTopEndRadius: radius.md,
            borderBottomStartRadius: radius.md,
            borderBottomEndRadius: radius.md,
          },
        ]}
      >
        {isGroup && !isMine && !deleted ? (
          <Text style={{ color: senderColor, fontWeight: '700', fontSize: 13, marginBottom: 2, textAlign: theme.textAlign }}>{senderName}</Text>
        ) : null}
        {message.forwardedFromId && !deleted ? (
          <View style={{ flexDirection: theme.row, alignItems: 'center', marginBottom: 3 }}>
            <Ionicons name="arrow-redo" size={13} color={colors.textMuted} style={{ marginEnd: 4 }} />
            <Text style={{ color: colors.textMuted, fontSize: 12, fontStyle: 'italic' }}>{t('forwarded')}</Text>
          </View>
        ) : null}
        {preview && !deleted ? (
          <Pressable
            onPress={() => (preview.id.startsWith('local:') ? undefined : onPressReply?.(preview.id))}
            style={{
              borderStartWidth: 3,
              borderStartColor: colors.primary,
              backgroundColor: isMine ? 'rgba(0,0,0,0.08)' : colors.surfaceAlt,
              borderRadius: radius.sm,
              paddingHorizontal: spacing.sm,
              paddingVertical: spacing.xs,
              marginBottom: spacing.xs,
            }}
          >
            <Text numberOfLines={1} style={{ color: colors.primary, fontSize: 12, fontWeight: '700', textAlign: theme.textAlign }}>
              {preview.senderId === myId ? t('replyToSelf') : preview.senderName || t('unknown')}
            </Text>
            <Text numberOfLines={2} style={{ color: colors.textMuted, fontSize: 13, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
              {previewText(preview, labels)}
            </Text>
          </Pressable>
        ) : null}
        {renderBody()}
        {!sticker ? <MetaRow message={message} myId={myId} chat={chat} outboxItem={outboxItem} colors={colors} isRTL={theme.isRTL} /> : null}
        {sticker ? <MetaRow message={message} myId={myId} chat={chat} outboxItem={outboxItem} colors={colors} isRTL={theme.isRTL} /> : null}
      </Pressable>

      {failed && outboxItem ? (
        <View style={{ flexDirection: theme.row, alignItems: 'center', marginTop: 4 }}>
          <Text style={{ color: colors.danger, fontSize: 12, marginEnd: spacing.sm }}>
            {outboxItem.error === 'BLOCKED' ? t('errorBlocked') : t('uploadFailed')}
          </Text>
          <Pressable onPress={() => onRetry?.(outboxItem)} hitSlop={8} style={{ marginEnd: spacing.sm }}>
            <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>{t('retry')}</Text>
          </Pressable>
          <Pressable onPress={() => onDiscard?.(outboxItem)} hitSlop={8}>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>{t('delete')}</Text>
          </Pressable>
        </View>
      ) : pending ? (
        <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 2 }}>{t('sending')}</Text>
      ) : null}

      {reactions.length > 0 ? (
        <View style={{ flexDirection: theme.row, flexWrap: 'wrap', marginTop: 4 }}>
          {reactions.map(([emoji, info]) => (
            <Pressable
              key={emoji}
              onPress={() => onToggleReaction?.(message, emoji)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: info.mine ? colors.primarySoft : colors.chip,
                borderRadius: radius.pill,
                paddingHorizontal: 8,
                paddingVertical: 2,
                marginEnd: 4,
                marginBottom: 2,
                borderWidth: 1,
                borderColor: info.mine ? colors.primary : 'transparent',
              }}
            >
              <Text style={{ fontSize: 14 }}>{emoji}</Text>
              {info.count > 1 ? <Text style={{ color: colors.text, fontSize: 12, marginStart: 3, fontWeight: '600' }}>{info.count}</Text> : null}
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    maxWidth: '100%',
  },
  stickerBubble: {
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xs,
  },
  playOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
