import type {
  CallDTO,
  CallSignal,
  CallType,
  ChatDTO,
  MessageDTO,
  MessageLocation,
  MediaRef,
  MessageType,
  ReactionDTO,
  StoryDTO,
  UserDTO,
} from './types';

/** Uniform acknowledgement payload for socket events. */
export type Ack<T = undefined> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };
export type AckFn<T = undefined> = (response: Ack<T>) => void;

export interface SendMessageInput {
  /** Client generated UUID used for idempotency and optimistic UI. */
  clientId: string;
  chatId: string;
  type: MessageType;
  payload: {
    text?: string;
    media?: MediaRef;
    location?: MessageLocation;
    contact?: { name: string; phone: string };
  };
  replyToId?: string | null;
}

export interface EditMessageInput {
  messageId: string;
  text: string;
}

export interface ReactMessageInput {
  messageId: string;
  emoji: string;
}

export interface TypingInput {
  chatId: string;
  isTyping: boolean;
}

export interface ReadInput {
  chatId: string;
  messageIds: string[];
}

export interface CallSignalInput {
  callId: string;
  toUserId: string;
  signal: CallSignal;
}

export interface ClientToServerEvents {
  'message:send': (input: SendMessageInput, ack: AckFn<MessageDTO>) => void;
  'message:edit': (input: EditMessageInput, ack: AckFn<MessageDTO>) => void;
  'message:react': (input: ReactMessageInput, ack: AckFn<ReactionDTO[]>) => void;
  'message:delivered': (input: ReadInput, ack?: AckFn<null>) => void;
  'message:read': (input: ReadInput, ack?: AckFn<null>) => void;
  'typing:set': (input: TypingInput) => void;
  'presence:subscribe': (userIds: string[]) => void;
  'call:invite': (input: { callId: string; calleeId: string; type: CallType; chatId?: string }, ack: AckFn<CallDTO>) => void;
  'call:accept': (input: { callId: string }, ack?: AckFn<null>) => void;
  'call:decline': (input: { callId: string }, ack?: AckFn<null>) => void;
  'call:end': (input: { callId: string }, ack?: AckFn<null>) => void;
  'call:signal': (input: CallSignalInput, ack?: AckFn<null>) => void;
}

export interface ReceiptUpdate {
  chatId: string;
  messageIds: string[];
  userId: string;
  status: 'delivered' | 'read';
  at: string;
}

export interface PresenceUpdate {
  userId: string;
  online: boolean;
  lastSeenAt: string | null;
  visible: boolean;
}

export interface TypingUpdate {
  chatId: string;
  userId: string;
  isTyping: boolean;
}

export interface DeletedMessageUpdate {
  chatId: string;
  messageId: string;
  deletedForEveryone: boolean;
}

export interface MessageUpdatedEvent {
  chatId: string;
  message: MessageDTO;
  /** Recipients who should receive it, when different from the whole chat. */
  onlyForUserId?: string;
}

export interface ServerToClientEvents {
  'message:new': (message: MessageDTO) => void;
  'message:updated': (event: MessageUpdatedEvent) => void;
  'message:deleted': (event: DeletedMessageUpdate & { deletedBy: string }) => void;
  'receipt:update': (event: ReceiptUpdate) => void;
  'typing': (event: TypingUpdate) => void;
  'presence:update': (event: PresenceUpdate) => void;
  'chat:new': (chat: ChatDTO) => void;
  'chat:updated': (chat: ChatDTO) => void;
  'chat:removed': (event: { chatId: string; userId: string }) => void;
  'story:new': (story: StoryDTO) => void;
  'story:deleted': (event: { storyId: string; userId: string }) => void;
  'story:viewed': (event: { storyId: string; viewerId: string; viewedAt: string; viewCount: number }) => void;
  'user:updated': (user: UserDTO) => void;
  'note:changed': (event: { userId: string }) => void;
  'call:incoming': (call: CallDTO) => void;
  'call:accepted': (event: { callId: string; byUserId: string }) => void;
  'call:declined': (event: { callId: string; byUserId: string }) => void;
  'call:ended': (event: { callId: string; reason: string }) => void;
  'call:signal': (event: { callId: string; fromUserId: string; signal: CallSignal }) => void;
}

/** Room naming helpers shared by the socket server. */
export const rooms = {
  user: (userId: string): string => `user:${userId}`,
  chat: (chatId: string): string => `chat:${chatId}`,
  storyFeed: (): string => 'story:feed',
} as const;

export type { MessageDTO, ChatDTO, CallDTO, CallSignal, StoryDTO, UserDTO };
