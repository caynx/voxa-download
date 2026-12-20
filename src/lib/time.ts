import { getStoredLang, type Language } from './i18n';

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function localeTag(lang: Language): string {
  return lang === 'en' ? 'en-US' : 'tr-TR';
}

function formatter(options: Intl.DateTimeFormatOptions, lang: Language = getStoredLang()): Intl.DateTimeFormat {
  const key = `${lang}:${JSON.stringify(options)}`;
  let fmt = formatterCache.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(localeTag(lang), options);
    formatterCache.set(key, fmt);
  }
  return fmt;
}

export function formatTime(timestamp: number, lang: Language = getStoredLang()): string {
  return formatter({ hour: '2-digit', minute: '2-digit' }, lang).format(new Date(timestamp));
}

export function isSameDay(a: number, b: number): boolean {
  const da = new Date(a);
  const db = new Date(b);
  return da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth() && da.getDate() === db.getDate();
}

export function dayLabel(timestamp: number, lang: Language = getStoredLang()): string {
  const now = Date.now();
  if (isSameDay(timestamp, now)) return lang === 'en' ? 'Today' : 'Bugün';
  if (isSameDay(timestamp, now - 24 * 60 * 60 * 1000)) return lang === 'en' ? 'Yesterday' : 'Dün';
  const date = new Date(timestamp);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return sameYear
    ? formatter({ day: 'numeric', month: 'short' }, lang).format(date)
    : formatter({ day: 'numeric', month: 'long', year: 'numeric' }, lang).format(date);
}

export function formatRelative(timestamp: number, lang: Language = getStoredLang()): string {
  const diff = Date.now() - timestamp;
  if (diff < 60_000) return lang === 'en' ? 'just now' : 'az önce';
  if (diff < 3_600_000) {
    const mins = Math.floor(diff / 60_000);
    return lang === 'en' ? `${mins}m ago` : `${mins} dk önce`;
  }
  if (diff < 86_400_000) {
    const hrs = Math.floor(diff / 3_600_000);
    return lang === 'en' ? `${hrs}h ago` : `${hrs} sa önce`;
  }
  return formatter({ day: 'numeric', month: 'short' }, lang).format(new Date(timestamp));
}

export function formatFullDate(timestamp: number, lang: Language = getStoredLang()): string {
  return formatter({ day: 'numeric', month: 'long', year: 'numeric' }, lang).format(new Date(timestamp));
}
