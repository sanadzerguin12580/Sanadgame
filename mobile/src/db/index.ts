import * as SQLite from 'expo-sqlite';
import type { ChatDTO, MessageDTO } from '@chat/shared';
import type { OutboxItem } from '../store/types';

/**
 * Local SQLite cache so chats and messages open instantly and the app works
 * offline. Only the signed-in user's data is cached on the device; the cache
 * is cleared on logout or account deletion.
 */
let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;

function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = (async () => {
      const db = await SQLite.openDatabaseAsync('wasl.db');
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY NOT NULL, updated_at TEXT NOT NULL, data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY NOT NULL, chat_id TEXT NOT NULL, created_at TEXT NOT NULL, data TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS idx_messages_chat_created ON messages (chat_id, created_at);
        CREATE TABLE IF NOT EXISTS outbox (id TEXT PRIMARY KEY NOT NULL, created_at TEXT NOT NULL, data TEXT NOT NULL);
      `);
      return db;
    })().catch((error: unknown) => {
      databasePromise = null;
      throw error;
    });
  }
  return databasePromise;
}

/* ------------------------------------------------------------------ */
/* Key/value store (preferences and small JSON blobs)                  */
/* ------------------------------------------------------------------ */

export async function kvGet(key: string): Promise<string | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM kv WHERE key = ?', key);
  return row?.value ?? null;
}

export async function kvSet(key: string, value: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', key, value);
}

export async function kvRemove(key: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM kv WHERE key = ?', key);
}

/* ------------------------------------------------------------------ */
/* Chats                                                               */
/* ------------------------------------------------------------------ */

export async function cacheChats(chats: ChatDTO[]): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    for (const chat of chats) {
      await db.runAsync('INSERT OR REPLACE INTO chats (id, updated_at, data) VALUES (?, ?, ?)', chat.id, chat.updatedAt, JSON.stringify(chat));
    }
  });
}

export async function upsertCachedChat(chat: ChatDTO): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('INSERT OR REPLACE INTO chats (id, updated_at, data) VALUES (?, ?, ?)', chat.id, chat.updatedAt, JSON.stringify(chat));
}

export async function removeCachedChat(chatId: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM chats WHERE id = ?', chatId);
}

export async function loadCachedChats(): Promise<ChatDTO[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ data: string }>('SELECT data FROM chats ORDER BY updated_at DESC LIMIT 300');
  const chats: ChatDTO[] = [];
  for (const row of rows) {
    try {
      chats.push(JSON.parse(row.data) as ChatDTO);
    } catch {
      // skip corrupt rows
    }
  }
  return chats;
}

/* ------------------------------------------------------------------ */
/* Messages                                                            */
/* ------------------------------------------------------------------ */

export async function upsertCachedMessage(message: MessageDTO): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    if (!message.id.startsWith('local:')) {
      // A confirmed message replaces the optimistic local copy with the same clientId.
      await db.runAsync('DELETE FROM messages WHERE id = ?', `local:${message.clientId}`);
    }
    await db.runAsync('INSERT OR REPLACE INTO messages (id, chat_id, created_at, data) VALUES (?, ?, ?, ?)', message.id, message.chatId, message.createdAt, JSON.stringify(message));
  });
}

export async function upsertCachedMessages(messages: MessageDTO[]): Promise<void> {
  if (messages.length === 0) return;
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    for (const message of messages) {
      if (!message.id.startsWith('local:')) await db.runAsync('DELETE FROM messages WHERE id = ?', `local:${message.clientId}`);
      await db.runAsync('INSERT OR REPLACE INTO messages (id, chat_id, created_at, data) VALUES (?, ?, ?, ?)', message.id, message.chatId, message.createdAt, JSON.stringify(message));
    }
  });
}

export async function deleteCachedMessage(messageId: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM messages WHERE id = ?', messageId);
}

export async function deleteCachedMessagesForChat(chatId: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM messages WHERE chat_id = ?', chatId);
}

/** Load the newest `limit` cached messages for a chat, returned oldest first. */
export async function loadCachedMessages(chatId: string, limit = 250): Promise<MessageDTO[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ data: string }>('SELECT data FROM messages WHERE chat_id = ? ORDER BY created_at DESC, id DESC LIMIT ?', chatId, limit);
  const messages: MessageDTO[] = [];
  for (const row of rows) {
    try {
      messages.push(JSON.parse(row.data) as MessageDTO);
    } catch {
      // skip corrupt rows
    }
  }
  return messages.reverse();
}

/* ------------------------------------------------------------------ */
/* Outbox (messages waiting for network / upload)                      */
/* ------------------------------------------------------------------ */

export async function loadOutboxItems(): Promise<OutboxItem[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ data: string }>('SELECT data FROM outbox ORDER BY created_at ASC');
  const items: OutboxItem[] = [];
  for (const row of rows) {
    try {
      items.push(JSON.parse(row.data) as OutboxItem);
    } catch {
      // ignore corrupt rows
    }
  }
  return items;
}

export async function saveOutboxItem(item: OutboxItem): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('INSERT OR REPLACE INTO outbox (id, created_at, data) VALUES (?, ?, ?)', item.id, item.createdAt, JSON.stringify(item));
}

export async function removeOutboxItem(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM outbox WHERE id = ?', id);
}

/* ------------------------------------------------------------------ */
/* Cleanup                                                             */
/* ------------------------------------------------------------------ */

/** Remove cached chats and messages (keeps preferences). Used on logout. */
export async function clearChatCache(): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM chats');
    await db.runAsync('DELETE FROM messages');
    await db.runAsync('DELETE FROM outbox');
  });
}
