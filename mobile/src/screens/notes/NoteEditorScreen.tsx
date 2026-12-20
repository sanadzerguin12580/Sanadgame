import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { LIMITS, type MediaRef, type NoteItemInput, type NoteItemType } from '@chat/shared';
import { notesApi, toMediaRef } from '../../api/endpoints';
import { Header, IconButton, MediaImage, Screen, errorMessageFor, type IconName } from '../../components/ui';
import { VoiceNote } from '../../components/VoiceNote';
import { useT } from '../../i18n/useT';
import type { RootStackParamList } from '../../navigation/types';
import { MediaError, mimeForAudioUri, pickImage, uploadPicked } from '../../services/media';
import { radius, spacing, useTheme } from '../../theme';
import { formatDuration } from '../../utils/format';
import { normalizeWaveform, randomClientId } from '../../utils/messages';

type Props = NativeStackScreenProps<RootStackParamList, 'NoteEditor'>;

interface DraftItem {
  key: string;
  type: NoteItemType;
  text: string;
  media?: MediaRef;
  localUri?: string;
}

export function NoteEditorScreen({ navigation, route }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const noteId = route.params?.noteId;
  const [title, setTitle] = useState('');
  const [items, setItems] = useState<DraftItem[]>([]);
  const [pinned, setPinned] = useState(false);
  const [loading, setLoading] = useState(Boolean(noteId));
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 100);
  const samplesRef = useRef<number[]>([]);
  const durationRef = useRef(0);

  useEffect(() => {
    if (!noteId) return;
    let cancelled = false;
    notesApi
      .get(noteId)
      .then(({ note }) => {
        if (cancelled) return;
        setTitle(note.title);
        setPinned(note.isPinned);
        setItems(
          note.items.map((item) => ({
            key: item.id,
            type: item.type,
            text: item.text ?? '',
            ...(item.media ? { media: item.media, localUri: item.media.mediaId } : {}),
          })),
        );
      })
      .catch((error: unknown) => {
        Alert.alert(t('error'), errorMessageFor(error, t('errorGeneric')));
        navigation.goBack();
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId]);

  useEffect(() => {
    if (recorderState.isRecording && typeof recorderState.metering === 'number') samplesRef.current.push(recorderState.metering);
    if (typeof recorderState.durationMillis === 'number') durationRef.current = recorderState.durationMillis;
  }, [recorderState.isRecording, recorderState.metering, recorderState.durationMillis]);

  const addTextBlock = (): void => {
    setItems((current) => [...current, { key: randomClientId('t'), type: 'TEXT', text: '' }]);
  };

  const addImageBlock = async (): Promise<void> => {
    const key = randomClientId('img');
    try {
      const picked = await pickImage('library');
      if (!picked) return;
      setBusy(key);
      const media = await uploadPicked(picked, 'NOTE');
      setItems((current) => [...current, { key, type: 'IMAGE', text: '', media: toMediaRef(media, { name: picked.name }), localUri: picked.uri }]);
    } catch (caught) {
      if (caught instanceof MediaError && caught.code === 'TOO_LARGE') Alert.alert(t('uploadFailed'), t('photoTooLarge'));
      else Alert.alert(t('uploadFailed'), errorMessageFor(caught, t('errorGeneric')));
    } finally {
      setBusy(null);
    }
  };

  const toggleRecording = async (): Promise<void> => {
    if (recording) {
      const durationMs = durationRef.current;
      try {
        await recorder.stop();
      } catch {
        // ignore
      }
      setRecording(false);
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
      const uri = recorder.uri;
      if (!uri || durationMs < 700) return;
      const waveform = normalizeWaveform(samplesRef.current, 32);
      const key = randomClientId('aud');
      setBusy(key);
      try {
        const clamped = Math.min(durationMs, LIMITS.VOICE_NOTE_MAX_MS);
        const media = await uploadPicked({ uri, name: `note-voice-${key}.m4a`, type: mimeForAudioUri(uri), durationMs: clamped }, 'NOTE', { durationMs: clamped, waveform });
        setItems((current) => [...current, { key, type: 'AUDIO', text: '', media: toMediaRef(media, { durationMs: clamped, waveform, name: 'voice.m4a' }) }]);
      } catch (caught) {
        Alert.alert(t('uploadFailed'), errorMessageFor(caught, t('errorGeneric')));
      } finally {
        setBusy(null);
      }
      return;
    }
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(t('permissionTitle'), t('permissionMessage'));
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      samplesRef.current = [];
      durationRef.current = 0;
      recorder.record();
      setRecording(true);
    } catch {
      Alert.alert(t('error'), t('recordingFailed'));
    }
  };

  const removeItem = (key: string): void => {
    setItems((current) => current.filter((item) => item.key !== key));
  };

  const save = async (): Promise<void> => {
    const cleaned: NoteItemInput[] = [];
    for (const item of items) {
      if (item.type === 'TEXT') {
        const value = item.text.trim();
        if (value.length > 0) cleaned.push({ type: 'TEXT', text: value.slice(0, LIMITS.NOTE_TEXT_MAX) });
      } else if (item.media) {
        cleaned.push({ type: item.type, media: item.media });
      }
    }
    setSaving(true);
    try {
      const input = { title: title.trim().slice(0, LIMITS.NOTE_TITLE_MAX), items: cleaned, isPinned: pinned };
      if (noteId) await notesApi.update(noteId, input);
      else await notesApi.create(input);
      navigation.goBack();
    } catch (caught) {
      Alert.alert(t('error'), errorMessageFor(caught, t('errorGeneric')));
    } finally {
      setSaving(false);
    }
  };

  const remove = (): void => {
    if (!noteId) return;
    Alert.alert(t('deleteNote'), t('deleteNoteConfirm'), [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('delete'),
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await notesApi.remove(noteId);
              navigation.goBack();
            } catch (caught) {
              Alert.alert(t('error'), errorMessageFor(caught, t('errorGeneric')));
            }
          })();
        },
      },
    ]);
  };

  const onToggleRecording = (): void => {
    void toggleRecording();
  };

  const toolButton = (icon: IconName, label: string, onPress: () => void, active?: boolean) => (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: theme.row,
        alignItems: 'center',
        backgroundColor: active ? colors.danger : colors.surfaceAlt,
        borderRadius: radius.pill,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        marginEnd: spacing.sm,
        marginBottom: spacing.sm,
        borderWidth: 1,
        borderColor: active ? colors.danger : colors.border,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Ionicons name={icon} size={18} color={active ? '#FFFFFF' : colors.primary} style={{ marginEnd: 6 }} />
      <Text style={{ color: active ? '#FFFFFF' : colors.text, fontWeight: '600', fontSize: 13 }}>{label}</Text>
    </Pressable>
  );

  return (
    <Screen>
      <Header
        title={noteId ? t('editNote') : t('newNote')}
        onBack={() => navigation.goBack()}
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <IconButton name={pinned ? 'pin' : 'pin-outline'} color={pinned ? colors.primary : colors.text} onPress={() => setPinned((value) => !value)} accessibilityLabel={pinned ? t('unpinNote') : t('pinNote')} />
            <IconButton name="checkmark-circle" color={colors.primary} size={28} onPress={() => void save()} disabled={saving || Boolean(busy) || recording} accessibilityLabel={t('save')} />
          </View>
        }
      />
      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxl }} />
      ) : (
        <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl }} keyboardShouldPersistTaps="handled">
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder={t('noteTitlePlaceholder')}
            placeholderTextColor={colors.textMuted}
            maxLength={LIMITS.NOTE_TITLE_MAX}
            style={{ color: colors.text, fontSize: 22, fontWeight: '800', borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: spacing.sm, marginBottom: spacing.md, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}
          />

          <View style={{ flexDirection: theme.row, flexWrap: 'wrap', marginBottom: spacing.md }}>
            {toolButton('text-outline', t('addText'), addTextBlock)}
            {toolButton('image-outline', t('addImage'), () => void addImageBlock())}
            <Pressable
              onPress={onToggleRecording}
              style={({ pressed }) => ({
                flexDirection: theme.row,
                alignItems: 'center',
                backgroundColor: recording ? colors.danger : colors.surfaceAlt,
                borderRadius: radius.pill,
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.sm,
                marginEnd: spacing.sm,
                marginBottom: spacing.sm,
                borderWidth: 1,
                borderColor: recording ? colors.danger : colors.border,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Ionicons name={recording ? 'stop-circle' : 'mic-outline'} size={18} color={recording ? '#FFFFFF' : colors.primary} style={{ marginEnd: 6 }} />
              <Text style={{ color: recording ? '#FFFFFF' : colors.text, fontWeight: '600', fontSize: 13 }}>
                {recording ? t('recording', { time: formatDuration(recorderState.durationMillis ?? 0) }) : t('addVoice')}
              </Text>
            </Pressable>
            {busy ? <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xs }} /> : null}
          </View>

          {items.length === 0 ? (
            <Text style={{ color: colors.textMuted, fontSize: 14, textAlign: 'center', paddingVertical: spacing.xl, writingDirection: theme.writingDirection }}>{t('notesEmptyText')}</Text>
          ) : null}

          {items.map((item) => (
            <View key={item.key} style={{ backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, marginBottom: spacing.sm }}>
              <View style={{ flexDirection: theme.row, alignItems: 'center', marginBottom: spacing.xs }}>
                <Ionicons name={item.type === 'TEXT' ? 'text-outline' : item.type === 'IMAGE' ? 'image-outline' : 'mic-outline'} size={15} color={colors.textMuted} style={{ marginEnd: 6 }} />
                <Text style={{ flex: 1, color: colors.textMuted, fontSize: 12, fontWeight: '700' }}>{item.type === 'TEXT' ? t('addText') : item.type === 'IMAGE' ? t('addImage') : t('noteVoice')}</Text>
                <IconButton name="close-circle" size={20} color={colors.textMuted} onPress={() => removeItem(item.key)} accessibilityLabel={t('deleteBlock')} hitSlop={6} />
              </View>
              {item.type === 'TEXT' ? (
                <TextInput
                  value={item.text}
                  onChangeText={(value) => setItems((current) => current.map((entry) => (entry.key === item.key ? { ...entry, text: value } : entry)))}
                  placeholder={t('noteTextPlaceholder')}
                  placeholderTextColor={colors.textMuted}
                  multiline
                  maxLength={LIMITS.NOTE_TEXT_MAX}
                  style={{ color: colors.text, fontSize: 16, lineHeight: 22, minHeight: 44, textAlignVertical: 'top', textAlign: theme.textAlign, writingDirection: theme.writingDirection }}
                />
              ) : item.type === 'IMAGE' && item.media ? (
                item.localUri && item.localUri === item.media.mediaId ? (
                  <MediaImage mediaId={item.media.mediaId} style={{ width: '100%', height: 200, borderRadius: radius.md }} contentFit="cover" />
                ) : item.localUri ? (
                  <Image source={{ uri: item.localUri }} style={{ width: '100%', height: 200, borderRadius: radius.md }} resizeMode="cover" />
                ) : (
                  <MediaImage mediaId={item.media.mediaId} style={{ width: '100%', height: 200, borderRadius: radius.md }} contentFit="cover" />
                )
              ) : item.media ? (
                <VoiceNote media={item.media} />
              ) : null}
            </View>
          ))}

          {noteId ? (
            <Pressable onPress={remove} style={{ flexDirection: theme.row, alignItems: 'center', justifyContent: 'center', marginTop: spacing.lg, padding: spacing.md }}>
              <Ionicons name="trash-outline" size={18} color={colors.danger} style={{ marginEnd: spacing.xs }} />
              <Text style={{ color: colors.danger, fontWeight: '700', fontSize: 15 }}>{t('deleteNote')}</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      )}
    </Screen>
  );
}

export const noteEditorStyles = StyleSheet.create({});
