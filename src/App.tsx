import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Hash,
  Headphones,
  Info,
  Menu,
  MessageSquare,
  MonitorUp,
  PanelRightClose,
  PanelRightOpen,
  Phone,
  PhoneOff,
  UserPlus,
  Users,
  Video,
  Volume2,
  WifiOff,
} from 'lucide-react';
import { ApiError, api, errorMessage, getToken, getServerBase, resolveMediaUrl, setToken } from './api';
import { useI18n } from './lib/i18n';
import { VoxaLogo } from './components/VoxaLogo';
import type {
  AppState,
  CallContext,
  CallParticipant,
  Channel,
  DM,
  FriendsTab,
  Message,
  PresenceUser,
  SearchUser,
  ServerDetail,
  ServerSettingsTab,
  ToastFn,
  ToastTone,
  User,
} from './types';
import { useSocket } from './hooks/useSocket';
import { useCall } from './hooks/useCall';
import { getPrefs, playNotificationSound } from './lib/prefs';
import { AuthPage } from './components/AuthPage';
import { ServerRail } from './components/ServerRail';
import { Sidebar } from './components/Sidebar';
import { FriendsView } from './components/FriendsView';
import { ChatView } from './components/ChatView';
import { CallStage } from './components/CallStage';
import { MemberList } from './components/MemberList';
import { Avatar } from './components/Avatar';
import {
  AddServerModal,
  CreateServerModal,
  JoinServerModal,
  UserProfileModal,
  UserSettingsModal,
} from './components/AppModals';
import { ServerSettingsModal } from './components/ServerSettingsModal';


type ModalState =
  | { type: 'add-server' }
  | { type: 'create-server' }
  | { type: 'join-server'; initialCode?: string }
  | { type: 'user-settings' }
  | { type: 'server-settings'; serverId: number; tab: ServerSettingsTab }
  | { type: 'profile'; userId: number }
  | null;

type ToastItem = { id: number; message: string; tone: ToastTone };

const EMPTY_STATE = (user: User): AppState => ({
  user,
  friends: [],
  incoming: [],
  outgoing: [],
  dms: [],
  servers: [],
});

function toastIcon(tone: ToastTone) {
  if (tone === 'success') return <CheckCircle2 size={18} />;
  if (tone === 'error') return <AlertCircle size={18} />;
  return <Info size={18} />;
}

export default function App() {
  const { t } = useI18n();
  const [me, setMe] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [state, setState] = useState<AppState | null>(null);
  const [onlineIds, setOnlineIds] = useState<Set<number>>(new Set());
  const [voicePresence, setVoicePresence] = useState<Record<string, CallParticipant[]>>({});
  const [activeServerId, setActiveServerId] = useState<number | null>(null);
  const [serverDetails, setServerDetails] = useState<Record<number, ServerDetail>>({});
  const [activeChannelId, setActiveChannelId] = useState<number | null>(null);
  const [activeDmId, setActiveDmId] = useState<number | null>(null);
  const [friendsTab, setFriendsTab] = useState<FriendsTab>('all');
  const [membersOpen, setMembersOpen] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [modal, setModal] = useState<ModalState>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [connSlow, setConnSlow] = useState(false);

  const toastIdRef = useRef(0);
  const toast = useCallback<ToastFn>((message, tone = 'info') => {
    const id = ++toastIdRef.current;
    setToasts((previous) => [...previous.slice(-3), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((previous) => previous.filter((item) => item.id !== id));
    }, 4600);
  }, []);

  // Refs let stable realtime listeners read the latest values.
  const meRef = useRef<User | null>(null);
  meRef.current = me;
  const stateRef = useRef<AppState | null>(null);
  stateRef.current = state;
  const serverDetailsRef = useRef<Record<number, ServerDetail>>({});
  serverDetailsRef.current = serverDetails;
  const activeServerRef = useRef<number | null>(null);
  activeServerRef.current = activeServerId;
  const activeChannelRef = useRef<number | null>(null);
  activeChannelRef.current = activeChannelId;
  const modalRef = useRef<ModalState>(null);
  modalRef.current = modal;
  const inviteHandledRef = useRef(false);

  const realtime = useSocket(!!me);

  const loadState = useCallback(async () => {
    try {
      const data = await api<AppState>('/api/state');
      setState(data);
      setMe(data.user);
      setOnlineIds((previous) => {
        const next = new Set(previous);
        for (const friend of data.friends) if (friend.online) next.add(friend.id);
        return next;
      });
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) {
        console.warn('Durum yenilenemedi:', error);
      }
    }
  }, []);

  const loadServerDetail = useCallback(async (serverId: number): Promise<ServerDetail | null> => {
    try {
      const detail = await api<ServerDetail>(`/api/servers/${serverId}`);
      setServerDetails((previous) => ({ ...previous, [serverId]: detail }));
      return detail;
    } catch (error) {
      if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
        setServerDetails((previous) => {
          if (!(serverId in previous)) return previous;
          const next = { ...previous };
          delete next[serverId];
          return next;
        });
      }
      return null;
    }
  }, []);

  // Initial session restore.
  useEffect(() => {
    let cancelled = false;
    if (!getToken()) {
      setBooting(false);
      return;
    }
    api<AppState>('/api/state')
      .then((data) => {
        if (cancelled) return;
        setMe(data.user);
        setState(data);
        setOnlineIds((previous) => {
          const next = new Set(previous);
          for (const friend of data.friends) if (friend.online) next.add(friend.id);
          return next;
        });
        setBooting(false);
      })
      .catch((error) => {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) setToken('');
        setBooting(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const resetSession = useCallback(() => {
    setMe(null);
    setState(null);
    setOnlineIds(new Set());
    setVoicePresence({});
    setActiveServerId(null);
    setActiveChannelId(null);
    setActiveDmId(null);
    setServerDetails({});
    setModal(null);
    setMobileNavOpen(false);
    setFriendsTab('all');
    inviteHandledRef.current = false;
  }, []);

  // Expired sessions from any REST call.
  useEffect(() => {
    const onUnauthorized = () => {
      setToken('');
      resetSession();
    };
    window.addEventListener('orbit:unauthorized', onUnauthorized);
    return () => window.removeEventListener('orbit:unauthorized', onUnauthorized);
  }, [resetSession]);

  // Tell the local server when the window opens and closes. A reload cancels
  // a pending shutdown, so only a real close sends Voxa to the tray.
  useEffect(() => {
    try {
      void fetch(`${getServerBase()}/api/window-open`, { method: 'POST' }).catch(() => undefined);
    } catch {
      // ignore
    }
    const handler = () => {
      try {
        const keep = localStorage.getItem('voxa.keepRunningInBackground') !== 'false';
        navigator.sendBeacon(`${getServerBase()}/api/window-closed?keep=${keep ? '1' : '0'}`);
      } catch {
        // ignore
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  // Show a connection warning only when reconnecting takes a moment.
  useEffect(() => {
    if (!me || realtime.connected) {
      setConnSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setConnSlow(true), 1500);
    return () => window.clearTimeout(timer);
  }, [me, realtime.connected]);

  const resolveUser = useCallback((userId: number): User | null => {
    if (meRef.current?.id === userId) return meRef.current;
    const current = stateRef.current;
    if (current) {
      const friend = current.friends.find((item) => item.id === userId);
      if (friend) return friend;
      const dm = current.dms.find((item) => item.user.id === userId);
      if (dm) return dm.user;
      const incoming = current.incoming.find((item) => item.user.id === userId);
      if (incoming) return incoming.user;
      const outgoing = current.outgoing.find((item) => item.user.id === userId);
      if (outgoing) return outgoing.user;
    }
    for (const detail of Object.values(serverDetailsRef.current)) {
      const member = detail.members.find((item) => item.user.id === userId);
      if (member) return member.user;
    }
    return null;
  }, []);

  const callCtl = useCall(realtime, { onToast: toast, currentUser: me, resolveUser });
  const { call, remotes, localCameraStream, localScreenStream, joinCall, leaveCall, toggleMic, toggleCamera, toggleScreen } = callCtl;

  // ---------------------------------------------------------------------
  // Server & channel actions
  // ---------------------------------------------------------------------

  const handleServerRemoved = useCallback(
    (serverId: number) => {
      setServerDetails((previous) => {
        if (!(serverId in previous)) return previous;
        const next = { ...previous };
        delete next[serverId];
        return next;
      });
      if (activeServerRef.current === serverId) {
        setActiveServerId(null);
        setActiveChannelId(null);
      }
      setModal((previous) => (previous?.type === 'server-settings' && previous.serverId === serverId ? null : previous));
      void loadState();
    },
    [loadState],
  );

  const handleChannelRemoved = useCallback(
    (serverId: number, channelId: number) => {
      void (async () => {
        const detail = await loadServerDetail(serverId);
        if (activeServerRef.current === serverId && activeChannelRef.current === channelId) {
          const fallback = detail?.channels.find((channel) => channel.type === 'text') ?? detail?.channels[0] ?? null;
          setActiveChannelId(fallback?.id ?? null);
        }
      })();
    },
    [loadServerDetail],
  );

  const selectServer = useCallback(
    async (serverId: number) => {
      setActiveServerId(serverId);
      setActiveDmId(null);
      setMobileNavOpen(false);
      const detail = await loadServerDetail(serverId);
      if (!detail) return;
      const currentCall = callCtl.call;
      const preferred =
        currentCall?.context.type === 'channel' && currentCall.context.serverId === serverId ? currentCall.context.channelId : null;
      const fallback = detail.channels.find((channel) => channel.type === 'text') ?? detail.channels[0] ?? null;
      setActiveChannelId(preferred && detail.channels.some((channel) => channel.id === preferred) ? preferred : (fallback?.id ?? null));
    },
    [callCtl.call, loadServerDetail],
  );

  const openDmById = useCallback((dmId: number) => {
    setActiveDmId(dmId);
    setActiveServerId(null);
    setActiveChannelId(null);
    setMobileNavOpen(false);
  }, []);

  const openDmWithUser = useCallback(
    async (userId: number) => {
      try {
        const response = await api<{ id: number }>('/api/dms', { method: 'POST', body: { userId } });
        openDmById(response.id);
        await loadState();
      } catch (error) {
        toast(errorMessage(error), 'error');
      }
    },
    [loadState, openDmById, toast],
  );

  const goFriends = useCallback(() => {
    setActiveDmId(null);
    setActiveServerId(null);
    setActiveChannelId(null);
    setMobileNavOpen(false);
  }, []);

  const selectChannel = (channel: Channel) => {
    setActiveChannelId(channel.id);
    setMobileNavOpen(false);
    const server = activeServerId !== null ? serverDetailsRef.current[activeServerId] : null;
    if (!server) return;
    if (channel.type === 'voice') {
      const room = `channel:${channel.id}`;
      if (callCtl.call?.room !== room) {
        void joinCall({
          room,
          title: channel.name,
          context: {
            type: 'channel',
            serverId: server.id,
            serverName: server.name,
            channelId: channel.id,
            channelName: channel.name,
          },
        });
      }
    }
  };

  const startDmCall = (kind: 'voice' | 'video' | 'screen') => {
    if (!activeDm) return;
    const room = `dm:${activeDm.id}`;
    if (callCtl.call?.room === room) {
      if (kind === 'voice') leaveCall();
      else if (kind === 'video') void toggleCamera();
      else void toggleScreen();
      return;
    }
    const context: CallContext = {
      type: 'dm',
      dmId: activeDm.id,
      userId: activeDm.user.id,
      userName: activeDm.user.displayName,
    };
    void joinCall({ room, title: activeDm.user.displayName, context }, { video: kind === 'video', screen: kind === 'screen' });
  };

  const goToCall = () => {
    const current = callCtl.call;
    if (!current) return;
    if (current.context.type === 'channel') {
      setMobileNavOpen(false);
      void selectServer(current.context.serverId);
    } else {
      openDmById(current.context.dmId);
    }
  };

  const leaveActiveServerDirectly = async () => {
    const server = activeServerId !== null ? serverDetailsRef.current[activeServerId] : null;
    if (!server) return;
    if (server.ownerId === me?.id) {
      setModal({ type: 'server-settings', serverId: server.id, tab: 'danger' });
      return;
    }
    const ok = window.confirm(`${server.name} sunucusundan ayrılmak istediğine emin misin?`);
    if (!ok) return;
    try {
      await api(`/api/servers/${server.id}/leave`, { method: 'POST' });
      toast(`${server.name} sunucusundan ayrıldın.`, 'info');
      handleServerRemoved(server.id);
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  };

  // ---------------------------------------------------------------------
  // Profile / friends actions
  // ---------------------------------------------------------------------

  const addFriendByHandle = async (handle: string) => {
    const response = await api<{ status: 'pending' | 'accepted'; user: PresenceUser }>('/api/friends/request', {
      method: 'POST',
      body: { handle },
    });
    toast(
      response.status === 'accepted'
        ? `${response.user.displayName} ile artık arkadaşsınız! 🎉`
        : `${response.user.displayName} kişisine arkadaşlık isteği gönderildi.`,
      'success',
    );
    await loadState();
  };

  const respondToRequest = async (requestId: number, accept: boolean) => {
    const response = await api<{ ok: boolean }>('/api/friends/respond', {
      method: 'POST',
      body: { requestId, accept },
    });
    toast(accept ? "Arkadaşlık isteği kabul edildi. 🎉" : "Arkadaşlık isteği reddedildi.", accept ? 'success' : 'info');
    await loadState();
    return response;
  };

  // ---------------------------------------------------------------------
  // Auth
  // ---------------------------------------------------------------------

  const handleAuthenticated = (token: string, user: User) => {
    setToken(token);
    setMe(user);
    setState(EMPTY_STATE(user));
    setOnlineIds(new Set());
    setVoicePresence({});
    setActiveServerId(null);
    setActiveChannelId(null);
    setActiveDmId(null);
    setServerDetails({});
    setModal(null);
    setFriendsTab('all');
    void loadState();
  };

  const logout = async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      // Signing out locally is still fine if the request fails.
    }
    setToken('');
    resetSession();
  };

  // Open the join dialog when a ?davet=CODE link was used.
  useEffect(() => {
    if (!me || !state || inviteHandledRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const invite = params.get('davet');
    if (!invite) return;
    inviteHandledRef.current = true;
    setModal({ type: 'join-server', initialCode: invite });
    params.delete('davet');
    const query = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
  }, [me, state]);

  // ---------------------------------------------------------------------
  // Global realtime events (chat and calls have their own listeners)
  // ---------------------------------------------------------------------

  useEffect(() => {
    return realtime.on((event) => {
      switch (event.type) {
        case 'ready': {
          setOnlineIds(new Set<number>((event.onlineUserIds ?? []) as number[]));
          break;
        }
        case 'presence': {
          setOnlineIds((previous) => {
            const next = new Set(previous);
            if (event.online) next.add(Number(event.userId));
            else next.delete(Number(event.userId));
            return next;
          });
          break;
        }
        case 'voice:snapshot': {
          const map: Record<string, CallParticipant[]> = {};
          for (const room of event.rooms ?? []) {
            if (room?.room) map[room.room] = room.participants ?? [];
          }
          setVoicePresence(map);
          break;
        }
        case 'voice:presence': {
          const room = String(event.room ?? '');
          if (!room) break;
          const participants = (event.participants ?? []) as CallParticipant[];
          setVoicePresence((previous) => {
            const next = { ...previous };
            if (participants.length === 0) delete next[room];
            else next[room] = participants;
            return next;
          });
          break;
        }
        case 'friends:refresh': {
          void loadState();
          break;
        }
        case 'user:update': {
          const updated = event.user as User;
          setMe((previous) => (previous && previous.id === updated.id ? { ...previous, ...updated } : previous));
          setState((previous) => {
            if (!previous) return previous;
            return {
              ...previous,
              user: previous.user.id === updated.id ? { ...previous.user, ...updated } : previous.user,
              friends: previous.friends.map((friend) => (friend.id === updated.id ? { ...friend, ...updated } : friend)),
              incoming: previous.incoming.map((request) =>
                request.user.id === updated.id ? { ...request, user: { ...request.user, ...updated } } : request,
              ),
              outgoing: previous.outgoing.map((request) =>
                request.user.id === updated.id ? { ...request, user: { ...request.user, ...updated } } : request,
              ),
              dms: previous.dms.map((dm) => (dm.user.id === updated.id ? { ...dm, user: { ...dm.user, ...updated } } : dm)),
            };
          });
          setServerDetails((previous) => {
            let changed = false;
            const next: Record<number, ServerDetail> = {};
            for (const [key, detail] of Object.entries(previous)) {
              if (detail.members.some((member) => member.user.id === updated.id)) {
                changed = true;
                next[Number(key)] = {
                  ...detail,
                  members: detail.members.map((member) =>
                    member.user.id === updated.id ? { ...member, user: { ...member.user, ...updated } } : member,
                  ),
                };
              } else {
                next[Number(key)] = detail;
              }
            }
            return changed ? next : previous;
          });
          break;
        }
        case 'server:refresh': {
          const serverId = Number(event.serverId);
          void loadState();
          if (serverDetailsRef.current[serverId]) void loadServerDetail(serverId);
          break;
        }
        case 'server:removed': {
          handleServerRemoved(Number(event.serverId));
          break;
        }
        case 'channel:removed': {
          void handleChannelRemoved(Number(event.serverId), Number(event.channelId));
          break;
        }
        case 'message:new': {
          const message = event.message as Message | undefined;
          if (message && message.author?.id !== meRef.current?.id) {
            const prefs = getPrefs();
            if (prefs.notificationSound) playNotificationSound();
            if (
              prefs.desktopNotifications &&
              typeof document !== 'undefined' &&
              document.hidden &&
              typeof Notification !== 'undefined' &&
              Notification.permission === 'granted'
            ) {
              try {
                const avatar = resolveMediaUrl(message.author.avatarUrl) ?? `${window.location.origin}/favicon.ico`;
                const notification = new Notification(message.author.displayName, {
                  body: message.content.replace(/\s+/g, ' ').slice(0, 140) || "Yeni mesaj",
                  icon: avatar,
                  tag: `voxa-${event.scope}-${event.targetId ?? ''}`,
                });
                notification.onclick = () => {
                  window.focus();
                  notification.close();
                };
              } catch {
                // Notifications are optional.
              }
            }
          }
          if (event.scope !== 'dm') break;
          const dmInfo = event.dm as { id: number; user1Id: number; user2Id: number } | undefined;
          if (!dmInfo || !message) break;
          setState((previous) => {
            if (!previous) return previous;
            const exists = previous.dms.some((dm) => dm.id === dmInfo.id);
            if (!exists) {
              // A brand new conversation: refresh the DM list in the background.
              window.setTimeout(() => void loadState(), 0);
              return previous;
            }
            const dms = previous.dms
              .map((dm) =>
                dm.id === dmInfo.id
                  ? {
                      ...dm,
                      lastMessage: {
                        content: message.content.replace(/\s+/g, ' ').slice(0, 120),
                        createdAt: message.createdAt,
                        authorId: message.author.id,
                        authorName: message.author.displayName,
                      },
                    }
                  : dm,
              )
              .sort((a, b) => (b.lastMessage?.createdAt ?? b.createdAt) - (a.lastMessage?.createdAt ?? a.createdAt));
            return { ...previous, dms };
          });
          break;
        }
        default:
          break;
      }
    });
  }, [handleChannelRemoved, handleServerRemoved, loadServerDetail, loadState, realtime.on]);

  // ---------------------------------------------------------------------
  // Derived values
  // ---------------------------------------------------------------------

  const activeServer = activeServerId !== null ? (serverDetails[activeServerId] ?? null) : null;
  const activeDm: DM | null = activeDmId !== null ? (state?.dms.find((dm) => dm.id === activeDmId) ?? null) : null;
  const activeChannel: Channel | null = activeServer
    ? (activeServer.channels.find((channel) => channel.id === activeChannelId) ?? null)
    : null;

  const callStage: ReactNode =
    call && me ? (
      <CallStage
        call={call}
        remotes={remotes}
        localCameraStream={localCameraStream}
        localScreenStream={localScreenStream}
        localUser={me}
        resolveUser={resolveUser}
        onToggleMic={() => void toggleMic()}
        onToggleCamera={() => void toggleCamera()}
        onToggleScreen={() => void toggleScreen()}
        onLeave={leaveCall}
      />
    ) : null;

  const profileUser = modal?.type === 'profile' ? resolveUser(modal.userId) : null;
  const profileIsFriend = !!profileUser && !!state?.friends.some((friend) => friend.id === profileUser.id);
  const profileOutgoing = !!profileUser && !!state?.outgoing.some((request) => request.user.id === profileUser.id);
  const profileIncoming = profileUser ? (state?.incoming.find((request) => request.user.id === profileUser.id) ?? null) : null;

  const openProfile = (user: User) => setModal({ type: 'profile', userId: user.id });

  const showMemberList = activeServerId !== null && !!activeServer && membersOpen;
  const wsShowBanner = !!me && !realtime.connected && connSlow;

  // ---------------------------------------------------------------------
  // Early screens
  // ---------------------------------------------------------------------

  if (booting || (me && !state)) {
    return (
      <div className="boot-screen">
        <div className="boot-logo">
          <VoxaLogo size={52} />
        </div>
        <p>{t('Voxa yükleniyor...', 'Loading Voxa...')}</p>
      </div>
    );
  }

  if (!me || !state) {
    return <AuthPage onAuthenticated={handleAuthenticated} />;
  }

  // ---------------------------------------------------------------------
  // Main screen
  // ---------------------------------------------------------------------

  const homeMode = activeServerId === null;

  const renderChannelHeader = (channel: Channel, server: ServerDetail) => {
    const inThisCall = call?.room === `channel:${channel.id}`;
    return (
      <header className="chat-header">
        <button type="button" className="icon-btn mobile-menu-btn" onClick={() => setMobileNavOpen(true)} aria-label="Menüyü aç">
          <Menu size={20} />
        </button>
        <div className="chat-header-info">
          <span className="chat-header-icon">{channel.type === 'text' ? <Hash size={22} /> : <Volume2 size={22} />}</span>
          <div className="chat-header-text">
            <h1>{channel.name}</h1>
            {channel.topic && <p>{channel.topic}</p>}
          </div>
        </div>
        <div className="chat-header-actions">
          {channel.type === 'voice' && !inThisCall && (
            <button type="button" className="btn btn-primary btn-sm join-voice-btn" onClick={() => selectChannel(channel)} disabled={callCtl.busy}>
              <Headphones size={16} /> {t('Sese Katıl', 'Join Voice')}</button>
          )}
          {channel.type === 'voice' && inThisCall && (
            <span className="header-live-pill">
              <span className="pulse-dot live" /> {t('Seste bağlısın', 'Connected')}</span>
          )}
          <button
            type="button"
            className={`icon-btn header-toggle ${membersOpen ? 'active' : ''}`.trim()}
            onClick={() => setMembersOpen((open) => !open)}
            title={membersOpen ? t('Üye listesini gizle', 'Hide members') : t('Üye listesini göster', 'Show members')}
            aria-label={membersOpen ? t('Üye listesini gizle', 'Hide members') : t('Üye listesini göster', 'Show members')}
            aria-pressed={membersOpen}
          >
            {membersOpen ? <PanelRightClose size={19} /> : <PanelRightOpen size={19} />}
          </button>
        </div>
      </header>
    );
  };

  const renderDmHeader = (dm: DM) => {
    const online = onlineIds.has(dm.user.id) || (onlineIds.size === 0 && dm.user.online);
    const inThisCall = call?.room === `dm:${dm.id}`;
    return (
      <header className="chat-header dm-header">
        <button type="button" className="icon-btn mobile-menu-btn" onClick={() => setMobileNavOpen(true)} aria-label="Menüyü aç">
          <Menu size={20} />
        </button>
        <div className="chat-header-info">
          <Avatar user={dm.user} size={38} showStatus online={online} />
          <div className="chat-header-text">
            <h1>{dm.user.displayName}</h1>
            <p>
              @{dm.user.username} · {online ? t('Çevrimiçi', 'Online') : t('Çevrimdışı', 'Offline')}
            </p>
          </div>
        </div>
        <div className="chat-header-actions dm-call-actions">
          <button
            type="button"
            className={`header-call-btn ${inThisCall ? 'active' : ''}`.trim()}
            onClick={() => startDmCall('voice')}
            disabled={callCtl.busy}
            title={inThisCall ? "Aramayı sonlandır" : "Sesli ara"}
            aria-label={inThisCall ? "Aramayı sonlandır" : "Sesli ara"}
          >
            {inThisCall ? <PhoneOff size={18} /> : <Phone size={18} />}
          </button>
          <button
            type="button"
            className={`header-call-btn ${inThisCall && call?.cameraOn ? 'active' : ''}`.trim()}
            onClick={() => startDmCall('video')}
            disabled={callCtl.busy}
            title={inThisCall ? (call?.cameraOn ? "Kamerayı kapat" : "Kamerayı aç") : "Görüntülü ara"}
            aria-label={inThisCall ? (call?.cameraOn ? "Kamerayı kapat" : "Kamerayı aç") : "Görüntülü ara"}
          >
            <Video size={18} />
          </button>
          <button
            type="button"
            className={`header-call-btn ${inThisCall && call?.screenOn ? 'active' : ''}`.trim()}
            onClick={() => startDmCall('screen')}
            disabled={callCtl.busy}
            title={inThisCall ? (call?.screenOn ? "Ekran paylaşımını durdur" : "Ekranını paylaş") : "Ekranını paylaşarak ara"}
            aria-label={inThisCall ? (call?.screenOn ? "Ekran paylaşımını durdur" : "Ekranını paylaş") : "Ekranını paylaşarak ara"}
          >
            <MonitorUp size={18} />
          </button>
        </div>
      </header>
    );
  };

  const renderChatContent = () => {
    if (homeMode) {
      if (activeDmId === null) {
        return (
          <FriendsView
            me={me}
            state={state}
            onlineIds={onlineIds}
            tab={friendsTab}
            onTabChange={setFriendsTab}
            onRefresh={loadState}
            onOpenDm={openDmWithUser}
            onOpenProfile={openProfile}
            toast={toast}
            onOpenMenu={() => setMobileNavOpen(true)}
          />
        );
      }
      if (!activeDm) {
        return (
          <div className="main-empty">
            <div className="empty-state chat-empty">
              <div className="empty-orb">
                <MessageSquare size={32} />
              </div>
              <h3>Sohbet bulunamadı</h3>
              <p>Bu sohbet artık mevcut değil ya da erişimin kaldırıldı.</p>
              <button type="button" className="btn btn-secondary" onClick={goFriends}>
                Arkadaşlara dön</button>
            </div>
          </div>
        );
      }
      return (
        <>
          {renderDmHeader(activeDm)}
          {call?.room === `dm:${activeDm.id}` && callStage}
          <ChatView
            key={`dm:${activeDm.id}`}
            scopeType="dm"
            scopeId={activeDm.id}
            me={me}
            realtime={realtime}
            customEmojis={[]}
            canModerate={false}
            placeholder={`${activeDm.user.displayName} kişisine mesaj yaz...`}
            emptyTitle="Sohbetin başlangıcı"
            emptyText={`${activeDm.user.displayName} ile ilk mesajını yaz. Bu sohbet yalnızca ikinize görünür.`}
            emptyIcon={<MessageSquare size={34} />}
            onToast={toast}
            onOpenProfile={openProfile}
          />
        </>
      );
    }

    if (!activeServer) {
      return (
        <div className="main-empty">
          <div className="empty-state chat-empty">
            <div className="empty-orb">
              <Hash size={32} />
            </div>
            <h3>Sunucu yükleniyor...</h3>
            <p>Kanallar hazırlanıyor. Bu birkaç saniyeden uzun sürerse yeniden dene.</p>
            <button type="button" className="btn btn-secondary" onClick={() => void selectServer(activeServerId as number)}>
              Tekrar dene</button>
          </div>
        </div>
      );
    }

    if (!activeChannel) {
      return (
        <div className="main-empty">
          <div className="empty-state chat-empty">
            <div className="empty-orb">
              <Hash size={32} />
            </div>
            <h3>Kanal seç</h3>
            <p>Soldaki listeden bir metin veya ses kanalı seçerek sohbete başla.</p>
          </div>
        </div>
      );
    }

    const inThisCall = call?.room === `channel:${activeChannel.id}`;
    return (
      <>
        {renderChannelHeader(activeChannel, activeServer)}
        {inThisCall && callStage}
        <ChatView
          key={`channel:${activeChannel.id}`}
          scopeType="channel"
          scopeId={activeChannel.id}
          me={me}
          realtime={realtime}
          customEmojis={activeServer.emojis}
          canModerate={activeServer.role === 'owner' || activeServer.role === 'admin'}
          placeholder={
            activeChannel.type === 'voice'
              ? `${activeChannel.name} odasına mesaj yaz...`
              : `#${activeChannel.name} kanalına mesaj yaz...`
          }
          emptyTitle="Bu kanalda henüz mesaj yok"
          emptyText={
            activeChannel.type === 'voice'
              ? `${activeChannel.name} odasının ilk mesajını sen yaz. Sesli sohbete katılmak için kanal adına tıkla.`
              : `#${activeChannel.name} kanalındaki ilk mesajı sen yaz. Selam vermek için harika bir an.`
          }
          emptyIcon={activeChannel.type === 'text' ? <Hash size={34} /> : <Volume2 size={34} />}
          onToast={toast}
          onOpenProfile={openProfile}
        />
      </>
    );
  };

  return (
    <div className={`app-shell ${showMemberList ? 'with-members' : ''}`.trim()}>
      <ServerRail
        servers={state.servers}
        homeActive={homeMode}
        activeServerId={activeServerId}
        onHome={goFriends}
        onSelectServer={(serverId) => void selectServer(serverId)}
        onAddServer={() => setModal({ type: 'add-server' })}
      />

      <div className={`sidebar-wrap ${mobileNavOpen ? 'open' : ''}`.trim()}>
        <div className="mobile-nav-backdrop" onClick={() => setMobileNavOpen(false)} />
        <Sidebar
          mode={homeMode ? 'home' : 'server'}
          me={me}
          state={state}
          activeDmId={activeDmId}
          friendsTab={friendsTab}
          activeServer={activeServer}
          activeChannelId={activeChannelId}
          onlineIds={onlineIds}
          voicePresence={voicePresence}
          call={call}
          onGoFriends={goFriends}
          onOpenDm={openDmById}
          onSelectChannel={selectChannel}
          onOpenServerSettings={(tab) => {
            if (!activeServer) return;
            setModal({ type: 'server-settings', serverId: activeServer.id, tab: tab ?? 'general' });
          }}
          onLeaveServer={leaveActiveServerDirectly}
          onOpenUserSettings={() => setModal({ type: 'user-settings' })}
          onLogout={() => void logout()}
          onGoToCall={goToCall}
          onLeaveCall={leaveCall}
        />
      </div>

      <main className="main-area">
        {wsShowBanner && (
          <div className="connection-banner" role="status">
            <WifiOff size={15} /> {t('Bağlantı yeniden kuruluyor...', 'Reconnecting...')}</div>
        )}
        {renderChatContent()}
      </main>

      {showMemberList && activeServer && (
        <MemberList server={activeServer} onlineIds={onlineIds} onOpenProfile={openProfile} />
      )}

      {/* Modals */}
      {modal?.type === 'add-server' && (
        <AddServerModal
          onClose={() => setModal(null)}
          onCreate={() => setModal({ type: 'create-server' })}
          onJoin={() => setModal({ type: 'join-server' })}
        />
      )}
      {modal?.type === 'create-server' && (
        <CreateServerModal
          onClose={() => setModal(null)}
          onCreated={async (serverId) => {
            await loadState();
            await selectServer(serverId);
          }}
          toast={toast}
        />
      )}
      {modal?.type === 'join-server' && (
        <JoinServerModal
          initialCode={modal.initialCode}
          onClose={() => setModal(null)}
          onJoined={async (serverId) => {
            await loadState();
            await selectServer(serverId);
          }}
          toast={toast}
        />
      )}
      {modal?.type === 'user-settings' && (
        <UserSettingsModal
          me={me}
          onClose={() => setModal(null)}
          onUpdated={(user) => {
            setMe(user);
            setState((previous) => (previous ? { ...previous, user } : previous));
          }}
          toast={toast}
        />
      )}
      {modal?.type === 'server-settings' && serverDetails[modal.serverId] && (
        <ServerSettingsModal
          key={modal.serverId}
          server={serverDetails[modal.serverId]}
          me={me}
          initialTab={modal.tab}
          onClose={() => setModal(null)}
          onChanged={async () => {
            await loadServerDetail(modal.serverId);
            await loadState();
          }}
          onExited={handleServerRemoved}
          toast={toast}
        />
      )}
      {modal?.type === 'profile' && profileUser && (
        <UserProfileModal
          user={profileUser}
          me={me}
          online={onlineIds.has(profileUser.id)}
          isFriend={profileIsFriend}
          outgoing={profileOutgoing}
          incomingRequestId={profileIncoming?.id ?? null}
          onClose={() => setModal(null)}
          onMessage={async () => {
            await openDmWithUser(profileUser.id);
            setModal(null);
          }}
          onAddFriend={async () => {
            try {
              await addFriendByHandle(`${profileUser.username}`);
            } catch (error) {
              toast(errorMessage(error), 'error');
            }
          }}
          onAcceptRequest={async (requestId) => {
            try {
              await respondToRequest(requestId, true);
            } catch (error) {
              toast(errorMessage(error), 'error');
            }
          }}
          onRemoveFriend={async () => {
            const ok = window.confirm(`${profileUser.displayName} arkadaşlıktan çıkarılsın mı?`);
            if (!ok) return;
            try {
              await api(`/api/friends/${profileUser.id}`, { method: 'DELETE' });
              toast(`${profileUser.displayName} arkadaşlıktan çıkarıldı.`, 'info');
              await loadState();
            } catch (error) {
              toast(errorMessage(error), 'error');
            }
          }}
          onEditProfile={() => setModal({ type: 'user-settings' })}
        />
      )}

      <div className="toast-stack" aria-live="polite">
        {toasts.map((item) => (
          <div key={item.id} className={`toast ${item.tone}`} role="status">
            {toastIcon(item.tone)}
            <span>{item.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
