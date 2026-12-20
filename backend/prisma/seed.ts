/**
 * Seed script: creates demo users, chats, messages, a system sticker pack,
 * a story and a note. Safe to run several times (idempotent by phone).
 *
 * Demo accounts (log in with OTP_DEV_MODE=true):
 *   +213555000001  Amina
 *   +213555000002  Yacine
 *   +213555000003  Sara
 */
import { PrismaClient, type MessageType, type Prisma } from '@prisma/client';
import { encryptJson } from '../src/lib/crypto';

const prisma = new PrismaClient();

const SYSTEM_EMOJI_STICKERS: Array<{ emoji: string; name: string; tags: string[] }> = [
  { emoji: '😂', name: 'Laugh', tags: ['laugh', 'funny', 'haha'] },
  { emoji: '❤️', name: 'Love', tags: ['love', 'heart'] },
  { emoji: '😍', name: 'Heart eyes', tags: ['love', 'crush'] },
  { emoji: '😘', name: 'Kiss', tags: ['kiss', 'love'] },
  { emoji: '😎', name: 'Cool', tags: ['cool', 'sunglasses'] },
  { emoji: '🤔', name: 'Thinking', tags: ['think', 'hmm'] },
  { emoji: '😢', name: 'Sad', tags: ['sad', 'cry'] },
  { emoji: '😡', name: 'Angry', tags: ['angry', 'mad'] },
  { emoji: '😱', name: 'Shocked', tags: ['shock', 'wow'] },
  { emoji: '🥳', name: 'Party', tags: ['party', 'celebrate'] },
  { emoji: '👍', name: 'Thumbs up', tags: ['ok', 'yes', 'like'] },
  { emoji: '👎', name: 'Thumbs down', tags: ['no', 'dislike'] },
  { emoji: '👏', name: 'Clap', tags: ['bravo', 'applause'] },
  { emoji: '🙏', name: 'Thanks', tags: ['thanks', 'please'] },
  { emoji: '💪', name: 'Strong', tags: ['power', 'strong'] },
  { emoji: '🔥', name: 'Fire', tags: ['fire', 'hot'] },
  { emoji: '🎉', name: 'Celebrate', tags: ['party', 'congrats'] },
  { emoji: '🌹', name: 'Rose', tags: ['flower', 'love'] },
  { emoji: '☕', name: 'Coffee', tags: ['coffee', 'break'] },
  { emoji: '🌙', name: 'Moon', tags: ['night', 'sleep'] },
  { emoji: '☀️', name: 'Sun', tags: ['morning', 'sunny'] },
  { emoji: '🍕', name: 'Pizza', tags: ['food', 'hungry'] },
  { emoji: '⚽', name: 'Football', tags: ['sport', 'ball'] },
  { emoji: '🎁', name: 'Gift', tags: ['present', 'birthday'] },
];

async function upsertUser(phone: string, name: string, bio: string) {
  return prisma.user.upsert({
    where: { phone },
    create: { phone, name, bio, settings: { create: {} }, lastSeenAt: new Date() },
    update: { name, bio, deletedAt: null },
  });
}

async function ensurePrivateChat(userA: string, userB: string): Promise<string> {
  const existing = await prisma.chat.findFirst({
    where: { type: 'PRIVATE', AND: [{ members: { some: { userId: userA } } }, { members: { some: { userId: userB } } }] },
    select: { id: true },
  });
  if (existing) return existing.id;
  const chat = await prisma.chat.create({
    data: { type: 'PRIVATE', createdById: userA, members: { create: [{ userId: userA }, { userId: userB }] } },
    select: { id: true },
  });
  return chat.id;
}

async function seedMessage(chatId: string, senderId: string, clientId: string, type: MessageType, payload: Prisma.InputJsonValue, minutesAgo: number): Promise<void> {
  const existing = await prisma.message.findUnique({ where: { chatId_clientId: { chatId, clientId } }, select: { id: true } });
  if (existing) return;
  const createdAt = new Date(Date.now() - minutesAgo * 60 * 1000);
  await prisma.message.create({
    data: {
      chatId,
      senderId,
      clientId,
      type,
      ciphertext: encryptJson(payload),
      createdAt,
      receipts: { create: [{ userId: senderId === chatMembersCache.get(chatId)?.[0] ? chatMembersCache.get(chatId)?.[1] ?? senderId : chatMembersCache.get(chatId)?.[0] ?? senderId, deliveredAt: createdAt, readAt: createdAt }] },
    },
  });
}

const chatMembersCache = new Map<string, [string, string]>();

async function main(): Promise<void> {
  const amina = await upsertUser('+213555000001', 'Amina', 'Desert mornings and good coffee ☕');
  const yacine = await upsertUser('+213555000002', 'Yacine', 'Building things on the web');
  const sara = await upsertUser('+213555000003', 'Sara', 'Books, tea, long walks');

  // Contacts in both directions.
  const pairs: Array<[string, string, string]> = [
    [amina.id, yacine.id, 'Yacine'],
    [yacine.id, amina.id, 'Amina'],
    [amina.id, sara.id, 'Sara'],
    [sara.id, amina.id, 'Amina'],
    [yacine.id, sara.id, 'Sara'],
    [sara.id, yacine.id, 'Yacine'],
  ];
  for (const [ownerId, contactUserId, phoneName] of pairs) {
    await prisma.contact.upsert({
      where: { ownerId_contactUserId: { ownerId, contactUserId } },
      create: { ownerId, contactUserId, phoneName },
      update: { phoneName },
    });
  }

  // Private chat Amina <-> Yacine.
  const privateChatId = await ensurePrivateChat(amina.id, yacine.id);
  chatMembersCache.set(privateChatId, [yacine.id, amina.id]);
  await seedMessage(privateChatId, amina.id, 'seed-msg-0001', 'TEXT', { text: 'Salam Yacine! Did you try the new app?' }, 180);
  await seedMessage(privateChatId, yacine.id, 'seed-msg-0002', 'TEXT', { text: 'Yes! The voice notes are very clear.' }, 170);
  await seedMessage(privateChatId, amina.id, 'seed-msg-0003', 'TEXT', { text: 'Great. Let us test stickers next.' }, 160);
  await prisma.chatMember.updateMany({ where: { chatId: privateChatId, userId: yacine.id }, data: { lastReadAt: new Date(Date.now() - 165 * 60 * 1000) } });

  // Group chat with all three.
  let group = await prisma.chat.findFirst({ where: { type: 'GROUP', name: 'Desert Team' }, select: { id: true } });
  if (!group) {
    group = await prisma.chat.create({
      data: {
        type: 'GROUP',
        name: 'Desert Team',
        createdById: amina.id,
        members: { create: [{ userId: amina.id, role: 'ADMIN' }, { userId: yacine.id }, { userId: sara.id }] },
      },
      select: { id: true },
    });
  }
  const groupId = group.id;
  chatMembersCache.set(groupId, [yacine.id, amina.id]);
  await seedMessage(groupId, amina.id, 'seed-grp-0001', 'TEXT', { text: 'Welcome to Desert Team 🌵' }, 300);
  await seedMessage(groupId, sara.id, 'seed-grp-0002', 'TEXT', { text: 'Happy to be here!' }, 290);
  await seedMessage(groupId, yacine.id, 'seed-grp-0003', 'LOCATION', { location: { latitude: 36.7538, longitude: 3.0588, address: 'Algiers' } }, 280);

  // System sticker pack with built-in emoji stickers.
  let pack = await prisma.stickerPack.findFirst({ where: { isSystem: true, name: 'Emoji Stickers' }, select: { id: true } });
  if (!pack) {
    pack = await prisma.stickerPack.create({ data: { name: 'Emoji Stickers', isSystem: true }, select: { id: true } });
  }
  for (const item of SYSTEM_EMOJI_STICKERS) {
    const existing = await prisma.sticker.findFirst({ where: { packId: pack.id, name: item.name }, select: { id: true } });
    if (!existing) {
      await prisma.sticker.create({ data: { packId: pack.id, name: item.name, emoji: item.emoji, builtinEmoji: item.emoji, tags: item.tags } });
    }
  }

  // A 24 hour text story for Amina.
  const existingStory = await prisma.story.findFirst({ where: { userId: amina.id, type: 'TEXT' }, select: { id: true } });
  if (!existingStory) {
    await prisma.story.create({
      data: {
        userId: amina.id,
        type: 'TEXT',
        ciphertext: encryptJson({ text: 'Good morning from Algiers ☀️', backgroundColor: '#0F766E', fontFamily: 'bold' }),
        privacy: 'ALL_CONTACTS',
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
  }

  // A personal note for Amina.
  const existingNote = await prisma.note.findFirst({ where: { userId: amina.id, deletedAt: null }, select: { id: true } });
  if (!existingNote) {
    await prisma.note.create({
      data: {
        userId: amina.id,
        isPinned: true,
        ciphertext: encryptJson({
          title: 'Weekend ideas',
          items: [
            { id: 'seed-note-item-1', type: 'TEXT', text: 'Buy coffee beans' },
            { id: 'seed-note-item-2', type: 'TEXT', text: 'Call grandmother on Friday' },
          ],
        }),
      },
    });
  }

  console.log('Seed complete.');
  console.log('Demo accounts (OTP_DEV_MODE=true returns the code in the API response):');
  console.log('  +213555000001  Amina');
  console.log('  +213555000002  Yacine');
  console.log('  +213555000003  Sara');
}

main()
  .catch((error: unknown) => {
    console.error('Seed failed:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
