import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Copy,
  Hash,
  ImagePlus,
  Link2,
  Loader2,
  Plus,
  Settings,
  SmilePlus,
  Trash2,
  Upload,
  UserPlus,
  Volume2,
} from 'lucide-react';
import { api, errorMessage, resolveMediaUrl } from '../api';
import type { ServerDetail, ServerEmoji, ServerSettingsTab, ToastFn, User } from '../types';
import { fileToSquareDataUrl } from '../lib/image';
import { useI18n } from '../lib/i18n';
import { Modal } from './Modal';
import { ServerIcon } from './Avatar';


type IconType = typeof Settings;

const ALL_TABS: { id: ServerSettingsTab; label: string; en: string; icon: IconType }[] = [
  { id: 'general', label: 'Genel', en: 'General', icon: Settings },
  { id: 'invite', label: 'Davet', en: 'Invite', icon: UserPlus },
  { id: 'channels', label: 'Kanallar', en: 'Channels', icon: Hash },
  { id: 'emojis', label: 'Emojiler', en: 'Emojis', icon: SmilePlus },
  { id: 'danger', label: 'Tehlike Bölgesi', en: 'Danger Zone', icon: AlertTriangle },
];

type ServerSettingsModalProps = {
  server: ServerDetail;
  me: User;
  initialTab: ServerSettingsTab;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
  onExited: (serverId: number) => void;
  toast: ToastFn;
};

export function ServerSettingsModal({ server, me, initialTab, onClose, onChanged, onExited, toast }: ServerSettingsModalProps) {
  const { lang, t } = useI18n();
  const isManager = server.role === 'owner' || server.role === 'admin';
  const isOwner = server.ownerId === me.id || server.role === 'owner';
  const tabs = isManager ? ALL_TABS : ALL_TABS.filter((item) => item.id === 'invite' || item.id === 'danger');
  const safeInitial = tabs.some((item) => item.id === initialTab) ? initialTab : 'invite';

  const [tab, setTab] = useState<ServerSettingsTab>(safeInitial);

  // General tab state
  const [name, setName] = useState(server.name);
  const [description, setDescription] = useState(server.description ?? '');
  const [iconUrl, setIconUrl] = useState<string | null>(server.iconUrl);
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [savingGeneral, setSavingGeneral] = useState(false);

  // Channels tab state
  const [channelName, setChannelName] = useState('');
  const [channelType, setChannelType] = useState<'text' | 'voice'>('text');
  const [creatingChannel, setCreatingChannel] = useState(false);
  const [deletingChannelId, setDeletingChannelId] = useState<number | null>(null);

  // Emojis tab state
  const [emojiName, setEmojiName] = useState('');
  const [emojiDataUrl, setEmojiDataUrl] = useState<string | null>(null);
  const [addingEmoji, setAddingEmoji] = useState(false);
  const [deletingEmojiId, setDeletingEmojiId] = useState<number | null>(null);

  // Danger tab state
  const [confirming, setConfirming] = useState<'leave' | 'delete' | null>(null);
  const [leavingOrDeleting, setLeavingOrDeleting] = useState(false);

  useEffect(() => {
    setName(server.name);
    setDescription(server.description ?? '');
    setIconUrl(server.iconUrl);
    setConfirming(null);
    setChannelName('');
    setEmojiName('');
    setEmojiDataUrl(null);
    const allowed = isManager ? ALL_TABS : ALL_TABS.filter((item) => item.id === 'invite' || item.id === 'danger');
    setTab(allowed.some((item) => item.id === initialTab) ? initialTab : 'invite');
    // Reset when switching to another server.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server.id]);

  const copyText = async (text: string, successMessage: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(successMessage, 'success');
    } catch {
      toast("Panoya kopyalanamadı. Metni elle seçip kopyalayabilirsin.", 'error');
    }
  };

  const inviteLink = `${window.location.origin}/?davet=${server.inviteCode}`;

  const handleIconFile = async (file: File | undefined) => {
    if (!file) return;
    setUploadingIcon(true);
    try {
      const dataUrl = await fileToSquareDataUrl(file, 256, { quality: 0.86 });
      const response = await api<{ url: string }>('/api/upload', { method: 'POST', body: { dataUrl } });
      setIconUrl(response.url);
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setUploadingIcon(false);
    }
  };

  const saveGeneral = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingGeneral || uploadingIcon) return;
    if (name.trim().length < 2) {
      toast(t('Sunucu adı en az 2 karakter olmalı.', 'Server name must be at least 2 characters.'), 'error');
      return;
    }
    setSavingGeneral(true);
    try {
      await api(`/api/servers/${server.id}`, {
        method: 'PATCH',
        body: { name: name.trim(), description: description.trim(), iconUrl },
      });
      toast(t('Sunucu ayarları kaydedildi.', 'Server settings saved.'), 'success');
      await onChanged();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setSavingGeneral(false);
    }
  };

  const createChannel = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (creatingChannel) return;
    if (!channelName.trim()) {
      toast(t('Kanal adı yaz.', 'Enter a channel name.'), 'error');
      return;
    }
    setCreatingChannel(true);
    try {
      await api(`/api/servers/${server.id}/channels`, {
        method: 'POST',
        body: { name: channelName.trim(), type: channelType },
      });
      toast(
        channelType === 'voice' ? t('Ses kanalı oluşturuldu.', 'Voice channel created.') : t('Metin kanalı oluşturuldu.', 'Text channel created.'),
        'success',
      );
      setChannelName('');
      await onChanged();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setCreatingChannel(false);
    }
  };

  const deleteChannel = async (channelId: number, channelNameValue: string) => {
    const ok = window.confirm(`"${channelNameValue}" kanalı silinsin mi? Kanaldaki tüm mesajlar da silinir.`);
    if (!ok) return;
    setDeletingChannelId(channelId);
    try {
      await api(`/api/channels/${channelId}`, { method: 'DELETE' });
      toast("Kanal silindi.", 'info');
      await onChanged();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setDeletingChannelId(null);
    }
  };

  const handleEmojiFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await fileToSquareDataUrl(file, 96, { quality: 0.9, allowGif: true, maxGifBytes: 1_200_000 });
      setEmojiDataUrl(dataUrl);
      if (!emojiName.trim()) {
        const suggested = file.name
          .replace(/\.[^.]+$/, '')
          .toLocaleLowerCase('en-US')
          .replace(/[^a-z0-9_]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 20);
        if (suggested.length >= 2) setEmojiName(suggested);
      }
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  };

  const addEmoji = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (addingEmoji) return;
    const cleanName = emojiName.trim().toLocaleLowerCase('en-US').replace(/^:|:$/g, '');
    if (!/^[a-z0-9_]{2,20}$/.test(cleanName)) {
      toast("Emoji adı 2-20 karakter olmalı. Küçük harf, rakam ve alt çizgi kullan.", 'error');
      return;
    }
    if (!emojiDataUrl) {
      toast("Önce bir görsel seç.", 'error');
      return;
    }
    setAddingEmoji(true);
    try {
      const upload = await api<{ url: string }>('/api/upload', { method: 'POST', body: { dataUrl: emojiDataUrl } });
      await api(`/api/servers/${server.id}/emojis`, { method: 'POST', body: { name: cleanName, url: upload.url } });
      toast(`:${cleanName}: emojisi eklendi.`, 'success');
      setEmojiName('');
      setEmojiDataUrl(null);
      await onChanged();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setAddingEmoji(false);
    }
  };

  const deleteEmoji = async (emoji: ServerEmoji) => {
    const ok = window.confirm(`:${emoji.name}: emojisi silinsin mi?`);
    if (!ok) return;
    setDeletingEmojiId(emoji.id);
    try {
      await api(`/api/emojis/${emoji.id}`, { method: 'DELETE' });
      toast(`:${emoji.name}: emojisi silindi.`, 'info');
      await onChanged();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setDeletingEmojiId(null);
    }
  };

  const leaveServer = async () => {
    setLeavingOrDeleting(true);
    try {
      await api(`/api/servers/${server.id}/leave`, { method: 'POST' });
      toast(`${server.name} sunucusundan ayrıldın.`, 'info');
      onClose();
      onExited(server.id);
    } catch (error) {
      toast(errorMessage(error), 'error');
      setLeavingOrDeleting(false);
    }
  };

  const deleteServer = async () => {
    setLeavingOrDeleting(true);
    try {
      await api(`/api/servers/${server.id}`, { method: 'DELETE' });
      toast(`${server.name} sunucusu silindi.`, 'info');
      onClose();
      onExited(server.id);
    } catch (error) {
      toast(errorMessage(error), 'error');
      setLeavingOrDeleting(false);
    }
  };

  return (
    <Modal
      title={t('Sunucu Ayarları', 'Server Settings')}
      subtitle={server.name}
      icon={<Settings size={20} />}
      onClose={onClose}
      size="lg"
      className="settings-modal"
    >
      <div className="settings-layout">
        <nav className="settings-tabs" aria-label={t('Sunucu ayarları sekmeleri', 'Server settings tabs')}>
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`settings-tab ${tab === item.id ? 'active' : ''} ${item.id === 'danger' ? 'danger' : ''}`.trim()}
              onClick={() => setTab(item.id)}
            >
              <item.icon size={17} />
              <span>{lang === 'en' ? item.en : item.label}</span>
            </button>
          ))}
        </nav>

        <div className="settings-content">
          {tab === 'general' && isManager && (
            <form className="settings-section" onSubmit={saveGeneral}>
              <h3>{t('Sunucu profili', 'Server profile')}</h3>
              <p className="settings-lead">{t('Sunucunun adını, simgesini ve açıklamasını düzenle. Değişiklikler tüm üyelere anında yansır.', 'Edit the server name, icon, and description. Changes apply immediately for all members.')}</p>

              <div className="server-icon-editor">
                <ServerIcon name={name || server.name} iconUrl={iconUrl} size={84} />
                <div className="server-icon-editor-actions">
                  <div>
                    <label className={`btn btn-secondary btn-sm ${uploadingIcon ? 'disabled' : ''}`.trim()}>
                      {uploadingIcon ? <Loader2 size={15} className="spin" /> : <Upload size={15} />}
                      {uploadingIcon ? t('Yükleniyor...', 'Uploading...') : t('Simge Yükle', 'Upload Icon')}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        hidden
                        disabled={uploadingIcon}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.target.value = '';
                          void handleIconFile(file);
                        }}
                      />
                    </label>
                    {iconUrl && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setIconUrl(null)}>
                        {t('Simgeyi Kaldır', 'Remove Icon')}</button>
                    )}
                  </div>
                  <small>{t('PNG, JPG, WEBP veya GIF. Kare olarak kırpılır ve optimize edilir.', 'PNG, JPG, WEBP, or GIF. Cropped to a square and optimized.')}</small>
                </div>
              </div>

              <label className="field">
                <span className="field-label">{t('Sunucu adı', 'Server name')}</span>
                <span className="field-input plain">
                  <input
                    type="text"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    maxLength={48}
                    placeholder={t('Sunucu adı', 'Server name')}
                    required
                  />
                </span>
              </label>

              <label className="field">
                <span className="field-label">{t('Açıklama', 'Description')}</span>
                <textarea
                  className="textarea"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  rows={3}
                  maxLength={160}
                  placeholder={t('Sunucunun ne hakkında olduğunu kısaca anlat.', 'Briefly describe what your server is about.')}
                />
                <small>{description.length}/160</small>
              </label>

              <div className="settings-actions">
                <button type="submit" className="btn btn-primary" disabled={savingGeneral || uploadingIcon || name.trim().length < 2}>
                  {savingGeneral ? <Loader2 size={16} className="spin" /> : null}
                  {t('Değişiklikleri Kaydet', 'Save Changes')}</button>
              </div>
            </form>
          )}

          {tab === 'invite' && (
            <div className="settings-section">
              <h3>{t('Arkadaşlarını davet et', 'Invite friends')}</h3>
              <p className="settings-lead">
                {t(
                  'Davet kodunu veya bağlantıyı paylaş. Bu kodu kullanan herkes sunucuna katılabilir. Kodu istediğin zaman paylaşabilirsin; sunucuya özel ve kalıcıdır.',
                  'Share the invite code or link. Anyone with this code can join your server.',
                )}</p>

              <div className="invite-code-box">
                <div>
                  <small>{t('Davet kodu', 'Invite code')}</small>
                  <strong>{server.inviteCode}</strong>
                </div>
                <button type="button" className="btn btn-primary" onClick={() => void copyText(server.inviteCode, t('Davet kodu kopyalandı.', 'Invite code copied.'))}>
                  <Copy size={16} /> {t('Kodu Kopyala', 'Copy Code')}</button>
              </div>

              <div className="invite-link-box">
                <Link2 size={16} />
                <span>{inviteLink}</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copyText(inviteLink, t('Davet bağlantısı kopyalandı.', 'Invite link copied.'))}>
                  <Copy size={15} /> {t('Bağlantıyı Kopyala', 'Copy Link')}</button>
              </div>

              <div className="invite-tip">
                <UserPlus size={18} />
                <p>
                  {t('Davet bağlantısına tıklayan kişi Voxa hesabına giriş yaptıktan sonra sunucuya katılabilir. Şu an ', 'Anyone opening the link can join after signing in to Voxa. Currently ')}{' '}
                  <strong>{t(`${server.members.length} üye var.`, `${server.members.length} member(s).`)}</strong>
                </p>
              </div>
            </div>
          )}

          {tab === 'channels' && isManager && (
            <div className="settings-section">
              <h3>{t('Kanallar', 'Channels')}</h3>
              <p className="settings-lead">{t('Metin ve ses kanallarını yönet. Yeni kanal ekleyebilir, kullanmadığın kanalları silebilirsin.', 'Manage text and voice channels. Add new channels or remove unused ones.')}</p>

              <form className="create-channel-form" onSubmit={createChannel}>
                <div className="type-toggle" role="group" aria-label={t('Kanal türü', 'Channel type')}>
                  <button
                    type="button"
                    className={channelType === 'text' ? 'active' : ''}
                    onClick={() => setChannelType('text')}
                    aria-pressed={channelType === 'text'}
                  >
                    <Hash size={15} /> {t('Metin', 'Text')}</button>
                  <button
                    type="button"
                    className={channelType === 'voice' ? 'active' : ''}
                    onClick={() => setChannelType('voice')}
                    aria-pressed={channelType === 'voice'}
                  >
                    <Volume2 size={15} /> {t('Sesli', 'Voice')}</button>
                </div>
                <div className="create-channel-row">
                  <span className="add-input-wrap">
                    {channelType === 'text' ? <Hash size={16} /> : <Volume2 size={16} />}
                    <input
                      type="text"
                      value={channelName}
                      onChange={(event) => setChannelName(event.target.value)}
                      placeholder={channelType === 'text' ? t('yeni-kanal', 'new-channel') : t('Yeni Ses Odası', 'New Voice Room')}
                      maxLength={32}
                      aria-label={t('Kanal adı', 'Channel name')}
                    />
                  </span>
                  <button type="submit" className="btn btn-primary" disabled={creatingChannel || !channelName.trim()}>
                    {creatingChannel ? <Loader2 size={16} className="spin" /> : <Plus size={16} />}
                    {t('Kanal Oluştur', 'Create Channel')}</button>
                </div>
              </form>

              <div className="channel-manage-list">
                {server.channels.map((channel) => (
                  <div className="channel-manage-row" key={channel.id}>
                    <span className={`channel-manage-icon ${channel.type}`}>
                      {channel.type === 'text' ? <Hash size={17} /> : <Volume2 size={17} />}
                    </span>
                    <div className="channel-manage-text">
                      <strong>{channel.type === 'text' ? `#${channel.name}` : channel.name}</strong>
                      <span>{channel.type === 'text' ? t('Metin kanalı', 'Text channel') : t('Sesli kanal', 'Voice channel')}{channel.topic ? ` · ${channel.topic}` : ''}</span>
                    </div>
                    <button
                      type="button"
                      className="icon-btn danger-hover"
                      onClick={() => void deleteChannel(channel.id, channel.name)}
                      disabled={deletingChannelId === channel.id}
                      title={t('Kanalı sil', 'Delete channel')}
                      aria-label={t(`${channel.name} kanalını sil`, `Delete ${channel.name}`)}
                    >
                      {deletingChannelId === channel.id ? <Loader2 size={16} className="spin" /> : <Trash2 size={17} />}
                    </button>
                  </div>
                ))}
              </div>
              <p className="settings-note">{t('Sunucuda en az bir metin kanalı kalmalıdır.', 'A server must keep at least one text channel.')}</p>
            </div>
          )}

          {tab === 'emojis' && isManager && (
            <div className="settings-section">
              <h3>{t('Özel emojiler', 'Custom emojis')}</h3>
              <p className="settings-lead">
                {t('Sunucuna özel emojiler yükle. Emojiler mesajlarda ', 'Upload custom emojis for your server. Use them in chat as ')}<code>{t(':ad:', ':name:')}</code>{t(' şeklinde kullanılır ve emoji seçicide "Sunucu emojileri" sekmesinde görünür.', ' and pick them from the Server Emojis tab.')}</p>

              <form className="emoji-add-form" onSubmit={addEmoji}>
                <label className={`emoji-upload-preview ${emojiDataUrl ? 'has-image' : ''}`.trim()}>
                  {emojiDataUrl ? <img src={emojiDataUrl} alt={t('Emoji önizleme', 'Emoji preview')} /> : <ImagePlus size={24} />}
                  <span>{emojiDataUrl ? t('Değiştir', 'Change') : t('Görsel Seç', 'Choose Image')}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = '';
                      void handleEmojiFile(file);
                    }}
                  />
                </label>
                <div className="emoji-add-fields">
                  <label className="field">
                    <span className="field-label">{t('Emoji adı', 'Emoji name')}</span>
                    <span className="field-input plain">
                      <span className="input-prefix">:</span>
                      <input
                        type="text"
                        value={emojiName}
                        onChange={(event) => setEmojiName(event.target.value.toLocaleLowerCase('en-US').replace(/[^a-z0-9_]/g, ''))}
                        placeholder={t('parti_zamani', 'party_time')}
                        maxLength={20}
                      />
                      <span className="input-prefix">:</span>
                    </span>
                  </label>
                  <button type="submit" className="btn btn-primary" disabled={addingEmoji || !emojiDataUrl || emojiName.trim().length < 2}>
                    {addingEmoji ? <Loader2 size={16} className="spin" /> : <Plus size={16} />}
                    {t('Emoji Ekle', 'Add Emoji')}</button>
                </div>
                <small className="emoji-form-hint">{t('Kare görseller önerilir. GIF yükleyerek hareketli emoji de ekleyebilirsin (en fazla 1,2 MB).', 'Square images work best. GIFs are supported for animated emojis (max 1.2 MB).')}</small>
              </form>

              {server.emojis.length === 0 ? (
                <div className="emoji-manage-empty">
                  <SmilePlus size={22} />
                  <span>{t('Henüz özel emojin yok. İlk emojini yukarıdan ekle.', 'No custom emojis yet. Upload your first one above.')}</span>
                </div>
              ) : (
                <div className="emoji-manage-list">
                  {server.emojis.map((emoji) => (
                    <div className="emoji-manage-row" key={emoji.id}>
                      <img src={resolveMediaUrl(emoji.url)} alt={emoji.name} draggable={false} />
                      <div className="emoji-manage-text">
                        <strong>:{emoji.name}:</strong>
                        <span>{t('Sunucu emojisi', 'Server emoji')}</span>
                      </div>
                      <button
                        type="button"
                        className="icon-btn danger-hover"
                        onClick={() => void deleteEmoji(emoji)}
                        disabled={deletingEmojiId === emoji.id}
                        title={t('Emojiyi sil', 'Delete emoji')}
                        aria-label={t(`${emoji.name} emojisini sil`, `Delete ${emoji.name}`)}
                      >
                        {deletingEmojiId === emoji.id ? <Loader2 size={16} className="spin" /> : <Trash2 size={17} />}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'danger' && (
            <div className="settings-section">
              <h3>{t('Tehlike bölgesi', 'Danger zone')}</h3>
              <p className="settings-lead">{t('Bu işlemler geri alınamaz. Devam etmeden önce emin ol.', 'These actions cannot be undone. Make sure before continuing.')}</p>

              {isOwner ? (
                <div className="danger-card">
                  <div className="danger-card-head">
                    <span className="danger-icon">
                      <Trash2 size={20} />
                    </span>
                    <div>
                      <h4>{t('Sunucuyu sil', 'Delete server')}</h4>
                      <p>
                        {t(
                          `${server.name} sunucusu, tüm kanalları, mesajları, özel emojileri ve üyelikler kalıcı olarak silinir. Tüm üyeler sunucudan çıkarılır.`,
                          `${server.name} and all of its channels, messages, emojis, and memberships will be permanently deleted.`,
                        )}</p>
                    </div>
                  </div>
                  {confirming === 'delete' ? (
                    <div className="confirm-inline">
                      <span>{t('Bu sunucuyu kalıcı olarak silmek istediğine emin misin?', 'Are you sure you want to permanently delete this server?')}</span>
                      <div>
                        <button type="button" className="btn btn-ghost" onClick={() => setConfirming(null)} disabled={leavingOrDeleting}>
                          {t('Vazgeç', 'Cancel')}</button>
                        <button type="button" className="btn btn-danger" onClick={() => void deleteServer()} disabled={leavingOrDeleting}>
                          {leavingOrDeleting ? <Loader2 size={16} className="spin" /> : <Trash2 size={16} />}
                          {t('Evet, Sunucuyu Sil', 'Yes, Delete Server')}</button>
                      </div>
                    </div>
                  ) : (
                    <button type="button" className="btn btn-danger" onClick={() => setConfirming('delete')}>
                      <Trash2 size={16} /> {t('Sunucuyu Sil', 'Delete Server')}</button>
                  )}
                </div>
              ) : (
                <div className="danger-card">
                  <div className="danger-card-head">
                    <span className="danger-icon">
                      <AlertTriangle size={20} />
                    </span>
                    <div>
                      <h4>{t('Sunucudan ayrıl', 'Leave server')}</h4>
                      <p>
                        {t(
                          `${server.name} sunucusundan ayrılırsın. Tekrar katılmak için bir davet koduna ihtiyacın olur. Geçmiş mesajların sunucuda kalır.`,
                          `You will leave ${server.name}. You will need an invite code to rejoin. Your past messages will remain.`,
                        )}</p>
                    </div>
                  </div>
                  {confirming === 'leave' ? (
                    <div className="confirm-inline">
                      <span>{t('Bu sunucudan ayrılmak istediğine emin misin?', 'Are you sure you want to leave this server?')}</span>
                      <div>
                        <button type="button" className="btn btn-ghost" onClick={() => setConfirming(null)} disabled={leavingOrDeleting}>
                          {t('Vazgeç', 'Cancel')}</button>
                        <button type="button" className="btn btn-danger" onClick={() => void leaveServer()} disabled={leavingOrDeleting}>
                          {leavingOrDeleting ? <Loader2 size={16} className="spin" /> : <UserPlus size={16} />}
                          {t('Evet, Ayrıl', 'Yes, Leave')}</button>
                      </div>
                    </div>
                  ) : (
                    <button type="button" className="btn btn-danger" onClick={() => setConfirming('leave')}>
                      <UserPlus size={16} /> {t('Sunucudan Ayrıl', 'Leave Server')}</button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
