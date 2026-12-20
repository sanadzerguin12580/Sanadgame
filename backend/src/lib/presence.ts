import { getStore } from './store';

const SOCKET_TTL_SECONDS = 24 * 60 * 60;
const TYPING_TTL_SECONDS = 6;

const socketKey = (userId: string): string => `presence:sockets:${userId}`;
const typingKey = (chatId: string): string => `typing:${chatId}`;

/** Register a live socket for a user. Returns true when the user just came online. */
export async function addSocket(userId: string, socketId: string): Promise<{ becameOnline: boolean }> {
  const store = getStore();
  const key = socketKey(userId);
  const before = await store.smembers(key);
  await store.sadd(key, socketId);
  await store.expire(key, SOCKET_TTL_SECONDS);
  return { becameOnline: before.length === 0 };
}

/** Remove a socket. Returns true when the user has no live sockets left. */
export async function removeSocket(userId: string, socketId: string): Promise<{ becameOffline: boolean }> {
  const store = getStore();
  const key = socketKey(userId);
  await store.srem(key, socketId);
  const remaining = await store.smembers(key);
  if (remaining.length === 0) {
    await store.del(key);
    return { becameOffline: true };
  }
  return { becameOffline: false };
}

export async function isOnline(userId: string): Promise<boolean> {
  const members = await getStore().smembers(socketKey(userId));
  return members.length > 0;
}

/** Returns the subset of user ids that currently have at least one live socket. */
export async function onlineAmong(userIds: string[]): Promise<Set<string>> {
  const unique = Array.from(new Set(userIds));
  const flags = await Promise.all(unique.map(async (id) => ({ id, online: await isOnline(id) })));
  return new Set(flags.filter((flag) => flag.online).map((flag) => flag.id));
}

export async function setTyping(chatId: string, userId: string, isTyping: boolean): Promise<void> {
  const store = getStore();
  const key = typingKey(chatId);
  if (isTyping) {
    await store.sadd(key, userId);
    await store.expire(key, TYPING_TTL_SECONDS);
  } else {
    await store.srem(key, userId);
  }
}

export async function typingUsers(chatId: string, excludeUserId: string): Promise<string[]> {
  const members = await getStore().smembers(typingKey(chatId));
  return members.filter((id) => id !== excludeUserId);
}
