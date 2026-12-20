import type { MessagePayload, MessageType } from '@chat/shared';

/** A message waiting to be sent to the server (persisted so it survives restarts). */
export interface OutboxItem {
  /** Same as clientId. */
  id: string;
  clientId: string;
  chatId: string;
  type: MessageType;
  payload: MessagePayload;
  replyToId: string | null;
  createdAt: string;
  /** Error code when the server rejected the message permanently. Null while pending. */
  error: string | null;
}

export interface PresenceInfo {
  online: boolean;
  lastSeenAt: string | null;
  visible: boolean;
}
