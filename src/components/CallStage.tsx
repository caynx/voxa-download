import { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Mic, MicOff, Minimize2, MonitorUp, MonitorOff, PhoneOff, Video, VideoOff } from 'lucide-react';
import type { CallInfo, RemoteStreams, User } from '../types';
import { useI18n } from '../lib/i18n';
import { Avatar } from './Avatar';


type Tile = {
  key: string;
  kind: 'screen' | 'camera' | 'avatar';
  stream?: MediaStream;
  user: User | null;
  isLocal: boolean;
  peerId: string;
};

type CallStageProps = {
  call: CallInfo;
  remotes: Record<string, RemoteStreams>;
  localCameraStream: MediaStream | null;
  localScreenStream: MediaStream | null;
  localUser: User;
  resolveUser: (userId: number) => User | null;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onToggleScreen: () => void;
  onLeave: () => void;
};

function StreamVideo({ stream, muted, mirrored }: { stream: MediaStream; muted: boolean; mirrored?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.srcObject !== stream) video.srcObject = stream;
    const playPromise = video.play();
    if (playPromise) playPromise.catch(() => undefined);
    return () => {
      if (video.srcObject === stream) video.srcObject = null;
    };
  }, [stream]);
  return <video ref={videoRef} autoPlay playsInline muted={muted} className={mirrored ? 'mirrored' : ''} />;
}

function RemoteAudio({ stream }: { stream: MediaStream }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.srcObject !== stream) audio.srcObject = stream;
    audio.muted = false;
    audio.volume = 1;
    const tryPlay = () => {
      const playPromise = audio.play();
      if (playPromise) playPromise.catch(() => undefined);
    };
    tryPlay();
    // Browsers can block autoplay until the next click or key press; retry then.
    const gestureEvents: (keyof DocumentEventMap)[] = ['pointerdown', 'keydown', 'touchstart'];
    for (const name of gestureEvents) document.addEventListener(name, tryPlay, true);
    audio.addEventListener('canplay', tryPlay);
    return () => {
      for (const name of gestureEvents) document.removeEventListener(name, tryPlay, true);
      audio.removeEventListener('canplay', tryPlay);
      if (audio.srcObject === stream) audio.srcObject = null;
    };
  }, [stream]);
  return <audio ref={audioRef} autoPlay playsInline />;
}

function screenQualityLabel(stream?: MediaStream): string {
  const settings = stream?.getVideoTracks()[0]?.getSettings();
  if (!settings?.width || !settings?.height) return '';
  const height = settings.height;
  const short = height >= 1080 ? '1080p' : height >= 720 ? '720p' : `${height}p`;
  const fps = settings.frameRate ? Math.round(settings.frameRate) : 0;
  return fps ? `${short} · ${fps} fps` : short;
}

export function CallStage({
  call,
  remotes,
  localCameraStream,
  localScreenStream,
  localUser,
  resolveUser,
  onToggleMic,
  onToggleCamera,
  onToggleScreen,
  onLeave,
}: CallStageProps) {
  const { t } = useI18n();
  const tiles = useMemo<Tile[]>(() => {
    const list: Tile[] = [];
    for (const participant of call.participants) {
      const isLocal = participant.peerId === call.selfPeerId;
      if (isLocal) {
        if (localScreenStream) {
          list.push({ key: `${participant.peerId}-screen`, kind: 'screen', stream: localScreenStream, user: localUser, isLocal, peerId: participant.peerId });
        }
        if (localCameraStream) {
          list.push({ key: `${participant.peerId}-camera`, kind: 'camera', stream: localCameraStream, user: localUser, isLocal, peerId: participant.peerId });
        }
        if (!localCameraStream) {
          list.push({ key: `${participant.peerId}-avatar`, kind: 'avatar', user: localUser, isLocal, peerId: participant.peerId });
        }
      } else {
        const streams = remotes[participant.peerId] ?? {};
        const user = resolveUser(participant.userId);
        if (streams.screen) {
          list.push({ key: `${participant.peerId}-screen`, kind: 'screen', stream: streams.screen, user, isLocal: false, peerId: participant.peerId });
        }
        if (streams.camera) {
          list.push({ key: `${participant.peerId}-camera`, kind: 'camera', stream: streams.camera, user, isLocal: false, peerId: participant.peerId });
        } else {
          list.push({ key: `${participant.peerId}-avatar`, kind: 'avatar', user, isLocal: false, peerId: participant.peerId });
        }
      }
    }
    return list.sort((a, b) => {
      const order = { screen: 0, camera: 1, avatar: 2 } as const;
      return order[a.kind] - order[b.kind];
    });
  }, [call.participants, call.selfPeerId, localCameraStream, localScreenStream, localUser, remotes, resolveUser]);

  const [focusedKey, setFocusedKey] = useState<string | null>(null);

  useEffect(() => {
    if (focusedKey && !tiles.some((tile) => tile.key === focusedKey)) setFocusedKey(null);
  }, [tiles, focusedKey]);

  const audioPeers = Object.entries(remotes).filter(([, streams]) => !!streams.audio);
  const connected = !!call.selfPeerId;
  const participantCount = call.participants.length;
  const audioOnly = tiles.length > 0 && tiles.every((tile) => tile.kind === 'avatar');
  const hasScreen = tiles.some((tile) => tile.kind === 'screen');
  const hasCamera = tiles.some((tile) => tile.kind === 'camera');
  const activeFocusKey = focusedKey && tiles.some((tile) => tile.key === focusedKey) ? focusedKey : null;
  const orderedTiles = useMemo(() => {
    if (!activeFocusKey) return tiles;
    const focused = tiles.find((tile) => tile.key === activeFocusKey);
    if (!focused) return tiles;
    return [focused, ...tiles.filter((tile) => tile.key !== activeFocusKey)];
  }, [tiles, activeFocusKey]);
  const stageClass = [
    'call-stage',
    audioOnly ? 'audio-only' : '',
    hasScreen ? 'has-screen' : '',
    hasCamera ? 'has-camera' : '',
    activeFocusKey ? 'has-focus' : '',
  ].filter(Boolean).join(' ');

  return (
    <section className={stageClass} aria-label={t(`${call.title} araması`, `${call.title} call`)}>
      <div className="call-stage-bar">
        <div className="call-stage-live">
          <span className={`pulse-dot ${connected ? 'live' : 'connecting'}`} />
          <div className="call-stage-titles">
            <strong>{call.title}</strong>
            <span>
              {connected ? t(`${participantCount} kişi seste`, `${participantCount} in call`) : t('Bağlanıyor...', 'Connecting...')}
              {call.screenOn && t(' · Ekran paylaşılıyor', ' · Sharing screen')}
            </span>
          </div>
        </div>
        <div className="call-controls">
          <button
            type="button"
            className={`call-btn ${call.micOn ? 'on' : 'off'}`}
            onClick={onToggleMic}
            disabled={!connected}
            title={call.micOn ? t('Mikrofonu kapat', 'Mute microphone') : t('Mikrofonu aç', 'Unmute microphone')}
            aria-label={call.micOn ? t('Mikrofonu kapat', 'Mute microphone') : t('Mikrofonu aç', 'Unmute microphone')}
            aria-pressed={call.micOn}
          >
            {call.micOn ? <Mic size={18} /> : <MicOff size={18} />}
          </button>
          <button
            type="button"
            className={`call-btn ${call.cameraOn ? 'active' : ''}`}
            onClick={onToggleCamera}
            disabled={!connected}
            title={call.cameraOn ? t('Kamerayı kapat', 'Turn off camera') : t('Kamerayı aç', 'Turn on camera')}
            aria-label={call.cameraOn ? t('Kamerayı kapat', 'Turn off camera') : t('Kamerayı aç', 'Turn on camera')}
            aria-pressed={call.cameraOn}
          >
            {call.cameraOn ? <Video size={18} /> : <VideoOff size={18} />}
          </button>
          <button
            type="button"
            className={`call-btn ${call.screenOn ? 'active' : ''}`}
            onClick={onToggleScreen}
            disabled={!connected}
            title={call.screenOn ? t('Ekran paylaşımını durdur', 'Stop screen share') : t("Ekranını paylaş (1080p 60 fps'ye kadar)", 'Share screen (up to 1080p 60 fps)')}
            aria-label={call.screenOn ? t('Ekran paylaşımını durdur', 'Stop screen share') : t('Ekranını paylaş', 'Share screen')}
            aria-pressed={call.screenOn}
          >
            {call.screenOn ? <MonitorOff size={18} /> : <MonitorUp size={18} />}
          </button>
          <span className="call-controls-divider" />
          <button type="button" className="call-btn hangup" onClick={onLeave} title={t('Aramadan ayrıl', 'Leave call')} aria-label={t('Aramadan ayrıl', 'Leave call')}>
            <PhoneOff size={18} />
          </button>
        </div>
      </div>

      {tiles.length > 0 ? (
        <div className={`call-grid${activeFocusKey ? ' has-focus' : ''}`} data-count={tiles.length}>
          {orderedTiles.map((tile) => {
            const canFocus = tile.kind !== 'avatar';
            const isFocused = activeFocusKey === tile.key;
            const toggleFocus = () => {
              if (!canFocus) return;
              setFocusedKey((current) => (current === tile.key ? null : tile.key));
            };
            return (
            <div
              key={tile.key}
              className={`call-tile ${tile.kind} ${tile.isLocal ? 'local' : ''}${canFocus ? ' focusable' : ''}${isFocused ? ' focused' : ''}`}
              role={canFocus ? 'button' : undefined}
              tabIndex={canFocus ? 0 : undefined}
              aria-pressed={canFocus ? isFocused : undefined}
              aria-label={canFocus ? (isFocused ? t('Küçült', 'Shrink') : t('Büyüt', 'Enlarge')) : undefined}
              title={canFocus ? (isFocused ? t('Küçültmek için tıkla', 'Click to shrink') : t('Büyütmek için tıkla', 'Click to enlarge')) : undefined}
              onClick={canFocus ? toggleFocus : undefined}
              onKeyDown={canFocus ? (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  toggleFocus();
                }
              } : undefined}
            >
              {canFocus && (
                <span className="call-tile-focus-hint" aria-hidden="true">
                  {isFocused ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                </span>
              )}
              {tile.kind === 'avatar' ? (
                <div className="call-tile-avatar">
                  <Avatar user={tile.user} size={72} />
                  <span className="call-tile-name">
                    {tile.user?.displayName ?? t('Katılımcı', 'Participant')}
                    {tile.isLocal ? t(' (sen)', ' (you)') : ''}
                  </span>
                </div>
              ) : (
                <>
                  <StreamVideo stream={tile.stream as MediaStream} muted={tile.isLocal || tile.kind === 'screen'} mirrored={tile.kind === 'camera' && tile.isLocal} />
                  <div className="call-tile-label">
                    {tile.kind === 'screen' && <MonitorUp size={13} />}
                    <span>{tile.user?.displayName ?? t('Katılımcı', 'Participant')}</span>
                    {tile.isLocal && <span className="tile-you">{t('sen', 'you')}</span>}
                    {tile.kind === 'screen' && (
                      <span className="tile-badge">
                        {[tile.isLocal ? t('Ekranın', 'Your screen') : '', screenQualityLabel(tile.stream)].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </div>
                </>
              )}
              {tile.isLocal && tile.kind !== 'avatar' && (
                <span className="call-tile-local-badge">{tile.kind === 'screen' ? t('Ekran paylaşımın', 'Your screen share') : t('Kameran', 'Your camera')}</span>
              )}
            </div>
            );
          })}
        </div>
      ) : (
        <div className="call-connecting">
          <span className="spinner" />
          <span>{t('Aramaya katılıyorsun...', 'Joining call...')}</span>
        </div>
      )}

      <div className="call-audios" aria-hidden="true">
        {audioPeers.map(([peerId, streams]) => (
          <RemoteAudio key={peerId} stream={streams.audio as MediaStream} />
        ))}
      </div>
    </section>
  );
}
