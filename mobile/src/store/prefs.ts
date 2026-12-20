import { create } from 'zustand';
import { getLocales } from 'expo-localization';
import type { LanguageCode, ThemePreference } from '@chat/shared';
import { kvGet, kvSet } from '../db';
import { setI18nLanguage } from '../i18n';

const THEME_KEY = 'prefs.theme';
const LANGUAGE_KEY = 'prefs.language';

function detectLanguage(): LanguageCode {
  try {
    const code = getLocales()[0]?.languageCode;
    if (code === 'fr') return 'fr';
    if (code === 'en') return 'en';
  } catch {
    // fall through to the default
  }
  return 'ar';
}

function isTheme(value: string | null): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

function isLanguage(value: string | null): value is LanguageCode {
  return value === 'ar' || value === 'en' || value === 'fr';
}

interface PrefsState {
  theme: ThemePreference;
  language: LanguageCode;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setTheme: (theme: ThemePreference) => Promise<void>;
  setLanguage: (language: LanguageCode) => Promise<void>;
  /** Apply a language that came from the server (without writing it back). */
  applyLanguage: (language: LanguageCode) => void;
}

export const usePrefsStore = create<PrefsState>((set, get) => ({
  theme: 'system',
  language: 'ar',
  hydrated: false,

  hydrate: async () => {
    try {
      const [storedTheme, storedLanguage] = await Promise.all([kvGet(THEME_KEY), kvGet(LANGUAGE_KEY)]);
      const theme: ThemePreference = isTheme(storedTheme) ? storedTheme : 'system';
      const language: LanguageCode = isLanguage(storedLanguage) ? storedLanguage : detectLanguage();
      setI18nLanguage(language);
      set({ theme, language, hydrated: true });
    } catch {
      set({ hydrated: true });
    }
  },

  setTheme: async (theme) => {
    set({ theme });
    await kvSet(THEME_KEY, theme).catch(() => undefined);
  },

  setLanguage: async (language) => {
    setI18nLanguage(language);
    set({ language });
    await kvSet(LANGUAGE_KEY, language).catch(() => undefined);
  },

  applyLanguage: (language) => {
    if (get().language === language) return;
    setI18nLanguage(language);
    set({ language });
    void kvSet(LANGUAGE_KEY, language).catch(() => undefined);
  },
}));
