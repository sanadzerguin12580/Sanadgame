import React, { useMemo, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isApiError } from '../../api/client';
import { BottomSheet } from '../../components/BottomSheet';
import { Button, Screen } from '../../components/ui';
import { useT } from '../../i18n/useT';
import type { RootStackParamList } from '../../navigation/types';
import { useAuthStore } from '../../store/auth';
import { radius, spacing, useTheme } from '../../theme';
import { COUNTRY_CODES, DEFAULT_DIAL_CODE, composePhone } from '../../utils/format';

type Props = NativeStackScreenProps<RootStackParamList, 'Phone'>;

export function PhoneScreen({ navigation }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const insets = useSafeAreaInsets();
  const requestOtp = useAuthStore((state) => state.requestOtp);
  const [dialCode, setDialCode] = useState(DEFAULT_DIAL_CODE);
  const [local, setLocal] = useState('');
  const [countryOpen, setCountryOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const country = useMemo(() => COUNTRY_CODES.find((item) => item.code === dialCode) ?? COUNTRY_CODES[0], [dialCode]);
  const digits = local.replace(/[^\d]/g, '');

  const submit = async (): Promise<void> => {
    setError(null);
    const phone = composePhone(dialCode, local);
    if (digits.length < 6) {
      setError(t('errorGeneric'));
      return;
    }
    setLoading(true);
    try {
      const result = await requestOtp(phone);
      navigation.navigate('Otp', { phone, devCode: result.devCode, resendAfterSeconds: result.resendAfterSeconds });
    } catch (caught) {
      if (isApiError(caught)) {
        if (caught.code === 'RATE_LIMITED') setError(t('errorRateLimited'));
        else if (caught.isOffline) setError(t('errorNetwork'));
        else if (caught.code === 'VALIDATION_ERROR') setError(t('errorGeneric'));
        else if (caught.code === 'PROVIDER_UNAVAILABLE') setError(t('errorProvider'));
        else setError(t('errorServer'));
      } else {
        setError(t('errorGeneric'));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, padding: spacing.xl, paddingTop: insets.top + spacing.xl }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: theme.isRTL ? 'flex-end' : 'flex-start' }}>
            <View style={{ width: 72, height: 72, borderRadius: 22, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xl }}>
              <Ionicons name="chatbubbles" size={36} color={colors.onPrimary} />
            </View>
            <Text style={{ color: colors.text, fontSize: 28, fontWeight: '800', textAlign: theme.textAlign, writingDirection: theme.writingDirection, marginBottom: spacing.sm }}>{t('phoneTitle')}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 15, lineHeight: 22, textAlign: theme.textAlign, writingDirection: theme.writingDirection, marginBottom: spacing.xl }}>{t('phoneSubtitle')}</Text>
          </View>

          <Text style={{ color: colors.textMuted, fontSize: 13, fontWeight: '600', marginBottom: spacing.xs, textAlign: theme.textAlign }}>{t('phoneNumber')}</Text>
          <View style={{ flexDirection: theme.row, alignItems: 'center', marginBottom: spacing.md }}>
            <Pressable
              onPress={() => setCountryOpen(true)}
              accessibilityRole="button"
              style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.inputBg, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 5, marginEnd: spacing.sm }}
            >
              <Text style={{ fontSize: 18, marginEnd: 4 }}>{country?.flag}</Text>
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600' }}>{dialCode}</Text>
              <Ionicons name="chevron-down" size={16} color={colors.textMuted} style={{ marginStart: 2 }} />
            </Pressable>
            <TextInput
              testID="phone-input"
              value={local}
              onChangeText={(text) => setLocal(text.replace(/[^\d\s]/g, ''))}
              placeholder={t('phonePlaceholder')}
              placeholderTextColor={colors.textMuted}
              keyboardType="phone-pad"
              textContentType="telephoneNumber"
              autoComplete="tel"
              returnKeyType="done"
              onSubmitEditing={() => void submit()}
              style={{
                flex: 1,
                backgroundColor: colors.inputBg,
                color: colors.text,
                borderRadius: radius.md,
                borderWidth: 1,
                borderColor: error ? colors.danger : colors.border,
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.sm + 5,
                fontSize: 17,
                textAlign: 'left',
                writingDirection: 'ltr',
              }}
            />
          </View>
          {error ? <Text style={{ color: colors.danger, fontSize: 13, marginBottom: spacing.md, textAlign: theme.textAlign }}>{error}</Text> : null}

          <Button testID="phone-continue" title={t('continue')} onPress={() => void submit()} loading={loading} disabled={digits.length < 6} />

          <View style={{ flex: 1 }} />
          <Text style={{ color: colors.textMuted, fontSize: 12, textAlign: 'center', lineHeight: 18, writingDirection: theme.writingDirection, marginTop: spacing.xl }}>{t('aboutText')}</Text>
        </ScrollView>
      </KeyboardAvoidingView>

      <BottomSheet visible={countryOpen} onClose={() => setCountryOpen(false)} title={t('countryCode')} fullHeight>
        <FlatList
          data={COUNTRY_CODES}
          keyExtractor={(item) => item.code}
          renderItem={({ item }) => (
            <Pressable
              onPress={() => {
                setDialCode(item.code);
                setCountryOpen(false);
              }}
              style={({ pressed }) => ({
                flexDirection: theme.row,
                alignItems: 'center',
                paddingHorizontal: spacing.lg,
                paddingVertical: spacing.md,
                backgroundColor: pressed ? colors.surfaceAlt : 'transparent',
              })}
            >
              <Text style={{ fontSize: 22, marginEnd: spacing.md }}>{item.flag}</Text>
              <Text style={{ flex: 1, color: colors.text, fontSize: 15, textAlign: theme.textAlign }}>{item.name}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 15, fontWeight: '600' }}>{item.code}</Text>
              {item.code === dialCode ? <Ionicons name="checkmark" size={20} color={colors.primary} style={{ marginStart: spacing.sm }} /> : null}
            </Pressable>
          )}
        />
      </BottomSheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
});
