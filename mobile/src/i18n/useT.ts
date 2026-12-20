import { useTranslation } from 'react-i18next';
import type { TranslationKey } from './index';

/** Translation hook bound to the app's key type. Re-renders when the language changes. */
export function useT(): (key: TranslationKey, options?: Record<string, unknown>) => string {
  const { t } = useTranslation();
  const tr = t as unknown as (k: string, o?: Record<string, unknown>) => string;
  return (key, options) => (options ? tr(key, options) : tr(key));
}
