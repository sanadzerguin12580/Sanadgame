import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Clipboard from 'expo-clipboard';
import * as Contacts from 'expo-contacts/legacy';
import * as Location from 'expo-location';
import { File, Paths } from 'expo-file-system';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { LIMITS, type GifDTO, type MessageDTO, type MessagePayload, type StickerDTO, type UserSummary } from '@chat/shared';
import { isApiError } from '../../api/client';
import { chatsApi, messagesApi, toMediaRef, usersApi } from '../../api/endpoints';
import { BottomSheet } from '../../components/BottomSheet';
import { EmojiPicker, QUICK_REACTIONS, rememberEmoji } from '../../components/EmojiPicker';
import { MessageBubble } from '../../components/MessageBubble';
import { StickerPicker } from '../../components/StickerPicker';
import { Avatar, Button, EmptyState, Header, IconButton, LoadingView, errorMessageFor } from '../../components/ui';
import { SheetOption } from '../auth/ProfileSetupScreen';
import { useT } from '../../i18n/useT';
import type { RootStackParamList } from '../../navigation/types';
import { emitTyping, subscribePresence } from '../../services/socket';
import { MediaError, mimeForAudioUri, pickDocument, pickImage, pickVideo, uploadPicked, type PickedMedia } from '../../services/media';
import { WebRtcUnavailableError } from '../../services/webrtc';
import { useAuthStore } from '../../store/auth';
import { useChatStore } from '../../store/chat';
import { useCallsStore } from '../../store/calls';
import { usePrefsStore } from '../../store/prefs';
import { radius, spacing, useTheme, type AppColors } from '../../theme';
import { chatDisplay, previewLabels, previewText } from '../../utils/chat';
import { formatDayLabel, formatDuration, formatListTimestamp, isSameCalendarDay } from '../../utils/format';
import { normalizeWaveform } from '../../utils/messages';

type Props = NativeStackScreenProps<RootStackParamList, 'Chat'>;

type SheetKind = 'none' | 'attach' | 'emoji' | 'sticker' | 'actions' | 'forward' | 'more' | 'contact' | 'report';
type ReportReason = 'spam' | 'abuse' | 'scam' | 'impersonation' | 'inappropriate' | 'other';

const EMPTY_MESSAGES: MessageDTO[] = [];

function useTypingTicker(): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((value) => value + 1), 1500);
    return () => clearInterval(timer);
  }, []);
}

export function ChatScreen({ route, navigation }: Props) {
  const t = useT();
  const theme = useTheme();
  const { colors } = theme;
  const { chatId } = route.params;
  const language = usePrefsStore((state) => state.language);
  const myId = useAuthStore((state) => state.user?.id ?? '');
  useTypingTicker();

  const chat = useChatStore((state) => state.chats.find((item) => item.id === chatId));
  const messages = useChatStore((state) => state.messagesByChat[chatId] ?? EMPTY_MESSAGES);
  const pagination = useChatStore((state) => state.pagination[chatId]);
  const typingMap = useChatStore((state) => state.typingByChat[chatId]);
  const [typingClock, setTypingClock] = useState(0);
  const presence = useChatStore((state) => state.presence);
  const outbox = useChatStore((state) => state.outbox);
  const openChat = useChatStore((state) => state.openChat);
  const loadOlder = useChatStore((state) => state.loadOlder);
  const sendText = useChatStore((state) => state.sendText);
  const sendPayload = useChatStore((state) => state.sendPayload);
  const setActiveChat = useChatStore((state) => state.setActiveChat);
  const updateMessageLocal = useChatStore((state) => state.updateMessageLocal);
  const removeMessageLocal = useChatStore((state) => state.removeMessageLocal);
  const retryOutboxItem = useChatStore((state) => state.retryOutboxItem);
  const discardOutboxItem = useChatStore((state) => state.discardOutboxItem);
  const patchChatLocal = useChatStore((state) => state.patchChatLocal);
  const sessions = useChatStore((state) => state.chats);

  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<MessageDTO | null>(null);
  const [editing, setEditing] = useState<MessageDTO | null>(null);
  const [sheet, setSheet] = useState<SheetKind>('none');
  const [selectedAt, setSelectedAt] = useState(0);
  const [selected, setSelected] = useState<MessageDTO | null>(null);
  const [upload, setUpload] = useState<{ label: string; progress: number } | null>(null);
  const [sending, setSending] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [forwardIds, setForwardIds] = useState<string[]>([]);
  const [deviceContacts, setDeviceContacts] = useState<{ name: string; phone: string }[]>([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [peerProfile, setPeerProfile] = useState<{ isBlocked?: boolean } | null>(null);

  // Voice recording state.
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 100);
  const samplesRef = useRef<number[]>([]);
  const recordingRef = useRef(false);
  const cancelRecordingRef = useRef(false);
  const durationRef = useRef(0);
  const [recording, setRecording] = useState(false);

  const listRef = useRef<FlatList<MessageDTO>>(null);
  const atBottomRef = useRef(true);
  const didInitialScrollRef = useRef(false);
  const typingSentAtRef = useRef(0);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const display = useMemo(() => chatDisplay(chat ?? { id: chatId, type: 'PRIVATE', name: null, avatarMediaId: null, createdById: null, createdAt: '', updatedAt: '', members: [], lastMessage: null, unreadCount: 0, isPinned: false, isArchived: false, isMuted: false, mutedUntil: null, notificationLevel: 'ALL' }, myId || null, { deletedUser: t('deletedUser'), unknown: t('unknown') }), [chat, chatId, myId, t]);
  const labels = useMemo(() => previewLabels(t), [t]);
  const isGroup = chat?.type === 'GROUP';

  /* ------------------------------ lifecycle ------------------------------ */

  useEffect(() => {
    atBottomRef.current = true;
    didInitialScrollRef.current = false;
    void openChat(chatId);
    return () => {
      setActiveChat(null);
      emitTyping(chatId, false);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId]);

  const memberIds = useMemo(() => (chat?.members ?? []).map((member) => member.userId), [chat?.members]);
  const memberKey = memberIds.join(',');
  useEffect(() => {
    if (memberIds.length > 0) subscribePresence(memberIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberKey]);

  useEffect(() => {
    if (messages.length === 0) return;
    const last = messages[messages.length - 1];
    const mine = last?.senderId === myId;
    if (!didInitialScrollRef.current) {
      didInitialScrollRef.current = true;
      requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: false }));
      return;
    }
    if (atBottomRef.current || mine) {
      requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: true }));
    }
  }, [messages, myId]);

  useEffect(() => {
    if (recorderState.isRecording && typeof recorderState.metering === 'number') {
      samplesRef.current.push(recorderState.metering);
    }
    if (typeof recorderState.durationMillis === 'number') durationRef.current = recorderState.durationMillis;
  }, [recorderState.isRecording, recorderState.metering, recorderState.durationMillis]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    setTimeout(() => setToast((current) => (current === message ? null : current)), 1800);
  }, []);

  const closeSheet = (): void => setSheet('none');

  const alertError = (caught: unknown, fallback: string): void => {
    if (caught instanceof WebRtcUnavailableError) {
      Alert.alert(t('webrtcUnavailable'), t('webrtcUnavailableText'));
      return;
    }
    if (caught instanceof MediaError && caught.code === 'PERMISSION') {
      Alert.alert(t('permissionTitle'), t('permissionMessage'));
      return;
    }
    if (isApiError(caught)) {
      if (caught.isOffline) Alert.alert(t('noInternet'), t('errorNetwork'));
      else if (caught.code === 'BLOCKED') Alert.alert(t('error'), t('errorBlocked'));
      else if (caught.code === 'UPLOAD_TOO_LARGE') Alert.alert(t('uploadFailed'), t('errorTooLarge'));
      else if (caught.code === 'UNSUPPORTED_MEDIA') Alert.alert(t('uploadFailed'), t('errorUnsupportedMedia'));
      else if (caught.code === 'RATE_LIMITED') Alert.alert(t('error'), t('errorRateLimited'));
      else Alert.alert(t('error'), errorMessageFor(caught, fallback));
      return;
    }
    Alert.alert(t('error'), errorMessageFor(caught, fallback));
  };

  /* ------------------------------ typing ------------------------------ */

  const notifyTyping = (): void => {
    const now = Date.now();
    if (now - typingSentAtRef.current > 2500) {
      typingSentAtRef.current = now;
      emitTyping(chatId, true);
    }
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      typingSentAtRef.current = 0;
      emitTyping(chatId, false);
    }, 3000);
  };

  // Typing entries carry an expiry timestamp; refresh the view when the next one expires.
  useEffect(() => {
    if (!typingMap) return undefined;
    const expiries = Object.values(typingMap).filter((expiry) => expiry > Date.now());
    if (expiries.length === 0) return undefined;
    const delay = Math.max(0, Math.min(...expiries) - Date.now());
    const timer = setTimeout(() => setTypingClock(Date.now()), delay + 50);
    return () => clearTimeout(timer);
  }, [typingMap]);

  const typingUsers = useMemo(() => {
    return Object.entries(typingMap ?? {})
      .filter(([userId, expiry]) => userId !== myId && expiry > typingClock)
      .map(([userId]) => chat?.members.find((member) => member.userId === userId)?.user.name.split(' ')[0] ?? t('unknown'));
  }, [typingMap, myId, chat?.members, t, typingClock]);

  const peerPresence = display.peerId ? presence[display.peerId] : undefined;
  const headerSubtitle = ((): string | undefined => {
    if (typingUsers.length > 0) return typingUsers.length > 1 ? t('typingNames', { names: typingUsers.join(', ') }) : `${display.peer?.name.split(' ')[0] ?? typingUsers[0]} ${t('typing')}`;
    if (!chat) return undefined;
    if (isGroup) return t('membersCount', { count: chat.members.length });
    if (peerPresence?.visible) {
      if (peerPresence.online) return t('online');
      if (peerPresence.lastSeenAt) return t('lastSeen', { time: formatListTimestamp(peerPresence.lastSeenAt, language, new Date(), t('yesterday')) });
      return t('lastSeenHidden');
    }
    return peerPresence && !peerPresence.visible ? t('lastSeenHidden') : '';
  })();

  /* ------------------------------ send text ------------------------------ */

  const submitText = async (): Promise<void> => {
    const value = text;
    if (editing) {
      const trimmed = value.trim();
      if (trimmed.length === 0) return;
      setSending(true);
      try {
        const { message } = await messagesApi.edit(editing.id, trimmed);
        updateMessageLocal(chatId, message.id, message);
        setEditing(null);
        setText('');
      } catch (caught) {
        alertError(caught, t('errorGeneric'));
      } finally {
        setSending(false);
      }
      return;
    }
    if (onlyEmoji(value) && value.trim().length > 0) {
      // Send large emoji as a sticker-like text message.
      setText('');
      await sendText(chatId, value.trim(), replyTo && !replyTo.id.startsWith('local:') ? replyTo.id : null);
      setReplyTo(null);
      return;
    }
    const ok = await sendText(chatId, value, replyTo && !replyTo.id.startsWith('local:') ? replyTo.id : null);
    if (ok) {
      setText('');
      setReplyTo(null);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      emitTyping(chatId, false);
      typingSentAtRef.current = 0;
    }
  };

  /* ------------------------------ media ------------------------------ */

  const sendPicked = async (kind: 'IMAGE' | 'VIDEO' | 'DOCUMENT' | 'AUDIO', picked: PickedMedia): Promise<void> => {
    const label = kind === 'IMAGE' ? t('msgPhoto') : kind === 'VIDEO' ? t('msgVideo') : kind === 'DOCUMENT' ? t('msgDocument') : t('msgVoice');
    setUpload({ label, progress: 0 });
    try {
      const media = await uploadPicked(picked, 'CHAT', {}, (ratio) => setUpload({ label, progress: ratio }));
      const extras = picked.durationMs !== undefined ? { durationMs: picked.durationMs } : {};
      const payload: MessagePayload = { media: toMediaRef(media, { ...extras, name: picked.name }) };
      await sendPayload(chatId, kind, payload, replyTo && !replyTo.id.startsWith('local:') ? replyTo.id : null);
      setReplyTo(null);
    } catch (caught) {
      if (caught instanceof MediaError && caught.code === 'TOO_LARGE') {
        Alert.alert(t('uploadFailed'), kind === 'IMAGE' ? t('photoTooLarge') : kind === 'VIDEO' ? t('videoTooLarge') : t('fileTooLarge'));
      } else {
        alertError(caught, t('uploadFailed'));
      }
    } finally {
      setUpload(null);
    }
  };

  const choosePhoto = async (source: 'library' | 'camera'): Promise<void> => {
    closeSheet();
    try {
      const picked = await pickImage(source);
      if (picked) await sendPicked('IMAGE', picked);
    } catch (caught) {
      alertError(caught, t('errorGeneric'));
    }
  };

  const chooseVideo = async (source: 'library' | 'camera'): Promise<void> => {
    closeSheet();
    try {
      const picked = await pickVideo(source, 60);
      if (picked) await sendPicked('VIDEO', picked);
    } catch (caught) {
      alertError(caught, t('errorGeneric'));
    }
  };

  const chooseDocument = async (): Promise<void> => {
    closeSheet();
    try {
      const picked = await pickDocument();
      if (picked) await sendPicked('DOCUMENT', picked);
    } catch (caught) {
      alertError(caught, t('errorGeneric'));
    }
  };

  const shareLocation = async (): Promise<void> => {
    closeSheet();
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(t('permissionTitle'), t('permissionMessage'));
        return;
      }
      setUpload({ label: t('locationFetching'), progress: 1 });
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      let address: string | undefined;
      try {
        const geo = await Location.reverseGeocodeAsync({ latitude: position.coords.latitude, longitude: position.coords.longitude });
        const first = geo[0];
        if (first) address = [first.name, first.city, first.country].filter((part): part is string => Boolean(part)).join(', ') || undefined;
      } catch {
        address = undefined;
      }
      await sendPayload(chatId, 'LOCATION', {
        location: { latitude: position.coords.latitude, longitude: position.coords.longitude, ...(address ? { address } : {}) },
      });
    } catch (caught) {
      alertError(caught, t('locationError'));
    } finally {
      setUpload(null);
    }
  };

  const openContactPicker = async (): Promise<void> => {
    setSheet('contact');
    if (deviceContacts.length > 0) return;
    setContactsLoading(true);
    try {
      const permission = await Contacts.requestPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(t('permissionTitle'), t('permissionMessage'));
        closeSheet();
        return;
      }
      const result = await Contacts.getContactsAsync({ fields: [Contacts.Fields.Name, Contacts.Fields.PhoneNumbers], pageSize: 300 });
      const list: { name: string; phone: string }[] = [];
      for (const contact of result.data) {
        const phone = contact.phoneNumbers?.[0]?.number;
        const name = contact.name ?? '';
        if (phone && name) list.push({ name, phone: phone.replace(/\s+/g, '') });
      }
      list.sort((a, b) => a.name.localeCompare(b.name));
      setDeviceContacts(list);
    } catch {
      closeSheet();
      alertError(null, t('errorGeneric'));
    } finally {
      setContactsLoading(false);
    }
  };

  /* ------------------------------ voice notes ------------------------------ */

  const startRecording = async (): Promise<void> => {
    if (recordingRef.current || upload) return;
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
      cancelRecordingRef.current = false;
      recordingRef.current = true;
      recorder.record();
      setRecording(true);
    } catch {
      recordingRef.current = false;
      setRecording(false);
      Alert.alert(t('error'), t('recordingFailed'));
    }
  };

  const finishRecording = async (): Promise<void> => {
    if (!recordingRef.current) return;
    recordingRef.current = false;
    const durationMs = durationRef.current;
    const cancelled = cancelRecordingRef.current;
    try {
      await recorder.stop();
    } catch {
      // ignore stop errors
    }
    setRecording(false);
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
    if (cancelled) return;
    if (durationMs < 700) {
      Alert.alert(t('voiceMessage'), t('tooShort'));
      return;
    }
    const uri = recorder.uri;
    if (!uri) return;
    const waveform = normalizeWaveform(samplesRef.current, 32);
    setUpload({ label: t('msgVoice'), progress: 0 });
    try {
      const clampedDuration = Math.min(durationMs, LIMITS.VOICE_NOTE_MAX_MS);
      const media = await uploadPicked({ uri, name: `voice-${Date.now()}.m4a`, type: mimeForAudioUri(uri), durationMs: clampedDuration }, 'CHAT', { durationMs: clampedDuration, waveform }, (ratio) => setUpload({ label: t('msgVoice'), progress: ratio }));
      await sendPayload(chatId, 'AUDIO', { media: toMediaRef(media, { durationMs: clampedDuration, waveform, name: 'voice.m4a' }) });
    } catch (caught) {
      alertError(caught, t('uploadFailed'));
    } finally {
      setUpload(null);
    }
  };

  /* ------------------------------ message actions ------------------------------ */

  const toggleReaction = async (message: MessageDTO, emoji: string): Promise<void> => {
    if (message.id.startsWith('local:') || message.deletedAt) return;
    const mine = message.reactions.find((reaction) => reaction.userId === myId);
    try {
      if (mine && mine.emoji === emoji) {
        const { reactions } = await messagesApi.unreact(message.id);
        updateMessageLocal(chatId, message.id, { reactions });
      } else {
        const { reactions } = await messagesApi.react(message.id, emoji);
        rememberEmoji(emoji);
        updateMessageLocal(chatId, message.id, { reactions });
      }
    } catch (caught) {
      alertError(caught, t('errorGeneric'));
    }
  };

  const startReply = (message: MessageDTO): void => {
    if (message.id.startsWith('local:')) return;
    setEditing(null);
    setReplyTo(message);
    closeSheet();
  };

  const startEdit = (message: MessageDTO): void => {
    closeSheet();
    setReplyTo(null);
    setEditing(message);
    setText(message.payload.text ?? '');
  };

  const deleteMessage = async (message: MessageDTO, scope: 'me' | 'everyone'): Promise<void> => {
    closeSheet();
    if (scope === 'everyone' && message.id.startsWith('local:')) return;
    try {
      await messagesApi.remove(message.id, scope);
      if (scope === 'me') {
        removeMessageLocal(chatId, message.id);
      } else {
        updateMessageLocal(chatId, message.id, { payload: {}, deletedAt: new Date().toISOString(), reactions: [], replyTo: null });
      }
      if (selected?.id === message.id) setSelected(null);
    } catch (caught) {
      alertError(caught, t('errorGeneric'));
    }
  };

  const toggleStar = async (message: MessageDTO): Promise<void> => {
    closeSheet();
    if (message.id.startsWith('local:')) return;
    const next = !message.starred;
    try {
      if (next) await messagesApi.star(message.id);
      else await messagesApi.unstar(message.id);
      updateMessageLocal(chatId, message.id, { starred: next });
      showToast(next ? t('star') : t('unstar'));
    } catch (caught) {
      alertError(caught, t('errorGeneric'));
    }
  };

  const copyMessage = async (message: MessageDTO): Promise<void> => {
    closeSheet();
    if (!message.payload.text) return;
    await Clipboard.setStringAsync(message.payload.text).catch(() => undefined);
    showToast(t('copied'));
  };

  const openForward = (message: MessageDTO): void => {
    if (message.id.startsWith('local:')) return;
    setSelected(message);
    setForwardIds([]);
    setSheet('forward');
  };

  const submitForward = async (): Promise<void> => {
    if (!selected || forwardIds.length === 0) return;
    const messageId = selected.id;
    closeSheet();
    try {
      await messagesApi.forward([messageId], forwardIds);
      showToast(t('done'));
    } catch (caught) {
      alertError(caught, t('errorGeneric'));
    }
  };

  const jumpToMessage = (messageId: string): void => {
    const index = messages.findIndex((message) => message.id === messageId);
    if (index < 0) return;
    try {
      listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.4 });
    } catch {
      listRef.current?.scrollToEnd({ animated: true });
    }
  };

  /* ------------------------------ header actions ------------------------------ */

  const callUser = async (type: 'VOICE' | 'VIDEO'): Promise<void> => {
    closeSheet();
    if (!display.peerId) return;
    try {
      await useCallsStore.getState().startCall(display.peerId, type, chatId);
    } catch (caught) {
      alertError(caught, t('callFailed'));
    }
  };

  const openMore = async (): Promise<void> => {
    setSheet('more');
    if (display.peerId) {
      try {
        const { user } = await usersApi.get(display.peerId);
        setPeerProfile({ isBlocked: user.isBlocked });
      } catch {
        setPeerProfile(null);
      }
    }
  };

  const toggleBlock = async (): Promise<void> => {
    closeSheet();
    if (!display.peerId) return;
    const blocked = Boolean(peerProfile?.isBlocked);
    try {
      if (blocked) await usersApi.unblock(display.peerId);
      else await usersApi.block(display.peerId);
      setPeerProfile({ isBlocked: !blocked });
      showToast(blocked ? t('unblock') : t('blockUser'));
    } catch (caught) {
      alertError(caught, t('errorGeneric'));
    }
  };

  const submitReport = async (reason: ReportReason): Promise<void> => {
    closeSheet();
    if (!display.peerId) return;
    try {
      await usersApi.report(display.peerId, { reason, chatId });
      Alert.alert(t('reportUser'), t('reportSent'));
    } catch (caught) {
      alertError(caught, t('errorGeneric'));
    }
  };

  const toggleMute = async (): Promise<void> => {
    closeSheet();
    if (!chat) return;
    const next = !chat.isMuted;
    const mutedUntil = next ? new Date(Date.now() + 10 * 365 * 24 * 3600 * 1000).toISOString() : null;
    try {
      await chatsApi.updateSettings(chatId, { isMuted: next, mutedUntil });
      patchChatLocal(chatId, { isMuted: next, mutedUntil });
      showToast(next ? t('muteChat') : t('unmuteChat'));
    } catch (caught) {
      alertError(caught, t('errorGeneric'));
    }
  };

  /* ------------------------------ rendering ------------------------------ */

  const searchActive = searchOpen && query.trim().length > 0;
  const visibleMessages = useMemo(() => {
    if (!searchActive) return messages;
    const q = query.trim().toLowerCase();
    return messages.filter((message) => !message.deletedAt && (message.payload.text ?? '').toLowerCase().includes(q));
  }, [messages, searchActive, query]);

  const forwardChats = useMemo(() => sessions.filter((item) => item.id !== chatId), [sessions, chatId]);

  if (!chat) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <Header title={display.title} onBack={() => navigation.goBack()} />
        <LoadingView />
      </View>
    );
  }

  const hasBlockedError = outbox.some((item) => item.chatId === chatId && item.error === 'BLOCKED');

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={0}>
      <Header
        title={display.title}
        subtitle={headerSubtitle}
        subtitleColor={typingUsers.length > 0 ? colors.primary : undefined}
        onBack={() => navigation.goBack()}
        onTitlePress={isGroup ? () => navigation.navigate('GroupInfo', { chatId }) : undefined}
        left={<Avatar name={display.avatarName} avatarMediaId={display.avatarMediaId} id={display.peerId ?? chat.id} size={38} showOnline={!isGroup} online={Boolean(peerPresence?.online)} style={{ marginStart: spacing.xs }} />}
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {!isGroup && display.peerId ? (
              <>
                <IconButton name="call-outline" onPress={() => void callUser('VOICE')} accessibilityLabel={t('callVoice')} disabled={hasBlockedError} />
                <IconButton name="videocam-outline" onPress={() => void callUser('VIDEO')} accessibilityLabel={t('callVideo')} disabled={hasBlockedError} />
              </>
            ) : null}
            <IconButton name="ellipsis-vertical" onPress={() => void openMore()} accessibilityLabel="Menu" />
          </View>
        }
      />

      {searchOpen ? (
        <View style={{ flexDirection: theme.row, alignItems: 'center', backgroundColor: colors.surface, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            autoFocus
            placeholder={t('chatSearchPlaceholder')}
            placeholderTextColor={colors.textMuted}
            style={{ flex: 1, backgroundColor: colors.inputBg, color: colors.text, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: 15, borderWidth: 1, borderColor: colors.border, textAlign: theme.textAlign }}
          />
          <IconButton
            name="close"
            onPress={() => {
              setSearchOpen(false);
              setQuery('');
            }}
            accessibilityLabel={t('close')}
          />
        </View>
      ) : null}

      {hasBlockedError || (peerProfile?.isBlocked && !isGroup) ? (
        <Pressable onPress={() => void toggleBlock()} style={{ backgroundColor: colors.primarySoft, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
          <Text style={{ color: colors.primary, fontSize: 13, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
            {peerProfile?.isBlocked && !isGroup ? `${t('blockedNotice')} ${t('unblock')}` : t('errorBlocked')}
          </Text>
        </Pressable>
      ) : null}

      <FlatList
        ref={listRef}
        data={visibleMessages}
        keyExtractor={(item) => item.id}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingVertical: spacing.sm, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        onScroll={(event) => {
          const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
          atBottomRef.current = contentSize.height - layoutMeasurement.height - contentOffset.y < 90;
        }}
        scrollEventThrottle={80}
        onContentSizeChange={() => {
          if (atBottomRef.current && didInitialScrollRef.current) listRef.current?.scrollToEnd({ animated: false });
        }}
        ListHeaderComponent={
          !searchActive && pagination?.hasMore ? (
            <Pressable onPress={() => void loadOlder(chatId)} style={{ paddingVertical: spacing.md, alignItems: 'center' }}>
              {pagination.loadingOlder ? <ActivityIndicator color={colors.primary} /> : <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '600' }}>{t('loadOlder')}</Text>}
            </Pressable>
          ) : undefined
        }
        ListEmptyComponent={
          searchActive ? (
            <EmptyState icon="search-outline" title={t('noMessageResults')} />
          ) : (
            <EmptyState icon="chatbubbles-outline" title={t('emptyChat')} />
          )
        }
        renderItem={({ item, index }) => {
          const previous = index > 0 ? visibleMessages[index - 1] : undefined;
          const showDay = !searchActive && (!previous || !isSameCalendarDay(previous.createdAt, item.createdAt));
          return (
            <View>
              {showDay ? (
                <View style={{ alignItems: 'center', marginVertical: spacing.sm }}>
                  <Text style={{ color: colors.textMuted, fontSize: 12, backgroundColor: colors.chip, paddingHorizontal: spacing.md, paddingVertical: 3, borderRadius: radius.pill, overflow: 'hidden' }}>
                    {formatDayLabel(item.createdAt, language, t('today'), t('yesterday'))}
                  </Text>
                </View>
              ) : null}
              <MessageBubble
                message={item}
                chat={chat}
                myId={myId}
                isGroup={isGroup}
                onLongPress={(message) => {
                  if (message.deletedAt && !message.id.startsWith('local:')) return;
                  setSelected(message);
                  setSelectedAt(Date.now());
                  setSheet('actions');
                }}
                onOpenMedia={(message) => {
                  const media = message.payload.media;
                  if (media) navigation.navigate('ImageViewer', { mediaId: media.mediaId, mime: media.mime, name: media.name, width: media.width, height: media.height });
                }}
                onRetry={(entry) => void retryOutboxItem(entry.id)}
                onDiscard={(entry) => void discardOutboxItem(entry.id)}
                onToggleReaction={(message, emoji) => void toggleReaction(message, emoji)}
                onPressReply={jumpToMessage}
              />
            </View>
          );
        }}
      />

      {toast ? (
        <View style={{ position: 'absolute', bottom: 92, alignSelf: 'center', backgroundColor: colors.text, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill }}>
          <Text style={{ color: colors.background, fontSize: 13, fontWeight: '600' }}>{toast}</Text>
        </View>
      ) : null}

      {/* Reply / edit bar */}
      {replyTo || editing ? (
        <View style={{ flexDirection: theme.row, alignItems: 'center', backgroundColor: colors.surface, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}>
          <View style={{ width: 3, backgroundColor: colors.primary, borderRadius: 2, marginEnd: spacing.sm, alignSelf: 'stretch' }} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700', textAlign: theme.textAlign }}>{editing ? t('editMessage') : `${t('replyTo', { name: replyTo?.senderId === myId ? t('replyToSelf') : replyTo?.sender?.name ?? t('unknown') })}`}</Text>
            <Text numberOfLines={1} style={{ color: colors.textMuted, fontSize: 13, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
              {editing ? editing.payload.text ?? '' : previewText(replyTo ? { type: replyTo.type, text: replyTo.payload.text, deleted: Boolean(replyTo.deletedAt) } : null, labels)}
            </Text>
          </View>
          <IconButton
            name="close"
            onPress={() => {
              setReplyTo(null);
              setEditing(null);
              if (editing) setText('');
            }}
            accessibilityLabel={t('close')}
          />
        </View>
      ) : null}

      {/* Composer */}
      {recording ? (
        <View style={{ flexDirection: theme.row, alignItems: 'center', backgroundColor: colors.surface, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.danger, marginEnd: spacing.sm }} />
          <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600', marginEnd: spacing.sm }}>{t('recording', { time: formatDuration(recorderState.durationMillis ?? 0) })}</Text>
          <Text style={{ flex: 1, color: colors.textMuted, fontSize: 13, textAlign: theme.textAlign }}>{t('releaseToSend')}</Text>
          <Pressable
            onPress={() => {
              cancelRecordingRef.current = true;
            }}
            onPressOut={() => void finishRecording()}
            style={{ padding: spacing.sm }}
          >
            <Ionicons name="trash-outline" size={22} color={colors.danger} />
          </Pressable>
        </View>
      ) : (
        <View style={{ flexDirection: theme.row, alignItems: 'flex-end', backgroundColor: colors.surface, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}>
          <IconButton testID="composer-attach" name="add" onPress={() => setSheet('attach')} disabled={Boolean(upload)} accessibilityLabel={t('attachments')} />
          <View style={{ flex: 1, backgroundColor: colors.inputBg, borderRadius: radius.xl, paddingHorizontal: spacing.md, borderWidth: 1, borderColor: colors.border, minHeight: 42, justifyContent: 'center' }}>
            {upload ? (
              <View style={{ flexDirection: theme.row, alignItems: 'center', paddingVertical: spacing.sm }}>
                <ActivityIndicator size="small" color={colors.primary} style={{ marginEnd: spacing.sm }} />
                <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 14, textAlign: theme.textAlign }}>
                  {upload.progress > 0 && upload.progress < 1 ? t('uploading', { percent: Math.round(upload.progress * 100) }) : `${upload.label} · ${t('sendingMedia')}`}
                </Text>
              </View>
            ) : (
              <TextInput
                testID="message-input"
                value={text}
                onChangeText={(value) => {
                  setText(value);
                  if (!editing && value.length > 0) notifyTyping();
                }}
                placeholder={t('messageHint')}
                placeholderTextColor={colors.textMuted}
                multiline
                maxLength={LIMITS.MESSAGE_TEXT_MAX}
                style={{ color: colors.text, fontSize: 16, maxHeight: 120, paddingVertical: spacing.sm, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}
              />
            )}
          </View>
          {upload ? null : text.trim().length > 0 ? (
            <IconButton testID="composer-send" name={editing ? 'checkmark-circle' : 'send'} color={colors.primary} size={28} onPress={() => void submitText()} disabled={sending} accessibilityLabel={editing ? t('save') : t('send')} />
          ) : (
            <>
              <IconButton name="happy-outline" onPress={() => setSheet('emoji')} accessibilityLabel={t('emoji')} />
              <IconButton name="albums-outline" onPress={() => setSheet('sticker')} accessibilityLabel={t('stickers')} />
              <Pressable
                onPressIn={() => void startRecording()}
                onPressOut={() => void finishRecording()}
                accessibilityRole="button"
                accessibilityLabel={t('holdToRecord')}
                style={{ padding: spacing.sm }}
              >
                <Ionicons name="mic-outline" size={24} color={colors.primary} />
              </Pressable>
            </>
          )}
        </View>
      )}

      {/* ------------------------------ Sheets ------------------------------ */}

      <BottomSheet visible={sheet === 'attach'} onClose={closeSheet} title={t('attachments')}>
        <SheetOption icon="images-outline" label={t('photoLibrary')} onPress={() => void choosePhoto('library')} />
        <SheetOption icon="camera-outline" label={t('camera')} onPress={() => void choosePhoto('camera')} />
        <SheetOption icon="videocam-outline" label={`${t('video')} · ${t('photoLibrary')}`} onPress={() => void chooseVideo('library')} />
        <SheetOption icon="recording-outline" label={`${t('video')} · ${t('camera')}`} onPress={() => void chooseVideo('camera')} />
        <SheetOption icon="document-attach-outline" label={t('documentPick')} onPress={() => void chooseDocument()} />
        <SheetOption icon="location-outline" label={t('shareLocation')} onPress={() => void shareLocation()} />
        <SheetOption icon="person-circle-outline" label={t('shareContact')} onPress={() => void openContactPicker()} />
      </BottomSheet>

      <BottomSheet visible={sheet === 'contact'} onClose={closeSheet} title={t('chooseContact')} fullHeight>
        {contactsLoading ? (
          <LoadingView />
        ) : deviceContacts.length === 0 ? (
          <EmptyState icon="people-outline" title={t('noContacts')} text={t('noContactsForShare')} />
        ) : (
          <FlatList
            data={deviceContacts}
            keyExtractor={(item, index) => `${item.phone}-${index}`}
            renderItem={({ item }) => (
              <SheetOption
                icon="person-outline"
                label={`${item.name}  ·  ${item.phone}`}
                onPress={() => {
                  closeSheet();
                  void sendPayload(chatId, 'CONTACT', { contact: { name: item.name, phone: item.phone } }).catch((caught: unknown) => alertError(caught, t('errorGeneric')));
                }}
              />
            )}
          />
        )}
      </BottomSheet>

      <BottomSheet visible={sheet === 'emoji'} onClose={closeSheet} fullHeight>
        <EmojiPicker
          onSelect={(emoji) => {
            setText((value) => value + emoji);
            if (!editing) notifyTyping();
          }}
        />
      </BottomSheet>

      <BottomSheet visible={sheet === 'sticker'} onClose={closeSheet} fullHeight>
        <StickerPicker
          visible={sheet === 'sticker'}
          onPickEmoji={(emoji) => {
            setText((value) => value + emoji);
            if (!editing) notifyTyping();
            closeSheet();
          }}
          onPickSticker={(sticker: StickerDTO) => {
            closeSheet();
            void sendPayload(chatId, 'STICKER', { sticker: { stickerId: sticker.id } }).catch((caught: unknown) => alertError(caught, t('errorGeneric')));
          }}
          onPickGif={(gif: GifDTO) => {
            closeSheet();
            void (async () => {
              setUpload({ label: 'GIF', progress: 0 });
              try {
                const file = await File.downloadFileAsync(gif.mediaUrl, new File(Paths.cache, `gif-${Date.now()}.gif`));
                await sendPicked('IMAGE', { uri: file.uri, name: `gif-${Date.now()}.gif`, type: 'image/gif', width: gif.width, height: gif.height });
              } catch (caught) {
                setUpload(null);
                alertError(caught, t('errorGeneric'));
              }
            })();
          }}
        />
      </BottomSheet>

      <BottomSheet visible={sheet === 'actions' && selected !== null} onClose={() => setSheet('none')} title={selected && !selected.deletedAt ? previewText({ type: selected.type, text: selected.payload.text, deleted: false }, labels) || labels.sticker : t('msgDeleted')}>
        {selected ? (
          <View>
            {!selected.deletedAt && !selected.id.startsWith('local:') ? (
              <View style={{ flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
                {QUICK_REACTIONS.map((emoji) => (
                  <Pressable
                    key={emoji}
                    onPress={() => {
                      closeSheet();
                      void toggleReaction(selected, emoji);
                    }}
                    style={({ pressed }) => ({ width: 46, height: 46, borderRadius: 23, backgroundColor: colors.chip, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
                  >
                    <Text style={{ fontSize: 24 }}>{emoji}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            {!selected.id.startsWith('local:') ? <SheetOption icon="arrow-undo-outline" label={t('reply')} onPress={() => startReply(selected)} /> : null}
            {selected.payload.text && !selected.deletedAt ? <SheetOption icon="copy-outline" label={t('copy')} onPress={() => void copyMessage(selected)} /> : null}
            {!selected.id.startsWith('local:') ? <SheetOption icon="arrow-redo-outline" label={t('forward')} onPress={() => openForward(selected)} /> : null}
            {selected.senderId === myId && selected.type === 'TEXT' && !selected.deletedAt && !selected.id.startsWith('local:') && selectedAt - new Date(selected.createdAt).getTime() < LIMITS.EDIT_WINDOW_MS ? (
              <SheetOption icon="create-outline" label={t('editMessage')} onPress={() => startEdit(selected)} />
            ) : null}
            {!selected.id.startsWith('local:') && !selected.deletedAt ? (
              <SheetOption icon={selected.starred ? 'star' : 'star-outline'} label={selected.starred ? t('unstar') : t('star')} onPress={() => void toggleStar(selected)} />
            ) : null}
            {!selected.id.startsWith('local:') ? <SheetOption icon="trash-outline" label={t('deleteForMe')} destructive onPress={() => void deleteMessage(selected, 'me')} /> : null}
            {selected.senderId === myId && !selected.deletedAt && !selected.id.startsWith('local:') ? (
              <SheetOption
                icon="trash"
                label={t('deleteForEveryone')}
                destructive
                onPress={() => {
                  closeSheet();
                  Alert.alert(t('deleteForEveryone'), t('deleteMessageConfirm'), [
                    { text: t('cancel'), style: 'cancel' },
                    { text: t('delete'), style: 'destructive', onPress: () => void deleteMessage(selected, 'everyone') },
                  ]);
                }}
              />
            ) : null}
            {selected.id.startsWith('local:') ? (
              <SheetOption
                icon="close-outline"
                label={t('discardMedia')}
                onPress={() => {
                  closeSheet();
                  void discardOutboxItem(selected.clientId);
                }}
              />
            ) : null}
          </View>
        ) : null}
      </BottomSheet>

      <BottomSheet visible={sheet === 'forward'} onClose={closeSheet} title={t('forwardTo')} fullHeight>
        {forwardChats.length === 0 ? (
          <EmptyState icon="albums-outline" title={t('noChatsToForward')} />
        ) : (
          <View style={{ flex: 1 }}>
            <FlatList
              data={forwardChats}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => {
                const info = chatDisplay(item, myId || null, { deletedUser: t('deletedUser'), unknown: t('unknown') });
                const checked = forwardIds.includes(item.id);
                return (
                  <Pressable
                    onPress={() => setForwardIds((current) => (checked ? current.filter((id) => id !== item.id) : [...current, item.id]))}
                    style={({ pressed }) => ({ flexDirection: theme.row, alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: pressed ? colors.surfaceAlt : 'transparent' })}
                  >
                    <Avatar name={info.avatarName} avatarMediaId={info.avatarMediaId} id={info.peerId ?? item.id} size={42} />
                    <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 15, fontWeight: '600', marginHorizontal: spacing.md, textAlign: theme.textAlign, writingDirection: theme.writingDirection }}>
                      {info.title}
                    </Text>
                    <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={24} color={checked ? colors.primary : colors.textMuted} />
                  </Pressable>
                );
              }}
            />
            <View style={{ padding: spacing.lg }}>
              <Button title={t('forwardCount', { count: forwardIds.length })} onPress={() => void submitForward()} disabled={forwardIds.length === 0} />
            </View>
          </View>
        )}
      </BottomSheet>

      <BottomSheet visible={sheet === 'more'} onClose={closeSheet}>
        <SheetOption
          icon="search-outline"
          label={t('search')}
          onPress={() => {
            closeSheet();
            setSearchOpen(true);
          }}
        />
        <SheetOption
          icon="images-outline"
          label={t('mediaGallery')}
          onPress={() => {
            closeSheet();
            navigation.navigate('MediaGallery', { chatId });
          }}
        />
        <SheetOption icon={chat.isMuted ? 'notifications-outline' : 'notifications-off-outline'} label={chat.isMuted ? t('unmuteChat') : t('muteChat')} onPress={() => void toggleMute()} />
        {isGroup ? (
          <SheetOption
            icon="people-outline"
            label={t('groupInfo')}
            onPress={() => {
              closeSheet();
              navigation.navigate('GroupInfo', { chatId });
            }}
          />
        ) : null}
        {!isGroup && display.peerId ? <SheetOption icon={peerProfile?.isBlocked ? 'lock-open-outline' : 'ban-outline'} label={peerProfile?.isBlocked ? t('unblock') : t('blockUser')} onPress={() => void toggleBlock()} /> : null}
        {!isGroup && display.peerId ? (
          <SheetOption
            icon="flag-outline"
            label={t('reportUser')}
            destructive
            onPress={() => {
              closeSheet();
              Alert.alert(t('reportUser'), t('reportConfirm', { name: display.title }), [
                { text: t('cancel'), style: 'cancel' },
                {
                  text: t('confirm'),
                  onPress: () => {
                    setSheet('report');
                  },
                },
              ]);
            }}
          />
        ) : null}
      </BottomSheet>

      <BottomSheet visible={sheet === 'report'} onClose={closeSheet} title={t('reportUser')}>
        {(
          [
            ['spam', 'reportSpam'],
            ['abuse', 'reportAbuse'],
            ['scam', 'reportScam'],
            ['impersonation', 'reportImpersonation'],
            ['inappropriate', 'reportInappropriate'],
            ['other', 'reportOther'],
          ] as [ReportReason, 'reportSpam' | 'reportAbuse' | 'reportScam' | 'reportImpersonation' | 'reportInappropriate' | 'reportOther'][]
        ).map(([reason, key]) => (
          <SheetOption key={reason} icon="flag-outline" label={t(key)} onPress={() => void submitReport(reason)} />
        ))}
      </BottomSheet>
    </KeyboardAvoidingView>
  );
}

/** True when the text consists only of emoji (sent as one large emoji). */
function onlyEmoji(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 12) return false;
  if (/[\p{L}\p{N}]/u.test(trimmed)) return false;
  return /\p{Extended_Pictographic}/u.test(trimmed);
}

export type { UserSummary, AppColors };
