import React, { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { isApiError } from '../../api/client';
import { Button, IconButton, Screen } from '../../components/ui';
import { useT } from '../../i18n/useT';
import type { RootStackParamList } from '../../navigation/types';
import { useAuthStore } from '../../store/auth';
import { radius, spacing, useTheme } from '../../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Otp'>;

export function OtpScreen({ navigation, route }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const { phone, devCode, resendAfterSeconds } = route.params;
  const verifyOtp = useAuthStore((state) => state.verifyOtp);
  const requestOtp = useAuthStore((state) => state.requestOtp);
  const setPendingPhone = useAuthStore((state) => state.setPendingPhone);
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(resendAfterSeconds ?? 60);
  const [hint, setHint] = useState<string | undefined>(devCode);
  const [resending, setResending] = useState(false);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const verifyingRef = useRef(false);

  const countdownActive = countdown > 0;
  useEffect(() => {
    if (!countdownActive) return undefined;
    const timer = setInterval(() => setCountdown((value) => Math.max(0, value - 1)), 1000);
    return () => clearInterval(timer);
  }, [countdownActive]);

  const verify = useCallback(
    async (value: string): Promise<void> => {
      if (verifyingRef.current || value.length !== 6) return;
      verifyingRef.current = true;
      setLoading(true);
      setError(null);
      try {
        const result = await verifyOtp(value);
        if (result.isNewUser) {
          navigation.reset({ index: 0, routes: [{ name: 'ProfileSetup', params: { isNewUser: true } }] });
        } else {
          navigation.reset({ index: 0, routes: [{ name: 'Main' }] });
        }
      } catch (caught) {
        setCode('');
        if (isApiError(caught)) {
          if (caught.code === 'OTP_INVALID' || caught.code === 'VALIDATION_ERROR') setError(t('otpCode') + ' ✕');
          else if (caught.code === 'OTP_EXPIRED') setError(t('resendCode'));
          else if (caught.code === 'OTP_TOO_MANY_ATTEMPTS') setError(t('errorRateLimited'));
          else if (caught.isOffline) setError(t('errorNetwork'));
          else if (caught.code === 'RATE_LIMITED') setError(t('errorRateLimited'));
          else setError(t('errorGeneric'));
        } else {
          setError(t('errorGeneric'));
        }
        inputRef.current?.focus();
      } finally {
        verifyingRef.current = false;
        setLoading(false);
      }
    },
    [navigation, t, verifyOtp],
  );

  const onChange = (text: string): void => {
    const digits = text.replace(/[^\d]/g, '').slice(0, 6);
    setCode(digits);
    setError(null);
    if (digits.length === 6) void verify(digits);
  };

  const resend = async (): Promise<void> => {
    setResending(true);
    setError(null);
    try {
      const result = await requestOtp(phone);
      setCountdown(result.resendAfterSeconds ?? 60);
      setHint(result.devCode);
      setCode('');
      inputRef.current?.focus();
    } catch (caught) {
      if (isApiError(caught) && caught.code === 'RATE_LIMITED') setError(t('errorRateLimited'));
      else if (isApiError(caught) && caught.isOffline) setError(t('errorNetwork'));
      else setError(t('errorGeneric'));
    } finally {
      setResending(false);
    }
  };

  const changeNumber = (): void => {
    setPendingPhone(null);
    navigation.goBack();
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <View style={{ flexDirection: theme.row, alignItems: 'center', paddingHorizontal: spacing.sm, paddingTop: spacing.sm }}>
          <IconButton name={theme.isRTL ? 'chevron-forward' : 'chevron-back'} onPress={() => navigation.goBack()} accessibilityLabel={t('back')} />
        </View>
        <ScrollView contentContainerStyle={{ flexGrow: 1, padding: spacing.xl }} keyboardShouldPersistTaps="handled">
          <Text style={{ color: colors.text, fontSize: 28, fontWeight: '800', textAlign: theme.textAlign, marginBottom: spacing.sm }}>{t('otpTitle')}</Text>
          <Text style={{ color: colors.textMuted, fontSize: 15, lineHeight: 22, textAlign: theme.textAlign, writingDirection: theme.writingDirection, marginBottom: spacing.xl }}>
            {t('otpSubtitle', { phone })}
          </Text>

          <Text style={{ color: colors.textMuted, fontSize: 13, fontWeight: '600', marginBottom: spacing.sm, textAlign: theme.textAlign }}>{t('otpCode')}</Text>
          <TextInput
            testID="otp-input"
            ref={inputRef}
            value={code}
            onChangeText={onChange}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
            maxLength={6}
            autoFocus
            editable={!loading}
            style={{
              backgroundColor: colors.inputBg,
              color: colors.text,
              borderRadius: radius.lg,
              borderWidth: 1.5,
              borderColor: error ? colors.danger : colors.border,
              paddingVertical: spacing.md,
              fontSize: 30,
              fontWeight: '700',
              letterSpacing: 12,
              textAlign: 'center',
            }}
          />
          {error ? <Text style={{ color: colors.danger, fontSize: 13, marginTop: spacing.sm, textAlign: center() }}>{error}</Text> : null}
          {hint ? (
            <View style={{ marginTop: spacing.md, backgroundColor: colors.primarySoft, borderRadius: radius.md, padding: spacing.md }}>
              <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '700', textAlign: center(), writingDirection: theme.writingDirection }}>{t('devCodeHint', { code: hint })}</Text>
            </View>
          ) : null}

          <View style={{ marginTop: spacing.xl }}>
            <Button title={t('verify')} onPress={() => void verify(code)} loading={loading} disabled={code.length !== 6} />
          </View>

          <View style={{ flexDirection: theme.row, alignItems: 'center', justifyContent: 'center', marginTop: spacing.xl }}>
            {countdown > 0 ? (
              <Text style={{ color: colors.textMuted, fontSize: 14 }}>{t('resendIn', { seconds: countdown })}</Text>
            ) : (
              <Button title={t('resendCode')} onPress={() => void resend()} variant="ghost" loading={resending} compact />
            )}
          </View>
          <View style={{ flexDirection: theme.row, alignItems: 'center', justifyContent: 'center', marginTop: spacing.sm }}>
            <Button title={t('changeNumber')} onPress={changeNumber} variant="ghost" compact />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

function center(): 'center' {
  return 'center';
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
});
