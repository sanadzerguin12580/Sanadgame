import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Contacts from 'expo-contacts/legacy';
import type { ContactDTO, UserSummary } from '@chat/shared';
import { usersApi } from '../api/endpoints';
import { useT } from '../i18n/useT';
import { radius, spacing, useTheme } from '../theme';
import { Avatar, EmptyState } from './ui';

interface PersonRow {
  user: UserSummary;
  subtitle?: string;
}

interface Props {
  onPick: (user: UserSummary) => void;
  selectedIds?: string[];
  multi?: boolean;
  excludeIds?: string[];
  ListFooterComponent?: React.ReactElement | null;
}

/** Normalize a phone number from the device address book to international format (default country +213). */
export function normalizeDevicePhone(raw: string): string {
  let digits = raw.replace(/[^\d+]/g, '');
  if (digits.startsWith('00')) digits = `+${digits.slice(2)}`;
  if (digits.startsWith('0')) return `+213${digits.slice(1)}`;
  if (digits.startsWith('+')) return digits;
  return `+213${digits}`;
}

/** Shared people picker: search all users by name/phone, or sync and pick from the device contacts. */
export function PeopleList({ onPick, selectedIds = [], multi, excludeIds = [], ListFooterComponent }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<UserSummary[]>([]);
  const [contacts, setContacts] = useState<ContactDTO[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    let cancelled = false;
    usersApi
      .contacts()
      .then(({ contacts: list }) => {
        if (!cancelled) setContacts(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const trimmed = query.trim();

  const changeQuery = (value: string): void => {
    setQuery(value);
    if (value.trim().length === 0) {
      setResults([]);
      setSearching(false);
    }
  };

  useEffect(() => {
    if (trimmed.length === 0) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      setSearching(true);
      usersApi
        .search(trimmed)
        .then(({ users }) => {
          if (!cancelled) setResults(users);
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmed]);

  const syncDeviceContacts = async (): Promise<void> => {
    setSyncing(true);
    try {
      const permission = await Contacts.requestPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(t('permissionTitle'), t('permissionMessage'));
        return;
      }
      const device = await Contacts.getContactsAsync({ fields: [Contacts.Fields.Name, Contacts.Fields.PhoneNumbers], pageSize: 1000 });
      const payload: { phone: string; name?: string }[] = [];
      for (const contact of device.data) {
        const raw = contact.phoneNumbers?.[0]?.number;
        if (!raw) continue;
        const phone = normalizeDevicePhone(raw);
        if (phone.length < 8) continue;
        payload.push({ phone, ...(contact.name ? { name: contact.name.slice(0, 80) } : {}) });
        if (payload.length >= 1000) break;
      }
      const { contacts: synced } = await usersApi.syncContacts(payload);
      setContacts(synced);
    } catch {
      Alert.alert(t('error'), t('errorGeneric'));
    } finally {
      setSyncing(false);
    }
  };

  const rows = useMemo<PersonRow[]>(() => {
    const excluded = new Set(excludeIds);
    if (trimmed.length > 0) {
      return results.filter((user) => !excluded.has(user.id)).map((user) => ({ user }));
    }
    return contacts.filter((contact) => !excluded.has(contact.user.id)).map((contact) => ({ user: contact.user, subtitle: contact.phoneName }));
  }, [trimmed, results, contacts, excludeIds]);

  const showContactsOnApp = trimmed.length === 0 && contacts.length > 0;

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: spacing.md, paddingVertical: spacing.sm }}>
        <View style={{ flexDirection: theme.row, alignItems: 'center', backgroundColor: colors.inputBg, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md }}>
          <Ionicons name="search" size={18} color={colors.textMuted} />
          <TextInput
            value={query}
            onChangeText={changeQuery}
            placeholder={t('searchPeople')}
            placeholderTextColor={colors.textMuted}
            style={{ flex: 1, color: colors.text, fontSize: 16, paddingVertical: spacing.sm + 2, marginStart: spacing.sm, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}
          />
          {searching ? <ActivityIndicator size="small" color={colors.primary} /> : null}
        </View>
      </View>

      <FlatList
        data={rows}
        keyExtractor={(item) => item.user.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: spacing.xxl, flexGrow: 1 }}
        ListHeaderComponent={
          trimmed.length === 0 ? (
            <View style={{ paddingHorizontal: spacing.md, paddingBottom: spacing.sm }}>
              <Pressable
                onPress={() => void syncDeviceContacts()}
                disabled={syncing}
                style={({ pressed }) => ({
                  flexDirection: theme.row,
                  alignItems: 'center',
                  backgroundColor: colors.primarySoft,
                  borderRadius: radius.lg,
                  paddingHorizontal: spacing.md,
                  paddingVertical: spacing.md,
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                {syncing ? <ActivityIndicator size="small" color={colors.primary} style={{ marginEnd: spacing.sm }} /> : <Ionicons name="people-outline" size={20} color={colors.primary} style={{ marginEnd: spacing.sm }} />}
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 15, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>{t('syncContacts')}</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>{t('syncContactsHint')}</Text>
                </View>
              </Pressable>
              {showContactsOnApp ? (
                <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '700', marginTop: spacing.md, textAlign: theme.textAlign, textTransform: 'uppercase' }}>{t('contactsOnApp')}</Text>
              ) : null}
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          searching ? (
            <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} />
          ) : trimmed.length === 0 ? (
            <EmptyState icon="people-outline" title={t('noContacts')} text={t('noContactsHint')} />
          ) : (
            <EmptyState icon="search-outline" title={t('noResults')} text={t('noResultsText')} />
          )
        }
        ListFooterComponent={ListFooterComponent ?? undefined}
        renderItem={({ item }) => {
          const selected = selectedIds.includes(item.user.id);
          return (
            <Pressable
              onPress={() => onPick(item.user)}
              style={({ pressed }) => ({ flexDirection: theme.row, alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: pressed ? colors.surfaceAlt : 'transparent' })}
            >
              <Avatar name={item.user.name} avatarMediaId={item.user.avatarMediaId} id={item.user.id} size={44} showOnline={!multi} online={item.user.online} />
              <View style={{ flex: 1, marginHorizontal: spacing.md }}>
                <Text numberOfLines={1} style={{ color: colors.text, fontSize: 15, fontWeight: '600', textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
                  {item.user.name || t('unknown')}
                </Text>
                {item.subtitle ? (
                  <Text numberOfLines={1} style={{ color: colors.textMuted, fontSize: 12, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
                    {item.subtitle}
                  </Text>
                ) : null}
              </View>
              {multi ? <Ionicons name={selected ? 'checkbox' : 'square-outline'} size={24} color={selected ? colors.primary : colors.textMuted} /> : <Ionicons name="chatbubble-outline" size={18} color={colors.primary} />}
            </Pressable>
          );
        }}
      />
    </View>
  );
}
