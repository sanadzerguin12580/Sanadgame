import type { Call, Prisma } from '@prisma/client';
import { LIMITS, type CallDTO, type CallSignal, type CallStatus, type CallType, type UserSummary } from '@chat/shared';
import { AppError, badRequest, forbidden, notFound } from '../lib/errors';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';
import { emitToUsers } from '../realtime/bus';
import { findPrivateChat } from './access';
import { notifyIncomingCall, logNotificationFailure } from './notifications';
import { isBlockedBetween, serializeUserSummaries } from './users';

const callInclude = { caller: true, callee: true } satisfies Prisma.CallInclude;
type CallWithUsers = Prisma.CallGetPayload<{ include: typeof callInclude }>;

export function serializeCall(call: CallWithUsers, summaries: Map<string, UserSummary>): CallDTO {
  const fallback = (id: string, name: string): UserSummary => ({ id, name, avatarMediaId: null, showLastSeen: false, lastSeenAt: null });
  return {
    id: call.id,
    callerId: call.callerId,
    calleeId: call.calleeId,
    chatId: call.chatId,
    caller: summaries.get(call.callerId) ?? fallback(call.callerId, call.caller.name),
    callee: summaries.get(call.calleeId) ?? fallback(call.calleeId, call.callee.name),
    type: call.type as CallType,
    status: call.status as CallStatus,
    createdAt: call.createdAt.toISOString(),
    answeredAt: call.answeredAt ? call.answeredAt.toISOString() : null,
    endedAt: call.endedAt ? call.endedAt.toISOString() : null,
    durationSeconds: call.durationSeconds,
  };
}

async function serializeCallFor(viewerId: string, call: CallWithUsers): Promise<CallDTO> {
  const summaries = await serializeUserSummaries(viewerId, [call.caller, call.callee]);
  return serializeCall(call, summaries);
}

function isParticipant(call: Pick<Call, 'callerId' | 'calleeId'>, userId: string): boolean {
  return call.callerId === userId || call.calleeId === userId;
}

/** Create a RINGING call record. The caller then invites the callee through the socket. */
export async function startCall(userId: string, calleeId: string, type: CallType, chatId?: string | null): Promise<CallDTO> {
  if (userId === calleeId) throw badRequest('VALIDATION_ERROR', 'You cannot call yourself');
  const callee = await prisma.user.findUnique({ where: { id: calleeId } });
  if (!callee || callee.deletedAt) throw notFound('User not found');
  if (await isBlockedBetween(userId, calleeId)) throw new AppError(403, 'BLOCKED', 'You cannot call this user');

  let resolvedChatId = chatId ?? null;
  if (resolvedChatId) {
    const membership = await prisma.chatMember.findUnique({ where: { chatId_userId: { chatId: resolvedChatId, userId } } });
    if (!membership || membership.leftAt) throw forbidden('You are not a member of this chat');
  } else {
    const chat = await findPrivateChat(userId, calleeId);
    resolvedChatId = chat?.id ?? null;
  }

  const created = await prisma.call.create({
    data: { callerId: userId, calleeId, chatId: resolvedChatId, type, status: 'RINGING' },
    include: callInclude,
  });
  return serializeCallFor(userId, created);
}

/** Deliver an incoming-call event (socket + push) to the callee. */
export async function inviteCall(userId: string, callId: string): Promise<CallDTO> {
  const call = await prisma.call.findUnique({ where: { id: callId }, include: callInclude });
  if (!call) throw notFound('Call not found');
  if (call.callerId !== userId) throw forbidden('Only the caller can invite');
  if (call.status !== 'RINGING') throw new AppError(409, 'CONFLICT', 'This call is no longer ringing');
  if (Date.now() - call.createdAt.getTime() > LIMITS.CALL_RING_TIMEOUT_MS) {
    throw new AppError(409, 'CONFLICT', 'This call has expired');
  }
  const calleeDto = await serializeCallFor(call.calleeId, call);
  emitToUsers([call.calleeId], 'call:incoming', calleeDto);
  notifyIncomingCall({
    calleeId: call.calleeId,
    callId: call.id,
    callerId: call.callerId,
    callerName: call.caller.name,
    callType: call.type as CallType,
  }).catch(logNotificationFailure);
  return serializeCallFor(userId, call);
}

export async function acceptCall(userId: string, callId: string): Promise<CallDTO> {
  const call = await prisma.call.findUnique({ where: { id: callId }, include: callInclude });
  if (!call) throw notFound('Call not found');
  if (call.calleeId !== userId) throw forbidden('Only the callee can accept this call');
  if (call.status !== 'RINGING') throw new AppError(409, 'CONFLICT', 'This call is no longer ringing');
  const updated = await prisma.call.update({
    where: { id: callId },
    data: { status: 'ANSWERED', answeredAt: new Date() },
    include: callInclude,
  });
  emitToUsers([updated.callerId], 'call:accepted', { callId: updated.id, byUserId: userId });
  return serializeCallFor(userId, updated);
}

export async function declineCall(userId: string, callId: string): Promise<CallDTO> {
  const call = await prisma.call.findUnique({ where: { id: callId }, include: callInclude });
  if (!call) throw notFound('Call not found');
  if (call.calleeId !== userId) throw forbidden('Only the callee can decline this call');
  if (call.status !== 'RINGING') throw new AppError(409, 'CONFLICT', 'This call is no longer ringing');
  const updated = await prisma.call.update({
    where: { id: callId },
    data: { status: 'DECLINED', endedAt: new Date() },
    include: callInclude,
  });
  emitToUsers([updated.callerId, updated.calleeId], 'call:declined', { callId: updated.id, byUserId: userId });
  return serializeCallFor(userId, updated);
}

/** End or cancel a call. The resulting status depends on who ends it and when. */
export async function endCall(userId: string, callId: string): Promise<CallDTO> {
  const call = await prisma.call.findUnique({ where: { id: callId }, include: callInclude });
  if (!call) throw notFound('Call not found');
  if (!isParticipant(call, userId)) throw forbidden('You are not part of this call');
  if (call.status !== 'RINGING' && call.status !== 'ANSWERED') return serializeCallFor(userId, call);

  const now = new Date();
  let status: CallStatus;
  let durationSeconds = 0;
  if (call.status === 'RINGING') {
    status = call.callerId === userId ? 'CANCELLED' : 'DECLINED';
  } else {
    status = 'ENDED';
    durationSeconds = call.answeredAt ? Math.max(0, Math.round((now.getTime() - call.answeredAt.getTime()) / 1000)) : 0;
  }
  const updated = await prisma.call.update({
    where: { id: callId },
    data: { status, endedAt: now, durationSeconds },
    include: callInclude,
  });
  emitToUsers([updated.callerId, updated.calleeId], 'call:ended', { callId: updated.id, reason: status.toLowerCase() });
  return serializeCallFor(userId, updated);
}

/** Relay a WebRTC offer / answer / ICE candidate to the other participant. */
export async function signalCall(userId: string, callId: string, toUserId: string, signal: CallSignal): Promise<void> {
  const call = await prisma.call.findUnique({ where: { id: callId }, select: { id: true, callerId: true, calleeId: true, status: true } });
  if (!call) throw notFound('Call not found');
  if (!isParticipant(call, userId)) throw forbidden('You are not part of this call');
  const otherId = call.callerId === userId ? call.calleeId : call.callerId;
  if (toUserId !== otherId) throw forbidden('Signals can only be sent to the other participant');
  if (call.status !== 'RINGING' && call.status !== 'ANSWERED') throw new AppError(409, 'CONFLICT', 'This call has ended');
  emitToUsers([toUserId], 'call:signal', { callId, fromUserId: userId, signal });
}

export async function listCalls(userId: string): Promise<CallDTO[]> {
  const calls = await prisma.call.findMany({
    where: { OR: [{ callerId: userId }, { calleeId: userId }] },
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: callInclude,
  });
  if (calls.length === 0) return [];
  const summaries = await serializeUserSummaries(
    userId,
    calls.flatMap((call) => [call.caller, call.callee]),
  );
  return calls.map((call) => serializeCall(call, summaries));
}

/** Scheduled job: mark calls that rang too long as MISSED. */
export async function expireStaleCalls(): Promise<number> {
  const cutoff = new Date(Date.now() - LIMITS.CALL_RING_TIMEOUT_MS);
  const stale = await prisma.call.findMany({ where: { status: 'RINGING', createdAt: { lt: cutoff } }, select: { id: true, callerId: true, calleeId: true } });
  if (stale.length === 0) return 0;
  await prisma.call.updateMany({ where: { id: { in: stale.map((call) => call.id) } }, data: { status: 'MISSED', endedAt: new Date() } });
  for (const call of stale) {
    emitToUsers([call.callerId, call.calleeId], 'call:ended', { callId: call.id, reason: 'missed' });
  }
  logger.debug({ count: stale.length }, 'Expired stale calls');
  return stale.length;
}
