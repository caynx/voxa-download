import { useState } from 'react';
import {
  ChevronDown,
  Hash,
  Headphones,
  LogOut,
  MessageSquare,
  PhoneOff,
  Plus,
  Settings,
  Trash2,
  UserPlus,
  Users,
  Volume2,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { VoxaLogo } from './VoxaLogo';
import type {
  AppState,
  CallInfo,
  CallParticipant,
  Channel,
  DM,
  FriendsTab,
  ServerDetail,
  ServerSettingsTab,
  ToastFn,
  User,
} from '../types';
import { Avatar } from './Avatar';
import { formatRelative } from '../lib/time';


type SidebarProps = {
  mode: 'home' | 'server';
  me: User;
  state: AppState;
  activeDmId: number | null;
  friendsTab: FriendsTab;
  activeServer: ServerDetail | null;
  activeChannelId: number | null;
  onlineIds: Set<number>;
  voicePresence: Record<string, CallParticipant[]>;
  call: CallInfo | null;
  onGoFriends: () => void;
  onOpenDm: (dmId: number) => void;
  onSelectChannel: (channel: Channel) => void;
  onOpenServerSettings: (tab?: ServerSettingsTab) => void;
  onLeaveServer: () => void;
  onOpenUserSettings: () => void;
  onLogout: () => void;
  onGoToCall: () => void;
  onLeaveCall: () => void;
};

function isOnlineNow(user: { id: number; online: boolean }, onlineIds: Set<number>): boolean {
  if (onlineIds.size > 0) return onlineIds.has(user.id);
  return user.online;
}

export function Sidebar({
  mode,
  me,
  state,
  activeDmId,
  friendsTab,
  activeServer,
  activeChannelId,
  onlineIds,
  voicePresence,
  call,
  onGoFriends,
  onOpenDm,
  onSelectChannel,
  onOpenServerSettings,
  onLeaveServer,
  onOpenUserSettings,
  onLogout,
  onGoToCall,
  onLeaveCall,
}: SidebarProps) {
  const { t } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);

  const pendingCount = state.incoming.length;
  const isManager = !!activeServer && (activeServer.role === 'owner' || activeServer.role === 'admin');
  const isOwner = !!activeServer && activeServer.role === 'owner';
  const textChannels = activeServer?.channels.filter((channel) => channel.type === 'text') ?? [];
  const voiceChannels = activeServer?.channels.filter((channel) => channel.type === 'voice') ?? [];

  const dmPreview = (dm: DM) => {
    if (!dm.lastMessage) return "Sohbeti başlat";
    const prefix = dm.lastMessage.authorId === me.id ? "Sen: " : '';
    return `${prefix}${dm.lastMessage.content}`;
  };

  const callSubtitle = () => {
    if (!call) return '';
    if (call.context.type === 'channel') return `${call.context.serverName} · ${call.context.channelName}`;
    return `${call.context.userName} ile direkt arama`;
  };

  const renderVoiceMembers = (channel: Channel) => {
    const room = `channel:${channel.id}`;
    const participants = voicePresence[room] ?? [];
    if (participants.length === 0) return null;
    const shown = participants.slice(0, 5);
    return (
      <div className="voice-members">
        {shown.map((participant) => {
          const member = activeServer?.members.find((item) => item.user.id === participant.userId);
          const name = member?.user.displayName ?? "Kullanıcı";
          return (
            <div className="voice-member" key={participant.peerId}>
              <Avatar user={member?.user ?? null} size={20} />
              <span>{name}</span>
              <Headphones size={12} />
            </div>
          );
        })}
        {participants.length > shown.length && <div className="voice-more">{`+${participants.length - shown.length} kişi daha`}</div>}
      </div>
    );
  };

  return (
    <aside className="sidebar">
      {mode === 'home' || !activeServer ? (
        <>
          <div className="sidebar-brand">
            <span className="sidebar-brand-mark">
              <VoxaLogo size={34} />
            </span>
            <div>
              <strong>Voxa</strong>
              <span>{t('Kişisel alanın', 'Personal space')}</span>
            </div>
          </div>

          <div className="sidebar-scroll">
            <nav className="home-nav" aria-label={t('Ana sayfa menüsü', 'Home menu')}>
              <button
                type="button"
                className={`home-nav-btn ${activeDmId === null ? 'active' : ''}`.trim()}
                onClick={onGoFriends}
              >
                <Users size={18} />
                <span>{t('Arkadaşlar', 'Friends')}</span>
                {pendingCount > 0 && <span className="nav-badge">{pendingCount}</span>}
              </button>
            </nav>

            <div className="sidebar-section-title">
              <span>{t('Direkt Mesajlar', 'Direct Messages')}</span>
              <span className="sidebar-count">{state.dms.length}</span>
            </div>

            <div className="dm-list">
              {state.dms.length === 0 ? (
                <div className="dm-empty">
                  <MessageSquare size={20} />
                  <p>{t('Henüz direkt mesajın yok.', 'No direct messages yet.')}</p>
                  <span>{t('Arkadaş ekleyip sohbet başlattığında burada görünür.', 'Add friends and start chatting to see them here.')}</span>
                </div>
              ) : (
                state.dms.map((dm) => {
                  const online = isOnlineNow(dm.user, onlineIds);
                  return (
                    <button
                      type="button"
                      key={dm.id}
                      className={`dm-row ${activeDmId === dm.id ? 'active' : ''}`.trim()}
                      onClick={() => onOpenDm(dm.id)}
                      title={dm.user.displayName}
                    >
                      <Avatar user={dm.user} size={36} showStatus online={online} />
                      <span className="dm-text">
                        <span className="dm-name-line">
                          <strong>{dm.user.displayName}</strong>
                          {dm.lastMessage && <time>{formatRelative(dm.lastMessage.createdAt)}</time>}
                        </span>
                        <span className="dm-preview">{dmPreview(dm)}</span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="server-header">
            <button
              type="button"
              className={`server-header-btn ${menuOpen ? 'open' : ''}`.trim()}
              onClick={() => setMenuOpen((open) => !open)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              title="Sunucu menüsü"
            >
              <span className="server-header-name">{activeServer.name}</span>
              <ChevronDown size={17} />
            </button>
            {menuOpen && (
              <>
                <div className="menu-backdrop" onClick={() => setMenuOpen(false)} />
                <div className="server-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenServerSettings('invite');
                    }}
                  >
                    <UserPlus size={16} /> {t('Davet Oluştur', 'Create Invite')}</button>
                  {isManager && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenServerSettings('channels');
                      }}
                    >
                      <Plus size={16} /> {t('Kanal Oluştur', 'Create Channel')}</button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenServerSettings('general');
                    }}
                  >
                    <Settings size={16} /> {t('Sunucu Ayarları', 'Server Settings')}</button>
                  <div className="server-menu-sep" />
                  {isOwner ? (
                    <button
                      type="button"
                      role="menuitem"
                      className="danger"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenServerSettings('danger');
                      }}
                    >
                      <Trash2 size={16} /> {t('Sunucuyu Sil', 'Delete Server')}</button>
                  ) : (
                    <button
                      type="button"
                      role="menuitem"
                      className="danger"
                      onClick={() => {
                        setMenuOpen(false);
                        onLeaveServer();
                      }}
                    >
                      <LogOut size={16} /> {t('Sunucudan Ayrıl', 'Leave Server')}</button>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="sidebar-scroll">
            <div className="channel-category">
              <span>{t('Metin Kanalları', 'Text Channels')}</span>
              {isManager && (
                <button
                  type="button"
                  className="channel-add-btn"
                  onClick={() => onOpenServerSettings('channels')}
                  title="Metin kanalı oluştur"
                  aria-label="Metin kanalı oluştur"
                >
                  <Plus size={15} />
                </button>
              )}
            </div>
            <div className="channel-list">
              {textChannels.length === 0 && <div className="channel-empty">Henüz metin kanalı yok.</div>}
              {textChannels.map((channel) => (
                <button
                  type="button"
                  key={channel.id}
                  className={`channel-row ${activeChannelId === channel.id ? 'active' : ''}`.trim()}
                  onClick={() => onSelectChannel(channel)}
                  title={channel.topic || `#${channel.name}`}
                  aria-current={activeChannelId === channel.id ? 'page' : undefined}
                >
                  <Hash size={17} />
                  <span>{channel.name}</span>
                </button>
              ))}
            </div>

            <div className="channel-category voice-category">
              <span>{t('Ses Kanalları', 'Voice Channels')}</span>
              {isManager && (
                <button
                  type="button"
                  className="channel-add-btn"
                  onClick={() => onOpenServerSettings('channels')}
                  title="Ses kanalı oluştur"
                  aria-label="Ses kanalı oluştur"
                >
                  <Plus size={15} />
                </button>
              )}
            </div>
            <div className="channel-list">
              {voiceChannels.length === 0 && <div className="channel-empty">Henüz ses kanalı yok.</div>}
              {voiceChannels.map((channel) => {
                const room = `channel:${channel.id}`;
                const joined = call?.room === room;
                const occupied = (voicePresence[room]?.length ?? 0) > 0;
                return (
                  <div className="voice-channel-block" key={channel.id}>
                    <button
                      type="button"
                      className={`channel-row voice-row ${activeChannelId === channel.id ? 'active' : ''} ${joined ? 'joined' : ''}`.trim()}
                      onClick={() => onSelectChannel(channel)}
                      title={joined ? "Sesli sohbettesin — kanalı aç" : `${channel.name} kanalına katıl`}
                      aria-current={activeChannelId === channel.id ? 'page' : undefined}
                    >
                      <Volume2 size={17} />
                      <span>{channel.name}</span>
                      {joined && <span className="in-call-tag">Bağlı</span>}
                      {!joined && occupied && <span className="voice-count-dot" title="Seste kişi var" />}
                    </button>
                    {renderVoiceMembers(channel)}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {call && (
        <div className="voice-connected">
          <button type="button" className="voice-connected-main" onClick={onGoToCall} title="Aramaya git">
            <span className="voice-connected-icon">
              <Headphones size={17} />
            </span>
            <span className="voice-connected-text">
              <strong>{call.title}</strong>
              <span>{callSubtitle()}</span>
            </span>
          </button>
          <button type="button" className="icon-btn disconnect" onClick={onLeaveCall} title="Bağlantıyı kes" aria-label="Bağlantıyı kes">
            <PhoneOff size={18} />
          </button>
        </div>
      )}

      <div className="user-panel">
        <button type="button" className="user-panel-main" onClick={onOpenUserSettings} title="Profil ayarları">
          <Avatar user={me} size={36} showStatus online />
          <span className="user-panel-text">
            <strong>{me.displayName}</strong>
            <span>@{me.username}</span>
          </span>
        </button>
        <div className="user-panel-actions">
          <button type="button" className="icon-btn" onClick={onOpenUserSettings} title={t('Ayarlar', 'Settings')} aria-label={t('Ayarlar', 'Settings')}>
            <Settings size={18} />
          </button>
          <button type="button" className="icon-btn danger-hover" onClick={onLogout} title={t('Çıkış yap', 'Sign out')} aria-label={t('Çıkış yap', 'Sign out')}>
            <LogOut size={18} />
          </button>
        </div>
      </div>
    </aside>
  );
}
