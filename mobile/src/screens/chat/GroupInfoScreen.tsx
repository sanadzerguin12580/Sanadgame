import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { LIMITS, type ChatMemberDTO, type UserSummary } from '@chat/shared';
import { chatsApi } from '../../api/endpoints';
import { BottomSheet } from '../../components/BottomSheet';
import { PeopleList } from '../../components/PeopleList';
import { Avatar, Button, EmptyState, Header, LoadingView, Row, Screen, TextField, errorMessageFor } from '../../components/ui';
import { SheetOption } from '../auth/ProfileSetupScreen';
import { useT } from '../../i18n/useT';
import type { RootStackParamList } from '../../navigation/types';
import { pickAvatarImage, uploadPicked } from '../../services/media';
import { useAuthStore } from '../../store/auth';
import { useChatStore } from '../../store/chat';
import { spacing, useTheme } from '../../theme';
import { chatDisplay } from '../../utils/chat';

type Props = NativeStackScreenProps<RootStackParamList, 'GroupInfo'>;

export function GroupInfoScreen({ navigation, route }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const { chatId } = route.params;
  const myId = useAuthStore((state) => state.user?.id ?? '');
  const chat = useChatStore((state) => state.chats.find((item) => item.id === chatId));
  const upsertChat = useChatStore((state) => state.upsertChat);
  const removeChatLocal = useChatStore((state) => state.removeChatLocal);
  const [memberSheet, setMemberSheet] = useState<ChatMemberDTO | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [addIds, setAddIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    chatsApi
      .get(chatId)
      .then(({ chat: fresh }) => upsertChat(fresh))
      .catch(() => undefined);
  }, [chatId, upsertChat]);

  const display = useMemo(() => (chat ? chatDisplay(chat, myId, { deletedUser: t('deletedUser'), unknown: t('unknown') }) : null), [chat, myId, t]);
  const myRole = chat?.members.find((member) => member.userId === myId)?.role;
  const isAdmin = myRole === 'ADMIN';

  if (!chat || !display) {
    return (
      <Screen>
        <Header title={t('groupInfo')} onBack={() => navigation.goBack()} />
        <LoadingView />
      </Screen>
    );
  }

  const run = async (action: () => Promise<void>, fallback: string): Promise<void> => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      Alert.alert(t('error'), errorMessageFor(error, fallback));
    } finally {
      setBusy(false);
    }
  };

  const changePhoto = async (): Promise<void> => {
    try {
      const picked = await pickAvatarImage('library');
      if (!picked) return;
      setBusy(true);
      const media = await uploadPicked(picked, 'AVATAR');
      const { chat: updated } = await chatsApi.updateGroup(chatId, { avatarMediaId: media.id });
      upsertChat(updated);
    } catch (error) {
      Alert.alert(t('error'), errorMessageFor(error, t('uploadFailed')));
    } finally {
      setBusy(false);
    }
  };

  const rename = async (): Promise<void> => {
    const trimmed = newName.trim();
    if (trimmed.length === 0) return;
    setRenameOpen(false);
    await run(async () => {
      const { chat: updated } = await chatsApi.updateGroup(chatId, { name: trimmed.slice(0, LIMITS.GROUP_NAME_MAX) });
      upsertChat(updated);
    }, t('errorGeneric'));
  };

  const setRole = async (member: ChatMemberDTO, admin: boolean): Promise<void> => {
    setMemberSheet(null);
    await run(async () => {
      const { chat: updated } = admin ? await chatsApi.promote(chatId, member.userId) : await chatsApi.demote(chatId, member.userId);
      upsertChat(updated);
    }, t('errorGeneric'));
  };

  const removeMember = (member: ChatMemberDTO): void => {
    setMemberSheet(null);
    Alert.alert(t('removeMember'), t('removeMemberConfirm', { name: member.user.name }), [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('remove'),
        style: 'destructive',
        onPress: () =>
          void run(async () => {
            await chatsApi.removeMember(chatId, member.userId);
            const { chat: updated } = await chatsApi.get(chatId);
            upsertChat(updated);
          }, t('errorGeneric')),
      },
    ]);
  };

  const leave = (): void => {
    Alert.alert(t('leaveGroup'), t('leaveGroupConfirm'), [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('leaveGroup'),
        style: 'destructive',
        onPress: () =>
          void run(async () => {
            await chatsApi.removeMember(chatId, myId);
            removeChatLocal(chatId);
            navigation.popToTop();
          }, t('errorGeneric')),
      },
    ]);
  };

  const addMembers = async (): Promise<void> => {
    if (addIds.length === 0) return;
    const ids = addIds;
    setAddOpen(false);
    setAddIds([]);
    await run(async () => {
      const { chat: updated } = await chatsApi.addMembers(chatId, ids);
      upsertChat(updated);
    }, t('errorGeneric'));
  };

  const existingIds = chat.members.map((member) => member.userId);

  return (
    <Screen>
      <Header title={t('groupInfo')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={{ paddingBottom: spacing.xxl }}>
        <View style={{ alignItems: 'center', paddingVertical: spacing.xl }}>
          <Pressable onPress={() => (isAdmin ? void changePhoto() : undefined)} accessibilityRole="button" accessibilityLabel={t('changePhoto')} disabled={busy}>
            <Avatar name={display.avatarName} avatarMediaId={display.avatarMediaId} id={chat.id} size={104} />
            {isAdmin ? (
              <View style={{ position: 'absolute', bottom: 0, right: 0, width: 32, height: 32, borderRadius: 16, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: colors.background }}>
                <Ionicons name="camera" size={15} color={colors.onPrimary} />
              </View>
            ) : null}
          </Pressable>
          <Text style={{ color: colors.text, fontSize: 22, fontWeight: '800', marginTop: spacing.md, textAlign: 'center', writingDirection: theme.writingDirection }}>{display.title}</Text>
          <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 2 }}>{t('membersCount', { count: chat.members.length })}</Text>
          {isAdmin ? (
            <View style={{ flexDirection: theme.row, marginTop: spacing.md }}>
              <Button
                title={t('edit')}
                variant="secondary"
                compact
                icon="create-outline"
                style={{ marginEnd: spacing.sm }}
                onPress={() => {
                  setNewName(chat.name ?? '');
                  setRenameOpen(true);
                }}
              />
              <Button title={t('addMember')} variant="secondary" compact icon="person-add-outline" onPress={() => setAddOpen(true)} />
            </View>
          ) : null}
        </View>

        <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '700', paddingHorizontal: spacing.lg, marginBottom: spacing.xs, textAlign: theme.textAlign, textTransform: 'uppercase' }}>
          {t('groupMembers')}
        </Text>
        <View>
          {chat.members.map((member) => (
            <Pressable
              key={member.userId}
              onPress={() => setMemberSheet(member)}
              style={({ pressed }) => ({ flexDirection: theme.row, alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm + 2, backgroundColor: pressed ? colors.surfaceAlt : 'transparent' })}
            >
              <Avatar name={member.user.name || t('unknown')} avatarMediaId={member.user.avatarMediaId} id={member.userId} size={42} showOnline online={member.user.online} />
              <View style={{ flex: 1, marginHorizontal: spacing.md }}>
                <Text numberOfLines={1} style={{ color: colors.text, fontSize: 15, fontWeight: '600', textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
                  {member.user.name || t('unknown')}
                  {member.userId === myId ? ` (${t('you')})` : ''}
                </Text>
                {member.role === 'ADMIN' ? <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700', textAlign: theme.textAlign }}>{t('admin')}</Text> : null}
              </View>
              <Ionicons name={theme.isRTL ? 'chevron-back' : 'chevron-forward'} size={16} color={colors.textMuted} />
            </Pressable>
          ))}
        </View>

        <View style={{ marginTop: spacing.xl }}>
          <Row icon="exit-outline" title={t('leaveGroup')} destructive onPress={leave} />
        </View>
      </ScrollView>

      <BottomSheet visible={memberSheet !== null} onClose={() => setMemberSheet(null)} title={memberSheet?.user.name}>
        {memberSheet ? (
          <View>
            {isAdmin && memberSheet.userId !== myId ? (
              memberSheet.role === 'ADMIN' ? (
                <SheetOption icon="person-remove-outline" label={t('dismissAdmin')} onPress={() => void setRole(memberSheet, false)} />
              ) : (
                <SheetOption icon="shield-checkmark-outline" label={t('makeAdmin')} onPress={() => void setRole(memberSheet, true)} />
              )
            ) : null}
            {isAdmin && memberSheet.userId !== myId ? <SheetOption icon="remove-circle-outline" label={t('removeMember')} destructive onPress={() => removeMember(memberSheet)} /> : null}
            <SheetOption icon="chatbubble-outline" label={t('startChat')} onPress={() => { const userId = memberSheet.userId; setMemberSheet(null); navigation.navigate('NewChat'); void userId; }} />
            {!isAdmin || memberSheet.userId === myId ? <SheetOption icon="close-outline" label={t('close')} onPress={() => setMemberSheet(null)} /> : null}
          </View>
        ) : null}
      </BottomSheet>

      <BottomSheet visible={renameOpen} onClose={() => setRenameOpen(false)} title={t('groupName')}>
        <View style={{ paddingHorizontal: spacing.xl, paddingTop: spacing.sm }}>
          <TextField value={newName} onChangeText={setNewName} placeholder={t('groupNamePlaceholder')} maxLength={LIMITS.GROUP_NAME_MAX} autoFocus />
          <Button title={t('save')} onPress={() => void rename()} disabled={newName.trim().length === 0 || busy} loading={busy} />
        </View>
      </BottomSheet>

      <BottomSheet visible={addOpen} onClose={() => setAddOpen(false)} title={t('addMembers')} fullHeight>
        {addOpen ? (
          <View style={{ flex: 1 }}>
            <PeopleList
              multi
              selectedIds={addIds}
              excludeIds={existingIds}
              onPick={(user: UserSummary) => setAddIds((current) => (current.includes(user.id) ? current.filter((id) => id !== user.id) : [...current, user.id]))}
            />
            <View style={{ padding: spacing.lg }}>
              <Button title={t('selectedCount', { count: addIds.length })} onPress={() => void addMembers()} disabled={addIds.length === 0 || busy} loading={busy} />
            </View>
          </View>
        ) : (
          <EmptyState icon="people-outline" title={t('addMembers')} />
        )}
      </BottomSheet>
    </Screen>
  );
}

export const groupInfoStyles = StyleSheet.create({});
