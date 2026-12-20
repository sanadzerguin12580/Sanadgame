import { create } from 'zustand';
import { Platform } from 'react-native';
import type { AuthTokens, OtpRequestResponse, UserDTO, UserSettingsDTO } from '@chat/shared';
import { ApiError, configureApiClient, isApiError } from '../api/client';
import { authApi, notificationsApi, usersApi, type ProfileUpdate } from '../api/endpoints';
import * as db from '../db';
import { connectSocket, disconnectSocket } from '../services/socket';
import { getPushTokenSafe } from '../services/notifications';
import { usePrefsStore } from './prefs';
import { useChatStore } from './chat';
import { useCallsStore } from './calls';

const TOKENS_KEY = 'auth.tokens';
const USER_KEY = 'auth.user';
const PENDING_PHONE_KEY = 'auth.pendingPhone';

export type AuthStatus = 'loading' | 'unauthenticated' | 'authenticated';

function safeParse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function platformName(): 'ios' | 'android' | 'web' | 'unknown' {
  if (Platform.OS === 'ios') return 'ios';
  if (Platform.OS === 'android') return 'android';
  if (Platform.OS === 'web') return 'web';
  return 'unknown';
}

interface AuthState {
  status: AuthStatus;
  user: UserDTO | null;
  tokens: AuthTokens | null;
  pendingPhone: string | null;
  setPendingPhone: (phone: string | null) => void;
  hydrate: () => Promise<void>;
  requestOtp: (phone: string) => Promise<OtpRequestResponse>;
  verifyOtp: (code: string) => Promise<{ isNewUser: boolean }>;
  updateProfile: (body: ProfileUpdate) => Promise<UserDTO>;
  updateSettings: (patch: Partial<UserSettingsDTO>) => Promise<UserDTO>;
  setUser: (user: UserDTO) => void;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  handleSessionExpired: () => Promise<void>;
}

async function persistTokens(tokens: AuthTokens | null): Promise<void> {
  if (tokens) await db.kvSet(TOKENS_KEY, JSON.stringify(tokens)).catch(() => undefined);
  else await db.kvRemove(TOKENS_KEY).catch(() => undefined);
}

export const useAuthStore = create<AuthState>((set, get) => {
  const clearLocalSession = async (): Promise<void> => {
    disconnectSocket();
    useCallsStore.getState().reset();
    useChatStore.getState().reset();
    await db.clearChatCache().catch(() => undefined);
    await Promise.all([db.kvRemove(TOKENS_KEY), db.kvRemove(USER_KEY)]).catch(() => undefined);
    set({ tokens: null, user: null, status: 'unauthenticated' });
  };

  const applyAuthenticatedUser = (user: UserDTO): void => {
    set({ user, status: 'authenticated' });
    void db.kvSet(USER_KEY, JSON.stringify(user)).catch(() => undefined);
    useChatStore.getState().setMe(user.id);
  };

  return {
    status: 'loading',
    user: null,
    tokens: null,
    pendingPhone: null,

    setPendingPhone: (phone) => {
      set({ pendingPhone: phone });
      if (phone) void db.kvSet(PENDING_PHONE_KEY, phone).catch(() => undefined);
      else void db.kvRemove(PENDING_PHONE_KEY).catch(() => undefined);
    },

    hydrate: async () => {
      await usePrefsStore.getState().hydrate();
      let tokens: AuthTokens | null = null;
      let cachedUser: UserDTO | null = null;
      let pendingPhone: string | null = null;
      try {
        const [tokensRaw, userRaw, pending] = await Promise.all([db.kvGet(TOKENS_KEY), db.kvGet(USER_KEY), db.kvGet(PENDING_PHONE_KEY)]);
        tokens = safeParse<AuthTokens>(tokensRaw);
        cachedUser = safeParse<UserDTO>(userRaw);
        pendingPhone = pending;
      } catch {
        // storage unavailable: start signed out
      }
      if (!tokens?.accessToken || !tokens.refreshToken) {
        set({ status: 'unauthenticated', pendingPhone });
        return;
      }
      set({ tokens, pendingPhone, user: cachedUser, status: cachedUser ? 'authenticated' : 'loading' });
      if (cachedUser) {
        useChatStore.getState().setMe(cachedUser.id);
        connectSocket(tokens.accessToken);
      }
      try {
        const { user } = await usersApi.me();
        if (get().tokens) applyAuthenticatedUser(user);
        const latest = get().tokens;
        if (latest && !cachedUser) connectSocket(latest.accessToken);
      } catch (error) {
        // 401 here means the refresh token is no longer valid (api client already tried to refresh).
        if (isApiError(error) && error.status === 401) await get().handleSessionExpired();
        else if (!cachedUser) {
          // Network error with no cached profile: keep the session and let the user retry.
          connectSocket(get().tokens?.accessToken ?? tokens.accessToken);
          set({ status: 'authenticated' });
        }
      }
    },

    requestOtp: async (phone) => {
      const result = await authApi.requestOtp(phone);
      get().setPendingPhone(phone);
      return result;
    },

    verifyOtp: async (code) => {
      const phone = get().pendingPhone;
      if (!phone) throw new ApiError(400, 'VALIDATION_ERROR', 'Phone number is missing');
      const fcmToken = await getPushTokenSafe();
      const response = await authApi.verifyOtp({
        phone,
        code,
        platform: platformName(),
        deviceInfo: `${Platform.OS} ${String(Platform.Version)}`,
        ...(fcmToken ? { fcmToken } : {}),
      });
      const tokens: AuthTokens = {
        accessToken: response.accessToken,
        refreshToken: response.refreshToken,
        accessTokenExpiresAt: response.accessTokenExpiresAt,
      };
      set({ tokens, pendingPhone: null });
      await Promise.all([persistTokens(tokens), db.kvRemove(PENDING_PHONE_KEY).catch(() => undefined)]);
      applyAuthenticatedUser(response.user);
      const prefs = usePrefsStore.getState();
      await prefs.setLanguage(response.user.settings.language);
      await prefs.setTheme(response.user.settings.theme);
      connectSocket(tokens.accessToken);
      return { isNewUser: response.isNewUser };
    },

    updateProfile: async (body) => {
      const { user } = await usersApi.updateMe(body);
      applyAuthenticatedUser(user);
      if (body.settings?.language) await usePrefsStore.getState().setLanguage(body.settings.language);
      if (body.settings?.theme) await usePrefsStore.getState().setTheme(body.settings.theme);
      return user;
    },

    updateSettings: async (patch) => {
      const { user } = await usersApi.updateMe({ settings: patch });
      applyAuthenticatedUser(user);
      return user;
    },

    setUser: (user) => {
      set({ user });
      void db.kvSet(USER_KEY, JSON.stringify(user)).catch(() => undefined);
    },

    logout: async () => {
      const { tokens } = get();
      const fcmToken = await getPushTokenSafe();
      try {
        await authApi.logout({ ...(tokens?.refreshToken ? { refreshToken: tokens.refreshToken } : {}), ...(fcmToken ? { fcmToken } : {}) });
      } catch {
        // offline logout still clears the device
      }
      if (fcmToken) await notificationsApi.removeToken(fcmToken).catch(() => undefined);
      await clearLocalSession();
    },

    deleteAccount: async () => {
      await authApi.deleteAccount();
      await clearLocalSession();
    },

    handleSessionExpired: async () => {
      if (get().status === 'unauthenticated') return;
      await clearLocalSession();
    },
  };
});

configureApiClient({
  getTokens: () => useAuthStore.getState().tokens,
  saveTokens: (tokens) => {
    useAuthStore.setState({ tokens });
    void persistTokens(tokens);
  },
  onSessionExpired: () => {
    void useAuthStore.getState().handleSessionExpired();
  },
});
