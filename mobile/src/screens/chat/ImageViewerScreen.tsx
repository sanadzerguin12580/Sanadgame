import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton, MediaImage } from '../../components/ui';
import { API_URL } from '../../config';
import type { RootStackParamList } from '../../navigation/types';
import { useAuthStore } from '../../store/auth';
import { spacing } from '../../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'ImageViewer'>;

function VideoPlayerView({ uri, token }: { uri: string; token: string }) {
  const player = useVideoPlayer({ uri, headers: { Authorization: `Bearer ${token}` } }, (instance) => {
    instance.loop = false;
    instance.play();
  });
  return <VideoView player={player} style={styles.flex} nativeControls contentFit="contain" />;
}

export function ImageViewerScreen({ navigation, route }: Props) {
  const insets = useSafeAreaInsets();
  const token = useAuthStore((state) => state.tokens?.accessToken);
  const { mediaId, mime, name } = route.params;
  const isVideo = mime.startsWith('video/');
  const uri = `${API_URL}/api/media/${mediaId}`;

  return (
    <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={styles.topBar}>
        <IconButton name="close" color="#FFFFFF" onPress={() => navigation.goBack()} accessibilityLabel="Close" />
        {name ? (
          <Text numberOfLines={1} style={styles.title}>
            {name}
          </Text>
        ) : (
          <View style={styles.flex} />
        )}
      </View>
      <View style={styles.flex}>
        {isVideo ? token ? <VideoPlayerView uri={uri} token={token} /> : null : <MediaImage mediaId={mediaId} style={styles.flex} contentFit="contain" />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000000' },
  flex: { flex: 1 },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, position: 'absolute', top: 0, left: 0, right: 0, zIndex: 2, paddingTop: spacing.xl },
  title: { flex: 1, color: '#FFFFFF', fontSize: 15, fontWeight: '600', marginHorizontal: spacing.sm },
});
