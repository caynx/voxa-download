import { useState, type FormEvent } from 'react';
import {
  Bell,
  Camera,
  Check,
  Info,
  Loader2,
  Palette,
  Play,
  RefreshCw,
  RotateCcw,
  Server,
  Settings as SettingsIcon,
  Sparkles,
  Upload,
  UserRound,
  Volume2,
} from 'lucide-react';
import { api, errorMessage, getServerBase } from '../api';
import type { ToastFn, User } from '../types';
import { fileToAvatarDataUrl } from '../lib/image';
import { LanguageSwitcher, useI18n } from '../lib/i18n';
import {
  ACCENT_CHOICES,
  getPrefs,
  isAnimatedAvatarUrl,
  playNotificationSound,
  resetPrefs,
  savePrefs,
  type AppPrefs,
  type MessageTextSize,
} from '../lib/prefs';
import { Modal } from './Modal';
import { Avatar } from './Avatar';


const PROFILE_ACCENT_COLORS = ['#ef4444', '#dc2626', '#f43f5e', '#f97316', '#8b5cf6', '#6d7cff', '#22c55e', '#38bdf8'];

type UserSettingsModalProps = {
  me: User;
  onClose: () => void;
  onUpdated: (user: User) => void;
  toast: ToastFn;
};

type UserSettingsTab = 'profile' | 'appearance' | 'notifications' | 'app' | 'about';

const TEXT_SIZES: { value: MessageTextSize; label: string }[] = [
  { value: 'small', label: 'Küçük' },
  { value: 'normal', label: 'Normal' },
  { value: 'large', label: 'Büyük' },
];

function notificationPermissionLabel(permission: string): string {
  if (permission === 'granted') return "İzin verildi";
  if (permission === 'denied') return "İzin reddedildi (tarayıcı ayarlarından açabilirsin)";
  if (permission === 'unsupported') return "Bu cihaz desteklemiyor";
  return "Henüz izin istenmedi";
}

export function UserSettingsModal({ me, onClose, onUpdated, toast }: UserSettingsModalProps) {
  const { lang, t } = useI18n();
  const [tab, setTab] = useState<UserSettingsTab>('profile');
  const [displayName, setDisplayName] = useState(me.displayName);
  const [bio, setBio] = useState(me.bio);
  const [accent, setAccent] = useState(me.accent || '#ef4444');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(me.avatarUrl);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [prefs, setPrefs] = useState<AppPrefs>(() => getPrefs());
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  );
  const [serverStatus, setServerStatus] = useState('');
  const [checkingServer, setCheckingServer] = useState(false);
  const [keepRunning, setKeepRunning] = useState<boolean>(() => {
    try {
      return localStorage.getItem('voxa.keepRunningInBackground') !== 'false';
    } catch {
      return true;
    }
  });

  const updatePrefs = (patch: Partial<AppPrefs>) => {
    setPrefs(savePrefs(patch));
  };

  const handleAvatarFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const { dataUrl, animated } = await fileToAvatarDataUrl(file);
      const response = await api<{ url: string }>('/api/upload', { method: 'POST', body: { dataUrl } });
      setAvatarUrl(response.url);
      if (animated) toast("Hareketli profil fotoğrafı yüklendi. Kaydetmeyi unutma.", 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setUploading(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || uploading) return;
    if (displayName.trim().length < 2) {
      toast("Görünen ad en az 2 karakter olmalı.", 'error');
      return;
    }
    setSaving(true);
    try {
      const response = await api<{ user: User }>('/api/me', {
        method: 'PATCH',
        body: { displayName: displayName.trim(), bio: bio.trim(), accent, avatarUrl },
      });
      toast("Profilin güncellendi.", 'success');
      onUpdated(response.user);
      onClose();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setSaving(false);
    }
  };

  const previewUser: User = { ...me, displayName: displayName.trim() || me.displayName, avatarUrl, accent };
  const avatarAnimated = isAnimatedAvatarUrl(avatarUrl);

  const toggleKeepRunning = (value: boolean) => {
    setKeepRunning(value);
    try {
      localStorage.setItem('voxa.keepRunningInBackground', value ? 'true' : 'false');
    } catch {
      // ignore
    }
  };

  const toggleDesktopNotifications = async (value: boolean) => {
    if (!value) {
      updatePrefs({ desktopNotifications: false });
      return;
    }
    if (typeof Notification === 'undefined') {
      toast("Bu cihaz masaüstü bildirimlerini desteklemiyor.", 'error');
      return;
    }
    let permission = Notification.permission;
    if (permission === 'default') {
      try {
        permission = await Notification.requestPermission();
      } catch {
        permission = 'denied';
      }
    }
    setNotifPermission(permission);
    if (permission !== 'granted') {
      toast("Bildirim izni verilmedi. Tarayıcı ayarlarından izin verebilirsin.", 'error');
      return;
    }
    updatePrefs({ desktopNotifications: true });
    toast("Masaüstü bildirimleri açıldı.", 'success');
  };

  const testNotification = async () => {
    if (typeof Notification === 'undefined') {
      toast("Bu cihaz masaüstü bildirimlerini desteklemiyor.", 'error');
      return;
    }
    let permission = Notification.permission;
    if (permission === 'default') {
      try {
        permission = await Notification.requestPermission();
      } catch {
        permission = 'denied';
      }
    }
    setNotifPermission(permission);
    if (permission !== 'granted') {
      toast("Bildirim izni yok. Önce izin vermelisin.", 'error');
      return;
    }
    try {
      new Notification('Voxa', { body: "Bildirimler çalışıyor! 🎉", icon: `${window.location.origin}/favicon.ico` });
    } catch {
      toast("Test bildirimi gösterilemedi.", 'error');
    }
  };

  const checkServer = async () => {
    if (checkingServer) return;
    setCheckingServer(true);
    setServerStatus('');
    try {
      const response = await api<{ name?: string }>('/api/ping', { auth: false });
      setServerStatus(`Sunucu çalışıyor: ${response.name ?? 'Voxa'}`);
    } catch {
      setServerStatus("Sunucuya ulaşılamadı. Adresi kontrol et.");
    } finally {
      setCheckingServer(false);
    }
  };

  const handleResetPrefs = () => {
    setPrefs(resetPrefs());
    toast("Görünüm ve bildirim tercihleri sıfırlandı.", 'info');
  };

  return (
    <Modal
      title={t('Ayarlar', 'Settings')}
      subtitle={t('Profilini, görünümü, dili ve uygulama davranışını buradan yönet.', 'Manage your profile, appearance, language, and app behavior.')}
      icon={<UserRound size={20} />}
      onClose={onClose}
      size="lg"
      className="settings-modal user-settings-modal"
    >
      <div className="settings-layout">
        <nav className="settings-tabs" aria-label={t('Ayarlar sekmeleri', 'Settings tabs')}>
          <button type="button" className={`settings-tab ${tab === 'profile' ? 'active' : ''}`.trim()} onClick={() => setTab('profile')}>
            <UserRound size={16} /> {t('Profil', 'Profile')}</button>
          <button type="button" className={`settings-tab ${tab === 'appearance' ? 'active' : ''}`.trim()} onClick={() => setTab('appearance')}>
            <Palette size={16} /> {t('Görünüm & Dil', 'Appearance & Lang')}</button>
          <button type="button" className={`settings-tab ${tab === 'notifications' ? 'active' : ''}`.trim()} onClick={() => setTab('notifications')}>
            <Bell size={16} /> {t('Bildirimler', 'Notifications')}</button>
          <button type="button" className={`settings-tab ${tab === 'app' ? 'active' : ''}`.trim()} onClick={() => setTab('app')}>
            <SettingsIcon size={16} /> {t('Uygulama', 'App')}</button>
          <button type="button" className={`settings-tab ${tab === 'about' ? 'active' : ''}`.trim()} onClick={() => setTab('about')}>
            <Info size={16} /> {t('Hakkında', 'About')}</button>
        </nav>

        <div className="settings-content">
          {tab === 'profile' && (
            <form className="profile-settings-form" onSubmit={submit}>
              <div className="profile-preview" style={{ background: `linear-gradient(135deg, ${accent}33, transparent 70%)` }}>
                <label className="profile-preview-avatar" title={t('Fotoğraf yükle', 'Upload photo')}>
                  <Avatar user={previewUser} size={84} />
                  <span className="avatar-camera">
                    {uploading ? <Loader2 size={15} className="spin" /> : <Camera size={15} />}
                  </span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    hidden
                    disabled={uploading}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = '';
                      void handleAvatarFile(file);
                    }}
                    aria-label={t('Profil fotoğrafı yükle', 'Upload profile photo')}
                  />
                </label>
                <div className="profile-preview-text">
                  <strong>{previewUser.displayName}</strong>
                    <span>
                      {me.username}
                    </span>
                  <div className="profile-preview-actions">
                    <label className={`btn btn-secondary btn-sm ${uploading ? 'disabled' : ''}`.trim()}>
                      {uploading ? <Loader2 size={15} className="spin" /> : <Upload size={15} />}
                      {uploading ? "Yükleniyor..." : "Fotoğraf Yükle"}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        hidden
                        disabled={uploading}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.target.value = '';
                          void handleAvatarFile(file);
                        }}
                      />
                    </label>
                    {avatarUrl && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAvatarUrl(null)}>
                        {t('Fotoğrafı Kaldır', 'Remove Photo')}</button>
                    )}
                  </div>
                </div>
              </div>

              <div className="avatar-feature-card">
                <span className="avatar-feature-icon">
                  <Sparkles size={18} />
                </span>
                <div>
                  <strong>
                    Hareketli profil fotoğrafı{avatarAnimated && (
                      <span className="anim-pill">
                        <Sparkles size={11} /> Hareketli</span>
                    )}
                  </strong>
                  <p>GIF yüklersen profil fotoğrafın her yerde hareketli oynar. PNG, JPG ve WEBP de desteklenir (en fazla 3 MB GIF).</p>
                </div>
              </div>

              <label className="field">
                <span className="field-label">Görünen ad</span>
                <span className="field-input plain">
                  <input
                    type="text"
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    maxLength={32}
                    required
                  />
                </span>
                <small>2-32 karakter. Arkadaşların ve sunucu üyeleri bu adı görür.</small>
              </label>

              <label className="field">
                <span className="field-label">Durum mesajı</span>
                <span className="field-input plain">
                  <input
                    type="text"
                    value={bio}
                    onChange={(event) => setBio(event.target.value)}
                    maxLength={160}
                    placeholder="Örn. Akşamları oyun oynuyorum 🎮"
                  />
                </span>
                <small>İsteğe bağlı. Profilinde ve üye listesinde görünür.</small>
              </label>

              <div className="field">
                <span className="field-label">Profil rengin</span>
                <div className="accent-swatches" role="group" aria-label="Profil rengi">
                  {PROFILE_ACCENT_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className={`accent-swatch ${accent === color ? 'active' : ''}`.trim()}
                      style={{ background: color }}
                      onClick={() => setAccent(color)}
                      aria-label={t(`Renk ${color}`, `Color ${color}`)}
                      aria-pressed={accent === color}
                      title={color}
                    >
                      {accent === color && <Check size={15} />}
                    </button>
                  ))}
                </div>
                <small>Profil fotoğrafın yoksa baş harflerin bu renkle gösterilir.</small>
              </div>

              <div className="profile-account-info">
                <div>
                  <span>Kullanıcı adı</span>
                  <strong>{me.username}</strong>
                </div>
                <p>Kullanıcı adı değiştirilemez. Arkadaşların seni bu adla ekler.</p>
              </div>

              <div className="modal-actions">
                <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
                  {t('Vazgeç', 'Cancel')}</button>
                <button type="submit" className="btn btn-primary" disabled={saving || uploading || displayName.trim().length < 2}>
                  {saving ? <Loader2 size={16} className="spin" /> : <Check size={16} />}
                  {t('Profili Kaydet', 'Save Profile')}</button>
              </div>
            </form>
          )}

          {tab === 'appearance' && (
            <div className="settings-pane">
              <div className="settings-section">
                <h4>{t('Dil', 'Language')}</h4>
                <p className="settings-lead">{t('Uygulama arayüz dilini seç. Değişiklik anında uygulanır.', 'Choose the app display language. Changes apply immediately.')}</p>
                <LanguageSwitcher />
              </div>

              <div className="settings-section">
                <h4>{t('Uygulama vurgu rengi', 'App accent color')}</h4>
                <p className="settings-lead">{t('Düğmeler ve seçili öğeler bu rengi kullanır. Değişiklik hemen uygulanır.', 'Buttons and selected items use this color. Changes apply immediately.')}</p>
                <div className="accent-swatches" role="group" aria-label={t('Uygulama vurgu rengi', 'App accent color')}>
                  {ACCENT_CHOICES.map((choice) => (
                    <button
                      key={choice.value}
                      type="button"
                      className={`accent-swatch ${prefs.accent === choice.value ? 'active' : ''}`.trim()}
                      style={{ background: choice.value }}
                      onClick={() => updatePrefs({ accent: choice.value })}
                      aria-label={lang === 'en' ? choice.en : choice.name}
                      aria-pressed={prefs.accent === choice.value}
                      title={lang === 'en' ? choice.en : choice.name}
                    >
                      {prefs.accent === choice.value && <Check size={15} />}
                    </button>
                  ))}
                </div>
              </div>

              <div className="settings-section">
                <h4>{t('Sohbet görünümü', 'Chat appearance')}</h4>
                <div className="settings-toggle-list">
                  <label className="toggle-row">
                    <input
                      type="checkbox"
                      checked={prefs.compactMessages}
                      onChange={(event) => updatePrefs({ compactMessages: event.target.checked })}
                    />
                    <span>{t('Mesajları kompakt göster', 'Compact message layout')}</span>
                  </label>
                  <label className="toggle-row">
                    <input
                      type="checkbox"
                      checked={prefs.reduceMotion}
                      onChange={(event) => updatePrefs({ reduceMotion: event.target.checked })}
                    />
                    <span>{t('Hareketleri azalt', 'Reduce motion')}</span>
                  </label>
                </div>
                <p className="settings-note">{t('Kompakt görünüm mesajlar arasındaki boşluğu azaltır. Hareketleri azalt seçeneği geçiş ve açılma animasyonlarını kapatır.', 'Compact mode reduces spacing between messages. Reduce motion turns off transition animations.')}</p>

                <div className="field" style={{ marginTop: 16 }}>
                  <span className="field-label">{t('Mesaj yazı boyutu', 'Message text size')}</span>
                  <div className="type-toggle" role="group" aria-label={t('Mesaj yazı boyutu', 'Message text size')}>
                    {TEXT_SIZES.map((size) => (
                      <button
                        key={size.value}
                        type="button"
                        className={prefs.messageTextSize === size.value ? 'active' : ''}
                        onClick={() => updatePrefs({ messageTextSize: size.value })}
                      >
                        {size.value === 'small' ? t('Küçük', 'Small') : size.value === 'normal' ? t('Normal', 'Normal') : t('Büyük', 'Large')}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <p className="settings-note">{t('Bu tercihler yalnızca bu cihazda saklanır.', 'These preferences are stored only on this device.')}</p>
            </div>
          )}

          {tab === 'notifications' && (
            <div className="settings-pane">
              <div className="settings-section">
                <h4>{t('Masaüstü bildirimleri', 'Desktop notifications')}</h4>
                <div className="settings-toggle-list">
                  <label className="toggle-row">
                    <input
                      type="checkbox"
                      checked={prefs.desktopNotifications}
                      onChange={(event) => void toggleDesktopNotifications(event.target.checked)}
                    />
                    <span>{t('Yeni mesajlarda masaüstü bildirimi göster', 'Show desktop notifications for new messages')}</span>
                  </label>
                </div>
                <p className="settings-note">
                  {t(
                    `Bildirimler yalnızca Voxa penceresi arka plandayken gösterilir. İzin durumu: ${notificationPermissionLabel(notifPermission)}`,
                    `Notifications only appear while Voxa is in the background. Permission: ${notifPermission}`,
                  )}
                </p>
                <div className="settings-inline-actions">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => void testNotification()}>
                    <Bell size={15} /> {t('Test bildirimi gönder', 'Send test notification')}</button>
                </div>
              </div>

              <div className="settings-section">
                <h4>{t('Bildirim sesi', 'Notification sound')}</h4>
                <div className="settings-toggle-list">
                  <label className="toggle-row">
                    <input
                      type="checkbox"
                      checked={prefs.notificationSound}
                      onChange={(event) => updatePrefs({ notificationSound: event.target.checked })}
                    />
                    <span>{t('Yeni mesaj geldiğinde kısa bir ses çal', 'Play a short sound on new messages')}</span>
                  </label>
                </div>
                <div className="settings-inline-actions">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => playNotificationSound()}>
                    <Volume2 size={15} /> {t('Sesi dene', 'Test sound')}</button>
                </div>
                <p className="settings-note">{t('Ses yalnızca başka birinden gelen yeni mesajlarda çalar.', 'The sound only plays for messages from others.')}</p>
              </div>
            </div>
          )}

          {tab === 'app' && (
            <div className="settings-pane">
              <div className="settings-section">
                <h4>{t('Bağlantı', 'Connection')}</h4>
                <div className="field">
                  <span className="field-label">{t('Sunucu adresi', 'Server URL')}</span>
                  <span className="field-input plain">
                    <input
                      type="text"
                      defaultValue={getServerBase()}
                      placeholder="https://voxa-backend.fly.dev"
                      onBlur={(event) => {
                        try {
                          localStorage.setItem('voxa.serverUrl', event.target.value.trim());
                        } catch {
                          // ignore
                        }
                      }}
                    />
                  </span>
                  <small>{t('Boş bırakırsan uygulama yerel sunucuya bağlanır. Değişiklikten sonra uygulamayı yeniden başlat.', 'Leave blank to use the local server. Restart the app after changing.')}</small>
                </div>
                <div className="settings-inline-actions">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.location.reload()}>
                    <RefreshCw size={15} /> {t('Uygulamayı yenile', 'Reload app')}</button>
                </div>
              </div>

              <div className="settings-section">
                <h4>{t('Arka planda çalışma', 'Run in background')}</h4>
                <label className="toggle-row">
                  <input
                    type="checkbox"
                    checked={keepRunning}
                    onChange={(event) => toggleKeepRunning(event.target.checked)}
                  />
                  <span>{t('Kapatınca Voxa arka planda çalışsın ve görev çubuğundaki simgesinde kalsın', 'Keep Voxa running in the system tray when closed')}</span>
                </label>
                <p className="settings-note">
                  {t(
                    'Açıkken pencereyi kapatsan bile Voxa çalışmaya devam eder. Görev çubuğundaki Voxa simgesine tıklayarak yeniden açabilir ya da sağ tıklayıp çıkabilirsin. Kapalıyken pencereyi kapatmak uygulamayı tamamen kapatır.',
                    'When enabled, closing the window keeps Voxa running in the tray. Click the tray icon to reopen or right-click to quit.',
                  )}</p>
              </div>

              <div className="settings-section">
                <h4>{t('Bakım', 'Maintenance')}</h4>
                <p className="settings-lead">{t('Görünüm ve bildirim tercihlerini varsayılan hâline döndür.', 'Reset appearance and notification preferences to defaults.')}</p>
                <button type="button" className="btn btn-ghost btn-sm" onClick={handleResetPrefs}>
                  <RotateCcw size={15} /> {t('Tercihleri sıfırla', 'Reset preferences')}</button>
              </div>
            </div>
          )}

          {tab === 'about' && (
            <div className="settings-pane">
              <div className="about-card">
                <img src="/favicon.ico" alt="Voxa" className="about-logo" />
                <div>
                  <h3>Voxa</h3>
                  <p>{t('Kendi topluluğun, kendi sesin.', 'Your community, your voice.')}</p>
                  <span className="about-version">{t('Sürüm 1.0.0', 'Version 1.0.0')}</span>
                </div>
              </div>

              <div className="settings-section">
                <h4>{t('Uygulama bilgileri', 'App info')}</h4>
                <div className="about-rows">
                  <div>
                    <span>{t('Sunucu', 'Server')}</span>
                    <strong>{getServerBase() || t('Yerel sunucu', 'Local server')}</strong>
                  </div>
                  <div>
                    <span>{t('Bağlantı', 'Connection')}</span>
                    <strong>{typeof navigator !== 'undefined' && navigator.onLine ? t('Çevrimiçi', 'Online') : t('Çevrimdışı', 'Offline')}</strong>
                  </div>
                  <div>
                    <span>{t('Platform', 'Platform')}</span>
                    <strong>{typeof navigator !== 'undefined' ? navigator.platform || t('Bilinmiyor', 'Unknown') : t('Bilinmiyor', 'Unknown')}</strong>
                  </div>
                </div>
                <div className="settings-inline-actions">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => void checkServer()} disabled={checkingServer}>
                    {checkingServer ? <Loader2 size={15} className="spin" /> : <Server size={15} />}
                    {t('Sunucuyu kontrol et', 'Check server')}</button>
                </div>
                {serverStatus && <p className="settings-note">{serverStatus}</p>}
              </div>

              <div className="settings-section">
                <h4>{t('Klavye kısayolları', 'Keyboard shortcuts')}</h4>
                <div className="about-rows">
                  <div>
                    <span>{t('Mesajı gönder', 'Send message')}</span>
                    <strong>
                      <kbd>Enter</kbd>
                    </strong>
                  </div>
                  <div>
                    <span>{t('Yeni satır', 'New line')}</span>
                    <strong>
                      <kbd>Shift</kbd> + <kbd>Enter</kbd>
                    </strong>
                  </div>
                  <div>
                    <span>{t('Açık pencereyi kapat', 'Close dialog')}</span>
                    <strong>
                      <kbd>Esc</kbd>
                    </strong>
                  </div>
                </div>
              </div>

              <p className="settings-note">{t('Voxa ile arkadaşlarınla mesajlaş, sesli ve görüntülü sohbet et, ekranını paylaş.', 'Message friends, jump into voice and video calls, and share your screen with Voxa.')}</p>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
