import React, { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { LIMITS } from '@chat/shared';
import { BottomSheet } from '../../components/BottomSheet';
import { Avatar, Button, Screen, TextField , errorMessageFor } from '../../components/ui';
import { useT } from '../../i18n/useT';
import type { RootStackParamList } from '../../navigation/types';
import { MediaError, pickAvatarImage, uploadPicked } from '../../services/media';
import { useAuthStore } from '../../store/auth';
import { spacing, useTheme } from '../../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'ProfileSetup'>;

export function ProfileSetupScreen({ navigation }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const user = useAuthStore((state) => state.user);
  const updateProfile = useAuthStore((state) => state.updateProfile);
  const [name, setName] = useState(user?.name ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [localUri, setLocalUri] = useState<string | null>(null);
  const [avatarMediaId, setAvatarMediaId] = useState<string | null>(user?.avatarMediaId ?? null);
  const [photoSheet, setPhotoSheet] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choosePhoto = async (source: 'library' | 'camera'): Promise<void> => {
    setPhotoSheet(false);
    setError(null);
    try {
      const picked = await pickAvatarImage(source);
      if (!picked) return;
      setUploading(true);
      const media = await uploadPicked(picked, 'AVATAR');
      setAvatarMediaId(media.id);
      setLocalUri(picked.uri);
    } catch (caught) {
      if (caught instanceof MediaError && caught.code === 'PERMISSION') setError(t('permissionMessage'));
      else setError(errorMessageFor(caught, t('uploadFailed')));
    } finally {
      setUploading(false);
    }
  };

  const save = async (): Promise<void> => {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setError(t('yourName') + ' ✕');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await updateProfile({ name: trimmed.slice(0, LIMITS.NAME_MAX), bio: bio.trim().slice(0, LIMITS.BIO_MAX), avatarMediaId });
      navigation.reset({ index: 0, routes: [{ name: 'Main' }] });
    } catch (caught) {
      setError(errorMessageFor(caught, t('errorGeneric')));
    } finally {
      setSaving(false);
    }
  };

  const skip = (): void => {
    navigation.reset({ index: 0, routes: [{ name: 'Main' }] });
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView contentContainerStyle={{ padding: spacing.xl }} keyboardShouldPersistTaps="handled">
          <Text style={{ color: colors.text, fontSize: 26, fontWeight: '800', textAlign: theme.textAlign, marginBottom: spacing.xs }}>{t('profileTitle')}</Text>
          <Text style={{ color: colors.textMuted, fontSize: 15, lineHeight: 22, textAlign: theme.textAlign, writingDirection: theme.writingDirection, marginBottom: spacing.xl }}>{t('profileSubtitle')}</Text>

          <View style={{ alignItems: 'center', marginBottom: spacing.xl }}>
            <Pressable onPress={() => setPhotoSheet(true)} disabled={uploading} accessibilityRole="button" accessibilityLabel={t('profilePhoto')}>
              {localUri ? (
                <Image source={{ uri: localUri }} style={{ width: 112, height: 112, borderRadius: 56 }} />
              ) : (
                <Avatar name={name || '?'} avatarMediaId={avatarMediaId} id={user?.id ?? 'me'} size={112} />
              )}
              <View style={{ position: 'absolute', bottom: 0, right: 0, width: 36, height: 36, borderRadius: 18, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: colors.background }}>
                <Ionicons name={uploading ? 'hourglass' : 'camera'} size={17} color={colors.onPrimary} />
              </View>
            </Pressable>
            <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: spacing.sm }}>{uploading ? t('uploading', { percent: 0 }) : t('profilePhoto')}</Text>
          </View>

          <TextField testID="profile-name" label={t('yourName')} value={name} onChangeText={setName} placeholder={t('namePlaceholder')} maxLength={LIMITS.NAME_MAX} autoCapitalize="words" autoFocus />
          <TextField label={t('bioPlaceholder').split(' (')[0]} value={bio} onChangeText={setBio} placeholder={t('bioPlaceholder')} maxLength={LIMITS.BIO_MAX} multiline />
          {error ? <Text style={{ color: colors.danger, fontSize: 13, marginBottom: spacing.md, textAlign: theme.textAlign }}>{error}</Text> : null}

          <Button testID="profile-finish" title={t('finish')} onPress={() => void save()} loading={saving} disabled={name.trim().length === 0 || uploading} />
          <View style={{ height: spacing.sm }} />
          <Button title={t('skipForNow')} onPress={skip} variant="ghost" />
        </ScrollView>
      </KeyboardAvoidingView>

      <BottomSheet visible={photoSheet} onClose={() => setPhotoSheet(false)} title={t('profilePhoto')}>
        <SheetOption icon="images-outline" label={t('choosePhoto')} onPress={() => void choosePhoto('library')} />
        <SheetOption icon="camera-outline" label={t('takePhoto')} onPress={() => void choosePhoto('camera')} />
      </BottomSheet>
    </Screen>
  );
}

export function SheetOption({ icon, label, onPress, destructive, selected }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void; destructive?: boolean; selected?: boolean }) {
  const theme = useTheme();
  const { colors } = theme;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: theme.row, alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.md + 2, backgroundColor: pressed ? colors.surfaceAlt : 'transparent' })}
    >
      <Ionicons name={icon} size={22} color={destructive ? colors.danger : colors.primary} style={{ marginEnd: spacing.md }} />
      <Text style={{ flex: 1, color: destructive ? colors.danger : colors.text, fontSize: 16, fontWeight: '600', textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>{label}</Text>
      {selected ? <Ionicons name="checkmark" size={20} color={colors.primary} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
});
