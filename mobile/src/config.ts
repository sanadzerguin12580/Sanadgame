import Constants from 'expo-constants';

interface AppExtra {
  apiUrl?: string;
}

const extra = (Constants.expoConfig?.extra ?? {}) as AppExtra;

/**
 * Base URL of the backend.
 * Priority: EXPO_PUBLIC_API_URL (set when starting/building the app) → app.json extra.apiUrl.
 * Android emulator: use http://10.0.2.2:4000. Real device: use your computer's LAN IP.
 */
export const API_URL: string = (process.env.EXPO_PUBLIC_API_URL ?? extra.apiUrl ?? 'http://localhost:4000').replace(/\/+$/, '');

export const WEB_SOCKET_PATH = '/socket.io';

/** Direct URL of a stored media object (authenticated with the access token). */
export function mediaUrl(mediaId: string): string {
  return `${API_URL}/api/media/${mediaId}`;
}

export const APP_VERSION = Constants.expoConfig?.version ?? '1.0.0';
