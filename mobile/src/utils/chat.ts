import type { ChatDTO, ChatMemberDTO, UserDTO } from '@chat/shared';
import type { PreviewLabels } from './messages';

export interface ChatDisplay {
  title: string;
  avatarName: string;
  avatarMediaId: string | null;
  /** The other person in a private chat. */
  peer: ChatDTO['members'][number]['user'] | null;
  peerId: string | null;
  others: ChatMemberDTO[];
}

/** Name, avatar and members shown for a chat, from the point of view of `myId`. */
export function chatDisplay(chat: ChatDTO, myId: string | null, labels: { deletedUser: string; unknown: string }): ChatDisplay {
  const others = chat.members.filter((member) => member.userId !== myId);
  if (chat.type === 'PRIVATE') {
    const peer = others[0]?.user ?? null;
    const title = peer ? peer.name || labels.deletedUser : labels.unknown;
    return { title, avatarName: title, avatarMediaId: peer?.avatarMediaId ?? null, peer, peerId: peer?.id ?? null, others };
  }
  const fallback = others
    .slice(0, 3)
    .map((member) => member.user.name.split(' ')[0] ?? member.user.name)
    .filter((name) => name.length > 0)
    .join(', ');
  const title = (chat.name && chat.name.trim().length > 0 ? chat.name : fallback) || labels.unknown;
  return { title, avatarName: title, avatarMediaId: chat.avatarMediaId, peer: null, peerId: null, others };
}

export function previewLabels(t: (key: 'msgPhoto' | 'msgVideo' | 'msgVoice' | 'msgDocument' | 'msgLocation' | 'msgContact' | 'msgSticker' | 'msgDeleted' | 'you') => string): PreviewLabels {
  return {
    you: t('you'),
    photo: t('msgPhoto'),
    video: t('msgVideo'),
    voice: t('msgVoice'),
    document: t('msgDocument'),
    location: t('msgLocation'),
    contact: t('msgContact'),
    sticker: t('msgSticker'),
    deleted: t('msgDeleted'),
  };
}

/** Preview text for a reply quote that only carries a MessagePreview. */
export function previewText(
  preview: { type: string; text?: string; deleted?: boolean } | null | undefined,
  labels: PreviewLabels,
): string {
  if (!preview) return '';
  if (preview.deleted) return labels.deleted;
  if (preview.text && preview.text.length > 0) {
    return preview.type === 'IMAGE' || preview.type === 'VIDEO' ? `${preview.type === 'IMAGE' ? labels.photo : labels.video} · ${preview.text}` : preview.text;
  }
  switch (preview.type) {
    case 'IMAGE':
      return labels.photo;
    case 'VIDEO':
      return labels.video;
    case 'AUDIO':
      return labels.voice;
    case 'DOCUMENT':
      return labels.document;
    case 'LOCATION':
      return labels.location;
    case 'CONTACT':
      return labels.contact;
    case 'STICKER':
      return labels.sticker;
    default:
      return '';
  }
}

export function userSummaryOf(user: UserDTO): { id: string; name: string; avatarMediaId: string | null } {
  return { id: user.id, name: user.name, avatarMediaId: user.avatarMediaId };
}
