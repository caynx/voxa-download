import { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Search, Smile, X } from 'lucide-react';
import { resolveMediaUrl } from '../api';
import { EMOJI_CATEGORIES, searchEmojis, type EmojiItem } from '../lib/emojis';
import { useI18n } from '../lib/i18n';
import type { ServerEmoji } from '../types';


const RECENTS_KEY = 'orbit_recent_emojis';

function loadRecents(): string[] {
  try {
    const raw = localStorage.getItem(RECENTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((value) => typeof value === 'string').slice(0, 24) : [];
  } catch {
    return [];
  }
}

function saveRecents(list: string[]) {
  try {
    localStorage.setItem(RECENTS_KEY, JSON.stringify(list.slice(0, 24)));
  } catch {
    // ignore
  }
}

type EmojiPickerProps = {
  onPick: (emoji: string) => void;
  onClose: () => void;
  customEmojis?: ServerEmoji[];
  className?: string;
};

export function EmojiPicker({ onPick, onClose, customEmojis = [], className = '' }: EmojiPickerProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [recents, setRecents] = useState<string[]>(() => loadRecents());
  const [activeTab, setActiveTab] = useState<string>(() => (loadRecents().length > 0 ? 'recent' : EMOJI_CATEGORIES[0].id));
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const results = useMemo(() => searchEmojis(query), [query]);
  const activeCategory = EMOJI_CATEGORIES.find((category) => category.id === activeTab);
  const searchActive = query.trim().length > 0;
  const recentEmojis: EmojiItem[] = recents
    .map((emoji) => ({ e: emoji, k: '' }))
    .filter((item) => item.e);
  const customTabActive = activeTab === 'custom';

  const pick = (emoji: string) => {
    if (emoji.trim() && !emoji.startsWith(':')) {
      const next = [emoji, ...recents.filter((item) => item !== emoji)].slice(0, 24);
      setRecents(next);
      saveRecents(next);
    }
    onPick(emoji);
  };

  const renderEmojiGrid = (items: EmojiItem[]) => (
    <div className="emoji-grid">
      {items.map((item, index) => (
        <button
          key={`${item.e}-${index}`}
          type="button"
          className="emoji-cell"
          onClick={() => pick(item.e)}
          title={item.k || item.e}
          aria-label={item.k || item.e}
        >
          {item.e}
        </button>
      ))}
    </div>
  );

  return (
    <>
      <div className="picker-backdrop" onClick={onClose} />
      <div ref={panelRef} className={`emoji-picker ${className}`.trim()} role="dialog" aria-label={t('Emoji seç', 'Pick an emoji')}>
        <div className="emoji-picker-head">
          <div className="emoji-search">
            <Search size={15} />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('Emoji ara (gül, kalp, kutlama...)', 'Search emoji (smile, heart, party...)')}
              aria-label={t('Emoji ara', 'Search emoji')}
            />
            {query && (
              <button type="button" className="emoji-search-clear" onClick={() => setQuery('')} aria-label={t('Aramayı temizle', 'Clear search')}>
                <X size={13} />
              </button>
            )}
          </div>
          <button type="button" className="icon-btn emoji-picker-close" onClick={onClose} aria-label={t('Kapat', 'Close')}>
            <X size={16} />
          </button>
        </div>

        <div className="emoji-tabs" role="tablist">
          {recents.length > 0 && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'recent'}
              className={`emoji-tab ${activeTab === 'recent' ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('recent');
                setQuery('');
              }}
              title={t('Sık kullanılanlar', 'Frequently used')}
            >
              <Clock size={15} />
            </button>
          )}
          {EMOJI_CATEGORIES.map((category) => (
            <button
              key={category.id}
              type="button"
              role="tab"
              aria-selected={activeTab === category.id}
              className={`emoji-tab ${activeTab === category.id ? 'active' : ''}`}
              onClick={() => {
                setActiveTab(category.id);
                setQuery('');
              }}
              title={category.label}
            >
              {category.icon}
            </button>
          ))}
          {customEmojis.length > 0 && (
            <button
              type="button"
              role="tab"
              aria-selected={customTabActive}
              className={`emoji-tab ${customTabActive ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('custom');
                setQuery('');
              }}
              title={t('Sunucu emojileri', 'Server emojis')}
            >
              <Smile size={15} />
            </button>
          )}
        </div>

        <div className="emoji-picker-body">
          {searchActive ? (
            results.length > 0 ? (
              renderEmojiGrid(results)
            ) : (
              <div className="emoji-empty">{t(`"${query}" için emoji bulunamadı.`, `No emoji found for "${query}".`)}</div>
            )
          ) : activeTab === 'recent' ? (
            recentEmojis.length > 0 ? (
              renderEmojiGrid(recentEmojis)
            ) : (
              <div className="emoji-empty">{t('Henüz kullanılan emoji yok.', 'No recently used emojis yet.')}</div>
            )
          ) : customTabActive ? (
            <div className="emoji-grid custom-grid">
              {customEmojis.map((emoji) => (
                <button
                  key={emoji.id}
                  type="button"
                  className="emoji-cell custom"
                  onClick={() => pick(`:${emoji.name}:`)}
                  title={`:${emoji.name}:`}
                  aria-label={emoji.name}
                >
                  <img src={resolveMediaUrl(emoji.url)} alt={emoji.name} draggable={false} />
                </button>
              ))}
            </div>
          ) : (
            <>
              <div className="emoji-category-label">{activeCategory?.label ?? t('Emojiler', 'Emojis')}</div>
              {renderEmojiGrid(activeCategory?.emojis ?? [])}
            </>
          )}
        </div>
        <div className="emoji-picker-foot">
          <span>{t('Emojiye tıkla, mesajına eklensin.', 'Click an emoji to insert it.')}</span>
        </div>
      </div>
    </>
  );
}
