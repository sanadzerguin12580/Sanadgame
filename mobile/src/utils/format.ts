/** Pure formatting helpers shared by the UI and the unit tests. */

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

export function formatCallDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  return `${minutes}:${secs.toString().padStart(2, '0')}`;
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function formatClockTime(iso: string, language: string): string {
  const date = new Date(iso);
  try {
    return new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit' }).format(date);
  } catch {
    return `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;
  }
}

/** Short label used in chat lists: time for today, "Yesterday", weekday within a week, else a date. */
export function formatListTimestamp(iso: string, language: string, now: Date = new Date(), yesterdayLabel = 'Yesterday'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  if (sameDay(date, now)) return formatClockTime(iso, language);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return yesterdayLabel;
  const diffDays = Math.floor((now.getTime() - date.getTime()) / 86_400_000);
  try {
    if (diffDays < 7) return new Intl.DateTimeFormat(language, { weekday: 'short' }).format(date);
    return new Intl.DateTimeFormat(language, { day: '2-digit', month: '2-digit', year: diffDays > 365 ? '2-digit' : undefined }).format(date);
  } catch {
    return date.toDateString();
  }
}

/** Day separator label inside a chat. */
export function formatDayLabel(iso: string, language: string, todayLabel: string, yesterdayLabel: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  if (sameDay(date, now)) return todayLabel;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return yesterdayLabel;
  try {
    return new Intl.DateTimeFormat(language, { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
  } catch {
    return date.toDateString();
  }
}

export function isSameCalendarDay(a: string, b: string): boolean {
  return sameDay(new Date(a), new Date(b));
}

/** Format seconds as mm:ss for the OTP resend countdown. */
export function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(safe / 60)}:${(safe % 60).toString().padStart(2, '0')}`;
}

/** Build a dial-code phone number from user input. */
export function composePhone(dialCode: string, local: string): string {
  const dial = dialCode.startsWith('+') ? dialCode : `+${dialCode}`;
  const digits = local.replace(/[^\d]/g, '').replace(/^0+/, '');
  return `${dial}${digits}`;
}

/** Shorten long names for avatars. */
export function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter((part) => part.length > 0);
  if (parts.length === 0) return '?';
  const first = parts[0]?.[0] ?? '';
  const second = parts.length > 1 ? parts[parts.length - 1]?.[0] ?? '' : '';
  return `${first}${second}`.toUpperCase();
}

export const COUNTRY_CODES: { code: string; name: string; flag: string }[] = [
  { code: '+213', name: 'Algérie / الجزائر', flag: '🇩🇿' },
  { code: '+212', name: 'Maroc / المغرب', flag: '🇲🇦' },
  { code: '+216', name: 'Tunisie / تونس', flag: '🇹🇳' },
  { code: '+20', name: 'Egypt / مصر', flag: '🇪🇬' },
  { code: '+966', name: 'Saudi Arabia / السعودية', flag: '🇸🇦' },
  { code: '+971', name: 'UAE / الإمارات', flag: '🇦🇪' },
  { code: '+33', name: 'France', flag: '🇫🇷' },
  { code: '+32', name: 'Belgique', flag: '🇧🇪' },
  { code: '+1', name: 'USA / Canada', flag: '🇺🇸' },
  { code: '+44', name: 'United Kingdom', flag: '🇬🇧' },
  { code: '+49', name: 'Deutschland', flag: '🇩🇪' },
  { code: '+34', name: 'España', flag: '🇪🇸' },
  { code: '+39', name: 'Italia', flag: '🇮🇹' },
  { code: '+90', name: 'Türkiye', flag: '🇹🇷' },
  { code: '+92', name: 'Pakistan', flag: '🇵🇰' },
  { code: '+91', name: 'India', flag: '🇮🇳' },
  { code: '+62', name: 'Indonesia', flag: '🇮🇩' },
  { code: '+7', name: 'Russia / Казахстан', flag: '🇷🇺' },
];

export const DEFAULT_DIAL_CODE = '+213';
