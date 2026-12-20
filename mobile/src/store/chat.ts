import { create } from 'zustand';
import { AppState } from 'react-native';
import {
  LIMITS,
  type ChatDTO,
  type DeletedMessageUpdate,
  type MessageDTO,
  type MessagePayload,
  type MessageType,
  type MessageUpdatedEvent,
  type PresenceUpdate,
  type ReceiptUpdate,
  type TypingUpdate,
  type UserDTO,
} from '@chat/shared';
import { chatsApi } from '../api/endpoints';
import { isApiError } from '../api/client';
import * as db from '../db';
import {
  applyDeleted,
  applyReceipt,
  mergeMessages,
  randomClientId,
  removeMessage,
  sortChats,
  trimHistory,
  upsertMessage,
  validateOutgoingText,
} from '../utils/messages';
import type { OutboxItem, PresenceInfo } from './types';
import { useAuthStore } from './auth';

interface PaginationState {
  nextCursor: string | null;
  hasMore: boolean;
  loadingOlder: boolean;
}

export interface ChatState {
  meId: string | null;
  chats: ChatDTO[];
  chatsLoaded: boolean;
  messagesByChat: Record<string, MessageDTO[]>;
  pagination: Record<string, PaginationState>;
  /** userId -> expiry timestamp (ms) until which the user counts as typing. */
  typingByChat: Record<string, Record<string, number>>;
  presence: Record<string, PresenceInfo>;
  activeChatId: string | null;
  outbox: OutboxItem[];

  setMe: (id: string | null) => void;
  setActiveChat: (chatId: string | null) => void;
  loadChats: () => Promise<void>;
  refreshChats: () => Promise<void>;
  upsertChat: (chat: ChatDTO) => void;
  patchChatLocal: (chatId: string, patch: Partial<ChatDTO>) => void;
  removeChatLocal: (chatId: string) => void;
  openChat: (chatId: string) => Promise<void>;
  loadOlder: (chatId: string) => Promise<void>;
  sendText: (chatId: string, text: string, replyToId?: string | null) => Promise<boolean>;
  sendPayload: (chatId: string, type: MessageType, payload: MessagePayload, replyToId?: string | null) => Promise<void>;
  retryOutboxItem: (clientId: string) => Promise<void>;
  discardOutboxItem: (clientId: string) => Promise<void>;
  flushOutbox: () => Promise<void>;
  markRead: (chatId: string) => Promise<void>;
  updateMessageLocal: (chatId: string, messageId: string, patch: Partial<MessageDTO>) => void;
  removeMessageLocal: (chatId: string, messageId: string) => void;
  receiveMessage: (message: MessageDTO) => void;
  receiveMessageUpdated: (event: MessageUpdatedEvent) => void;
  receiveMessageDeleted: (event: DeletedMessageUpdate & { deletedBy: string }) => void;
  receiveReceipt: (event: ReceiptUpdate) => void;
  receiveTyping: (event: TypingUpdate) => void;
  receivePresence: (event: PresenceUpdate) => void;
  receiveChatRemoved: (chatId: string, userId: string) => void;
  updateUserSummary: (user: UserDTO) => void;
  reset: () => void;
}

function updateChatInList(chats: ChatDTO[], chatId: string, patch: (chat: ChatDTO) => ChatDTO): ChatDTO[] {
  let changed = false;
  const next = chats.map((chat) => {
    if (chat.id !== chatId) return chat;
    const updated = patch(chat);
    if (updated !== chat) changed = true;
    return updated;
  });
  return changed ? next : chats;
}

function byNewestUpdated(chats: ChatDTO[]): ChatDTO[] {
  return chats.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
}

function previewFromMessage(message: MessageDTO) {
  return {
    id: message.id,
    senderId: message.senderId,
    senderName: message.sender?.name,
    type: message.type,
    text: message.payload.text,
    deleted: Boolean(message.deletedAt),
  };
}

const initialData = {
  meId: null as string | null,
  chats: [] as ChatDTO[],
  chatsLoaded: false,
  messagesByChat: {} as Record<string, MessageDTO[]>,
  pagination: {} as Record<string, PaginationState>,
  typingByChat: {} as Record<string, Record<string, number>>,
  presence: {} as Record<string, PresenceInfo>,
  activeChatId: null as string | null,
  outbox: [] as OutboxItem[],
};

let flushing = false;
let flushRequested = false;

export const useChatStore = create<ChatState>((set, get) => {
  /** Send every pending outbox item. Items rejected by the server stay failed; network errors stop the loop. */
  const runFlush = async (): Promise<void> => {
    if (flushing) {
      flushRequested = true;
      return;
    }
    flushing = true;
    try {
      do {
        flushRequested = false;
        const pending = get().outbox.filter((item) => item.error === null);
        for (const item of pending) {
          const latest = get().outbox.find((entry) => entry.id === item.id);
          if (!latest || latest.error !== null) continue;
          try {
            const { message } = await chatsApi.sendMessage(item.chatId, {
              clientId: item.clientId,
              type: item.type,
              payload: item.payload,
              replyToId: item.replyToId,
            });
            await db.removeOutboxItem(item.id).catch(() => undefined);
            const localId = `local:${item.clientId}`;
            set((state) => {
              const existing = state.messagesByChat[item.chatId];
              const messagesByChat = existing
                ? { ...state.messagesByChat, [item.chatId]: trimHistory(upsertMessage(existing.filter((m) => m.id !== localId), message)) }
                : state.messagesByChat;
              const chats = updateChatInList(state.chats, item.chatId, (chat) =>
                chat.lastMessage && chat.lastMessage.id === localId ? { ...chat, lastMessage: message, updatedAt: message.createdAt } : chat,
              );
              return { outbox: state.outbox.filter((entry) => entry.id !== item.id), messagesByChat, chats };
            });
            await db.upsertCachedMessage(message).catch(() => undefined);
            const chatAfter = get().chats.find((c) => c.id === item.chatId);
            if (chatAfter) void db.upsertCachedChat(chatAfter).catch(() => undefined);
          } catch (error) {
            if (isApiError(error) && (error.isOffline || error.status === 401 || error.status === 429 || error.status >= 500)) {
              // Transient problem: keep the item pending and try again later.
              return;
            }
            const code = isApiError(error) ? error.code : 'INTERNAL_ERROR';
            const failed: OutboxItem = { ...latest, error: code };
            set((state) => ({ outbox: state.outbox.map((entry) => (entry.id === item.id ? failed : entry)) }));
            await db.saveOutboxItem(failed).catch(() => undefined);
          }
        }
      } while (flushRequested && get().outbox.some((item) => item.error === null));
    } finally {
      flushing = false;
    }
  };

  return {
    ...initialData,

    setMe: (id) => set({ meId: id }),

    setActiveChat: (chatId) => set({ activeChatId: chatId }),

    loadChats: async () => {
      try {
        const cached = await db.loadCachedChats();
        if (cached.length > 0 && get().chats.length === 0) set({ chats: sortChats(cached) });
      } catch {
        // ignore cache problems
      }
      await get().refreshChats();
    },

    refreshChats: async () => {
      try {
        const [active, archived] = await Promise.all([chatsApi.list('all'), chatsApi.list('archived')]);
        const map = new Map<string, ChatDTO>();
        for (const chat of [...active.chats, ...archived.chats]) map.set(chat.id, chat);
        const openChatId = get().activeChatId;
        const pendingChatIds = new Set(get().outbox.map((item) => item.chatId));
        const merged = sortChats(
          Array.from(map.values()).map((chat) => {
            let next = chat;
            if (openChatId === chat.id && chat.unreadCount > 0) next = { ...next, unreadCount: 0 };
            // Keep the optimistic preview while a message is still in the outbox.
            const local = pendingChatIds.has(chat.id) ? get().chats.find((c) => c.id === chat.id)?.lastMessage : null;
            if (local && local.id.startsWith('local:') && (!next.lastMessage || local.createdAt > next.lastMessage.createdAt)) {
              next = { ...next, lastMessage: local, updatedAt: local.createdAt };
            }
            return next;
          }),
        );
        set({ chats: merged, chatsLoaded: true });
        await db.cacheChats(merged).catch(() => undefined);
      } catch {
        // offline: cached chats remain visible
      }
    },

    upsertChat: (chat) => {
      set((state) => {
        const exists = state.chats.some((c) => c.id === chat.id);
        const openChatId = state.activeChatId;
        const nextChat = openChatId === chat.id ? { ...chat, unreadCount: 0 } : chat;
        const chats = exists ? state.chats.map((c) => (c.id === chat.id ? nextChat : c)) : [...state.chats, nextChat];
        return { chats: sortChats(chats) };
      });
      const stored = get().chats.find((c) => c.id === chat.id);
      if (stored) void db.upsertCachedChat(stored).catch(() => undefined);
    },

    patchChatLocal: (chatId, patch) => {
      set((state) => ({ chats: updateChatInList(state.chats, chatId, (chat) => ({ ...chat, ...patch })) }));
      const stored = get().chats.find((c) => c.id === chatId);
      if (stored) void db.upsertCachedChat(stored).catch(() => undefined);
    },

    removeChatLocal: (chatId) => {
      set((state) => {
        const messagesByChat = { ...state.messagesByChat };
        delete messagesByChat[chatId];
        return { chats: state.chats.filter((c) => c.id !== chatId), messagesByChat, activeChatId: state.activeChatId === chatId ? null : state.activeChatId };
      });
      void db.removeCachedChat(chatId).catch(() => undefined);
      void db.deleteCachedMessagesForChat(chatId).catch(() => undefined);
    },

    openChat: async (chatId) => {
      set({ activeChatId: chatId });
      if (!get().messagesByChat[chatId]) {
        let cached: MessageDTO[] = [];
        try {
          cached = await db.loadCachedMessages(chatId);
        } catch {
          cached = [];
        }
        set((state) => ({
          messagesByChat: { ...state.messagesByChat, [chatId]: state.messagesByChat[chatId] ?? cached },
        }));
      }
      // Refresh chat metadata (members, roles) in the background.
      void chatsApi
        .get(chatId)
        .then(({ chat }) => get().upsertChat(chat))
        .catch(() => undefined);
      try {
        const page = await chatsApi.messages(chatId, null, LIMITS.MESSAGE_PAGE_SIZE);
        const items = page.items.slice().reverse();
        set((state) => {
          const existing = state.messagesByChat[chatId] ?? [];
          // Drop reconciliation: server list is authoritative for overlapping ids, pending outbox stays.
          const pendingClientIds = new Set(state.outbox.filter((o) => o.chatId === chatId).map((o) => o.clientId));
          const merged = mergeMessages(
            existing.filter((m) => !m.id.startsWith('local:') || (pendingClientIds.has(m.clientId) && !items.some((item) => item.clientId === m.clientId))),
            items,
          );
          return {
            messagesByChat: { ...state.messagesByChat, [chatId]: trimHistory(merged) },
            pagination: { ...state.pagination, [chatId]: { nextCursor: page.nextCursor, hasMore: page.hasMore, loadingOlder: false } },
          };
        });
        void db.upsertCachedMessages(items).catch(() => undefined);
      } catch {
        // Offline or server error: cached messages remain visible.
      }
      await get().markRead(chatId);
    },

    loadOlder: async (chatId) => {
      const page = get().pagination[chatId];
      if (!page || !page.hasMore || !page.nextCursor || page.loadingOlder) return;
      set((state) => ({ pagination: { ...state.pagination, [chatId]: { ...page, loadingOlder: true } } }));
      try {
        const result = await chatsApi.messages(chatId, page.nextCursor, LIMITS.MESSAGE_PAGE_SIZE);
        const items = result.items.slice().reverse();
        set((state) => ({
          messagesByChat: { ...state.messagesByChat, [chatId]: mergeMessages(state.messagesByChat[chatId] ?? [], items) },
          pagination: { ...state.pagination, [chatId]: { nextCursor: result.nextCursor, hasMore: result.hasMore, loadingOlder: false } },
        }));
        void db.upsertCachedMessages(items).catch(() => undefined);
      } catch {
        set((state) => ({ pagination: { ...state.pagination, [chatId]: { ...page, loadingOlder: false } } }));
      }
    },

    sendText: async (chatId, text, replyToId = null) => {
      const checked = validateOutgoingText(text, LIMITS.MESSAGE_TEXT_MAX);
      if (!checked.ok) return false;
      await get().sendPayload(chatId, 'TEXT', { text: checked.text }, replyToId);
      return true;
    },

    sendPayload: async (chatId, type, payload, replyToId = null) => {
      const me = useAuthStore.getState().user;
      if (!me) return;
      const clientId = randomClientId('m');
      const localId = `local:${clientId}`;
      const createdAt = new Date().toISOString();
      const replySource = replyToId ? (get().messagesByChat[chatId] ?? []).find((m) => m.id === replyToId) : undefined;
      const local: MessageDTO = {
        id: localId,
        chatId,
        senderId: me.id,
        clientId,
        type,
        payload,
        replyToId,
        replyTo: replySource ? previewFromMessage(replySource) : null,
        forwardedFromId: null,
        createdAt,
        editedAt: null,
        deletedAt: null,
        sender: { id: me.id, name: me.name, avatarMediaId: me.avatarMediaId },
        reactions: [],
        deliveredTo: [],
        readBy: [],
      };
      const item: OutboxItem = { id: clientId, clientId, chatId, type, payload, replyToId, createdAt, error: null };
      let updatedChat: ChatDTO | undefined;
      set((state) => {
        const existing = state.messagesByChat[chatId];
        const messagesByChat = existing ? { ...state.messagesByChat, [chatId]: trimHistory(upsertMessage(existing, local)) } : state.messagesByChat;
        const chats = updateChatInList(state.chats, chatId, (chat) => {
          updatedChat = { ...chat, lastMessage: local, updatedAt: createdAt };
          return updatedChat;
        });
        return { messagesByChat, chats, outbox: [...state.outbox, item] };
      });
      await Promise.all([
        db.upsertCachedMessage(local).catch(() => undefined),
        db.saveOutboxItem(item).catch(() => undefined),
        updatedChat ? db.upsertCachedChat(updatedChat).catch(() => undefined) : Promise.resolve(),
      ]);
      void get().flushOutbox();
    },

    retryOutboxItem: async (clientId) => {
      let updated: OutboxItem | undefined;
      set((state) => ({
        outbox: state.outbox.map((item) => {
          if (item.id !== clientId) return item;
          updated = { ...item, error: null };
          return updated;
        }),
      }));
      if (updated) await db.saveOutboxItem(updated).catch(() => undefined);
      await get().flushOutbox();
    },

    discardOutboxItem: async (clientId) => {
      const item = get().outbox.find((entry) => entry.id === clientId);
      const localId = `local:${clientId}`;
      await db.removeOutboxItem(clientId).catch(() => undefined);
      await db.deleteCachedMessage(localId).catch(() => undefined);
      set((state) => {
        const messagesByChat = { ...state.messagesByChat };
        if (item && messagesByChat[item.chatId]) {
          messagesByChat[item.chatId] = removeMessage(messagesByChat[item.chatId] ?? [], localId);
        }
        const chats = item
          ? updateChatInList(state.chats, item.chatId, (chat) => {
              if (chat.lastMessage?.id !== localId) return chat;
              const list = (messagesByChat[item.chatId] ?? []).filter((m) => !m.id.startsWith('local:'));
              const previous = list[list.length - 1] ?? null;
              return { ...chat, lastMessage: previous, updatedAt: previous ? previous.createdAt : chat.updatedAt };
            })
          : state.chats;
        return { outbox: state.outbox.filter((entry) => entry.id !== clientId), messagesByChat, chats };
      });
    },

    flushOutbox: runFlush,

    markRead: async (chatId) => {
      const me = useAuthStore.getState().user;
      if (!me) return;
      const list = get().messagesByChat[chatId] ?? [];
      const ids = list.filter((m) => m.senderId !== me.id && !m.id.startsWith('local:') && !m.readBy.includes(me.id)).map((m) => m.id);
      const chat = get().chats.find((c) => c.id === chatId);
      if (chat && chat.unreadCount > 0) {
        const cleared = { ...chat, unreadCount: 0 };
        set((state) => ({ chats: updateChatInList(state.chats, chatId, (c) => ({ ...c, unreadCount: 0 })) }));
        void db.upsertCachedChat(cleared).catch(() => undefined);
      }
      if (ids.length === 0) return;
      try {
        await chatsApi.read(chatId, ids);
      } catch {
        // will be retried the next time the chat is opened
      }
    },

    updateMessageLocal: (chatId, messageId, patch) => {
      let updated: MessageDTO | undefined;
      set((state) => {
        const list = state.messagesByChat[chatId];
        if (!list) return state;
        const next = list.map((m) => {
          if (m.id !== messageId) return m;
          updated = { ...m, ...patch };
          return updated;
        });
        const chats = updateChatInList(state.chats, chatId, (chat) => (chat.lastMessage?.id === messageId && updated ? { ...chat, lastMessage: updated } : chat));
        return { messagesByChat: { ...state.messagesByChat, [chatId]: next }, chats };
      });
      if (updated) void db.upsertCachedMessage(updated).catch(() => undefined);
    },

    removeMessageLocal: (chatId, messageId) => {
      set((state) => {
        const list = state.messagesByChat[chatId];
        if (!list) return state;
        return { messagesByChat: { ...state.messagesByChat, [chatId]: removeMessage(list, messageId) } };
      });
      void db.deleteCachedMessage(messageId).catch(() => undefined);
    },

    receiveMessage: (message) => {
      const me = useAuthStore.getState().user;
      const fromMe = message.senderId === me?.id;
      const isOpen = get().activeChatId === message.chatId && AppState.currentState === 'active';
      const knownChat = get().chats.some((c) => c.id === message.chatId);
      const localId = `local:${message.clientId}`;

      set((state) => {
        let messagesByChat = state.messagesByChat;
        const existing = state.messagesByChat[message.chatId];
        if (existing) {
          messagesByChat = { ...state.messagesByChat, [message.chatId]: trimHistory(upsertMessage(existing.filter((m) => m.id !== localId), message)) };
        }
        const chats = updateChatInList(state.chats, message.chatId, (chat) => {
          const alreadyCounted = fromMe || chat.lastMessage?.id === message.id || existing?.some((m) => m.id === message.id) === true;
          const optimistic = chat.lastMessage?.id === localId;
          const unreadCount = alreadyCounted || optimistic ? chat.unreadCount : isOpen ? chat.unreadCount : chat.unreadCount + 1;
          return {
            ...chat,
            lastMessage: message,
            updatedAt: message.createdAt > chat.updatedAt ? message.createdAt : chat.updatedAt,
            unreadCount,
          };
        });
        return { messagesByChat, chats };
      });
      void db.upsertCachedMessage(message).catch(() => undefined);
      const storedChat = get().chats.find((c) => c.id === message.chatId);
      if (storedChat && storedChat.lastMessage?.id === message.id) void db.upsertCachedChat(storedChat).catch(() => undefined);
      if (!knownChat) void get().refreshChats();
      if (fromMe) return;
      if (isOpen) void get().markRead(message.chatId);
      else if (!message.id.startsWith('local:')) void chatsApi.delivered(message.chatId, [message.id]).catch(() => undefined);
    },

    receiveMessageUpdated: (event) => {
      const me = useAuthStore.getState().user;
      if (event.onlyForUserId && event.onlyForUserId !== me?.id) return;
      const { chatId, message } = event;
      set((state) => {
        const existing = state.messagesByChat[chatId];
        const messagesByChat = existing
          ? { ...state.messagesByChat, [chatId]: upsertMessage(existing, message) }
          : state.messagesByChat;
        const chats = updateChatInList(state.chats, chatId, (chat) => (chat.lastMessage?.id === message.id ? { ...chat, lastMessage: message } : chat));
        return { messagesByChat, chats };
      });
      void db.upsertCachedMessage(message).catch(() => undefined);
      const storedChat = get().chats.find((c) => c.id === chatId);
      if (storedChat && storedChat.lastMessage?.id === message.id) void db.upsertCachedChat(storedChat).catch(() => undefined);
    },

    receiveMessageDeleted: (event) => {
      const me = useAuthStore.getState().user;
      const { chatId, messageId, deletedForEveryone, deletedBy } = event;
      if (!deletedForEveryone && deletedBy !== me?.id) return;
      let tombstone: MessageDTO | undefined;
      set((state) => {
        const existing = state.messagesByChat[chatId];
        const messagesByChat = existing ? { ...state.messagesByChat, [chatId]: applyDeleted(existing, messageId, deletedForEveryone) } : state.messagesByChat;
        const chats = updateChatInList(state.chats, chatId, (chat) => {
          if (chat.lastMessage?.id !== messageId) return chat;
          if (!deletedForEveryone) {
            const list = messagesByChat[chatId] ?? [];
            const previous = list[list.length - 1] ?? null;
            return { ...chat, lastMessage: previous, updatedAt: previous ? previous.createdAt : chat.updatedAt };
          }
          tombstone = { ...chat.lastMessage, payload: {}, deletedAt: new Date().toISOString(), reactions: [], replyTo: null };
          return { ...chat, lastMessage: tombstone };
        });
        return { messagesByChat, chats };
      });
      if (!deletedForEveryone) {
        void db.deleteCachedMessage(messageId).catch(() => undefined);
      } else if (tombstone) {
        void db.upsertCachedMessage(tombstone).catch(() => undefined);
      } else {
        // The message is not the last one; rewrite the cached row from memory when possible.
        const list = get().messagesByChat[chatId] ?? [];
        const updated = list.find((m) => m.id === messageId);
        if (updated) void db.upsertCachedMessage(updated).catch(() => undefined);
      }
    },

    receiveReceipt: (event) => {
      set((state) => {
        const existing = state.messagesByChat[event.chatId];
        if (!existing) return state;
        return {
          messagesByChat: {
            ...state.messagesByChat,
            [event.chatId]: applyReceipt(existing, event.messageIds, event.userId, event.status),
          },
        };
      });
    },

    receiveTyping: (event) => {
      const me = useAuthStore.getState().user;
      if (event.userId === me?.id) return;
      set((state) => {
        const current = { ...(state.typingByChat[event.chatId] ?? {}) };
        if (event.isTyping) current[event.userId] = Date.now() + 6000;
        else delete current[event.userId];
        return { typingByChat: { ...state.typingByChat, [event.chatId]: current } };
      });
    },

    receivePresence: (event) => {
      set((state) => ({
        presence: { ...state.presence, [event.userId]: { online: event.online, lastSeenAt: event.lastSeenAt, visible: event.visible } },
      }));
    },

    receiveChatRemoved: (chatId, userId) => {
      const me = useAuthStore.getState().user;
      if (userId === me?.id) {
        get().removeChatLocal(chatId);
        return;
      }
      // Another member left or was removed: refresh this chat to update the member list.
      void chatsApi
        .get(chatId)
        .then(({ chat }) => get().upsertChat(chat))
        .catch(() => undefined);
    },

    updateUserSummary: (user) => {
      const summary = { id: user.id, name: user.name, avatarMediaId: user.avatarMediaId };
      const patchMessage = (m: MessageDTO): MessageDTO => (m.senderId === user.id && m.sender ? { ...m, sender: { ...m.sender, name: user.name, avatarMediaId: user.avatarMediaId } } : m);
      set((state) => {
        const chats = state.chats.map((chat) => {
          let changed = false;
          const members = chat.members.map((member) => {
            if (member.userId !== user.id) return member;
            changed = true;
            return { ...member, user: { ...member.user, ...summary } };
          });
          const lastMessage = chat.lastMessage ? patchMessage(chat.lastMessage) : chat.lastMessage;
          if (lastMessage !== chat.lastMessage) changed = true;
          return changed ? { ...chat, members, lastMessage } : chat;
        });
        const messagesByChat: Record<string, MessageDTO[]> = {};
        for (const [chatId, list] of Object.entries(state.messagesByChat)) {
          messagesByChat[chatId] = list.map(patchMessage);
        }
        return { chats: byNewestUpdated(chats).length === chats.length ? chats : chats, messagesByChat };
      });
    },

    reset: () => {
      flushing = false;
      flushRequested = false;
      set({ ...initialData });
    },
  };
});
