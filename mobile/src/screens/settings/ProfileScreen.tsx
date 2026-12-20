import React, { useState } from 'react';
import { Alert, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { LIMITS } from '@chat/shared';
import { BottomSheet } from '../../components/BottomSheet';
import { Avatar, Button, Screen, TextField, Header, errorMessageFor } from '../../components/ui';
import { SheetOption } from '../auth/ProfileSetupScreen';
import { useT } from '../../i18n/useT';
import type { RootStackParamList } from '../../navigation/types';
import { MediaError, pickAvatarImage, uploadPicked } from '../../services/media';
import { useAuthStore } from '../../store/auth';
import { spacing, useTheme } from '../../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Profile'>;

export function ProfileScreen({ navigation }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const user = useAuthStore((state) => state.user);
  const updateProfile = useAuthStore((state) => state.updateProfile);
  const [name, setName] = useState(user?.name ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [avatarMediaId, setAvatarMediaId] = useState<string | null>(user?.avatarMediaId ?? null);
  const [localUri, setLocalUri] = useState<string | null>(null);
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

  const removePhoto = (): void => {
    setPhotoSheet(false);
    Alert.alert(t('removePhoto'), t('deletePhotoConfirm'), [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('remove'),
        style: 'destructive',
        onPress: () => {
          setAvatarMediaId(null);
          setLocalUri(null);
        },
      },
    ]);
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
      Alert.alert(t('settingsProfile'), t('profileSaved'), [{ text: t('ok'), onPress: () => navigation.goBack() }]);
    } catch (caught) {
      setError(errorMessageFor(caught, t('errorGeneric')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen>
      <Header title={t('editProfile')} onBack={() => navigation.goBack()} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView contentContainerStyle={{ padding: spacing.xl }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center', marginBottom: spacing.xl }}>
            <Pressable onPress={() => setPhotoSheet(true)} disabled={uploading} accessibilityRole="button" accessibilityLabel={t('changePhoto')}>
              {localUri ? <Image source={{ uri: localUri }} style={{ width: 112, height: 112, borderRadius: 56 }} /> : <Avatar name={name || '?'} avatarMediaId={avatarMediaId} id={user?.id ?? 'me'} size={112} />}
              <View style={{ position: 'absolute', bottom: 0, right: 0, width: 36, height: 36, borderRadius: 18, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: colors.background }}>
                <Ionicons name={uploading ? 'hourglass' : 'camera'} size={17} color={colors.onPrimary} />
              </View>
            </Pressable>
            <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: spacing.sm }}>{uploading ? t('uploading', { percent: 0 }) : t('changePhoto')}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 2, writingDirection: 'ltr' }}>{user?.phone ?? ''}</Text>
          </View>

          <TextField label={t('yourName')} value={name} onChangeText={setName} placeholder={t('namePlaceholder')} maxLength={LIMITS.NAME_MAX} autoCapitalize="words" />
          <TextField label={t('bioPlaceholder').split(' (')[0]} value={bio} onChangeText={setBio} placeholder={t('bioPlaceholder')} maxLength={LIMITS.BIO_MAX} multiline />
          {error ? <Text style={{ color: colors.danger, fontSize: 13, marginBottom: spacing.md, textAlign: theme.textAlign }}>{error}</Text> : null}
          <Button title={t('save')} onPress={() => void save()} loading={saving} disabled={uploading || name.trim().length === 0} />
        </ScrollView>
      </KeyboardAvoidingView>

      <BottomSheet visible={photoSheet} onClose={() => setPhotoSheet(false)} title={t('profilePhoto')}>
        <SheetOption icon="images-outline" label={t('choosePhoto')} onPress={() => void choosePhoto('library')} />
        <SheetOption icon="camera-outline" label={t('takePhoto')} onPress={() => void choosePhoto('camera')} />
        {avatarMediaId ? <SheetOption icon="trash-outline" label={t('removePhoto')} destructive onPress={removePhoto} /> : null}
      </BottomSheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
});
