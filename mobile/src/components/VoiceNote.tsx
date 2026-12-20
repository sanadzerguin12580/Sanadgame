import React, { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import type { MediaRef } from '@chat/shared';
import { mediaUrl } from '../config';
import { useAuthStore } from '../store/auth';
import { spacing, useTheme } from '../theme';
import { formatDuration } from '../utils/format';

/** Deterministic pseudo-waveform used when a voice note has no stored waveform. */
function fallbackWaveform(seed: string, bars = 28): number[] {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) hash = (hash * 31 + seed.charCodeAt(index)) % 100003;
  const result: number[] = [];
  for (let index = 0; index < bars; index += 1) {
    hash = (hash * 1103515245 + 12345) % 2147483648;
    result.push(0.25 + (hash % 70) / 100);
  }
  return result;
}

export function VoiceNote({ media }: { media: MediaRef }) {
  const theme = useTheme();
  const { colors } = theme;
  const token = useAuthStore((state) => state.tokens?.accessToken);
  const source = useMemo(() => (token ? { uri: mediaUrl(media.mediaId), headers: { Authorization: `Bearer ${token}` } } : null), [media.mediaId, token]);
  const player = useAudioPlayer(source ?? undefined);
  const status = useAudioPlayerStatus(player);

  const bars = media.waveform && media.waveform.length > 0 ? media.waveform : fallbackWaveform(media.mediaId);
  const totalSeconds = status.duration && status.duration > 0 ? status.duration : (media.durationMs ?? 0) / 1000;
  const progress = totalSeconds > 0 ? Math.max(0, Math.min(1, status.currentTime / totalSeconds)) : 0;
  const playedBars = Math.round(progress * bars.length);
  const playing = Boolean(status.playing);

  const toggle = (): void => {
    try {
      if (playing) {
        player.pause();
      } else {
        if (progress >= 0.99) void player.seekTo(0);
        player.play();
      }
    } catch {
      // playback errors are non-fatal for the message list
    }
  };

  const shownTime = playing || status.currentTime > 0 ? Math.max(0, (media.durationMs ?? 0) / 1000 - status.currentTime) : (media.durationMs ?? 0) / 1000;

  return (
    <View style={{ flexDirection: theme.row, alignItems: 'center', minWidth: 190 }}>
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        accessibilityLabel="Play voice message"
        style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginEnd: spacing.sm }}
      >
        <Ionicons name={playing ? 'pause' : 'play'} size={20} color={colors.onPrimary} />
      </Pressable>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: theme.row, alignItems: 'center', height: 30 }}>
          {bars.map((value, index) => (
            <View
              key={index}
              style={{
                width: 3,
                height: Math.max(4, Math.round(value * 26)),
                borderRadius: 2,
                marginEnd: 2,
                backgroundColor: index < playedBars ? colors.primary : colors.textMuted,
                opacity: index < playedBars ? 1 : 0.45,
              }}
            />
          ))}
        </View>
        <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 2, textAlign: theme.textAlign }}>{formatDuration(shownTime * 1000)}</Text>
      </View>
    </View>
  );
}
