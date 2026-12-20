import type { Server, Socket } from 'socket.io';
import { rooms, type ClientToServerEvents, type ServerToClientEvents } from '@chat/shared';

export interface SocketData {
  userId: string;
}

export type AppServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
export type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

interface Emitter {
  emit(event: string, ...args: unknown[]): boolean;
}

let server: AppServer | null = null;

export function setIo(io: AppServer | null): void {
  server = io;
}

export function getIo(): AppServer | null {
  return server;
}

function emit<E extends keyof ServerToClientEvents>(
  target: Emitter,
  event: E,
  args: Parameters<ServerToClientEvents[E]>,
): void {
  try {
    target.emit(event, ...(args as unknown[]));
  } catch {
    // Realtime delivery is best-effort and must never break a REST request.
  }
}

export function emitToUser<E extends keyof ServerToClientEvents>(
  userId: string,
  event: E,
  ...args: Parameters<ServerToClientEvents[E]>
): void {
  if (!server) return;
  emit(server.to(rooms.user(userId)), event, args);
}

export function emitToUsers<E extends keyof ServerToClientEvents>(
  userIds: string[],
  event: E,
  ...args: Parameters<ServerToClientEvents[E]>
): void {
  if (!server) return;
  for (const userId of new Set(userIds)) {
    emit(server.to(rooms.user(userId)), event, args);
  }
}

export function emitToChat<E extends keyof ServerToClientEvents>(
  chatId: string,
  event: E,
  ...args: Parameters<ServerToClientEvents[E]>
): void {
  if (!server) return;
  emit(server.to(rooms.chat(chatId)), event, args);
}

/** Make every live socket of the given users join a chat room. */
export function joinUsersToChat(userIds: string[], chatId: string): void {
  if (!server) return;
  for (const userId of new Set(userIds)) {
    server.in(rooms.user(userId)).socketsJoin(rooms.chat(chatId));
  }
}

/** Make every live socket of the given users leave a chat room. */
export function removeUsersFromChat(userIds: string[], chatId: string): void {
  if (!server) return;
  for (const userId of new Set(userIds)) {
    server.in(rooms.user(userId)).socketsLeave(rooms.chat(chatId));
  }
}
