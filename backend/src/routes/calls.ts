import { Router } from 'express';
import { CALL_TYPES } from '@chat/shared';
import { z } from 'zod';
import { asyncHandler, paramString } from '../lib/http';
import { requireAuth, userIdOf } from '../middleware/auth';
import { acceptCall, declineCall, endCall, inviteCall, listCalls, startCall } from '../services/calls';
import { parseInput } from '../services/validation';

export const callsRouter = Router();
callsRouter.use(requireAuth);

const idSchema = z.string().uuid('Invalid id');

callsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const calls = await listCalls(userIdOf(req));
    res.json({ calls });
  }),
);

const startCallSchema = z
  .object({
    calleeId: idSchema,
    type: z.enum(CALL_TYPES),
    chatId: idSchema.nullable().optional(),
  })
  .strict();

callsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const body = parseInput(startCallSchema, req.body);
    const call = await startCall(userIdOf(req), body.calleeId, body.type, body.chatId ?? null);
    res.status(201).json({ call });
  }),
);

callsRouter.post(
  '/:id/invite',
  asyncHandler(async (req, res) => {
    const callId = parseInput(idSchema, paramString(req.params.id), 'Invalid call id');
    const call = await inviteCall(userIdOf(req), callId);
    res.json({ call });
  }),
);

callsRouter.post(
  '/:id/accept',
  asyncHandler(async (req, res) => {
    const callId = parseInput(idSchema, paramString(req.params.id), 'Invalid call id');
    const call = await acceptCall(userIdOf(req), callId);
    res.json({ call });
  }),
);

callsRouter.post(
  '/:id/decline',
  asyncHandler(async (req, res) => {
    const callId = parseInput(idSchema, paramString(req.params.id), 'Invalid call id');
    const call = await declineCall(userIdOf(req), callId);
    res.json({ call });
  }),
);

callsRouter.post(
  '/:id/end',
  asyncHandler(async (req, res) => {
    const callId = parseInput(idSchema, paramString(req.params.id), 'Invalid call id');
    const call = await endCall(userIdOf(req), callId);
    res.json({ call });
  }),
);
