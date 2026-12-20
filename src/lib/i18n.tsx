import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type Language = 'tr' | 'en';

const LANG_KEY = 'voxa.lang';

export function getStoredLang(): Language {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'en' || saved === 'tr') return saved;
  } catch {
    // ignore storage errors
  }
  return 'tr';
}

export function setStoredLang(lang: Language) {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    // ignore storage errors
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
    document.title = lang === 'en' ? 'Voxa — Your community, your voice' : 'Voxa — Kendi topluluğun, kendi sesin';
  }
}

export function trText(tr: string, en: string, lang: Language = getStoredLang()): string {
  return lang === 'en' ? en : tr;
}

type I18nContextValue = {
  lang: Language;
  setLang: (lang: Language) => void;
  t: (tr: string, en: string) => string;
};

const I18nContext = createContext<I18nContextValue>({
  lang: 'tr',
  setLang: () => undefined,
  t: (tr) => tr,
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(() => getStoredLang());

  useEffect(() => {
    setStoredLang(lang);
  }, [lang]);

  const setLang = useCallback((next: Language) => {
    setLangState(next);
    setStoredLang(next);
  }, []);

  const t = useCallback((tr: string, en: string) => (lang === 'en' ? en : tr), [lang]);

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

/** Crisp inline SVG Turkish flag (renders reliably on Windows too). */
export function FlagTR({ size = 18 }: { size?: number }) {
  const h = Math.round(size * 0.67);
  return (
    <svg width={size} height={h} viewBox="0 0 36 24" aria-hidden="true" className="flag-svg">
      <rect width="36" height="24" rx="3" fill="#E30A17" />
      <circle cx="14.5" cy="12" r="6" fill="#FFFFFF" />
      <circle cx="16" cy="12" r="4.8" fill="#E30A17" />
      <polygon
        fill="#FFFFFF"
        points="21.5,12 23.1,12.5 22.1,11.1 22.1,12.9 23.1,11.5"
        transform="rotate(-18 22.3 12)"
      />
    </svg>
  );
}

/** Crisp inline SVG United Kingdom flag (renders reliably on Windows too). */
export function FlagEN({ size = 18 }: { size?: number }) {
  const h = Math.round(size * 0.67);
  return (
    <svg width={size} height={h} viewBox="0 0 36 24" aria-hidden="true" className="flag-svg">
      <clipPath id="voxa-gb-clip">
        <rect width="36" height="24" rx="3" />
      </clipPath>
      <g clipPath="url(#voxa-gb-clip)">
        <rect width="36" height="24" fill="#012169" />
        <path d="M0 0 L36 24 M36 0 L0 24" stroke="#FFFFFF" strokeWidth="5" />
        <path d="M0 0 L36 24 M36 0 L0 24" stroke="#C8102E" strokeWidth="2.6" />
        <path d="M18 0 V24 M0 12 H36" stroke="#FFFFFF" strokeWidth="8" />
        <path d="M18 0 V24 M0 12 H36" stroke="#C8102E" strokeWidth="4.5" />
      </g>
    </svg>
  );
}

type LanguageSwitcherProps = {
  compact?: boolean;
  className?: string;
};

export function LanguageSwitcher({ compact = false, className = '' }: LanguageSwitcherProps) {
  const { lang, setLang, t } = useI18n();
  return (
    <div
      className={`lang-switcher ${compact ? 'compact' : ''} ${className}`.trim()}
      role="group"
      aria-label={t('Dil seçimi', 'Language selection')}
    >
      <button
        type="button"
        className={`lang-btn ${lang === 'tr' ? 'active' : ''}`.trim()}
        onClick={() => setLang('tr')}
        aria-pressed={lang === 'tr'}
        title="Türkçe"
      >
        <FlagTR size={compact ? 16 : 18} />
        <span>TR</span>
      </button>
      <button
        type="button"
        className={`lang-btn ${lang === 'en' ? 'active' : ''}`.trim()}
        onClick={() => setLang('en')}
        aria-pressed={lang === 'en'}
        title="English"
      >
        <FlagEN size={compact ? 16 : 18} />
        <span>EN</span>
      </button>
    </div>
  );
}
