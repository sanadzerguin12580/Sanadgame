import type { MediaStream } from 'react-native-webrtc';

/**
 * Thin wrapper around react-native-webrtc. The module is loaded lazily because
 * it is a native module: it exists in development builds and release builds,
 * but not in Expo Go.
 */
type WebRtcModule = typeof import('react-native-webrtc');

export class WebRtcUnavailableError extends Error {
  constructor() {
    super('WebRTC is not available in this build');
    this.name = 'WebRtcUnavailableError';
  }
}

let rtcModule: WebRtcModule | null = null;

export function loadWebRtc(): WebRtcModule {
  if (rtcModule) return rtcModule;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const loaded = require('react-native-webrtc') as WebRtcModule;
    if (!loaded || typeof loaded.RTCPeerConnection !== 'function' || !loaded.mediaDevices) throw new Error('WebRTC module missing');
    rtcModule = loaded;
    return loaded;
  } catch {
    throw new WebRtcUnavailableError();
  }
}

export function isWebRtcAvailable(): boolean {
  try {
    loadWebRtc();
    return true;
  } catch {
    return false;
  }
}

const ICE_CONFIG = {
  iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }],
  iceCandidatePoolSize: 4,
};

export interface IceCandidatePayload {
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
}

export type PeerConnectionState = 'connecting' | 'connected' | 'disconnected' | 'failed' | 'closed';

export interface PeerCallbacks {
  onIceCandidate: (candidate: IceCandidatePayload) => void;
  onRemoteStream: (stream: MediaStream) => void;
  onConnectionState: (state: PeerConnectionState) => void;
}

export interface PeerHandle {
  createOffer(): Promise<string>;
  acceptOffer(sdp: string): Promise<string>;
  acceptAnswer(sdp: string): Promise<void>;
  addIceCandidate(candidate: IceCandidatePayload): Promise<void>;
  hasRemoteDescription(): boolean;
  close(): void;
}

let localStream: MediaStream | null = null;

export function getLocalStream(): MediaStream | null {
  return localStream;
}

/** Open the microphone (and camera for video calls) and keep the stream for the active call. */
export async function startLocalMedia(video: boolean): Promise<MediaStream> {
  const rtc = loadWebRtc();
  stopLocalMedia();
  const stream = await rtc.mediaDevices.getUserMedia({
    audio: true,
    video: video ? { facingMode: 'user', width: 640, height: 480, frameRate: 24 } : false,
  });
  localStream = stream;
  return stream;
}

export function stopLocalMedia(): void {
  if (!localStream) return;
  try {
    localStream.getTracks().forEach((track) => track.stop());
  } catch {
    // the stream may already be released by the native layer
  }
  localStream = null;
}

export function setMicrophoneMuted(muted: boolean): void {
  localStream?.getAudioTracks().forEach((track) => {
    track.enabled = !muted;
  });
}

export function setCameraEnabled(enabled: boolean): void {
  localStream?.getVideoTracks().forEach((track) => {
    track.enabled = enabled;
  });
}

interface SwitchableTrack {
  _switchCamera?: () => void;
}

export function switchCamera(): void {
  localStream?.getVideoTracks().forEach((track) => {
    const switchable = track as unknown as SwitchableTrack;
    if (typeof switchable._switchCamera === 'function') switchable._switchCamera();
  });
}

/** Create the peer connection and attach the local stream tracks. */
export function createPeerConnection(callbacks: PeerCallbacks): PeerHandle {
  const rtc = loadWebRtc();
  const pc = new rtc.RTCPeerConnection(ICE_CONFIG);
  let remoteDescriptionSet = false;
  const pendingCandidates: IceCandidatePayload[] = [];

  if (localStream) {
    localStream.getTracks().forEach((track) => {
      pc.addTrack(track, localStream as MediaStream);
    });
  }

  const handleIceCandidate = (event: unknown): void => {
    const candidate = (event as { candidate?: { candidate?: string | null; sdpMid?: string | null; sdpMLineIndex?: number | null } | null }).candidate;
    if (candidate && typeof candidate.candidate === 'string' && candidate.candidate.length > 0) {
      callbacks.onIceCandidate({
        candidate: candidate.candidate,
        sdpMid: candidate.sdpMid ?? null,
        sdpMLineIndex: candidate.sdpMLineIndex ?? null,
      });
    }
  };
  pc.onicecandidate = handleIceCandidate as unknown as typeof pc.onicecandidate;

  const handleTrack = (event: unknown): void => {
    const streams = (event as { streams?: MediaStream[] }).streams;
    const stream = streams && streams.length > 0 ? streams[0] : null;
    if (stream) callbacks.onRemoteStream(stream);
  };
  pc.ontrack = handleTrack as unknown as typeof pc.ontrack;

  const handleConnectionState = (): void => {
    const state = pc.connectionState as PeerConnectionState | undefined;
    if (state) callbacks.onConnectionState(state);
  };
  pc.onconnectionstatechange = handleConnectionState as unknown as typeof pc.onconnectionstatechange;

  const flushCandidates = async (): Promise<void> => {
    while (pendingCandidates.length > 0) {
      const next = pendingCandidates.shift();
      if (!next) continue;
      try {
        await pc.addIceCandidate(new rtc.RTCIceCandidate(next));
      } catch {
        // a single bad candidate must not break the call
      }
    }
  };

  return {
    async createOffer(): Promise<string> {
      const offer = await pc.createOffer({});
      await pc.setLocalDescription(offer);
      return offer.sdp ?? '';
    },
    async acceptOffer(sdp: string): Promise<string> {
      await pc.setRemoteDescription(new rtc.RTCSessionDescription({ type: 'offer', sdp }));
      remoteDescriptionSet = true;
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await flushCandidates();
      return answer.sdp ?? '';
    },
    async acceptAnswer(sdp: string): Promise<void> {
      await pc.setRemoteDescription(new rtc.RTCSessionDescription({ type: 'answer', sdp }));
      remoteDescriptionSet = true;
      await flushCandidates();
    },
    async addIceCandidate(candidate: IceCandidatePayload): Promise<void> {
      if (!remoteDescriptionSet) {
        pendingCandidates.push(candidate);
        return;
      }
      await pc.addIceCandidate(new rtc.RTCIceCandidate(candidate));
    },
    hasRemoteDescription(): boolean {
      return remoteDescriptionSet;
    },
    close(): void {
      try {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.close();
      } catch {
        // already closed
      }
    },
  };
}
