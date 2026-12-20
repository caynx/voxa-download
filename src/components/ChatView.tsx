import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { AlertCircle, ArrowDown, ArrowUp, Loader2, MessagesSquare, Reply, Send, SmilePlus, X } from 'lucide-react';
import { api, errorMessage } from '../api';
import type { Message, ScopeType, ServerEmoji, ToastFn, TypingUser, User } from '../types';
import type { Realtime } from '../hooks/useSocket';
import { useI18n } from '../lib/i18n';
import { dayLabel, formatTime, isSameDay } from '../lib/time';
import { MessageItem } from './MessageItem';
import { EmojiPicker } from './EmojiPicker';


type ChatViewProps = {
  scopeType: ScopeType;
  scopeId: number;
  me: User;
  realtime: Realtime;
  customEmojis: ServerEmoji[];
  canModerate: boolean;
  placeholder: string;
  emptyTitle: string;
  emptyText: string;
  emptyIcon?: ReactNode;
  onToast: ToastFn;
  onOpenProfile?: (user: User) => void;
};

const PAGE_SIZE = 50;

function resizeTextarea(textarea: HTMLTextAreaElement | null) {
  if (!textarea) return;
  textarea.style.height = 'auto';
  textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`;
}

export function ChatView({
  scopeType,
  scopeId,
  me,
  realtime,
  customEmojis,
  canModerate,
  placeholder,
  emptyTitle,
  emptyText,
  emptyIcon,
  onToast,
  onOpenProfile,
}: ChatViewProps) {
  const { t } = useI18n();
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [typingUsers, setTypingUsers] = useState<Record<number, TypingUser>>({});
  const [reactionPickerFor, setReactionPickerFor] = useState<number | null>(null);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [showJump, setShowJump] = useState(false);
  const [atBottom, setAtBottom] = useState(true);

  const messagesRef = useRef<Message[]>([]);
  const atBottomRef = useRef(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const typingTimersRef = useRef(new Map<number, number>());
  const lastTypingSentRef = useRef(0);

  messagesRef.current = messages;
  atBottomRef.current = atBottom;

  const basePath = scopeType === 'channel' ? `/api/channels/${scopeId}/messages` : `/api/dms/${scopeId}/messages`;

  const customEmojiMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const emoji of customEmojis) map[emoji.name] = emoji.url;
    return map;
  }, [customEmojis]);

  const scrollToBottom = useCallback((smooth = false) => {
    window.requestAnimationFrame(() => {
      const element = scrollRef.current;
      if (!element) return;
      if (smooth) element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' });
      else element.scrollTop = element.scrollHeight;
      atBottomRef.current = true;
      setAtBottom(true);
      setShowJump(false);
    });
  }, []);

  // Initial page load (also used by "Tekrar dene").
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    api<{ messages: Message[] }>(`${basePath}?limit=${PAGE_SIZE}`)
      .then((response) => {
        if (cancelled) return;
        const loaded = response.messages;
        setMessages((previous) => {
          const ids = new Set(previous.map((message) => message.id));
          const merged = [...loaded.filter((message) => !ids.has(message.id)), ...previous].sort((a, b) => a.id - b.id);
          messagesRef.current = merged;
          return merged;
        });
        setHasMore(loaded.length >= PAGE_SIZE);
        setLoading(false);
      })
      .catch((error) => {
        if (cancelled) return;
        setLoadError(errorMessage(error));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [basePath, reloadKey]);

  // Jump to the newest message once the first page is rendered.
  useLayoutEffect(() => {
    if (loading || loadError) return;
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
    atBottomRef.current = true;
    setAtBottom(true);
    setShowJump(false);
  }, [loading, loadError]);

  const clearTyping = useCallback((userId: number) => {
    const timer = typingTimersRef.current.get(userId);
    if (timer) window.clearTimeout(timer);
    typingTimersRef.current.delete(userId);
    setTypingUsers((previous) => {
      if (!previous[userId]) return previous;
      const next = { ...previous };
      delete next[userId];
      return next;
    });
  }, []);

  const markTyping = useCallback(
    (user: TypingUser) => {
      const existing = typingTimersRef.current.get(user.id);
      if (existing) window.clearTimeout(existing);
      const timer = window.setTimeout(() => {
        typingTimersRef.current.delete(user.id);
        setTypingUsers((previous) => {
          if (!previous[user.id]) return previous;
          const next = { ...previous };
          delete next[user.id];
          return next;
        });
      }, 4200);
      typingTimersRef.current.set(user.id, timer);
      setTypingUsers((previous) => ({ ...previous, [user.id]: user }));
    },
    [],
  );

  // Live updates for this conversation.
  useEffect(() => {
    const off = realtime.on((event) => {
      if (event.type === 'message:new' || event.type === 'message:update') {
        if (event.scope !== scopeType || Number(event.targetId) !== scopeId) return;
        const incoming = event.message as Message;
        const current = messagesRef.current;
        const exists = current.some((message) => message.id === incoming.id);
        const next = exists ? current.map((message) => (message.id === incoming.id ? incoming : message)) : [...current, incoming];
        messagesRef.current = next;
        setMessages(next);
        if (!exists) {
          if (incoming.author.id !== me.id) clearTyping(incoming.author.id);
          if (incoming.author.id === me.id || atBottomRef.current) scrollToBottom(true);
          else setShowJump(true);
        }
      } else if (event.type === 'message:delete') {
        if (event.scope !== scopeType || Number(event.targetId) !== scopeId) return;
        const messageId = Number(event.messageId);
        const next = messagesRef.current.filter((message) => message.id !== messageId);
        messagesRef.current = next;
        setMessages(next);
        setReactionPickerFor((current) => (current === messageId ? null : current));
      } else if (event.type === 'typing') {
        if (event.scope !== scopeType || Number(event.targetId) !== scopeId) return;
        const user = event.user as TypingUser;
        if (!user || Number(event.userId) === me.id) return;
        markTyping(user);
      } else if (event.type === 'user:update') {
        const updated = event.user as User;
        const next = messagesRef.current.map((message) => ({
          ...message,
          author: message.author.id === updated.id ? { ...message.author, ...updated } : message.author,
          replyTo:
            message.replyTo && message.replyTo.author.id === updated.id
              ? { ...message.replyTo, author: { ...message.replyTo.author, displayName: updated.displayName, username: updated.username, avatarUrl: updated.avatarUrl } }
              : message.replyTo,
        }));
        messagesRef.current = next;
        setMessages(next);
      }
    });
    return off;
  }, [clearTyping, markTyping, me.id, realtime, scopeId, scopeType, scrollToBottom]);

  // Clear typing timers on unmount.
  useEffect(() => {
    const timers = typingTimersRef.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const upsertMessage = useCallback((incoming: Message) => {
    const current = messagesRef.current;
    const exists = current.some((message) => message.id === incoming.id);
    const next = exists ? current.map((message) => (message.id === incoming.id ? incoming : message)) : [...current, incoming];
    messagesRef.current = next;
    setMessages(next);
  }, []);

  const loadMore = async () => {
    if (loadingMore || !hasMore || messagesRef.current.length === 0) return;
    const element = scrollRef.current;
    const previousHeight = element?.scrollHeight ?? 0;
    setLoadingMore(true);
    try {
      const response = await api<{ messages: Message[] }>(`${basePath}?before=${messagesRef.current[0].id}&limit=${PAGE_SIZE}`);
      const older = response.messages;
      setMessages((previous) => {
        const ids = new Set(previous.map((message) => message.id));
        const next = [...older.filter((message) => !ids.has(message.id)), ...previous];
        messagesRef.current = next;
        return next;
      });
      setHasMore(older.length >= PAGE_SIZE);
      window.requestAnimationFrame(() => {
        const current = scrollRef.current;
        if (current) current.scrollTop = current.scrollHeight - previousHeight;
      });
    } catch (error) {
      onToast(errorMessage(error), 'error');
    } finally {
      setLoadingMore(false);
    }
  };

  const sendMessage = async () => {
    const content = draft.trim();
    if (!content || sending) return;
    if (content.length > 4000) {
      onToast(t('Mesaj en fazla 4000 karakter olabilir.', 'Messages can be at most 4000 characters.'), 'error');
      return;
    }
    setSending(true);
    try {
      const response = await api<{ message: Message }>(basePath, {
        method: 'POST',
        body: { content, replyToId: replyTo?.id ?? null },
      });
      upsertMessage(response.message);
      setDraft('');
      setReplyTo(null);
      setEmojiOpen(false);
      lastTypingSentRef.current = 0;
      scrollToBottom(true);
      window.requestAnimationFrame(() => {
        resizeTextarea(textareaRef.current);
        textareaRef.current?.focus();
      });
    } catch (error) {
      onToast(errorMessage(error), 'error');
    } finally {
      setSending(false);
    }
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);
    window.requestAnimationFrame(() => resizeTextarea(textareaRef.current));
    const now = Date.now();
    if (value.trim() && now - lastTypingSentRef.current > 2200) {
      lastTypingSentRef.current = now;
      realtime.send({ type: 'typing', scope: scopeType, targetId: scopeId });
    }
  };

  const insertEmoji = (emoji: string) => {
    const text = emoji.startsWith(':') ? `${emoji} ` : emoji;
    const textarea = textareaRef.current;
    const current = draft;
    const start = textarea?.selectionStart ?? current.length;
    const end = textarea?.selectionEnd ?? current.length;
    const next = current.slice(0, start) + text + current.slice(end);
    if (next.length > 4000) {
      onToast(t('Mesaj en fazla 4000 karakter olabilir.', 'Messages can be at most 4000 characters.'), 'error');
      return;
    }
    setDraft(next);
    window.requestAnimationFrame(() => {
      const element = textareaRef.current;
      if (!element) return;
      element.focus();
      const cursor = start + text.length;
      element.setSelectionRange(cursor, cursor);
      resizeTextarea(element);
    });
  };

  const handleComposerKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      if (event.nativeEvent.isComposing) return;
      event.preventDefault();
      void sendMessage();
    }
  };

  const handleEdit = async (messageId: number, content: string): Promise<boolean> => {
    try {
      const response = await api<{ message: Message }>(`/api/messages/${messageId}`, {
        method: 'PATCH',
        body: { content },
      });
      upsertMessage(response.message);
      return true;
    } catch (error) {
      onToast(errorMessage(error), 'error');
      return false;
    }
  };

  const handleDelete = async (messageId: number) => {
    const ok = window.confirm(
      t('Bu mesajı silmek istediğine emin misin? Bu işlem geri alınamaz.', 'Are you sure you want to delete this message? This cannot be undone.'),
    );
    if (!ok) return;
    try {
      await api(`/api/messages/${messageId}`, { method: 'DELETE' });
      const next = messagesRef.current.filter((message) => message.id !== messageId);
      messagesRef.current = next;
      setMessages(next);
    } catch (error) {
      onToast(errorMessage(error), 'error');
    }
  };

  const handleReact = async (messageId: number, emoji: string) => {
    try {
      const response = await api<{ message: Message }>(`/api/messages/${messageId}/reactions`, {
        method: 'POST',
        body: { emoji },
      });
      upsertMessage(response.message);
    } catch (error) {
      onToast(errorMessage(error), 'error');
    }
  };

  const startReply = (message: Message) => {
    setReplyTo(message);
    setEmojiOpen(false);
    setReactionPickerFor(null);
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const typingNames = Object.values(typingUsers).map((user) => user.displayName);
  const typingText =
    typingNames.length === 0
      ? ''
      : typingNames.length === 1
        ? t(`${typingNames[0]} yazıyor...`, `${typingNames[0]} is typing...`)
        : typingNames.length === 2
          ? t(`${typingNames[0]} ve ${typingNames[1]} yazıyor...`, `${typingNames[0]} and ${typingNames[1]} are typing...`)
          : t(
              `${typingNames.slice(0, 2).join(', ')} ve ${typingNames.length - 2} kişi daha yazıyor...`,
              `${typingNames.slice(0, 2).join(', ')} and ${typingNames.length - 2} more are typing...`,
            );

  const items = useMemo(() => {
    const nodes: ReactNode[] = [];
    let previous: Message | null = null;
    for (const message of messages) {
      const showDay = !previous || !isSameDay(previous.createdAt, message.createdAt);
      if (showDay) {
        nodes.push(
          <div className="day-divider" key={`day-${message.id}`}>
            <span>{dayLabel(message.createdAt)}</span>
          </div>,
        );
      }
      const compact =
        !showDay &&
        previous !== null &&
        previous.author.id === message.author.id &&
        !message.replyTo &&
        message.createdAt - previous.createdAt < 5 * 60 * 1000;
      nodes.push(
        <MessageItem
          key={message.id}
          message={message}
          compact={compact}
          me={me}
          canDeleteAny={canModerate}
          customEmojis={customEmojiMap}
          pickerOpen={reactionPickerFor === message.id}
          onTogglePicker={() => setReactionPickerFor((current) => (current === message.id ? null : message.id))}
          onClosePicker={() => setReactionPickerFor(null)}
          onReply={startReply}
          onEdit={handleEdit}
          onDelete={(messageId) => void handleDelete(messageId)}
          onReact={(messageId, emoji) => {
            setReactionPickerFor(null);
            void handleReact(messageId, emoji);
          }}
          onOpenProfile={onOpenProfile}
        />,
      );
      previous = message;
    }
    return nodes;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, me, canModerate, customEmojiMap, reactionPickerFor, onOpenProfile]);

  return (
    <div className="chat-view">
      <div
        className="messages-scroll"
        ref={scrollRef}
        onScroll={(event) => {
          const element = event.currentTarget;
          const nearBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 120;
          if (nearBottom !== atBottomRef.current) setAtBottom(nearBottom);
          atBottomRef.current = nearBottom;
          if (nearBottom) setShowJump(false);
        }}
      >
        <div className="messages-inner">
          {loading ? (
            <div className="messages-skeleton" aria-label={t('Mesajlar yükleniyor', 'Loading messages')}>
              {[0, 1, 2, 3].map((index) => (
                <div className="skeleton-row" key={index}>
                  <span className="skeleton skeleton-avatar" />
                  <div className="skeleton-lines">
                    <span className="skeleton skeleton-line short" />
                    <span className="skeleton skeleton-line" />
                    <span className="skeleton skeleton-line medium" />
                  </div>
                </div>
              ))}
            </div>
          ) : loadError ? (
            <div className="empty-state chat-empty">
              <div className="empty-orb error">
                <AlertCircle size={32} />
              </div>
              <h3>{t('Mesajlar yüklenemedi', 'Could not load messages')}</h3>
              <p>{loadError}</p>
              <button type="button" className="btn btn-secondary" onClick={() => setReloadKey((key) => key + 1)}>
                {t('Tekrar dene', 'Try again')}</button>
            </div>
          ) : (
            <>
              {messages.length >= PAGE_SIZE && (
                <div className="load-more-wrap">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void loadMore()} disabled={loadingMore || !hasMore}>
                    {loadingMore ? <Loader2 size={15} className="spin" /> : <ArrowUp size={15} />}
                    {hasMore ? t('Daha eski mesajları yükle', 'Load older messages') : t('En eski mesaja ulaştın', 'Reached the beginning')}
                  </button>
                </div>
              )}
              {messages.length === 0 ? (
                <div className="empty-state chat-empty">
                  <div className="empty-orb">{emptyIcon ?? <MessagesSquare size={32} />}</div>
                  <h3>{emptyTitle}</h3>
                  <p>{emptyText}</p>
                </div>
              ) : (
                <div className="message-list">{items}</div>
              )}
            </>
          )}
        </div>
      </div>

      {showJump && !loading && (
        <button type="button" className="jump-new" onClick={() => scrollToBottom(true)}>
          <ArrowDown size={15} /> {t('Yeni mesajlar', 'New messages')}</button>
      )}

      <div className="composer-wrap">
        <div className="typing-line" aria-live="polite">
          {typingText && (
            <>
              <span className="typing-dots">
                <i />
                <i />
                <i />
              </span>
              <span>{typingText}</span>
            </>
          )}
        </div>

        <div className="composer">
          {emojiOpen && (
            <EmojiPicker
              onPick={insertEmoji}
              onClose={() => setEmojiOpen(false)}
              customEmojis={customEmojis}
            />
          )}

          {replyTo && (
            <div className="composer-reply">
              <Reply size={14} />
              <div className="composer-reply-text">
                <strong>{replyTo.author.displayName}</strong>
                <span>{replyTo.content.replace(/\s+/g, ' ').slice(0, 110)}</span>
              </div>
              <button type="button" className="icon-btn" onClick={() => setReplyTo(null)} aria-label={t('Yanıtı iptal et', 'Cancel reply')} title={t('Yanıtı iptal et', 'Cancel reply')}>
                <X size={16} />
              </button>
            </div>
          )}

          <div className="composer-box">
            <button
              type="button"
              className={`composer-icon ${emojiOpen ? 'active' : ''}`.trim()}
              onClick={() => setEmojiOpen((open) => !open)}
              title={t('Emoji ekle', 'Add emoji')}
              aria-label={t('Emoji ekle', 'Add emoji')}
              aria-expanded={emojiOpen}
            >
              <SmilePlus size={21} />
            </button>
            <textarea
              ref={textareaRef}
              rows={1}
              value={draft}
              onChange={(event) => handleDraftChange(event.target.value)}
              onKeyDown={handleComposerKeyDown}
              placeholder={placeholder}
              maxLength={4000}
              aria-label={t('Mesaj yaz', 'Write a message')}
            />
            <button
              type="button"
              className="send-btn"
              onClick={() => void sendMessage()}
              disabled={!draft.trim() || sending}
              title={t('Gönder (Enter)', 'Send (Enter)')}
              aria-label={t('Mesajı gönder', 'Send message')}
            >
              {sending ? <Loader2 size={18} className="spin" /> : <Send size={18} />}
            </button>
          </div>

          <div className="composer-hint">
            <span>
              <kbd>Enter</kbd> {t('gönder', 'send')} · <kbd>Shift</kbd> + <kbd>Enter</kbd> {t('yeni satır', 'new line')}
            </span>
            {draft.length > 3400 && <span className={`char-count ${draft.length >= 4000 ? 'limit' : ''}`}>{draft.length}/4000</span>}
          </div>
        </div>
      </div>
    </div>
  );
}
