/* eslint-disable import/no-named-as-default-member -- the i18next default instance is the public API used here */
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { LanguageCode } from '@chat/shared';
import ar from './ar';
import en from './en';
import fr from './fr';

export type TranslationKey = keyof typeof en;
export type AppLanguage = LanguageCode;

export const SUPPORTED_LANGUAGES: { code: AppLanguage; labelKey: TranslationKey; nativeName: string }[] = [
  { code: 'ar', labelKey: 'arabic', nativeName: 'العربية' },
  { code: 'en', labelKey: 'english', nativeName: 'English' },
  { code: 'fr', labelKey: 'french', nativeName: 'Français' },
];

export const resources = {
  en: { translation: en },
  fr: { translation: fr },
  ar: { translation: ar },
} as const;

if (!i18n.isInitialized) {
  void i18n.use(initReactI18next).init({
    resources,
    lng: 'ar',
    fallbackLng: 'en',
    interpolation: { escapeValue: false },
    returnNull: false,
  });
}

export function setI18nLanguage(language: AppLanguage): void {
  if (i18n.language !== language) void i18n.changeLanguage(language);
}

/** Translate a key with optional interpolation values. Always returns a string. */
export function translate(key: TranslationKey, options?: Record<string, unknown>): string {
  const t = i18n.t as unknown as (k: string, o?: Record<string, unknown>) => string;
  return options ? t(key, options) : t(key);
}

export function isRtlLanguage(language: AppLanguage): boolean {
  return language === 'ar';
}

export default i18n;
