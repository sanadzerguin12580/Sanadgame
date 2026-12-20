import type { TextStyle } from 'react-native';

export const STORY_BACKGROUNDS: string[] = ['#0B7A75', '#3E6FB0', '#8E5BB5', '#C26A3A', '#2F8F5B', '#B04A6A', '#1F2B29', '#B26A00', '#C62828', '#5B6ABF'];

export type StoryFontKey = 'system' | 'serif' | 'mono' | 'rounded' | 'bold' | 'light';

export const STORY_FONTS: { key: StoryFontKey; labelKey: 'fontSystem' | 'fontSerif' | 'fontMono' | 'fontRounded' | 'fontBold' | 'fontLight' }[] = [
  { key: 'system', labelKey: 'fontSystem' },
  { key: 'serif', labelKey: 'fontSerif' },
  { key: 'mono', labelKey: 'fontMono' },
  { key: 'rounded', labelKey: 'fontRounded' },
  { key: 'bold', labelKey: 'fontBold' },
  { key: 'light', labelKey: 'fontLight' },
];

/** Text style for a stored story font key. Unknown keys fall back to the system font. */
export function storyFontStyle(font: string | null | undefined): TextStyle {
  switch (font) {
    case 'serif':
      return { fontFamily: 'serif' };
    case 'mono':
      return { fontFamily: 'monospace' };
    case 'rounded':
      return { fontFamily: 'sans-serif' };
    case 'bold':
      return { fontWeight: '900' };
    case 'light':
      return { fontWeight: '300' };
    default:
      return {};
  }
}

/** "3h", "12m", "2d" style age label for stories and other short-lived items. */
export function shortAge(iso: string, now: number = Date.now()): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const seconds = Math.max(0, Math.floor((now - then) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}
