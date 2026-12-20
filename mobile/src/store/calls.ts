import { create } from 'zustand';
import type { MediaStream } from 'react-native-webrtc';
import { LIMITS, type CallDTO, type CallSignal, type CallType } from '@chat/shared';
import { callsApi } from '../api/endpoints';
import { getSocket } from '../services/socket';
import {
  WebRtcUnavailableError,
  createPeerConnection,
  isWebRtcAvailable,
  setCameraEnabled,
  setMicrophoneMuted,
  startLocalMedia,
  stopLocalMedia,
  switchCamera as switchLocalCamera,
  type IceCandidatePayload,
  type PeerHandle,
} from '../services/webrtc';
import { useAuthStore } from './auth';

export type CallPhase = 'outgoing' | 'incoming' | 'connecting' | 'connected' | 'ended';

export interface ActiveCall {
  call: CallDTO;
  phase: CallPhase;
  isCaller: boolean;
  endReason: string | null;
  connectedAt: number | null;
  micMuted: boolean;
  cameraOff: boolean;
}

interface CallsState {
  history: CallDTO[];
  historyLoaded: boolean;
  active: ActiveCall | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  loadHistory: () => Promise<void>;
  startCall: (calleeId: string, type: CallType, chatId?: string | null) => Promise<void>;
  onIncoming: (call: CallDTO) => void;
  acceptIncoming: () => Promise<void>;
  declineIncoming: () => Promise<void>;
  hangUp: () => Promise<void>;
  onAccepted: (callId: string) => void;
  onDeclined: (callId: string) => void;
  onEnded: (callId: string, reason: string) => void;
  onSignal: (callId: string, fromUserId: string, signal: CallSignal) => void;
  toggleMute: () => void;
  toggleCamera: () => void;
  switchCamera: () => void;
  dismiss: () => void;
  reset: () => void;
}

let peer: PeerHandle | null = null;
let pendingCandidates: IceCandidatePayload[] = [];
let ringTimer: ReturnType<typeof setTimeout> | null = null;

function clearRingTimer(): void {
  if (ringTimer) {
    clearTimeout(ringTimer);
    ringTimer = null;
  }
}

function closePeer(keepLocalStream = false): void {
  if (peer) {
    try {
      peer.close();
    } catch {
      // ignore
    }
    peer = null;
  }
  pendingCandidates = [];
  if (!keepLocalStream) stopLocalMedia();
}

function otherUserId(call: CallDTO, meId: string | null): string {
  return call.callerId === meId ? call.calleeId : call.callerId;
}

function emitSignal(call: CallDTO, toUserId: string, signal: CallSignal): void {
  getSocket()?.emit('call:signal', { callId: call.id, toUserId, signal }, () => undefined);
}

const initialData = {
  history: [] as CallDTO[],
  historyLoaded: false,
  active: null as ActiveCall | null,
  localStream: null as MediaStream | null,
  remoteStream: null as MediaStream | null,
};

export const useCallsStore = create<CallsState>((set, get) => {
  /** Attach signaling callbacks to a new peer connection for the active call. */
  const setupPeer = (call: CallDTO): void => {
    const me = useAuthStore.getState().user;
    const toUserId = otherUserId(call, me?.id ?? null);
    closePeer(true);
    peer = createPeerConnection({
      onIceCandidate: (candidate) => emitSignal(call, toUserId, { type: 'candidate', ...candidate }),
      onRemoteStream: (stream) => set({ remoteStream: stream }),
      onConnectionState: (state) => {
        const active = get().active;
        if (!active || active.call.id !== call.id) return;
        if (state === 'connected') {
          if (active.phase !== 'connected') {
            clearRingTimer();
            set({ active: { ...active, phase: 'connected', connectedAt: active.connectedAt ?? Date.now() } });
          }
        } else if (state === 'failed') {
          void markEnded(call.id, 'failed', true);
        }
      },
    });
  };

  /** Move the active call to the "ended" state, release media and (optionally) tell the server. */
  const markEnded = async (callId: string, reason: string, notifyServer: boolean): Promise<void> => {
    const active = get().active;
    if (!active || active.call.id !== callId) return;
    clearRingTimer();
    closePeer();
    set({ active: { ...active, phase: 'ended', endReason: reason }, localStream: null, remoteStream: null });
    if (notifyServer) {
      try {
        await callsApi.end(callId);
      } catch {
        // The call may already be closed on the server.
      }
    }
    void get().loadHistory();
  };

  return {
    ...initialData,

    loadHistory: async () => {
      try {
        const { calls } = await callsApi.history();
        set({ history: calls, historyLoaded: true });
      } catch {
        // offline: keep whatever is shown
      }
    },

    startCall: async (calleeId, type, chatId = null) => {
      const me = useAuthStore.getState().user;
      if (!me || get().active) return;
      if (!isWebRtcAvailable()) throw new WebRtcUnavailableError();
      const { call } = await callsApi.start({ calleeId, type, chatId });
      set({
        active: { call, phase: 'outgoing', isCaller: true, endReason: null, connectedAt: null, micMuted: false, cameraOff: false },
        remoteStream: null,
      });
      try {
        const stream = await startLocalMedia(type === 'VIDEO');
        set({ localStream: stream });
      } catch (error) {
        closePeer();
        set({ active: null, localStream: null });
        await callsApi.end(call.id).catch(() => undefined);
        throw error;
      }
      setupPeer(call);
      try {
        await callsApi.invite(call.id);
      } catch {
        // The callee still receives the missed-call state through the expiry job.
      }
      ringTimer = setTimeout(() => {
        void markEnded(call.id, 'cancelled', true);
      }, LIMITS.CALL_RING_TIMEOUT_MS);
    },

    onIncoming: (call) => {
      if (get().active) {
        // Already busy: decline the new call without disturbing the current one.
        void callsApi.decline(call.id).catch(() => undefined);
        return;
      }
      set({
        active: { call, phase: 'incoming', isCaller: false, endReason: null, connectedAt: null, micMuted: false, cameraOff: false },
        remoteStream: null,
      });
      ringTimer = setTimeout(() => {
        void markEnded(call.id, 'missed', true);
      }, LIMITS.CALL_RING_TIMEOUT_MS + 5000);
    },

    acceptIncoming: async () => {
      const active = get().active;
      if (!active || active.phase !== 'incoming') return;
      clearRingTimer();
      try {
        const { call } = await callsApi.accept(active.call.id);
        const video = call.type === 'VIDEO';
        const stream = await startLocalMedia(video);
        set({ active: { ...active, call, phase: 'connecting' }, localStream: stream });
        setupPeer(call);
      } catch {
        await markEnded(active.call.id, 'failed', true);
      }
    },

    declineIncoming: async () => {
      const active = get().active;
      if (!active || active.phase !== 'incoming') return;
      clearRingTimer();
      closePeer();
      set({ active: { ...active, phase: 'ended', endReason: 'declined' }, localStream: null, remoteStream: null });
      try {
        await callsApi.decline(active.call.id);
      } catch {
        // already handled on the server
      }
      void get().loadHistory();
    },

    hangUp: async () => {
      const active = get().active;
      if (!active) return;
      if (active.phase === 'incoming') {
        await get().declineIncoming();
        return;
      }
      if (active.phase === 'ended') return;
      const reason = active.phase === 'outgoing' ? 'cancelled' : 'ended';
      await markEnded(active.call.id, reason, true);
    },

    onAccepted: (callId) => {
      const active = get().active;
      if (!active || active.call.id !== callId || !active.isCaller) return;
      clearRingTimer();
      set({ active: { ...active, phase: 'connecting', call: { ...active.call, status: 'ANSWERED' } } });
      void (async () => {
        if (!peer) return;
        try {
          const offer = await peer.createOffer();
          emitSignal(active.call, active.call.calleeId, { type: 'offer', sdp: offer });
        } catch {
          await markEnded(callId, 'failed', true);
        }
      })();
    },

    onDeclined: (callId) => {
      const active = get().active;
      if (!active || active.call.id !== callId) return;
      clearRingTimer();
      closePeer();
      set({ active: { ...active, phase: 'ended', endReason: 'declined', call: { ...active.call, status: 'DECLINED' } }, localStream: null, remoteStream: null });
      void get().loadHistory();
    },

    onEnded: (callId, reason) => {
      const active = get().active;
      if (!active || active.call.id !== callId) return;
      if (active.phase === 'ended') return;
      clearRingTimer();
      closePeer();
      set({ active: { ...active, phase: 'ended', endReason: reason }, localStream: null, remoteStream: null });
      void get().loadHistory();
    },

    onSignal: (callId, fromUserId, signal) => {
      const active = get().active;
      if (!active || active.call.id !== callId) return;
      void (async () => {
        const current = peer;
        if (!current) return;
        try {
          if (signal.type === 'offer') {
            const answer = await current.acceptOffer(signal.sdp);
            emitSignal(active.call, fromUserId, { type: 'answer', sdp: answer });
          } else if (signal.type === 'answer') {
            await current.acceptAnswer(signal.sdp);
          } else {
            const candidate: IceCandidatePayload = { candidate: signal.candidate, sdpMid: signal.sdpMid, sdpMLineIndex: signal.sdpMLineIndex };
            if (current.hasRemoteDescription()) await current.addIceCandidate(candidate).catch(() => undefined);
            else pendingCandidates.push(candidate);
          }
        } catch {
          // Ignore malformed or late signals; the call will fail on its own if negotiation cannot finish.
        }
      })();
    },

    toggleMute: () => {
      const active = get().active;
      if (!active) return;
      const micMuted = !active.micMuted;
      setMicrophoneMuted(micMuted);
      set({ active: { ...active, micMuted } });
    },

    toggleCamera: () => {
      const active = get().active;
      if (!active || active.call.type !== 'VIDEO') return;
      const cameraOff = !active.cameraOff;
      setCameraEnabled(!cameraOff);
      set({ active: { ...active, cameraOff } });
    },

    switchCamera: () => {
      switchLocalCamera();
    },

    dismiss: () => {
      const active = get().active;
      if (active && active.phase !== 'ended') return;
      clearRingTimer();
      closePeer();
      set({ active: null, localStream: null, remoteStream: null });
    },

    reset: () => {
      clearRingTimer();
      closePeer();
      set({ ...initialData });
    },
  };
});
