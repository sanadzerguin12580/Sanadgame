import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@chat/shared';
import { API_URL, WEB_SOCKET_PATH } from '../config';
import { refreshSession } from '../api/client';
import { useAuthStore } from '../store/auth';
import { useChatStore } from '../store/chat';
import { useCallsStore } from '../store/calls';

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socket: AppSocket | null = null;
let currentToken: string | null = null;
let authRetries = 0;
let disconnectRequested = false;

/** Connect (or reconnect) the realtime socket for the signed-in user. */
export function connectSocket(token: string): AppSocket {
  if (socket && currentToken === token) {
    if (!socket.connected) socket.connect();
    return socket;
  }
  disconnectSocket();
  disconnectRequested = false;
  currentToken = token;
  authRetries = 0;

  const instance: AppSocket = io(API_URL, {
    path: WEB_SOCKET_PATH,
    transports: ['websocket'],
    auth: { token },
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 800,
    reconnectionDelayMax: 8000,
    timeout: 15_000,
  });
  socket = instance;

  instance.on('connect', () => {
    authRetries = 0;
    const chat = useChatStore.getState();
    void chat.flushOutbox();
    void chat.refreshChats();
  });

  instance.on('connect_error', (error: Error) => {
    if (socket !== instance || disconnectRequested) return;
    const message = error.message;
    if (message === 'TOKEN_EXPIRED' || message === 'UNAUTHORIZED') {
      // Refresh the access token once per failure and retry with the new token.
      if (authRetries >= 2) {
        useAuthStore.getState().handleSessionExpired().catch(() => undefined);
        return;
      }
      authRetries += 1;
      refreshSession()
        .then((tokens) => {
          if (!tokens) {
            useAuthStore.getState().handleSessionExpired().catch(() => undefined);
            return;
          }
          if (socket !== instance) return;
          currentToken = tokens.accessToken;
          instance.auth = { token: tokens.accessToken };
          instance.connect();
        })
        .catch(() => undefined);
    }
  });

  instance.on('message:new', (message) => {
    useChatStore.getState().receiveMessage(message);
  });
  instance.on('message:updated', (event) => {
    useChatStore.getState().receiveMessageUpdated(event);
  });
  instance.on('message:deleted', (event) => {
    useChatStore.getState().receiveMessageDeleted(event);
  });
  instance.on('receipt:update', (event) => {
    useChatStore.getState().receiveReceipt(event);
  });
  instance.on('typing', (event) => {
    useChatStore.getState().receiveTyping(event);
  });
  instance.on('presence:update', (event) => {
    useChatStore.getState().receivePresence(event);
  });
  instance.on('chat:new', (chat) => {
    useChatStore.getState().upsertChat(chat);
  });
  instance.on('chat:updated', (chat) => {
    useChatStore.getState().upsertChat(chat);
  });
  instance.on('chat:removed', (event) => {
    useChatStore.getState().receiveChatRemoved(event.chatId, event.userId);
  });
  instance.on('user:updated', (user) => {
    const me = useAuthStore.getState();
    if (me.user?.id === user.id) me.setUser(user);
    else useChatStore.getState().updateUserSummary(user);
  });

  instance.on('call:incoming', (call) => {
    useCallsStore.getState().onIncoming(call);
  });
  instance.on('call:accepted', (event) => {
    useCallsStore.getState().onAccepted(event.callId);
  });
  instance.on('call:declined', (event) => {
    useCallsStore.getState().onDeclined(event.callId);
  });
  instance.on('call:ended', (event) => {
    useCallsStore.getState().onEnded(event.callId, event.reason);
  });
  instance.on('call:signal', (event) => {
    useCallsStore.getState().onSignal(event.callId, event.fromUserId, event.signal);
  });

  return instance;
}

export function disconnectSocket(): void {
  disconnectRequested = true;
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
  currentToken = null;
}

export function getSocket(): AppSocket | null {
  return socket;
}

/** Tell the server that this user is typing (or stopped typing) in a chat. */
export function emitTyping(chatId: string, isTyping: boolean): void {
  if (!socket?.connected) return;
  socket.emit('typing:set', { chatId, isTyping });
}

/** Ask the server for the presence of other users. */
export function subscribePresence(userIds: string[]): void {
  if (!socket?.connected || userIds.length === 0) return;
  const unique = Array.from(new Set(userIds)).slice(0, 200);
  socket.emit('presence:subscribe', unique);
}

/** Listen to any server event that is not handled by the global stores. Returns an unsubscribe function. */
export function subscribeSocket<K extends keyof ServerToClientEvents>(event: K, handler: ServerToClientEvents[K]): () => void {
  if (!socket) return () => undefined;
  const target = socket as unknown as { on(name: string, fn: (...args: unknown[]) => void): void; off(name: string, fn: (...args: unknown[]) => void): void };
  const wrapped = handler as unknown as (...args: unknown[]) => void;
  target.on(event, wrapped);
  return () => {
    target.off(event, wrapped);
  };
}

/** Re-run socket wiring for an event after reconnects is not needed: socket.io keeps listeners across reconnects. */

export function isSocketConnected(): boolean {
  return Boolean(socket?.connected);
}
