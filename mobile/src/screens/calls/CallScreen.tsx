import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { MediaStream } from 'react-native-webrtc';
import { Avatar } from '../../components/ui';
import { useT } from '../../i18n/useT';
import type { RootStackParamList } from '../../navigation/types';
import { useCallsStore } from '../../store/calls';
import { spacing, useTheme } from '../../theme';
import { formatCallDuration } from '../../utils/format';
import { loadWebRtc } from '../../services/webrtc';

type Props = NativeStackScreenProps<RootStackParamList, 'Call'>;

interface RtcViewProps {
  streamURL: string;
  style?: StyleProp<ViewStyle>;
  objectFit?: 'cover' | 'contain';
  zOrder?: number;
  mirror?: boolean;
}

// Resolved once at module load: null in Expo Go, where the native WebRTC module is absent.
const RtcView = ((): React.ComponentType<RtcViewProps> | null => {
  try {
    const rtc = loadWebRtc();
    return rtc.RTCView as unknown as React.ComponentType<RtcViewProps>;
  } catch {
    return null;
  }
})();

function StreamView({ stream, style, mirror, fit = 'cover' }: { stream: MediaStream | null; style?: StyleProp<ViewStyle>; mirror?: boolean; fit?: 'cover' | 'contain' }) {
  if (!stream || !RtcView) return null;
  let url = '';
  try {
    url = stream.toURL();
  } catch {
    url = '';
  }
  if (!url) return null;
  return <RtcView streamURL={url} style={style} objectFit={fit} zOrder={mirror ? 2 : 0} mirror={mirror} />;
}

export function CallScreen(_props: Props) {
  const t = useT();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const active = useCallsStore((state) => state.active);
  const localStream = useCallsStore((state) => state.localStream);
  const remoteStream = useCallsStore((state) => state.remoteStream);
  const acceptIncoming = useCallsStore((state) => state.acceptIncoming);
  const declineIncoming = useCallsStore((state) => state.declineIncoming);
  const hangUp = useCallsStore((state) => state.hangUp);
  const toggleMute = useCallsStore((state) => state.toggleMute);
  const toggleCamera = useCallsStore((state) => state.toggleCamera);
  const switchCamera = useCallsStore((state) => state.switchCamera);
  const [now, setNow] = useState(0);

  const connected = active?.phase === 'connected';
  useEffect(() => {
    if (!connected) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [connected]);

  if (!active) return <View style={styles.screen} />;

  const { call, phase, isCaller, endReason, connectedAt, micMuted, cameraOff } = active;
  const isVideo = call.type === 'VIDEO';
  const other = isCaller ? call.callee : call.caller;
  const name = other?.name ?? t('unknown');
  const elapsed = connectedAt ? Math.max(0, Math.floor((now - connectedAt) / 1000)) : 0;

  const statusText = ((): string => {
    switch (phase) {
      case 'outgoing':
        return t('calling');
      case 'incoming':
        return isVideo ? t('incomingVideo') : t('incomingVoice');
      case 'connecting':
        return t('connectingCall');
      case 'connected':
        return formatCallDuration(elapsed);
      case 'ended':
        switch (endReason) {
          case 'declined':
            return t('callDeclined');
          case 'missed':
            return t('callMissed');
          case 'cancelled':
            return t('callCancelled');
          case 'failed':
            return t('callFailed');
          default:
            return t('callEnded');
        }
      default:
        return '';
    }
  })();

  const showVideo = isVideo && phase !== 'incoming' && phase !== 'ended';

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.md, paddingBottom: insets.bottom + spacing.xl }]}>
      {showVideo ? (
        <View style={StyleSheet.absoluteFill}>
          <StreamView stream={remoteStream} style={StyleSheet.absoluteFill} fit="cover" />
          {!remoteStream ? (
            <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
              <Avatar name={name} avatarMediaId={other?.avatarMediaId ?? null} id={other?.id ?? call.id} size={110} />
            </View>
          ) : null}
        </View>
      ) : (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <Avatar name={name} avatarMediaId={other?.avatarMediaId ?? null} id={other?.id ?? call.id} size={124} />
        </View>
      )}

      {/* Top info */}
      <View style={{ alignItems: 'center', paddingHorizontal: spacing.xl }}>
        <Text style={{ color: '#FFFFFF', fontSize: 22, fontWeight: '800', textAlign: 'center', writingDirection: theme.writingDirection }}>{name}</Text>
        <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 15, marginTop: spacing.xs, fontWeight: '600' }}>{statusText}</Text>
        {isVideo && phase !== 'ended' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: spacing.xs }}>
            <Ionicons name="videocam" size={14} color="rgba(255,255,255,0.85)" />
            <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 12, marginStart: 4 }}>{t('videoCall')}</Text>
          </View>
        ) : null}
      </View>

      {/* Local preview for video calls */}
      {showVideo ? (
        <View style={{ position: 'absolute', top: insets.top + 80, right: spacing.md, width: 108, height: 150, borderRadius: 14, overflow: 'hidden', backgroundColor: '#1F2B29', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' }}>
          {cameraOff ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="videocam-off" size={26} color="#FFFFFF" />
            </View>
          ) : (
            <StreamView stream={localStream} style={{ flex: 1 }} mirror fit="cover" />
          )}
        </View>
      ) : null}

      {/* Controls */}
      <View style={{ flex: 1 }} />

      {phase === 'incoming' ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'center', paddingHorizontal: spacing.xl }}>
          <CallButton icon="call" label={t('decline')} color="#D93025" onPress={() => void declineIncoming()} />
          <CallButton icon={isVideo ? 'videocam' : 'call'} label={t('accept')} color="#1B8A4B" onPress={() => void acceptIncoming()} />
        </View>
      ) : phase === 'ended' ? (
        <View style={{ alignItems: 'center' }}>
          <Pressable onPress={() => useCallsStore.getState().dismiss()} style={{ backgroundColor: 'rgba(255,255,255,0.18)', paddingHorizontal: spacing.xl, paddingVertical: spacing.md, borderRadius: 999 }}>
            <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 15 }}>{t('close')}</Text>
          </Pressable>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'center', paddingHorizontal: spacing.lg }}>
          <CallButton icon={micMuted ? 'mic-off' : 'mic'} label={micMuted ? t('unmute') : t('mute')} color={micMuted ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.18)'} iconColor={micMuted ? '#10201E' : '#FFFFFF'} textColor="#FFFFFF" onPress={toggleMute} />
          {isVideo ? (
            <>
              <CallButton icon={cameraOff ? 'videocam-off' : 'videocam'} label={cameraOff ? t('cameraOn') : t('cameraOff')} color={cameraOff ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.18)'} iconColor={cameraOff ? '#10201E' : '#FFFFFF'} textColor="#FFFFFF" onPress={toggleCamera} />
              <CallButton icon="camera-reverse" label={t('switchCamera')} color="rgba(255,255,255,0.18)" textColor="#FFFFFF" onPress={switchCamera} disabled={cameraOff} />
            </>
          ) : null}
          <CallButton icon="call" label={t('endCall')} color="#D93025" onPress={() => void hangUp()} />
        </View>
      )}
    </View>
  );
}

function CallButton({
  icon,
  label,
  color,
  iconColor = '#FFFFFF',
  textColor = 'rgba(255,255,255,0.9)',
  onPress,
  disabled,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  color: string;
  iconColor?: string;
  textColor?: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => ({ alignItems: 'center', opacity: disabled ? 0.4 : pressed ? 0.7 : 1, maxWidth: 86 })}>
      <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={26} color={iconColor} />
      </View>
      <Text numberOfLines={1} style={{ color: textColor, fontSize: 12, marginTop: 6, fontWeight: '600' }}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0B1211' },
});
