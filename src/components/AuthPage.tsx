import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  AtSign,
  Check,
  Eye,
  EyeOff,
  Headphones,
  Loader2,
  LockKeyhole,
  MessagesSquare,
  Mic,
  MonitorUp,
  Server,
  ShieldCheck,
  SmilePlus,
  UserPlus,
  UserRound,
  Video,
} from 'lucide-react';
import { api, errorMessage, getLastUsername, setLastUsername } from '../api';
import type { AuthResponse, User } from '../types';
import { LanguageSwitcher, useI18n } from '../lib/i18n';
import { VoxaLogo } from './VoxaLogo';


type AuthPageProps = {
  onAuthenticated: (token: string, user: User) => void;
};

type Mode = 'login' | 'register';

export function AuthPage({ onAuthenticated }: AuthPageProps) {
  const { t } = useI18n();
  const FEATURES = [
    { icon: Server, title: t('Sunucular', 'Servers'), text: t('Topluluğun için metin ve ses kanalları aç.', 'Create text and voice channels for your community.') },
    { icon: Headphones, title: t('Sesli sohbet', 'Voice chat'), text: t('Arkadaşlarınla düşük gecikmeli konuş.', 'Talk with friends at low latency.') },
    { icon: Video, title: t('Görüntülü sohbet', 'Video chat'), text: t('Kameranı aç, yüz yüze görüş.', 'Turn on your camera and meet face to face.') },
    { icon: MonitorUp, title: t('Ekran paylaşımı', 'Screen share'), text: t('Ekranını tek tıkla paylaş.', 'Share your screen in one click.') },
    { icon: SmilePlus, title: t('Emojiler & tepkiler', 'Emojis & reactions'), text: t('Kendi emojilerini yükle, mesajlara tepki ver.', 'Upload custom emojis and react to messages.') },
    { icon: UserPlus, title: t('Arkadaşlar', 'Friends'), text: t('Kullanıcı adıyla ekle, birlikte sohbet et.', 'Add by username and chat together.') },
  ];
  const [mode, setMode] = useState<Mode>('login');
  const [username, setUsername] = useState(() => getLastUsername());
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const switchMode = (next: Mode) => {
    if (next === mode) return;
    setMode(next);
    setError(null);
    setPassword('');
    setShowPassword(false);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const response = await api<AuthResponse>('/api/auth/login', {
          method: 'POST',
          body: { username: username.trim(), password },
          auth: false,
        });
        setLastUsername(response.user.username);
        onAuthenticated(response.token, response.user);
      } else {
        const response = await api<AuthResponse>('/api/auth/register', {
          method: 'POST',
          body: { username: username.trim(), displayName: displayName.trim(), password },
          auth: false,
        });
        setLastUsername(response.user.username);
        onAuthenticated(response.token, response.user);
      }
    } catch (submitError) {
      setError(errorMessage(submitError));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-lang-bar">
        <LanguageSwitcher />
      </div>
      <div className="auth-glow auth-glow-one" />
      <div className="auth-glow auth-glow-two" />
      <div className="auth-layout">
        <section className="auth-hero">
          <div className="brand-lockup">
            <span className="brand-mark">
              <VoxaLogo size={42} />
            </span>
            <span className="brand-name">Voxa</span>
            <span className="brand-pill">beta</span>
          </div>

          <div className="hero-copy">
            <span className="hero-eyebrow">
              <span className="eyebrow-dot" />
              {t('Sesli, görüntülü ve yazılı iletişim tek yerde', 'Voice, video, and text in one place')}</span>
            <h1>
              {t('Sohbetin ', 'Your community, ')}<span>{t('yeni yörüngesi.', 'your voice.')}</span>
            </h1>
            <p>
              {t(
                'Arkadaşlarınla mesajlaş, kendi sunucunu kur, sesli ve görüntülü sohbet et, ekranını paylaş. Hepsi tek yerde, sade ve hızlı.',
                'Message friends, build your own server, jump into voice and video calls, and share your screen. Fast, clean, and all in one place.',
              )}</p>
          </div>

          <div className="hero-features">
            {FEATURES.map((feature) => (
              <div className="hero-feature" key={feature.title}>
                <span className="hero-feature-icon">
                  <feature.icon size={18} />
                </span>
                <div>
                  <strong>{feature.title}</strong>
                  <span>{feature.text}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="hero-preview" aria-hidden="true">
            <div className="preview-card preview-voice">
              <div className="preview-voice-head">
                <span className="preview-live-dot" />
                <span>Genel Ses</span>
                <span className="preview-count">3 kişi</span>
              </div>
              <div className="preview-voice-row">
                <span className="preview-avatar a1">A</span>
                <span className="preview-avatar a2">M</span>
                <span className="preview-avatar a3">D</span>
                <div className="preview-bars">
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </div>
                <span className="preview-mic">
                  <Mic size={15} />
                </span>
                <span className="preview-screen">
                  <MonitorUp size={15} />
                </span>
              </div>
            </div>
            <div className="preview-card preview-chat">
              <div className="preview-chat-head">
                <MessagesSquare size={15} />
                <span># genel</span>
                <span className="preview-typing">yazıyor...</span>
              </div>
              <div className="preview-msg">
                <span className="preview-avatar a2">M</span>
                <div>
                  <strong>Mert</strong>
                  <p>Akşam oyun odasında buluşalım mı? 🎮</p>
                </div>
              </div>
              <div className="preview-reactions">
                <span>👍 3</span>
                <span>🔥 2</span>
              </div>
            </div>
            <div className="preview-planet">
              <div className="preview-planet-ring" />
            </div>
          </div>

          <div className="hero-foot">
            <span>
              <ShieldCheck size={15} /> {t('Ayrı hesaplar, ayrı profiller', 'Separate accounts & profiles')}</span>
            <span>
              <Check size={15} /> {t('Ücretsiz ve reklamsız', 'Free & ad-free')}</span>
          </div>
        </section>

        <section className="auth-panel">
          <div className="auth-card">
            <div className="auth-tabs" role="tablist" aria-label={t('Hesap işlemleri', 'Account actions')}>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                className={mode === 'login' ? 'active' : ''}
                onClick={() => switchMode('login')}
              >
                {t('Giriş Yap', 'Sign In')}</button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                className={mode === 'register' ? 'active' : ''}
                onClick={() => switchMode('register')}
              >
                {t('Hesap Oluştur', 'Create Account')}</button>
            </div>

            <div className="auth-card-head">
              <h2>{mode === 'login' ? t('Tekrar hoş geldin', 'Welcome back') : t("Voxa'ya katıl", 'Join Voxa')}</h2>
              <p>
                {mode === 'login'
                  ? t('Hesabına giriş yap ve kaldığın yerden devam et.', 'Sign in to your account and pick up where you left off.')
                  : t('Bir kullanıcı adı seç. Profilin, arkadaşların ve sunucuların sana ait olur.', 'Choose a username. Your profile, friends, and servers are all yours.')}
              </p>
            </div>

            <form className="auth-form" onSubmit={submit} noValidate={false}>
              <label className="field">
                <span className="field-label">{t('Kullanıcı adı', 'Username')}</span>
                <span className="field-input">
                  <AtSign size={17} />
                  <input
                    type="text"
                    name="username"
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    placeholder={mode === 'login' ? t('kullanici_adi', 'username') : t('ornek: ada_lovelace', 'e.g. ada_lovelace')}
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    maxLength={32}
                    required
                    autoFocus
                  />
                </span>
                {mode === 'register' && <small>{t('3-20 karakter: küçük harf, rakam ve alt çizgi.', '3–20 chars: lowercase letters, numbers, and underscores.')}</small>}
              </label>

              {mode === 'register' && (
                <label className="field">
                  <span className="field-label">{t('Görünen ad', 'Display name')}</span>
                  <span className="field-input">
                    <UserRound size={17} />
                    <input
                      type="text"
                      name="displayName"
                      value={displayName}
                      onChange={(event) => setDisplayName(event.target.value)}
                      placeholder={t('Arkadaşlarının göreceği isim', 'Name your friends will see')}
                      autoComplete="name"
                      maxLength={32}
                      required
                    />
                  </span>
                </label>
              )}

              <label className="field">
                <span className="field-label">{t('Şifre', 'Password')}</span>
                <span className="field-input">
                  <LockKeyhole size={17} />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder={mode === 'register' ? t('En az 6 karakter', 'At least 6 characters') : '••••••••'}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    maxLength={100}
                    required
                  />
                  <button
                    type="button"
                    className="field-eye"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={showPassword ? t('Şifreyi gizle', 'Hide password') : t('Şifreyi göster', 'Show password')}
                    title={showPassword ? t('Şifreyi gizle', 'Hide password') : t('Şifreyi göster', 'Show password')}
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </span>
                {mode === 'register' && <small>{t('Şifreni kimseyle paylaşma. En az 6 karakter olmalı.', 'Never share your password. At least 6 characters.')}</small>}
              </label>

              {error && (
                <div className="auth-error" role="alert">
                  {error}
                </div>
              )}

              <button type="submit" className="auth-submit" disabled={loading}>
                {loading ? (
                  <>
                    <Loader2 size={18} className="spin" />
                    {mode === 'login' ? t('Giriş yapılıyor...', 'Signing in...') : t('Hesap oluşturuluyor...', 'Creating account...')}
                  </>
                ) : (
                  <>
                    {mode === 'login' ? t('Giriş Yap', 'Sign In') : t('Hesabımı Oluştur', 'Create My Account')}
                    <ArrowRight size={18} />
                  </>
                )}
              </button>
            </form>

            <div className="auth-divider">
              <span />
              <em>{t('veya', 'or')}</em>
              <span />
            </div>

            <button type="button" className="auth-switch" onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}>
              {mode === 'login' ? (
                <>
                  {t('Hesabın yok mu? ', "Don't have an account? ")}<strong>{t('Yeni bir hesap oluştur', 'Create one')}</strong>
                </>
              ) : (
                <>
                  {t('Zaten hesabın var mı? ', 'Already have an account? ')}<strong>{t('Giriş yap', 'Sign in')}</strong>
                </>
              )}
            </button>

            <p className="auth-note">
              {t(
                'Her hesap kendi profili, arkadaş listesi, sunucuları ve sohbetleriyle ayrıdır. Aynı cihazda hesap değiştirmek için çıkış yapıp diğer hesabınla giriş yapabilirsin.',
                'Every account has its own profile, friends, servers, and chats. Sign out anytime to switch accounts.',
              )}</p>
          </div>
          <p className="auth-copyright">{t('Voxa · Kendi topluluğun, kendi sesin.', 'Voxa · Your community, your voice.')}</p>
        </section>
      </div>
    </div>
  );
}
