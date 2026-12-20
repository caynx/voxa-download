import { useEffect, useRef, useState } from 'react';
import { Pencil, Reply, SmilePlus, Trash2 } from 'lucide-react';
import type { Message, User } from '../types';
import { RichText } from '../lib/richText';
import { useI18n } from '../lib/i18n';
import { formatFullDate, formatTime } from '../lib/time';
import { Avatar } from './Avatar';
import { EmojiPicker } from './EmojiPicker';


type MessageItemProps = {
  message: Message;
  compact: boolean;
  me: User;
  canDeleteAny: boolean;
  customEmojis: Record<string, string>;
  pickerOpen: boolean;
  onTogglePicker: () => void;
  onClosePicker: () => void;
  onReply: (message: Message) => void;
  onEdit: (messageId: number, content: string) => Promise<boolean>;
  onDelete: (messageId: number) => void;
  onReact: (messageId: number, emoji: string) => void;
  onOpenProfile?: (user: User) => void;
};

export function MessageItem({
  message,
  compact,
  me,
  canDeleteAny,
  customEmojis,
  pickerOpen,
  onTogglePicker,
  onClosePicker,
  onReply,
  onEdit,
  onDelete,
  onReact,
  onOpenProfile,
}: MessageItemProps) {
  const { t } = useI18n();
  const mine = message.author.id === me.id;
  const canDelete = mine || canDeleteAny;
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(message.content);
  const [saving, setSaving] = useState(false);
  const editRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!editing) return;
    const textarea = editRef.current;
    if (!textarea) return;
    textarea.focus();
    const length = textarea.value.length;
    textarea.setSelectionRange(length, length);
  }, [editing]);

  const startEditing = () => {
    onClosePicker();
    setEditDraft(message.content);
    setEditing(true);
  };

  const cancelEditing = () => {
    setEditing(false);
    setEditDraft(message.content);
  };

  const saveEdit = async () => {
    const content = editDraft.trim();
    if (!content || saving) return;
    if (content === message.content) {
      setEditing(false);
      return;
    }
    setSaving(true);
    const ok = await onEdit(message.id, content);
    setSaving(false);
    if (ok) setEditing(false);
  };

  const openAuthor = () => {
    if (onOpenProfile) onOpenProfile(message.author);
  };

  return (
    <div className={`message ${compact ? 'compact' : ''} ${mine ? 'mine' : ''} ${pickerOpen ? 'picker-open' : ''}`.trim()}>
      {!compact && (
        <button type="button" className="message-avatar-btn" onClick={openAuthor} title={message.author.displayName}>
          <Avatar user={message.author} size={40} />
        </button>
      )}

      <div className="message-main">
        {message.replyTo && !editing && (
          <div className="reply-preview">
            <Reply size={13} />
            <span className="reply-bar" />
            <button
              type="button"
              className="reply-author"
              onClick={() => onOpenProfile?.(message.replyTo!.author as User)}
            >
              {message.replyTo.author.displayName}
            </button>
            <span className="reply-text">{message.replyTo.content.replace(/\s+/g, ' ')}</span>
          </div>
        )}

        {!compact && !editing && (
          <div className="message-meta">
            <button type="button" className="message-author" onClick={openAuthor}>
              {message.author.displayName}
            </button>
            <span className="message-handle">{message.author.username}</span>
            <time dateTime={new Date(message.createdAt).toISOString()} title={formatFullDate(message.createdAt)}>
              {formatTime(message.createdAt)}
            </time>
          </div>
        )}

        {editing ? (
          <div className="edit-box">
            <textarea
              ref={editRef}
              value={editDraft}
              onChange={(event) => setEditDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  cancelEditing();
                } else if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void saveEdit();
                }
              }}
              rows={Math.min(6, Math.max(1, editDraft.split('\n').length))}
              maxLength={4000}
              aria-label={t('Mesajı düzenle', 'Edit message')}
            />
            <div className="edit-actions">
              <span>
                <kbd>Enter</kbd> {t('kaydet', 'save')} · <kbd>Esc</kbd> {t('iptal', 'cancel')}</span>
              <div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={cancelEditing} disabled={saving}>
                  {t('İptal', 'Cancel')}</button>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void saveEdit()} disabled={saving || !editDraft.trim()}>
                  {saving ? t('Kaydediliyor...', 'Saving...') : t('Kaydet', 'Save')}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="message-content-wrap">
            <RichText content={message.content} customEmojis={customEmojis} className="message-text" />
            {message.editedAt && (
              <span className="edited-mark" title={t(`Düzenlendi: ${formatFullDate(message.editedAt)}`, `Edited: ${formatFullDate(message.editedAt)}`)}>
                {t('(düzenlendi)', '(edited)')}</span>
            )}
          </div>
        )}

        {!editing && message.reactions.length > 0 && (
          <div className="reactions">
            {message.reactions.map((reaction) => (
              <button
                key={reaction.emoji}
                type="button"
                className={`reaction ${reaction.me ? 'me' : ''}`}
                onClick={() => onReact(message.id, reaction.emoji)}
                title={reaction.me ? t('Tepkini kaldır', 'Remove reaction') : t('Aynı tepkiyi ver', 'Add reaction')}
                aria-pressed={reaction.me}
              >
                <span className="reaction-emoji">{reaction.emoji}</span>
                <span className="reaction-count">{reaction.count}</span>
              </button>
            ))}
            <button type="button" className="reaction add" onClick={onTogglePicker} title={t('Tepki ekle', 'Add reaction')} aria-label={t('Tepki ekle', 'Add reaction')}>
              <SmilePlus size={14} />
            </button>
          </div>
        )}

        {compact && !editing && (
          <time className="compact-time" dateTime={new Date(message.createdAt).toISOString()} title={formatFullDate(message.createdAt)}>
            {formatTime(message.createdAt)}
          </time>
        )}
      </div>

      {!editing && (
        <div className={`message-actions ${pickerOpen ? 'open' : ''}`.trim()}>
          <div className="message-react-wrap">
            <button
              type="button"
              className={`msg-action ${pickerOpen ? 'active' : ''}`.trim()}
              onClick={onTogglePicker}
              title={t('Tepki ekle', 'Add reaction')}
              aria-label={t('Tepki ekle', 'Add reaction')}
              aria-expanded={pickerOpen}
            >
              <SmilePlus size={16} />
            </button>
            {pickerOpen && (
              <EmojiPicker
                className="reaction-picker"
                onPick={(emoji) => onReact(message.id, emoji)}
                onClose={onClosePicker}
              />
            )}
          </div>
          <button type="button" className="msg-action" onClick={() => onReply(message)} title={t('Yanıtla', 'Reply')} aria-label={t('Yanıtla', 'Reply')}>
            <Reply size={16} />
          </button>
          {mine && (
            <button type="button" className="msg-action" onClick={startEditing} title={t('Düzenle', 'Edit')} aria-label={t('Düzenle', 'Edit')}>
              <Pencil size={16} />
            </button>
          )}
          {canDelete && (
            <button type="button" className="msg-action danger" onClick={() => onDelete(message.id)} title={t('Sil', 'Delete')} aria-label={t('Sil', 'Delete')}>
              <Trash2 size={16} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
