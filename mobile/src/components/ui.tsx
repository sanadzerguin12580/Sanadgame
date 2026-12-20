import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ImageStyle,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { mediaUrl } from '../config';
import { useAuthStore } from '../store/auth';
import { radius, spacing, useTheme, type AppColors } from '../theme';
import { initialsFor } from '../utils/format';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];

const AVATAR_COLORS = ['#0B7A75', '#3E6FB0', '#8E5BB5', '#C26A3A', '#2F8F5B', '#B04A6A', '#5B6ABF', '#A07A2C'];

function colorFor(id: string): string {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) hash = (hash * 31 + id.charCodeAt(index)) % 100000;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length] ?? '#0B7A75';
}

/* ------------------------------------------------------------------ */

export function Screen({ children, style, edges }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; edges?: ('top' | 'bottom')[] }) {
  const { colors } = useTheme();
  return (
    <SafeAreaView edges={edges ?? ['top']} style={[{ flex: 1, backgroundColor: colors.background }, style]}>
      {children}
    </SafeAreaView>
  );
}

export function LoadingView({ label }: { label?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.primary} size="large" />
      {label ? <Text style={[styles.mutedText, { color: colors.textMuted, marginTop: spacing.md }]}>{label}</Text> : null}
    </View>
  );
}

export function IconButton({
  name,
  onPress,
  color,
  size = 24,
  badge,
  disabled,
  hitSlop = 10,
  accessibilityLabel,
  testID,
}: {
  name: IconName;
  onPress?: () => void;
  color?: string;
  size?: number;
  badge?: number;
  disabled?: boolean;
  hitSlop?: number;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [{ padding: spacing.sm, borderRadius: radius.pill, opacity: disabled ? 0.4 : pressed ? 0.6 : 1 }]}
    >
      <Ionicons name={name} size={size} color={color ?? colors.text} />
      {badge && badge > 0 ? (
        <View style={[styles.badge, { backgroundColor: colors.danger }]}>
          <Text style={styles.badgeText}>{badge > 99 ? '99+' : String(badge)}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export function Badge({ count, color }: { count: number; color?: string }) {
  const { colors } = useTheme();
  if (count <= 0) return null;
  return (
    <View style={[styles.badgePill, { backgroundColor: color ?? colors.primary }]}>
      <Text style={styles.badgeText}>{count > 99 ? '99+' : String(count)}</Text>
    </View>
  );
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  loading,
  disabled,
  icon,
  style,
  compact,
  testID,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  loading?: boolean;
  disabled?: boolean;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
  testID?: string;
}) {
  const theme = useTheme();
  const { colors } = theme;
  const palette: Record<string, { bg: string; fg: string; border?: string }> = {
    primary: { bg: colors.primary, fg: colors.onPrimary },
    secondary: { bg: colors.surfaceAlt, fg: colors.text, border: colors.border },
    danger: { bg: 'transparent', fg: colors.danger, border: colors.danger },
    ghost: { bg: 'transparent', fg: colors.primary },
  };
  const chosen = palette[variant] ?? palette.primary;
  const inactive = disabled || loading;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      style={({ pressed }) => [
        {
          flexDirection: theme.row,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: chosen.bg,
          borderColor: chosen.border ?? 'transparent',
          borderWidth: chosen.border ? 1 : 0,
          borderRadius: radius.lg,
          paddingVertical: compact ? spacing.sm : spacing.md + 2,
          paddingHorizontal: spacing.lg,
          opacity: inactive ? 0.55 : pressed ? 0.8 : 1,
        },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={chosen.fg} style={{ marginHorizontal: spacing.xs }} /> : icon ? <Ionicons name={icon} size={18} color={chosen.fg} style={{ marginHorizontal: spacing.xs }} /> : null}
      <Text style={{ color: chosen.fg, fontWeight: '700', fontSize: 15, textAlign: 'center' }}>{title}</Text>
    </Pressable>
  );
}

export function Avatar({
  name,
  avatarMediaId,
  id = '',
  size = 48,
  online,
  showOnline,
  style,
}: {
  name: string;
  avatarMediaId: string | null;
  id?: string;
  size?: number;
  online?: boolean;
  showOnline?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const token = useAuthStore((state) => state.tokens?.accessToken);
  const dimension = { width: size, height: size, borderRadius: size / 2 };
  const dot = Math.max(10, size * 0.26);
  return (
    <View style={[{ width: size, height: size }, style]}>
      {avatarMediaId && token ? (
        <Image source={{ uri: mediaUrl(avatarMediaId), headers: { Authorization: `Bearer ${token}` } }} style={[dimension, { backgroundColor: colors.skeleton }]} contentFit="cover" transition={120} cachePolicy="disk" />
      ) : (
        <View style={[dimension, styles.center, { backgroundColor: colorFor(id || name) }]}>
          <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: Math.max(12, size * 0.36) }}>{initialsFor(name)}</Text>
        </View>
      )}
      {showOnline ? (
        <View
          style={{
            position: 'absolute',
            bottom: 0,
            right: 0,
            width: dot,
            height: dot,
            borderRadius: dot / 2,
            backgroundColor: online ? colors.success : colors.textMuted,
            borderWidth: 2,
            borderColor: colors.surface,
          }}
        />
      ) : null}
    </View>
  );
}

export function Header({
  title,
  subtitle,
  onBack,
  right,
  left,
  onTitlePress,
  subtitleColor,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: React.ReactNode;
  left?: React.ReactNode;
  onTitlePress?: () => void;
  subtitleColor?: string;
}) {
  const theme = useTheme();
  const { colors } = theme;
  return (
    <View style={[styles.header, { flexDirection: theme.row, backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
      {onBack ? <IconButton name={theme.isRTL ? 'chevron-forward' : 'chevron-back'} onPress={onBack} accessibilityLabel="Back" /> : null}
      {left}
      <Pressable onPress={onTitlePress} disabled={!onTitlePress} style={{ flex: 1, marginHorizontal: spacing.xs }}>
        <Text numberOfLines={1} style={{ color: colors.text, fontSize: 17, fontWeight: '700', textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
          {title}
        </Text>
        {subtitle ? (
          <Text numberOfLines={1} style={{ color: subtitleColor ?? colors.textMuted, fontSize: 12, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
            {subtitle}
          </Text>
        ) : null}
      </Pressable>
      {right}
    </View>
  );
}

export function EmptyState({ icon, title, text, action }: { icon: IconName; title: string; text?: string; action?: React.ReactNode }) {
  const theme = useTheme();
  const { colors } = theme;
  return (
    <View style={styles.center}>
      <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.lg }}>
        <Ionicons name={icon} size={40} color={colors.primary} />
      </View>
      <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700', textAlign: 'center', marginBottom: spacing.xs }}>{title}</Text>
      {text ? <Text style={{ color: colors.textMuted, fontSize: 14, textAlign: 'center', lineHeight: 20, paddingHorizontal: spacing.xl, marginBottom: spacing.lg }}>{text}</Text> : null}
      {action}
    </View>
  );
}

export function TextField({
  label,
  hint,
  error,
  style,
  inputStyle,
  ...rest
}: TextInputProps & { label?: string; hint?: string; error?: string; style?: StyleProp<ViewStyle>; inputStyle?: StyleProp<TextStyle> }) {
  const theme = useTheme();
  const { colors } = theme;
  return (
    <View style={[{ marginBottom: spacing.md }, style]}>
      {label ? (
        <Text style={{ color: colors.textMuted, fontSize: 13, fontWeight: '600', marginBottom: spacing.xs, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>{label}</Text>
      ) : null}
      <TextInput
        placeholderTextColor={colors.textMuted}
        {...rest}
        style={[
          {
            backgroundColor: colors.inputBg,
            color: colors.text,
            borderRadius: radius.md,
            paddingHorizontal: spacing.md,
            paddingVertical: spacing.sm + 4,
            fontSize: 16,
            borderWidth: 1,
            borderColor: error ? colors.danger : colors.border,
            textAlign: theme.textAlign,
            writingDirection: theme.writingDirection,
          },
          inputStyle,
        ]}
      />
      {error ? <Text style={{ color: colors.danger, fontSize: 12, marginTop: spacing.xs, textAlign: theme.textAlign }}>{error}</Text> : null}
      {hint ? <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: spacing.xs, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>{hint}</Text> : null}
    </View>
  );
}

export function MediaImage({
  mediaId,
  style,
  contentFit = 'cover',
}: {
  mediaId: string;
  style?: StyleProp<ViewStyle>;
  contentFit?: 'cover' | 'contain';
}) {
  const token = useAuthStore((state) => state.tokens?.accessToken);
  const { colors } = useTheme();
  if (!token) return <View style={[style, { backgroundColor: colors.skeleton }]} />;
  return (
    <Image
      source={{ uri: mediaUrl(mediaId), headers: { Authorization: `Bearer ${token}` } }}
      style={[{ backgroundColor: colors.skeleton }, style] as unknown as StyleProp<ImageStyle>}
      contentFit={contentFit}
      transition={150}
      cachePolicy="disk"
    />
  );
}

export function Divider({ inset = 0 }: { inset?: number }) {
  const { colors } = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginHorizontal: inset }} />;
}

export function Row({
  icon,
  iconColor,
  title,
  subtitle,
  right,
  onPress,
  destructive,
  disabled,
}: {
  icon?: IconName;
  iconColor?: string;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  onPress?: () => void;
  destructive?: boolean;
  disabled?: boolean;
}) {
  const theme = useTheme();
  const { colors } = theme;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || !onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [
        {
          flexDirection: theme.row,
          alignItems: 'center',
          paddingVertical: spacing.md,
          paddingHorizontal: spacing.lg,
          backgroundColor: pressed ? colors.surfaceAlt : colors.surface,
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      {icon ? (
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: destructive ? 'rgba(198,40,40,0.12)' : colors.primarySoft, alignItems: 'center', justifyContent: 'center', marginEnd: spacing.md }}>
          <Ionicons name={icon} size={19} color={destructive ? colors.danger : iconColor ?? colors.primary} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={{ color: destructive ? colors.danger : colors.text, fontSize: 16, fontWeight: '600', textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>{title}</Text>
        {subtitle ? (
          <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 2, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>{subtitle}</Text>
        ) : null}
      </View>
      {right ?? (onPress && !disabled ? <Ionicons name={theme.isRTL ? 'chevron-back' : 'chevron-forward'} size={18} color={colors.textMuted} style={{ marginStart: spacing.sm }} /> : null)}
    </Pressable>
  );
}

/** Pill-shaped selectable chip. */
export function Chip({ label, selected, onPress }: { label: string; selected?: boolean; onPress?: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={{
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.xs + 2,
        borderRadius: radius.pill,
        backgroundColor: selected ? colors.primary : colors.chip,
        marginEnd: spacing.sm,
        marginBottom: spacing.sm,
      }}
    >
      <Text style={{ color: selected ? colors.onPrimary : colors.text, fontWeight: '600', fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

export function Banner({ text, color, textColor, icon }: { text: string; color: string; textColor?: string; icon?: IconName }) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: theme.row, alignItems: 'center', backgroundColor: color, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
      {icon ? <Ionicons name={icon} size={16} color={textColor ?? '#FFFFFF'} style={{ marginEnd: spacing.sm }} /> : null}
      <Text style={{ color: textColor ?? '#FFFFFF', fontSize: 13, flex: 1, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>{text}</Text>
    </View>
  );
}

export function errorMessageFor(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'message' in error && typeof (error as { message: unknown }).message === 'string') {
    const message = (error as { message: string }).message;
    if (message.length > 0 && message.length < 160) return message;
  }
  return fallback;
}

export function colorForId(id: string): string {
  return colorFor(id);
}

export type { AppColors };

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  mutedText: { fontSize: 14, textAlign: 'center' },
  header: {
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: 58,
  },
  badge: {
    position: 'absolute',
    top: 2,
    right: 2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgePill: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  badgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
});
