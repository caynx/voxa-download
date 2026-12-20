export type MessageTextSize = 'small' | 'normal' | 'large';

export type AppPrefs = {
  accent: string;
  compactMessages: boolean;
  reduceMotion: boolean;
  messageTextSize: MessageTextSize;
  desktopNotifications: boolean;
  notificationSound: boolean;
};

const PREFS_KEY = 'voxa.prefs.v1';

export const ACCENT_CHOICES: { name: string; en: string; value: string }[] = [
  { name: 'Kırmızı', en: 'Red', value: '#ef4444' },
  { name: 'Kızıl', en: 'Crimson', value: '#dc2626' },
  { name: 'Mercan', en: 'Coral', value: '#f43f5e' },
  { name: 'Turuncu', en: 'Orange', value: '#f97316' },
  { name: 'Mor', en: 'Purple', value: '#8b5cf6' },
  { name: 'İndigo', en: 'Indigo', value: '#6d7cff' },
  { name: 'Yeşil', en: 'Green', value: '#22c55e' },
  { name: 'Mavi', en: 'Blue', value: '#38bdf8' },
];

export const DEFAULT_PREFS: AppPrefs = {
  accent: '#ef4444',
  compactMessages: false,
  reduceMotion: false,
  messageTextSize: 'normal',
  desktopNotifications: false,
  notificationSound: true,
};

export function getPrefs(): AppPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<AppPrefs>;
    return { ...DEFAULT_PREFS, ...parsed };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function hexToRgb(hex: string): string | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const value = parseInt(match[1], 16);
  return `${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}`;
}

export function applyPrefs(prefs: AppPrefs = getPrefs()) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const rgb = hexToRgb(prefs.accent);
  if (rgb) {
    root.style.setProperty('--accent', prefs.accent);
    root.style.setProperty('--accent-strong', prefs.accent);
    root.style.setProperty('--accent-soft', `rgba(${rgb}, 0.14)`);
    root.style.setProperty('--accent-glow', `rgba(${rgb}, 0.45)`);
  }
  const body = document.body;
  if (!body) return;
  body.classList.toggle('pref-compact-messages', prefs.compactMessages);
  body.classList.toggle('pref-reduce-motion', prefs.reduceMotion);
  body.classList.toggle('pref-text-small', prefs.messageTextSize === 'small');
  body.classList.toggle('pref-text-large', prefs.messageTextSize === 'large');
}

export function savePrefs(patch: Partial<AppPrefs>): AppPrefs {
  const next = { ...getPrefs(), ...patch };
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    // Storage can be unavailable; the setting still applies for this session.
  }
  applyPrefs(next);
  return next;
}

export function resetPrefs(): AppPrefs {
  try {
    localStorage.removeItem(PREFS_KEY);
  } catch {
    // ignore
  }
  applyPrefs(DEFAULT_PREFS);
  return { ...DEFAULT_PREFS };
}

export function isAnimatedAvatarUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return /^data:image\/gif/i.test(url) || /\.gif($|\?)/i.test(url);
}

export function playNotificationSound() {
  try {
    const AudioCtor =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    const ctx = new AudioCtor();
    const now = ctx.currentTime;
    const playTone = (freq: number, start: number, duration: number, gainValue: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(0, now + start);
      gain.gain.linearRampToValueAtTime(gainValue, now + start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + duration + 0.02);
    };
    playTone(880, 0, 0.16, 0.05);
    playTone(1174.66, 0.12, 0.22, 0.045);
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 700);
  } catch {
    // Sound is optional.
  }
}
