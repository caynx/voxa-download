import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  AtSign,
  Check,
  Clock,
  Copy,
  Inbox,
  Menu,
  Loader2,
  MessageSquare,
  Search,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api, errorMessage } from '../api';
import type { AppState, FriendsTab, PresenceUser, SearchUser, ToastFn, User } from '../types';
import { Avatar } from './Avatar';
import { formatRelative } from '../lib/time';
import { LanguageSwitcher, useI18n } from '../lib/i18n';


type FriendsViewProps = {
  me: User;
  state: AppState;
  onlineIds: Set<number>;
  tab: FriendsTab;
  onTabChange: (tab: FriendsTab) => void;
  onRefresh: () => Promise<void> | void;
  onOpenDm: (userId: number) => Promise<void> | void;
  onOpenProfile: (user: User) => void;
  toast: ToastFn;
  onOpenMenu?: () => void;
};

function isUserOnline(userId: number, onlineIds: Set<number>, fallback: boolean): boolean {
  if (onlineIds.size > 0) return onlineIds.has(userId);
  return fallback;
}

export function FriendsView({
  me,
  state,
  onlineIds,
  tab,
  onTabChange,
  onRefresh,
  onOpenDm,
  onOpenProfile,
  toast,
  onOpenMenu,
}: FriendsViewProps) {
  const { t } = useI18n();
  const [handle, setHandle] = useState('');
  const [sending, setSending] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [busyIds, setBusyIds] = useState<Set<number>>(new Set());

  const friends = state.friends;
  const onlineFriends = friends.filter((friend) => isUserOnline(friend.id, onlineIds, friend.online));
  const offlineFriends = friends.filter((friend) => !isUserOnline(friend.id, onlineIds, friend.online));
  const pendingCount = state.incoming.length;

  const setBusy = (id: number, busy: boolean) => {
    setBusyIds((previous) => {
      const next = new Set(previous);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  // Debounced user search for the "Ekle" tab.
  useEffect(() => {
    if (tab !== 'add') return;
    const term = query.trim();
    if (!term) {
      setResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const response = await api<{ users: SearchUser[] }>(`/api/users/search?q=${encodeURIComponent(term)}`);
        if (!cancelled) setResults(response.users);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, tab]);

  const submitHandle = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = handle.trim();
    if (!value || sending) return;
    setSending(true);
    try {
      const response = await api<{ status: 'pending' | 'accepted'; user: PresenceUser }>('/api/friends/request', {
        method: 'POST',
        body: { handle: value },
      });
      if (response.status === 'accepted') {
        toast(`${response.user.displayName} ile artık arkadaşsınız! 🎉`, 'success');
      } else {
        toast("Arkadaşlık isteği gönderildi.", 'success');
      }
      setHandle('');
      setResults((previous) =>
        previous.map((user) =>
          user.id === response.user.id ? { ...user, relation: response.status === 'accepted' ? 'friend' : 'outgoing' } : user,
        ),
      );
      await onRefresh();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setSending(false);
    }
  };

  const sendRequestTo = async (user: SearchUser) => {
    if (busyIds.has(user.id)) return;
    setBusy(user.id, true);
    try {
      const response = await api<{ status: 'pending' | 'accepted'; user: PresenceUser }>('/api/friends/request', {
        method: 'POST',
        body: { handle: user.username },
      });
      setResults((previous) =>
        previous.map((item) =>
          item.id === user.id ? { ...item, relation: response.status === 'accepted' ? 'friend' : 'outgoing' } : item,
        ),
      );
      toast(
        response.status === 'accepted'
          ? `${user.displayName} ile artık arkadaşsınız! 🎉`
          : `${user.displayName} kişisine istek gönderildi.`,
        'success',
      );
      await onRefresh();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusy(user.id, false);
    }
  };

  const respond = async (requestId: number, accept: boolean, userId: number, name: string) => {
    setBusy(userId, true);
    try {
      await api('/api/friends/respond', { method: 'POST', body: { requestId, accept } });
      toast(
        accept ? t(`${name} artık arkadaşın.`, `${name} is now your friend.`) : t('Arkadaşlık isteği reddedildi.', 'Friend request declined.'),
        accept ? 'success' : 'info',
      );
      await onRefresh();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusy(userId, false);
    }
  };

  const cancelOutgoing = async (requestId: number, userId: number) => {
    setBusy(userId, true);
    try {
      await api(`/api/friends/requests/${requestId}`, { method: 'DELETE' });
      toast("Arkadaşlık isteği iptal edildi.", 'info');
      await onRefresh();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusy(userId, false);
    }
  };

  const removeFriend = async (friend: PresenceUser) => {
    const ok = window.confirm(`${friend.displayName} arkadaşlıktan çıkarılsın mı?`);
    if (!ok) return;
    setBusy(friend.id, true);
    try {
      await api(`/api/friends/${friend.id}`, { method: 'DELETE' });
      toast(`${friend.displayName} arkadaşlıktan çıkarıldı.`, 'info');
      await onRefresh();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusy(friend.id, false);
    }
  };

  const copyHandle = async () => {
    try {
      await navigator.clipboard.writeText(`${me.username}`);
      toast("Kullanıcı adın kopyalandı.", 'success');
    } catch {
      toast("Kopyalanamadı. Kullanıcı adını elle yazabilirsin.", 'error');
    }
  };

  const renderFriendRow = (friend: PresenceUser) => {
    const online = isUserOnline(friend.id, onlineIds, friend.online);
    return (
      <div className="friend-row" key={friend.id}>
        <button type="button" className="friend-main" onClick={() => onOpenProfile(friend)} title="Profili görüntüle">
          <Avatar user={friend} size={42} showStatus online={online} />
          <span className="friend-text">
            <span className="friend-name-line">
              <strong>{friend.displayName}</strong>
              <span>{friend.username}</span>
            </span>
            <span className="friend-bio">{friend.bio || (online ? "Çevrimiçi" : "Çevrimdışı")}</span>
          </span>
        </button>
        <div className="friend-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void onOpenDm(friend.id)} title="Mesaj gönder">
            <MessageSquare size={16} />
            <span>Mesaj</span>
          </button>
          <button
            type="button"
            className="icon-btn friend-remove"
            onClick={() => void removeFriend(friend)}
            disabled={busyIds.has(friend.id)}
            title="Arkadaşlıktan çıkar"
            aria-label="Arkadaşlıktan çıkar"
          >
            <UserMinus size={17} />
          </button>
        </div>
      </div>
    );
  };

  const emptyState = (icon: ReactNode, title: string, text: string, action?: ReactNode) => (
    <div className="empty-state friends-empty">
      <div className="empty-orb">{icon}</div>
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );

  return (
    <div className="friends-view">
      <header className="home-header">
        <div className="home-header-title">
          <button type="button" className="icon-btn mobile-menu-btn" onClick={onOpenMenu} aria-label={t('Menüyü aç', 'Open menu')}>
            <Menu size={20} />
          </button>
          <Users size={20} />
          <h1>{t('Arkadaşlar', 'Friends')}</h1>
        </div>
        <div className="home-header-right">
          <div className="friends-tabs" role="tablist" aria-label={t('Arkadaşlar sekmeleri', 'Friends tabs')}>
            <button type="button" role="tab" aria-selected={tab === 'all'} className={tab === 'all' ? 'active' : ''} onClick={() => onTabChange('all')}>
              {t('Tümü', 'All')}{friends.length > 0 && <span className="tab-badge">{friends.length}</span>}
            </button>
            <button type="button" role="tab" aria-selected={tab === 'online'} className={tab === 'online' ? 'active' : ''} onClick={() => onTabChange('online')}>
              {t('Çevrimiçi', 'Online')}{onlineFriends.length > 0 && <span className="tab-badge green">{onlineFriends.length}</span>}
            </button>
            <button type="button" role="tab" aria-selected={tab === 'pending'} className={tab === 'pending' ? 'active' : ''} onClick={() => onTabChange('pending')}>
              {t('Bekleyen', 'Pending')}{pendingCount > 0 && <span className="tab-badge red">{pendingCount}</span>}
            </button>
            <button type="button" role="tab" aria-selected={tab === 'add'} className={`add-tab ${tab === 'add' ? 'active' : ''}`} onClick={() => onTabChange('add')}>
              <UserPlus size={15} />
              {t('Ekle', 'Add')}</button>
          </div>
          <LanguageSwitcher compact />
        </div>
      </header>

      <div className="friends-scroll">
        <div className="friends-content">
          {tab === 'all' || tab === 'online' ? (
            friends.length === 0 ? (
              emptyState(
                <Users size={34} />,
                "Henüz arkadaşın yok",
                "Bir kullanıcı adıyla arkadaşlık isteği gönder. Kabul edilince burada görünecek ve sohbete başlayabileceksin.",
                <button type="button" className="btn btn-primary" onClick={() => onTabChange('add')}>
                  <UserPlus size={17} /> Arkadaş Ekle</button>,
              )
            ) : tab === 'online' && onlineFriends.length === 0 ? (
              emptyState(
                <Clock size={34} />,
                "Şu an çevrimiçi arkadaşın yok",
                "Arkadaşların çevrimiçi olduğunda burada görünecek. Yine de onlara mesaj bırakabilirsin.",
                <button type="button" className="btn btn-secondary" onClick={() => onTabChange('all')}>
                  Tüm arkadaşları gör</button>,
              )
            ) : (
              <>
                {(tab === 'all' ? onlineFriends : onlineFriends).length > 0 && (
                  <section className="friend-group">
                    <h2 className="group-title">
                      Çevrimiçi <span>— {onlineFriends.length}</span>
                    </h2>
                    {onlineFriends.map(renderFriendRow)}
                  </section>
                )}
                {tab === 'all' && offlineFriends.length > 0 && (
                  <section className="friend-group">
                    <h2 className="group-title">
                      Çevrimdışı <span>— {offlineFriends.length}</span>
                    </h2>
                    {offlineFriends.map(renderFriendRow)}
                  </section>
                )}
              </>
            )
          ) : tab === 'pending' ? (
            <>
              <div className="friends-section-heading">
                <h2>Gelen İstekler</h2>
                <span className="count-pill">{state.incoming.length}</span>
              </div>
              {state.incoming.length === 0 ? (
                <div className="pending-empty">
                  <Inbox size={20} />
                  <span>Gelen arkadaşlık isteği yok.</span>
                </div>
              ) : (
                state.incoming.map((request) => (
                  <div className="friend-row pending-row" key={request.id}>
                    <button type="button" className="friend-main" onClick={() => onOpenProfile(request.user)}>
                      <Avatar user={request.user} size={42} showStatus online={isUserOnline(request.user.id, onlineIds, request.user.online)} />
                      <span className="friend-text">
                        <span className="friend-name-line">
                          <strong>{request.user.displayName}</strong>
                          <span>{request.user.username}</span>
                        </span>
                        <span className="friend-bio">Arkadaşlık isteği gönderdi · {formatRelative(request.createdAt)}</span>
                      </span>
                    </button>
                    <div className="friend-actions">
                      <button
                        type="button"
                        className="btn btn-success btn-sm"
                        disabled={busyIds.has(request.user.id)}
                        onClick={() => void respond(request.id, true, request.user.id, request.user.displayName)}
                      >
                        <Check size={16} /> Kabul Et</button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busyIds.has(request.user.id)}
                        onClick={() => void respond(request.id, false, request.user.id, request.user.displayName)}
                      >
                        <X size={16} /> Reddet</button>
                    </div>
                  </div>
                ))
              )}

              <div className="friends-section-heading spaced">
                <h2>Gönderilen İstekler</h2>
                <span className="count-pill">{state.outgoing.length}</span>
              </div>
              {state.outgoing.length === 0 ? (
                <div className="pending-empty">
                  <Inbox size={20} />
                  <span>Bekleyen bir isteğin yok.</span>
                </div>
              ) : (
                state.outgoing.map((request) => (
                  <div className="friend-row pending-row" key={request.id}>
                    <button type="button" className="friend-main" onClick={() => onOpenProfile(request.user)}>
                      <Avatar user={request.user} size={42} showStatus online={isUserOnline(request.user.id, onlineIds, request.user.online)} />
                      <span className="friend-text">
                        <span className="friend-name-line">
                          <strong>{request.user.displayName}</strong>
                          <span>{request.user.username}</span>
                        </span>
                        <span className="friend-bio">İstek gönderildi · {formatRelative(request.createdAt)}</span>
                      </span>
                    </button>
                    <div className="friend-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busyIds.has(request.user.id)}
                        onClick={() => void cancelOutgoing(request.id, request.user.id)}
                      >
                        <X size={16} /> İptal Et</button>
                    </div>
                  </div>
                ))
              )}
            </>
          ) : (
            <div className="add-friend-layout">
              <section className="panel-card add-friend-card">
                <div className="panel-card-head">
                  <span className="panel-icon">
                    <UserPlus size={20} />
                  </span>
                  <div>
                    <h2>Arkadaş ekle</h2>
                    <p>Kullanıcı adıyla arkadaşlık isteği gönder. Örn: can</p>
                  </div>
                </div>
                <form className="add-friend-form" onSubmit={submitHandle}>
                  <span className="add-input-wrap">
                    <AtSign size={17} />
                    <input
                      type="text"
                      value={handle}
                      onChange={(event) => setHandle(event.target.value)}
                      placeholder="kullanici_adi"
                      aria-label="Kullanıcı adı"
                      maxLength={32}
                      spellCheck={false}
                      autoCapitalize="none"
                    />
                  </span>
                  <button type="submit" className="btn btn-primary" disabled={sending || !handle.trim()}>
                    {sending ? <Loader2 size={17} className="spin" /> : <UserPlus size={17} />}
                    İstek Gönder</button>
                </form>
                  <p className="add-friend-hint">
                    Sadece kullanıcı adını yaz. İstek karşı taraf kabul edince arkadaş olursunuz; o da sana istek gönderdiyse otomatik kabul edilir.</p>

                <div className="my-handle-card">
                  <div>
                    <span className="my-handle-label">Senin kullanıcı adın</span>
                    <strong>{me.username}</strong>
                  </div>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copyHandle()}>
                    <Copy size={15} /> Kopyala</button>
                </div>
              </section>

              <section className="panel-card add-search-card">
                <div className="panel-card-head compact">
                  <span className="panel-icon soft">
                    <Search size={19} />
                  </span>
                  <div>
                    <h2>Kişi ara</h2>
                    <p>Voxa'daki hesapları görünen ad veya kullanıcı adıyla bul.</p>
                  </div>
                </div>
                <span className="add-input-wrap search">
                  <Search size={17} />
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="İsim veya kullanıcı adı ara..."
                    aria-label="Kişi ara"
                    maxLength={32}
                  />
                  {searching && <Loader2 size={16} className="spin search-spinner" />}
                </span>

                {!query.trim() ? (
                  <div className="search-placeholder">
                    <Users size={22} />
                    <span>Aramak istediğin kişinin adını yaz. Sonuçlar burada listelenir.</span>
                  </div>
                ) : searching && results.length === 0 ? (
                  <div className="search-placeholder">
                    <Loader2 size={20} className="spin" />
                    <span>Aranıyor...</span>
                  </div>
                ) : results.length === 0 ? (
                  <div className="search-placeholder">
                    <UserMinus size={22} />
                    <span>{`"${query.trim()}" ile eşleşen bir hesap bulunamadı.`}</span>
                  </div>
                ) : (
                  <div className="search-results">
                    {results.map((user) => {
                      const online = isUserOnline(user.id, onlineIds, user.online);
                      const incomingRequest = state.incoming.find((request) => request.user.id === user.id);
                      return (
                        <div className="search-result-row" key={user.id}>
                          <button type="button" className="friend-main" onClick={() => onOpenProfile(user)}>
                            <Avatar user={user} size={40} showStatus online={online} />
                            <span className="friend-text">
                              <span className="friend-name-line">
                                <strong>{user.displayName}</strong>
                                <span>{user.username}</span>
                              </span>
                              <span className="friend-bio">{user.bio || (online ? "Çevrimiçi" : "Çevrimdışı")}</span>
                            </span>
                          </button>
                          {user.relation === 'friend' ? (
                            <span className="relation-badge friend">
                              <UserCheck size={14} /> Arkadaşsın</span>
                          ) : user.relation === 'outgoing' ? (
                            <span className="relation-badge">
                              <Clock size={14} /> İstek gönderildi</span>
                          ) : user.relation === 'incoming' && incomingRequest ? (
                            <button
                              type="button"
                              className="btn btn-success btn-sm"
                              disabled={busyIds.has(user.id)}
                              onClick={() => void respond(incomingRequest.id, true, user.id, user.displayName)}
                            >
                              <Check size={15} /> Kabul Et</button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={busyIds.has(user.id)}
                              onClick={() => void sendRequestTo(user)}
                            >
                              {busyIds.has(user.id) ? <Loader2 size={15} className="spin" /> : <UserPlus size={15} />}
                              Arkadaş Ekle</button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
