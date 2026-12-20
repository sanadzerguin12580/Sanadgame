import { readFileSync } from 'fs';
import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getMessaging, type BatchResponse, type Messaging } from 'firebase-admin/messaging';
import { env } from '../config/env';
import { logger } from './logger';

let cachedMessaging: Messaging | null | undefined;

function getMessagingClient(): Messaging | null {
  if (cachedMessaging !== undefined) return cachedMessaging;
  try {
    let raw = env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!raw && env.FIREBASE_SERVICE_ACCOUNT_FILE) {
      raw = readFileSync(env.FIREBASE_SERVICE_ACCOUNT_FILE, 'utf8');
    }
    if (!raw) {
      cachedMessaging = null;
      return null;
    }
    const serviceAccount = JSON.parse(raw) as ServiceAccount;
    const app = getApps().length > 0 ? getApps()[0] : initializeApp({ credential: cert(serviceAccount) });
    if (!app) {
      cachedMessaging = null;
      return null;
    }
    cachedMessaging = getMessaging(app);
  } catch (error) {
    logger.error({ err: error instanceof Error ? error.message : String(error) }, 'Failed to initialise Firebase Cloud Messaging');
    cachedMessaging = null;
  }
  return cachedMessaging;
}

export function isFcmEnabled(): boolean {
  return getMessagingClient() !== null;
}

export interface PushPayload {
  title: string;
  body: string;
  /** All values must be strings. */
  data: Record<string, string>;
}

const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);

/**
 * Send a notification to one or more device tokens.
 * Returns the tokens that FCM reported as invalid so callers can delete them.
 */
export async function sendPush(tokens: string[], payload: PushPayload): Promise<{ invalidTokens: string[] }> {
  const messaging = getMessagingClient();
  const uniqueTokens = Array.from(new Set(tokens.filter((token) => token.length > 0)));
  if (!messaging || uniqueTokens.length === 0) return { invalidTokens: [] };

  const invalidTokens: string[] = [];
  // FCM allows at most 500 tokens per multicast request.
  for (let offset = 0; offset < uniqueTokens.length; offset += 500) {
    const batch = uniqueTokens.slice(offset, offset + 500);
    try {
      const response: BatchResponse = await messaging.sendEachForMulticast({
        tokens: batch,
        notification: { title: payload.title, body: payload.body },
        data: payload.data,
        android: {
          priority: 'high',
          notification: {
            channelId: payload.data.type === 'call' ? 'calls' : 'messages',
            sound: 'default',
            tag: payload.data.chatId ?? payload.data.callId ?? 'chat',
          },
        },
        apns: {
          headers: { 'apns-priority': '10' },
          payload: { aps: { sound: 'default', badge: 1, 'mutable-content': 1 } },
        },
      });
      response.responses.forEach((result, index) => {
        if (!result.success) {
          const code = result.error?.code ?? '';
          if (INVALID_TOKEN_CODES.has(code)) {
            const token = batch[index];
            if (token) invalidTokens.push(token);
          } else {
            logger.warn({ code }, 'FCM send failed');
          }
        }
      });
    } catch (error) {
      logger.error({ err: error instanceof Error ? error.message : String(error) }, 'FCM multicast request failed');
    }
  }
  return { invalidTokens };
}
