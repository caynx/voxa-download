import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CallContext, CallInfo, CallParticipant, PeerMedia, RemoteStreams, User } from '../types';
import type { Realtime } from './useSocket';
import { trText } from '../lib/i18n';


export type CallTarget = { room: string; title: string; context: CallContext };
type ToastTone = 'info' | 'error';
type ToastFn = (message: string, tone?: ToastTone) => void;

type PeerBox = {
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  isSettingRemoteAnswerPending: boolean;
  pendingCandidates: RTCIceCandidateInit[];
};

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }],
};
const EMPTY_MEDIA: PeerMedia = { cameraStreamId: null, screenStreamId: null };

// Screen share targets full HD at up to 60 fps. The browser may return a lower
// value if the shared display cannot provide it.
const SCREEN_CAPTURE_VIDEO = {
  width: { ideal: 1920, max: 1920 },
  height: { ideal: 1080, max: 1080 },
  frameRate: { ideal: 60, max: 60 },
  cursor: 'always',
  displaySurface: 'monitor',
} as MediaTrackConstraints;

async function getScreenStream(): Promise<MediaStream> {
  const desktop = window.voxaDesktop;
  let stream: MediaStream;
  if (desktop?.pickScreen) {
    // Desktop app: choose a screen or app window in Voxa's own picker window.
    const sourceId = await desktop.pickScreen();
    if (!sourceId) throw new DOMException('Screen share cancelled', 'AbortError');
    const constraints = {
      audio: false,
      video: {
        mandatory: {
          chromeMediaSource: 'desktop',
          chromeMediaSourceId: sourceId,
          minWidth: 1280,
          minHeight: 720,
          maxWidth: 1920,
          maxHeight: 1080,
          minFrameRate: 30,
          maxFrameRate: 60,
        },
      },
    } as unknown as MediaStreamConstraints;
    stream = await navigator.mediaDevices.getUserMedia(constraints);
  } else {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: SCREEN_CAPTURE_VIDEO, audio: false });
  }
  const track = stream.getVideoTracks()[0];
  if (track) {
    // Prioritise smooth motion so 60 fps holds during animations and video.
    track.contentHint = 'motion';
    try {
      await track.applyConstraints(SCREEN_CAPTURE_VIDEO);
    } catch {
      // Some browsers reject strict caps; the stream from the picker is fine.
    }
  }
  return stream;
}

// In a peer-to-peer mesh every viewer gets its own upload. Lower the per-peer
// bitrate as the room grows so 1080p60 stays usable on normal connections.
function screenBitrateForPeerCount(peers: number): number {
  if (peers <= 1) return 8_000_000;
  if (peers === 2) return 6_000_000;
  if (peers === 3) return 4_500_000;
  return 3_000_000;
}

async function tuneVideoSender(sender: RTCRtpSender, kind: 'screen' | 'camera', peerCount: number) {
  try {
    const params = sender.getParameters();
    if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
    const encoding = params.encodings[0];
    if (kind === 'screen') {
      encoding.maxBitrate = screenBitrateForPeerCount(peerCount);
      encoding.maxFramerate = 60;
      encoding.scaleResolutionDownBy = 1;
      params.degradationPreference = 'maintain-framerate';
    } else {
      encoding.maxBitrate = 2_500_000;
      encoding.maxFramerate = 30;
      params.degradationPreference = 'balanced';
    }
    await sender.setParameters(params);
  } catch (error) {
    console.warn('setParameters failed:', error);
  }
}

function describeMediaError(error: unknown, deniedMessage: string): string {
  const name = error instanceof Error || error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return deniedMessage;
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return trText('Uygun bir cihaz bulunamadı.', 'No matching device was found.');
  }
  if (name === 'NotReadableError') {
    return trText('Cihaz başka bir uygulama tarafından kullanılıyor.', 'The device is already in use by another app.');
  }
  if (name === 'AbortError') return trText('İşlem iptal edildi.', 'Operation cancelled.');
  return trText('Cihaza erişilemedi.', 'Could not access the device.');
}

/**
 * WebRTC mesh call manager. Every participant opens one RTCPeerConnection to
 * every other participant and media flows peer-to-peer. The WebSocket server
 * only relays session descriptions, ICE candidates and stream metadata.
 */
export function useCall(
  realtime: Realtime,
  options: { onToast: ToastFn; currentUser: User | null; resolveUser: (userId: number) => User | null },
) {
  const [call, setCall] = useState<CallInfo | null>(null);
  const [remotes, setRemotes] = useState<Record<string, RemoteStreams>>({});
  const [localCameraStream, setLocalCameraStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [busy, setBusy] = useState(false);

  const onToastRef = useRef(options.onToast);
  onToastRef.current = options.onToast;
  const currentUserRef = useRef(options.currentUser);
  currentUserRef.current = options.currentUser;
  const resolveUserRef = useRef(options.resolveUser);
  resolveUserRef.current = options.resolveUser;
  const sendRef = useRef(realtime.send);
  sendRef.current = realtime.send;

  const callRef = useRef<CallInfo | null>(null);
  const busyRef = useRef(false);
  const peersRef = useRef(new Map<string, PeerBox>());
  const peerMediaRef = useRef(new Map<string, PeerMedia>());
  const localAudioTrackRef = useRef<MediaStreamTrack | null>(null);
  const localAudioStreamRef = useRef<MediaStream | null>(null);
  const localCameraTrackRef = useRef<MediaStreamTrack | null>(null);
  const localCameraStreamRef = useRef<MediaStream | null>(null);
  const localScreenTrackRef = useRef<MediaStreamTrack | null>(null);
  const localScreenStreamRef = useRef<MediaStream | null>(null);
  const disableScreenRef = useRef<() => void>(() => undefined);

  const patchCall = useCallback((patch: Partial<CallInfo>) => {
    const current = callRef.current;
    if (!current) return;
    const next = { ...current, ...patch };
    callRef.current = next;
    setCall(next);
  }, []);

  const sendSignal = useCallback((to: string, data: unknown) => {
    const room = callRef.current?.room;
    if (!room) return;
    sendRef.current({ type: 'call:signal', room, to, data });
  }, []);

  const broadcastMedia = useCallback(() => {
    const room = callRef.current?.room;
    if (!room) return;
    sendRef.current({
      type: 'call:media',
      room,
      cameraStreamId: localCameraStreamRef.current?.id ?? null,
      screenStreamId: localScreenStreamRef.current?.id ?? null,
    });
  }, []);

  const setRemoteKind = useCallback((peerId: string, kind: keyof RemoteStreams, stream: MediaStream | null) => {
    setRemotes((previous) => {
      const current = previous[peerId] ?? {};
      if (stream === null) {
        if (!current[kind]) return previous;
        const next = { ...current };
        delete next[kind];
        const all = { ...previous };
        if (Object.keys(next).length === 0) delete all[peerId];
        else all[peerId] = next;
        return all;
      }
      if (current[kind] === stream) return previous;
      return { ...previous, [peerId]: { ...current, [kind]: stream } };
    });
  }, []);

  const pruneRemote = useCallback((peerId: string, media: PeerMedia) => {
    setRemotes((previous) => {
      const current = previous[peerId];
      if (!current) return previous;
      const next = { ...current };
      if (!media.cameraStreamId && next.camera) {
        next.camera.getTracks().forEach((track) => track.stop());
        delete next.camera;
      }
      if (!media.screenStreamId && next.screen) {
        next.screen.getTracks().forEach((track) => track.stop());
        delete next.screen;
      }
      if (Object.keys(next).length === 0) {
        const all = { ...previous };
        delete all[peerId];
        return all;
      }
      return { ...previous, [peerId]: next };
    });
  }, []);

  const handleTrack = useCallback(
    (peerId: string, event: RTCTrackEvent) => {
      const stream = event.streams[0] ?? new MediaStream([event.track]);
      const track = event.track;
      if (track.kind === 'audio') {
        setRemoteKind(peerId, 'audio', stream);
        track.onended = () => setRemoteKind(peerId, 'audio', null);
        return;
      }
      const media = peerMediaRef.current.get(peerId);
      let kind: 'camera' | 'screen';
      if (media?.screenStreamId && stream.id === media.screenStreamId) {
        kind = 'screen';
      } else if (media?.cameraStreamId && stream.id === media.cameraStreamId) {
        kind = 'camera';
      } else {
        const label = (track.label || '').toLowerCase();
        kind = ['screen', 'monitor', 'window', 'pencere', 'ekran'].some((hint) => label.includes(hint)) ? 'screen' : 'camera';
      }
      setRemoteKind(peerId, kind, stream);
      track.onended = () => setRemoteKind(peerId, kind, null);
    },
    [setRemoteKind],
  );

  const closePeer = useCallback((peerId: string) => {
    const peer = peersRef.current.get(peerId);
    if (!peer) return;
    peersRef.current.delete(peerId);
    peer.pc.onnegotiationneeded = null;
    peer.pc.onsignalingstatechange = null;
    peer.pc.onicecandidate = null;
    peer.pc.ontrack = null;
    peer.pc.onconnectionstatechange = null;
    try {
      peer.pc.close();
    } catch {
      // ignore
    }
  }, []);

  const applySenderTuning = useCallback((peer: PeerBox) => {
    const peerCount = Math.max(1, peersRef.current.size);
    for (const sender of peer.pc.getSenders()) {
      if (!sender.track) continue;
      if (sender.track === localScreenTrackRef.current) void tuneVideoSender(sender, 'screen', peerCount);
      else if (sender.track === localCameraTrackRef.current) void tuneVideoSender(sender, 'camera', peerCount);
    }
  }, []);

  const addLocalTracks = useCallback((peer: PeerBox) => {
    const pc = peer.pc;
    const add = (track: MediaStreamTrack | null, stream: MediaStream | null) => {
      if (!track || !stream) return;
      if (pc.getSenders().some((sender) => sender.track === track)) return;
      try {
        pc.addTrack(track, stream);
      } catch (error) {
        console.warn('Could not add local track:', error);
      }
    };
    add(localAudioTrackRef.current, localAudioStreamRef.current);
    add(localCameraTrackRef.current, localCameraStreamRef.current);
    add(localScreenTrackRef.current, localScreenStreamRef.current);
    applySenderTuning(peer);
  }, [applySenderTuning]);

  const removeLocalTrack = useCallback((track: MediaStreamTrack | null) => {
    if (!track) return;
    for (const peer of peersRef.current.values()) {
      const sender = peer.pc.getSenders().find((candidate) => candidate.track === track);
      if (sender) {
        try {
          peer.pc.removeTrack(sender);
        } catch {
          // ignore
        }
      }
    }
  }, []);

  const createPeer = useCallback(
    (remotePeerId: string): PeerBox | null => {
      const selfPeerId = callRef.current?.selfPeerId;
      if (!selfPeerId) return null;
      const existing = peersRef.current.get(remotePeerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection(RTC_CONFIG);
      const peer: PeerBox = {
        pc,
        polite: selfPeerId < remotePeerId,
        makingOffer: false,
        ignoreOffer: false,
        isSettingRemoteAnswerPending: false,
        pendingCandidates: [],
      };
      peersRef.current.set(remotePeerId, peer);

      pc.onnegotiationneeded = async () => {
        if (peersRef.current.get(remotePeerId) !== peer) return;
        try {
          peer.makingOffer = true;
          await pc.setLocalDescription();
          if (peersRef.current.get(remotePeerId) !== peer) return;
          sendSignal(remotePeerId, { description: pc.localDescription });
        } catch (error) {
          console.warn('Negotiation failed:', error);
        } finally {
          peer.makingOffer = false;
        }
      };

      pc.onsignalingstatechange = () => {
        // Re-apply bitrate/framerate limits once the transceiver is negotiated.
        if (pc.signalingState === 'stable') applySenderTuning(peer);
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) sendSignal(remotePeerId, { candidate: event.candidate.toJSON() });
      };

      pc.ontrack = (event) => handleTrack(remotePeerId, event);

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') {
          try {
            pc.restartIce();
          } catch {
            // ignore
          }
        }
      };

      return peer;
    },
    [applySenderTuning, handleTrack, sendSignal],
  );

  const handleIncomingSignal = useCallback(
    async (fromPeerId: string, data: any) => {
      const peer = peersRef.current.get(fromPeerId);
      if (!peer) return;
      const description = data?.description as RTCSessionDescriptionInit | undefined;
      const candidate = data?.candidate as RTCIceCandidateInit | undefined;

      if (description) {
        // Perfect negotiation: the polite peer yields on an offer collision,
        // the impolite peer ignores the incoming offer and keeps its own.
        const readyForOffer = !peer.makingOffer && (peer.pc.signalingState === 'stable' || peer.isSettingRemoteAnswerPending);
        const offerCollision = description.type === 'offer' && !readyForOffer;
        peer.ignoreOffer = !peer.polite && offerCollision;
        if (peer.ignoreOffer) return;

        peer.isSettingRemoteAnswerPending = description.type === 'answer';
        try {
          await peer.pc.setRemoteDescription(description);
        } catch (error) {
          peer.isSettingRemoteAnswerPending = false;
          console.warn('setRemoteDescription failed:', error);
          return;
        }
        peer.isSettingRemoteAnswerPending = false;

        const pending = peer.pendingCandidates.splice(0);
        for (const queued of pending) {
          try {
            await peer.pc.addIceCandidate(queued);
          } catch {
            // ignore stale candidates
          }
        }

        if (description.type === 'offer') {
          try {
            await peer.pc.setLocalDescription();
            sendSignal(fromPeerId, { description: peer.pc.localDescription });
          } catch (error) {
            console.warn('Answer failed:', error);
          }
        }
      } else if (candidate) {
        if (!peer.pc.remoteDescription) {
          peer.pendingCandidates.push(candidate);
          return;
        }
        try {
          await peer.pc.addIceCandidate(candidate);
        } catch (error) {
          if (!peer.ignoreOffer) console.warn('addIceCandidate failed:', error);
        }
      }
    },
    [sendSignal],
  );

  const cleanupCall = useCallback(() => {
    for (const peerId of [...peersRef.current.keys()]) closePeer(peerId);
    peersRef.current.clear();
    peerMediaRef.current.clear();

    const localTracks = [localAudioTrackRef.current, localCameraTrackRef.current, localScreenTrackRef.current];
    for (const track of localTracks) {
      if (!track) continue;
      track.onended = null;
      try {
        track.stop();
      } catch {
        // ignore
      }
    }
    localAudioTrackRef.current = null;
    localAudioStreamRef.current = null;
    localCameraTrackRef.current = null;
    localCameraStreamRef.current = null;
    localScreenTrackRef.current = null;
    localScreenStreamRef.current = null;
    setLocalCameraStream(null);
    setLocalScreenStream(null);
    setRemotes({});
    callRef.current = null;
    setCall(null);
    busyRef.current = false;
    setBusy(false);
  }, [closePeer]);

  const disableScreen = useCallback(() => {
    const track = localScreenTrackRef.current;
    if (!track) return;
    localScreenTrackRef.current = null;
    localScreenStreamRef.current = null;
    track.onended = null;
    removeLocalTrack(track);
    try {
      track.stop();
    } catch {
      // ignore
    }
    setLocalScreenStream(null);
    patchCall({ screenOn: false });
    broadcastMedia();
  }, [broadcastMedia, patchCall, removeLocalTrack]);

  useEffect(() => {
    disableScreenRef.current = disableScreen;
  }, [disableScreen]);

  const joinCall = useCallback(
    async (target: CallTarget, opts: { video?: boolean; screen?: boolean } = {}) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);

      const previous = callRef.current;
      if (previous) {
        sendRef.current({ type: 'call:leave', room: previous.room });
        cleanupCall();
        busyRef.current = true;
        setBusy(true);
      }

      let audioStream: MediaStream | null = null;
      let cameraStream: MediaStream | null = null;
      let screenStream: MediaStream | null = null;

      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          onToastRef.current("Tarayıcın medya cihazlarını desteklemiyor. Sessiz katılıyorsun.", 'info');
        } else {
          try {
            audioStream = await navigator.mediaDevices.getUserMedia({
              audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
              video: false,
            });
          } catch (error) {
            onToastRef.current(
              describeMediaError(error, "Mikrofona erişilemedi. Sessiz katılıyorsun; mikrofon düğmesiyle tekrar deneyebilirsin."),
              'info',
            );
          }

          if (opts.video) {
            try {
              cameraStream = await navigator.mediaDevices.getUserMedia({
                video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
                audio: false,
              });
            } catch (error) {
              onToastRef.current(describeMediaError(error, "Kameraya erişilemedi. Sadece sesle katılıyorsun."), 'info');
            }
          }

          if (opts.screen) {
            try {
              screenStream = await getScreenStream();
            } catch (error) {
              onToastRef.current(describeMediaError(error, "Ekran paylaşımı başlatılamadı."), 'info');
            }
          }
        }
      } catch (error) {
        console.warn('Media setup failed:', error);
      }

      if (!busyRef.current) {
        // The call was cancelled while permissions were pending.
        for (const stream of [audioStream, cameraStream, screenStream]) {
          stream?.getTracks().forEach((track) => track.stop());
        }
        return;
      }

      localAudioStreamRef.current = audioStream;
      localAudioTrackRef.current = audioStream?.getAudioTracks()[0] ?? null;
      localCameraStreamRef.current = cameraStream;
      localCameraTrackRef.current = cameraStream?.getVideoTracks()[0] ?? null;
      localScreenStreamRef.current = screenStream;
      localScreenTrackRef.current = screenStream?.getVideoTracks()[0] ?? null;
      if (localScreenTrackRef.current) {
        localScreenTrackRef.current.onended = () => disableScreenRef.current();
      }
      setLocalCameraStream(cameraStream);
      setLocalScreenStream(screenStream);

      const info: CallInfo = {
        room: target.room,
        title: target.title,
        context: target.context,
        selfPeerId: null,
        participants: [],
        micOn: !!localAudioTrackRef.current,
        cameraOn: !!localCameraTrackRef.current,
        screenOn: !!localScreenTrackRef.current,
      };
      callRef.current = info;
      setCall(info);
      peerMediaRef.current.clear();
      setRemotes({});
      sendRef.current({ type: 'call:join', room: target.room });

      busyRef.current = false;
      setBusy(false);
    },
    [cleanupCall],
  );

  const leaveCall = useCallback(() => {
    const info = callRef.current;
    if (!info) return;
    sendRef.current({ type: 'call:leave', room: info.room });
    cleanupCall();
  }, [cleanupCall]);

  const toggleMic = useCallback(async () => {
    const info = callRef.current;
    if (!info) return;
    const track = localAudioTrackRef.current;
    if (track) {
      track.enabled = !track.enabled;
      patchCall({ micOn: track.enabled });
      return;
    }
    if (!info.selfPeerId) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      const audioTrack = stream.getAudioTracks()[0];
      if (!audioTrack) throw new Error("Mikrofon bulunamadı.");
      if (callRef.current?.room !== info.room) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.getAudioTracks().forEach((t) => {
        t.enabled = true;
      });
      localAudioStreamRef.current = stream;
      localAudioTrackRef.current = audioTrack;
      patchCall({ micOn: true });
      for (const peer of peersRef.current.values()) addLocalTracks(peer);
    } catch (error) {
      onToastRef.current(describeMediaError(error, "Mikrofona erişilemedi."), 'error');
    }
  }, [addLocalTracks, patchCall]);

  const toggleCamera = useCallback(async () => {
    if (!callRef.current) return;
    const existing = localCameraTrackRef.current;
    if (existing) {
      localCameraTrackRef.current = null;
      localCameraStreamRef.current = null;
      removeLocalTrack(existing);
      existing.onended = null;
      try {
        existing.stop();
      } catch {
        // ignore
      }
      setLocalCameraStream(null);
      patchCall({ cameraOn: false });
      broadcastMedia();
      return;
    }
    if (!callRef.current.selfPeerId) return;
    const room = callRef.current.room;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
        audio: false,
      });
      if (callRef.current?.room !== room || localCameraTrackRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      localCameraStreamRef.current = stream;
      localCameraTrackRef.current = stream.getVideoTracks()[0] ?? null;
      setLocalCameraStream(stream);
      patchCall({ cameraOn: true });
      broadcastMedia();
      for (const peer of peersRef.current.values()) addLocalTracks(peer);
    } catch (error) {
      onToastRef.current(describeMediaError(error, "Kameraya erişilemedi."), 'error');
    }
  }, [addLocalTracks, broadcastMedia, patchCall, removeLocalTrack]);

  const toggleScreen = useCallback(async () => {
    if (!callRef.current) return;
    if (localScreenTrackRef.current) {
      disableScreen();
      return;
    }
    if (!callRef.current.selfPeerId) {
      onToastRef.current("Aramaya bağlanınca ekranını paylaşabilirsin.", 'info');
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      onToastRef.current("Tarayıcın ekran paylaşımını desteklemiyor.", 'error');
      return;
    }
    const room = callRef.current.room;
    try {
      const stream = await getScreenStream();
      if (callRef.current?.room !== room || localScreenTrackRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const track = stream.getVideoTracks()[0];
      if (!track) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      localScreenStreamRef.current = stream;
      localScreenTrackRef.current = track;
      track.onended = () => disableScreenRef.current();
      setLocalScreenStream(stream);
      patchCall({ screenOn: true });
      broadcastMedia();
      for (const peer of peersRef.current.values()) addLocalTracks(peer);
    } catch (error) {
      onToastRef.current(describeMediaError(error, "Ekran paylaşımı başlatılamadı."), 'info');
    }
  }, [addLocalTracks, broadcastMedia, disableScreen, patchCall]);

  const handleCallState = useCallback(
    (msg: any) => {
      const info = callRef.current;
      if (!info || msg.room !== info.room) return;
      const participants: CallParticipant[] = (Array.isArray(msg.participants) ? msg.participants : []).map((p: any) => ({
        peerId: String(p.peerId),
        userId: Number(p.userId),
        media: (p.media ?? EMPTY_MEDIA) as PeerMedia,
      }));
      peerMediaRef.current.clear();
      for (const participant of participants) {
        peerMediaRef.current.set(participant.peerId, participant.media ?? EMPTY_MEDIA);
      }
      patchCall({ selfPeerId: String(msg.selfPeerId), participants });
      broadcastMedia();
      for (const participant of participants) {
        if (participant.peerId === msg.selfPeerId) continue;
        const peer = createPeer(participant.peerId);
        if (peer) addLocalTracks(peer);
      }
    },
    [addLocalTracks, broadcastMedia, createPeer, patchCall],
  );

  const handlePeerJoined = useCallback(
    (msg: any) => {
      const info = callRef.current;
      if (!info || msg.room !== info.room || !info.selfPeerId) return;
      const peerId = String(msg.peer?.peerId ?? '');
      const userId = Number(msg.peer?.userId ?? 0);
      if (!peerId || !userId || peerId === info.selfPeerId) return;
      if (info.participants.some((participant) => participant.peerId === peerId)) return;
      const media = (msg.peer?.media ?? EMPTY_MEDIA) as PeerMedia;
      peerMediaRef.current.set(peerId, media);
      patchCall({ participants: [...info.participants, { peerId, userId, media }] });
      const peer = createPeer(peerId);
      if (peer) addLocalTracks(peer);
      for (const box of peersRef.current.values()) applySenderTuning(box);
    },
    [addLocalTracks, applySenderTuning, createPeer, patchCall],
  );

  const handlePeerLeft = useCallback(
    (msg: any) => {
      const info = callRef.current;
      if (!info || msg.room !== info.room) return;
      const peerId = String(msg.peerId ?? '');
      if (!peerId) return;
      closePeer(peerId);
      peerMediaRef.current.delete(peerId);
      for (const box of peersRef.current.values()) applySenderTuning(box);
      setRemotes((previous) => {
        if (!previous[peerId]) return previous;
        const next = { ...previous };
        delete next[peerId];
        return next;
      });
      const current = callRef.current;
      if (current) patchCall({ participants: current.participants.filter((participant) => participant.peerId !== peerId) });
    },
    [applySenderTuning, closePeer, patchCall],
  );

  const handleCallMedia = useCallback(
    (msg: any) => {
      const info = callRef.current;
      if (!info || msg.room !== info.room) return;
      const peerId = String(msg.peerId ?? '');
      if (!peerId) return;
      const media: PeerMedia = {
        cameraStreamId: typeof msg.media?.cameraStreamId === 'string' ? msg.media.cameraStreamId : null,
        screenStreamId: typeof msg.media?.screenStreamId === 'string' ? msg.media.screenStreamId : null,
      };
      peerMediaRef.current.set(peerId, media);
      patchCall({
        participants: info.participants.map((participant) => (participant.peerId === peerId ? { ...participant, media } : participant)),
      });
      pruneRemote(peerId, media);
    },
    [patchCall, pruneRemote],
  );

  const handleSignal = useCallback(
    (msg: any) => {
      const info = callRef.current;
      if (!info || msg.room !== info.room) return;
      void handleIncomingSignal(String(msg.from ?? ''), msg.data);
    },
    [handleIncomingSignal],
  );

  // Realtime events that drive the call.
  useEffect(() => {
    const off = realtime.on((msg) => {
      switch (msg.type) {
        case 'call:state':
          handleCallState(msg);
          break;
        case 'call:peer-joined':
          handlePeerJoined(msg);
          break;
        case 'call:peer-left':
          handlePeerLeft(msg);
          break;
        case 'call:media':
          handleCallMedia(msg);
          break;
        case 'call:signal':
          handleSignal(msg);
          break;
        case 'call:ended': {
          const info = callRef.current;
          if (info && msg.room === info.room) {
            onToastRef.current("Arama sona erdi.", 'info');
            cleanupCall();
          }
          break;
        }
        default:
          break;
      }
    });
    return off;
  }, [cleanupCall, handleCallMedia, handleCallState, handlePeerJoined, handlePeerLeft, handleSignal, realtime.on]);

  // If the realtime connection drops briefly, allow a short grace period to reconnect
  // before tearing down the call.
  useEffect(() => {
    if (realtime.connected || !callRef.current) return;
    const timer = window.setTimeout(() => {
      if (callRef.current) {
        onToastRef.current(
          trText('Sunucu bağlantısı koptu. Aramadan ayrıldın.', 'Connection to the server was lost. Left the call.'),
          'info',
        );
        cleanupCall();
      }
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [cleanupCall, realtime.connected]);

  // Leave the call when the app unmounts (logout, tab close).
  useEffect(() => {
    return () => {
      const info = callRef.current;
      if (info) sendRef.current({ type: 'call:leave', room: info.room });
      cleanupCall();
    };
  }, [cleanupCall]);

  void currentUserRef;
  void resolveUserRef;

  return useMemo(
    () => ({
      call,
      remotes,
      localCameraStream,
      localScreenStream,
      busy,
      joinCall,
      leaveCall,
      toggleMic,
      toggleCamera,
      toggleScreen,
    }),
    [busy, call, joinCall, leaveCall, localCameraStream, localScreenStream, remotes, toggleCamera, toggleMic, toggleScreen],
  );
}
