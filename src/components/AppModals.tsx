import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Check,
  Hash,
  Loader2,
  LogIn,
  MessageSquare,
  Plus,
  Rocket,
  Server,
  Upload,
  UserMinus,
  UserPlus,
  UserRound,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { api, errorMessage } from '../api';
import type { ServerDetail, ToastFn, User } from '../types';
import { fileToSquareDataUrl } from '../lib/image';
import { useI18n } from '../lib/i18n';
import { formatFullDate } from '../lib/time';
import { Modal } from './Modal';
import { Avatar, ServerIcon } from './Avatar';


// ---------------------------------------------------------------------------
// Add server (choose create or join)
// ---------------------------------------------------------------------------

export function AddServerModal({ onClose, onCreate, onJoin }: { onClose: () => void; onCreate: () => void; onJoin: () => void }) {
  const { t } = useI18n();
  return (
    <Modal
      title={t('Sunucu ekle', 'Add server')}
      subtitle={t('Kendi topluluğunu kur ya da bir davetle mevcut bir sunucuya katıl.', 'Create your own community or join an existing one with an invite.')}
      icon={<Server size={20} />}
      onClose={onClose}
      size="md"
    >
      <div className="add-server-options">
        <button type="button" className="add-server-option" onClick={onCreate}>
          <span className="option-icon create">
            <Plus size={24} />
          </span>
          <span className="option-text">
            <strong>{t('Sunucu Oluştur', 'Create Server')}</strong>
            <span>{t('Kendi alanını aç. Hazır metin ve ses kanallarıyla hemen başla.', 'Start your own space with ready-to-use text and voice channels.')}</span>
          </span>
          <ArrowRight size={18} />
        </button>
        <button type="button" className="add-server-option" onClick={onJoin}>
          <span className="option-icon join">
            <LogIn size={24} />
          </span>
          <span className="option-text">
            <strong>{t('Davetle Katıl', 'Join with Invite')}</strong>
            <span>{t('Bir arkadaşından aldığın davet kodunu veya bağlantıyı kullan.', 'Use an invite code or link shared by a friend.')}</span>
          </span>
          <ArrowRight size={18} />
        </button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Create server
// ---------------------------------------------------------------------------

type CreateServerModalProps = {
  onClose: () => void;
  onCreated: (serverId: number) => Promise<void> | void;
  toast: ToastFn;
};

export function CreateServerModal({ onClose, onCreated, toast }: CreateServerModalProps) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [iconUrl, setIconUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [creating, setCreating] = useState(false);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const dataUrl = await fileToSquareDataUrl(file, 256, { quality: 0.86 });
      const response = await api<{ url: string }>('/api/upload', { method: 'POST', body: { dataUrl } });
      setIconUrl(response.url);
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setUploading(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (creating || uploading) return;
    if (name.trim().length < 2) {
      toast("Sunucu adı en az 2 karakter olmalı.", 'error');
      return;
    }
    setCreating(true);
    try {
      const response = await api<{ server: ServerDetail }>('/api/servers', {
        method: 'POST',
        body: { name: name.trim(), iconUrl },
      });
      toast(`"${response.server.name}" sunucusu oluşturuldu! 🎉`, 'success');
      onClose();
      await onCreated(response.server.id);
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setCreating(false);
    }
  };

  return (
    <Modal
      title={t('Sunucunu oluştur', 'Create your server')}
      subtitle={t('Topluluğuna bir isim ve simge seç. Kanalları sonra dilediğin gibi düzenleyebilirsin.', 'Pick a name and icon for your community. You can edit channels anytime.')}
      icon={<Rocket size={20} />}
      onClose={onClose}
      size="md"
    >
      <form className="create-server-form" onSubmit={submit}>
        <div className="server-icon-editor">
          <ServerIcon name={name || 'Voxa'} iconUrl={iconUrl} size={84} />
          <div className="server-icon-editor-actions">
            <div>
              <label className={`btn btn-secondary btn-sm ${uploading ? 'disabled' : ''}`.trim()}>
                {uploading ? <Loader2 size={15} className="spin" /> : <Upload size={15} />}
                {uploading ? "Yükleniyor..." : "Simge Yükle"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  hidden
                  disabled={uploading}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    void handleFile(file);
                  }}
                />
              </label>
              {iconUrl && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setIconUrl(null)}>
                  Kaldır</button>
              )}
            </div>
            <small>İsteğe bağlı. Bir görsel seç; kare olarak kırpılır.</small>
          </div>
        </div>

        <label className="field">
          <span className="field-label">Sunucu adı</span>
          <span className="field-input plain">
            <input
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Örn. Gece Kuşları"
              maxLength={48}
              autoFocus
              required
            />
          </span>
        </label>

        <div className="create-server-info">
          <div>
            <Hash size={16} />
            <span>
              <strong>genel</strong> ve <strong>duyurular</strong> metin kanalları</span>
          </div>
          <div>
            <Volume2 size={16} />
            <span>
              <strong>Genel Ses</strong> ve <strong>Oyun Odası</strong> sesli kanalları</span>
          </div>
          <p>Bu kanallar otomatik açılır. Sonra yenilerini ekleyebilir veya mevcutları silebilirsin.</p>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={creating}>
            Vazgeç</button>
          <button type="submit" className="btn btn-primary" disabled={creating || uploading || name.trim().length < 2}>
            {creating ? <Loader2 size={16} className="spin" /> : <Rocket size={16} />}
            Sunucuyu Oluştur</button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Join server with invite code
// ---------------------------------------------------------------------------

type JoinServerModalProps = {
  initialCode?: string;
  onClose: () => void;
  onJoined: (serverId: number) => Promise<void> | void;
  toast: ToastFn;
};

export function JoinServerModal({ initialCode = '', onClose, onJoined, toast }: JoinServerModalProps) {
  const { t } = useI18n();
  const [code, setCode] = useState(initialCode);
  const [joining, setJoining] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (joining) return;
    const value = code.trim();
    if (!value) {
      toast("Davet kodu veya bağlantısı yaz.", 'error');
      return;
    }
    setJoining(true);
    try {
      const response = await api<{ serverId: number; alreadyMember: boolean }>('/api/servers/join', {
        method: 'POST',
        body: { code: value },
      });
      toast(response.alreadyMember ? "Bu sunucunun zaten üyesisin." : "Sunucuya katıldın! 🎉", response.alreadyMember ? 'info' : 'success');
      onClose();
      await onJoined(response.serverId);
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setJoining(false);
    }
  };

  return (
    <Modal
      title={t('Davetle katıl', 'Join with an invite')}
      subtitle={t('Bir arkadaşından aldığın davet kodunu veya davet bağlantısını yapıştır.', 'Paste an invite code or link from a friend.')}
      icon={<UserPlus size={20} />}
      onClose={onClose}
      size="md"
    >
      <form className="join-server-form" onSubmit={submit}>
        <label className="field">
          <span className="field-label">Davet kodu veya bağlantısı</span>
          <span className="field-input plain">
            <input
              type="text"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="Örn. K7M2QX9P"
              className="code-input"
              autoFocus
              spellCheck={false}
              autoCapitalize="characters"
              maxLength={300}
            />
          </span>
          <small>Davet bağlantısını olduğu gibi yapıştırabilirsin; kodu otomatik buluruz.</small>
        </label>

        <div className="create-server-info">
          <div>
            <Users size={16} />
            <span>Katıldığın sunucunun metin ve ses kanalları anında sol menünde görünür.</span>
          </div>
          <p>Davet kodun yok mu? Bir arkadaşından sunucu ayarlarındaki "Davet" sekmesinden kod istemelisin.</p>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={joining}>
            Vazgeç</button>
          <button type="submit" className="btn btn-primary" disabled={joining || !code.trim()}>
            {joining ? <Loader2 size={16} className="spin" /> : <LogIn size={16} />}
            Sunucuya Katıl</button>
        </div>
      </form>
    </Modal>
  );
}

// User settings live in their own module.
export { UserSettingsModal } from './UserSettingsModal';

// ---------------------------------------------------------------------------
// Other user's profile
// ---------------------------------------------------------------------------

type UserProfileModalProps = {
  user: User;
  me: User;
  online: boolean;
  isFriend: boolean;
  outgoing: boolean;
  incomingRequestId: number | null;
  onClose: () => void;
  onMessage: () => Promise<void> | void;
  onAddFriend: () => Promise<void> | void;
  onAcceptRequest: (requestId: number) => Promise<void> | void;
  onRemoveFriend: () => Promise<void> | void;
  onEditProfile: () => void;
};

export function UserProfileModal({
  user,
  me,
  online,
  isFriend,
  outgoing,
  incomingRequestId,
  onClose,
  onMessage,
  onAddFriend,
  onAcceptRequest,
  onRemoveFriend,
  onEditProfile,
}: UserProfileModalProps) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const isSelf = user.id === me.id;

  const run = async (action: () => Promise<void> | void) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose} size="sm" className="profile-modal">
      <button type="button" className="icon-btn profile-close" onClick={onClose} aria-label="Kapat" title="Kapat">
        <X size={18} />
      </button>
      <div className="profile-banner" style={{ background: `linear-gradient(135deg, ${user.accent} 0%, #172038 92%)` }}>
        <span className="profile-banner-orb one" />
        <span className="profile-banner-orb two" />
      </div>
      <div className="profile-body">
        <div className="profile-avatar-wrap">
          <Avatar user={user} size={92} showStatus online={online} />
        </div>
        <h2>{user.displayName}</h2>
        <p className="profile-handle">{user.username}</p>
        <p className={`profile-bio ${user.bio ? '' : 'muted'}`.trim()}>{user.bio || "Henüz bir durum mesajı yok."}</p>

        <div className="profile-meta">
          <span className={online ? 'online' : 'offline'}>
            <i />
            {online ? t('Çevrimiçi', 'Online') : t('Çevrimdışı', 'Offline')}
          </span>
          <span>{t(`${formatFullDate(user.createdAt)} tarihinde katıldı`, `Joined ${formatFullDate(user.createdAt)}`)}</span>
        </div>

        <div className="profile-actions">
          {isSelf ? (
            <button type="button" className="btn btn-primary btn-block" onClick={() => run(onEditProfile)}>
              <UserRound size={16} /> {t('Profili Düzenle', 'Edit Profile')}</button>
          ) : isFriend ? (
            <>
              <button type="button" className="btn btn-primary btn-block" onClick={() => run(onMessage)} disabled={busy}>
                <MessageSquare size={16} /> {t('Mesaj Gönder', 'Send Message')}</button>
              <button type="button" className="btn btn-ghost btn-block danger-text" onClick={() => run(onRemoveFriend)} disabled={busy}>
                <UserMinus size={16} /> {t('Arkadaşlıktan Çıkar', 'Remove Friend')}</button>
            </>
          ) : incomingRequestId !== null ? (
            <button
              type="button"
              className="btn btn-success btn-block"
              onClick={() => run(() => onAcceptRequest(incomingRequestId))}
              disabled={busy}
            >
              <Check size={16} /> {t('Arkadaşlık İsteğini Kabul Et', 'Accept Friend Request')}</button>
          ) : outgoing ? (
            <button type="button" className="btn btn-secondary btn-block" disabled>
              <Check size={16} /> {t('İstek Gönderildi', 'Request Sent')}</button>
          ) : (
            <button type="button" className="btn btn-primary btn-block" onClick={() => run(onAddFriend)} disabled={busy}>
              <UserPlus size={16} /> {t('Arkadaş Ekle', 'Add Friend')}</button>
          )}
        </div>
      </div>
    </Modal>
  );
}
