import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BreakoutRoom,
  CameraFilterId,
  ChalkPage,
  ChalkStroke,
  ClassroomRole,
  ClientWsMessage,
  DecryptedChalkEvent,
  DecryptedChatPayload,
  DecryptedDirectMessagePayload,
  DecryptedReactionPayload,
  DirectMessage,
  EncryptedEnvelope,
  EntranceNotice,
  FloatingReaction,
  MAX_ROOM_CAPACITY,
  Participant,
  ServerWsMessage,
  WaitingGuest,
} from '../types/classroom';
import {
  computeSafetyFingerprint,
  decryptFromPeer,
  decryptJson,
  encryptForPeer,
  encryptJson,
  generateIdentityKeyPair,
  generateRoomKey,
  unwrapRoomKeyFromPeer,
  wrapRoomKeyForPeer,
} from '../utils/crypto';
import { playDeskBell, playEntranceChime, playMessageChime } from '../utils/sound';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

const CLIENT_SESSION_KEY = 'olden_era_client_session_id';

function getOrCreateClientSessionId(): string {
  try {
    const existing = window.sessionStorage.getItem(CLIENT_SESSION_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const created =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `ses-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem(CLIENT_SESSION_KEY, created);
    return created;
  } catch {
    return `ses-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

interface UseClassroomSessionOptions {
  roomCode: string;
  userName: string;
  role: ClassroomRole;
  hallTitle?: string;
  isPublic?: boolean;
  hostAffiliation?: string;
  initialMicOn: boolean;
  initialCamOn: boolean;
  initialFilter: CameraFilterId;
  localAudioTrack: MediaStreamTrack | null;
  localVideoTrack: MediaStreamTrack | null;
  screenVideoTrack: MediaStreamTrack | null;
  visiblePeerIds?: string[];
  openDmPeerId?: string | null;
  isRoomChatOpen?: boolean;
  verificationToken: string;
  onVerificationExpired?: () => void;
  onForceMute?: () => void;
  onHostMicOverride?: (micOn: boolean, byHostName: string) => void;
  onLeave: () => void;
}

export function useClassroomSession({
  roomCode,
  userName,
  role,
  hallTitle,
  isPublic = false,
  hostAffiliation,
  initialMicOn,
  initialCamOn,
  initialFilter,
  localAudioTrack,
  localVideoTrack,
  screenVideoTrack,
  visiblePeerIds = [],
  openDmPeerId = null,
  isRoomChatOpen = false,
  verificationToken,
  onVerificationExpired,
  onForceMute,
  onHostMicOverride,
  onLeave,
}: UseClassroomSessionOptions) {
  const [status, setStatus] = useState<'connecting' | 'waiting' | 'connected' | 'error'>('connecting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [terminalReason, setTerminalReason] = useState<
    'declined' | 'kicked' | 'ended' | 'locked' | 'host-exists' | 'removed' | 'error' | null
  >(null);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [resolvedHallTitle, setResolvedHallTitle] = useState<string>(
    hallTitle?.trim() || 'Main Hall',
  );
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [breakoutRooms, setBreakoutRooms] = useState<BreakoutRoom[]>([]);
  const [pinnedParticipantId, setPinnedParticipantId] = useState<string | null>(null);
  const [waitingRoomEnabled, setWaitingRoomEnabled] = useState(false);
  const [waitingGuests, setWaitingGuests] = useState<WaitingGuest[]>([]);
  const [roomLocked, setRoomLocked] = useState(false);
  const [studentChatEnabled, setStudentChatEnabled] = useState(true);
  const [blackboardRestricted, setBlackboardRestricted] = useState(false);
  const [chatMessages, setChatMessages] = useState<(DecryptedChatPayload & { scopeId: string })[]>([]);
  const [directMessages, setDirectMessages] = useState<Map<string, DirectMessage[]>>(new Map());
  const [unreadDmCounts, setUnreadDmCounts] = useState<Map<string, number>>(new Map());
  const [incomingDmNotice, setIncomingDmNotice] = useState<{
    partnerId: string;
    senderName: string;
    text: string;
  } | null>(null);
  const [incomingChatNotice, setIncomingChatNotice] = useState<{
    id: string;
    senderName: string;
    text: string;
    scopeId: string;
  } | null>(null);
  const [chalkPages, setChalkPages] = useState<ChalkPage[]>([
    { id: 'page-1', title: 'Lesson Page 1', strokes: [] },
  ]);
  const [activeChalkPageId, setActiveChalkPageId] = useState<string>('page-1');
  const [entranceNotices, setEntranceNotices] = useState<EntranceNotice[]>([]);
  const [floatingReactions, setFloatingReactions] = useState<FloatingReaction[]>([]);
  const [recallBanner, setRecallBanner] = useState<string | null>(null);
  const [safetyFingerprint, setSafetyFingerprint] = useState<string>('Pending...');
  const [remoteStreams, setRemoteStreams] = useState<Map<string, MediaStream>>(new Map());
  const [peerConnectionStates, setPeerConnectionStates] = useState<
    Map<string, RTCPeerConnectionState>
  >(new Map());
  const [activeSpeakerId, setActiveSpeakerId] = useState<string | null>(null);
  const [isReconnecting, setIsReconnecting] = useState(false);

  const onForceMuteRef = useRef(onForceMute);
  onForceMuteRef.current = onForceMute;
  const onHostMicOverrideRef = useRef(onHostMicOverride);
  onHostMicOverrideRef.current = onHostMicOverride;
  const onVerificationExpiredRef = useRef(onVerificationExpired);
  onVerificationExpiredRef.current = onVerificationExpired;
  const openDmPeerIdRef = useRef<string | null>(openDmPeerId);
  openDmPeerIdRef.current = openDmPeerId;
  const isRoomChatOpenRef = useRef<boolean>(isRoomChatOpen);
  isRoomChatOpenRef.current = isRoomChatOpen;
  const prevWaitingIdsRef = useRef<Set<string>>(new Set());
  const clientSessionIdRef = useRef<string>(getOrCreateClientSessionId());

  const wsRef = useRef<WebSocket | null>(null);
  const intentionalLeaveRef = useRef(false);
  const selfIdRef = useRef<string | null>(null);
  const identityKeysRef = useRef<CryptoKeyPair | null>(null);
  const publicKeyJwkRef = useRef<JsonWebKey | null>(null);
  const roomKeyRef = useRef<CryptoKey | null>(null);
  const latestMediaRef = useRef<{
    micOn: boolean;
    camOn: boolean;
    screenSharing: boolean;
    filter: CameraFilterId;
  }>({
    micOn: initialMicOn,
    camOn: initialCamOn,
    screenSharing: false,
    filter: initialFilter,
  });
  const pendingEnvelopesRef = useRef<{
    scopeId: string;
    chalk: EncryptedEnvelope[];
    chat: { senderId: string; envelope: EncryptedEnvelope }[];
  }>({ scopeId: 'main', chalk: [], chat: [] });

  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const makingOfferRef = useRef<Map<string, boolean>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const disconnectTimersRef = useRef<Map<string, number>>(new Map());
  const reconnectPeerTimersRef = useRef<Map<string, number>>(new Map());
  const participantsRef = useRef<Participant[]>([]);
  participantsRef.current = participants;

  const visiblePeerIdsKey = visiblePeerIds.join(',');
  const visiblePeerIdSet = useMemo(() => new Set(visiblePeerIds), [visiblePeerIdsKey]);
  const hallTitleRef = useRef(hallTitle);
  hallTitleRef.current = hallTitle;
  const isPublicRef = useRef(isPublic);
  isPublicRef.current = isPublic;
  const hostAffiliationRef = useRef(hostAffiliation);
  hostAffiliationRef.current = hostAffiliation;

  const localAudioTrackRef = useRef<MediaStreamTrack | null>(localAudioTrack);
  const localVideoTrackRef = useRef<MediaStreamTrack | null>(localVideoTrack);
  const screenVideoTrackRef = useRef<MediaStreamTrack | null>(screenVideoTrack);
  localAudioTrackRef.current = localAudioTrack;
  localVideoTrackRef.current = localVideoTrack;
  screenVideoTrackRef.current = screenVideoTrack;

  const activeOutgoingVideoTrack = screenVideoTrack ?? localVideoTrack;
  const activeOutgoingVideoTrackRef = useRef<MediaStreamTrack | null>(activeOutgoingVideoTrack);
  activeOutgoingVideoTrackRef.current = activeOutgoingVideoTrack;

  const sendWs = useCallback((msg: ClientWsMessage) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  const pushEntranceNotice = useCallback(
    (participant: Participant, kind: 'joined' | 'returned' = 'joined') => {
      const notice: EntranceNotice = {
        id: `${participant.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        participantId: participant.id,
        name: participant.name,
        initials: participant.initials,
        kind,
        timestamp: Date.now(),
      };
      setEntranceNotices((prev) => [...prev.slice(-2), notice]);
      playEntranceChime();
      window.setTimeout(() => {
        setEntranceNotices((prev) => prev.filter((item) => item.id !== notice.id));
      }, 3600);
    },
    [],
  );

  const applyChalkEvent = useCallback((evt: DecryptedChalkEvent) => {
    setChalkPages((prevPages) => {
      if (evt.kind === 'page:add') {
        if (prevPages.some((p) => p.id === evt.page.id)) return prevPages;
        return [...prevPages, { id: evt.page.id, title: evt.page.title, strokes: [] }];
      }
      if (evt.kind === 'page:clear') {
        return prevPages.map((p) => (p.id === evt.pageId ? { ...p, strokes: [] } : p));
      }
      if (evt.kind === 'stroke:undo') {
        return prevPages.map((p) =>
          p.id === evt.pageId
            ? { ...p, strokes: p.strokes.filter((s) => s.id !== evt.strokeId) }
            : p,
        );
      }
      if (evt.kind === 'stroke:add') {
        const { stroke } = evt;
        const pageExists = prevPages.some((p) => p.id === stroke.pageId);
        const targetPages = pageExists
          ? prevPages
          : [
              ...prevPages,
              {
                id: stroke.pageId,
                title: `Lesson Page ${prevPages.length + 1}`,
                strokes: [],
              },
            ];
        return targetPages.map((p) => {
          if (p.id !== stroke.pageId) return p;
          // Idempotency check
          if (p.strokes.some((s) => s.id === stroke.id)) return p;
          return { ...p, strokes: [...p.strokes, stroke] };
        });
      }
      return prevPages;
    });
  }, []);

  const flushPendingEncryptedHistory = useCallback(
    async (key: CryptoKey) => {
      const pending = pendingEnvelopesRef.current;
      const scopeId = pending.scopeId;
      const decodedChat: (DecryptedChatPayload & { scopeId: string })[] = [];

      for (const item of pending.chat) {
        try {
          const payload = await decryptJson<DecryptedChatPayload>(key, item.envelope);
          decodedChat.push({ ...payload, scopeId });
        } catch {
          // Ignore envelopes encrypted under older/different epochs
        }
      }
      setChatMessages(decodedChat);

      // Reset chalkboard for the newly entered scope, then replay strokes
      setChalkPages([{ id: 'page-1', title: 'Lesson Page 1', strokes: [] }]);
      setActiveChalkPageId('page-1');

      for (const env of pending.chalk) {
        try {
          const evt = await decryptJson<DecryptedChalkEvent>(key, env);
          applyChalkEvent(evt);
        } catch {
          // Ignore malformed/foreign envelopes
        }
      }
      pendingEnvelopesRef.current = { scopeId, chalk: [], chat: [] };
    },
    [applyChalkEvent],
  );

  const closePeerConnection = useCallback((peerId: string) => {
    const discTimer = disconnectTimersRef.current.get(peerId);
    if (discTimer) {
      window.clearTimeout(discTimer);
      disconnectTimersRef.current.delete(peerId);
    }
    const reconTimer = reconnectPeerTimersRef.current.get(peerId);
    if (reconTimer) {
      window.clearTimeout(reconTimer);
      reconnectPeerTimersRef.current.delete(peerId);
    }

    const pc = peersRef.current.get(peerId);
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onnegotiationneeded = null;
      pc.onconnectionstatechange = null;
      pc.oniceconnectionstatechange = null;
      pc.close();
      peersRef.current.delete(peerId);
    }
    makingOfferRef.current.delete(peerId);
    pendingIceRef.current.delete(peerId);
    setRemoteStreams((prev) => {
      if (!prev.has(peerId)) return prev;
      const next = new Map(prev);
      next.delete(peerId);
      return next;
    });
    setPeerConnectionStates((prev) => {
      if (!prev.has(peerId)) return prev;
      const next = new Map(prev);
      next.delete(peerId);
      return next;
    });
  }, []);

  const ensurePeerConnection = useCallback(
    (remoteId: string, isInitiatorHint = false): RTCPeerConnection => {
      const existing = peersRef.current.get(remoteId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      peersRef.current.set(remoteId, pc);
      setPeerConnectionStates((prev) => {
        const next = new Map(prev);
        next.set(remoteId, pc.connectionState);
        return next;
      });

      const isInitiator = isInitiatorHint || (selfIdRef.current ?? '') < remoteId;

      // Attach local audio & active video tracks if available; keep sendrecv audio transceiver on initiator
      if (localAudioTrackRef.current) {
        pc.addTrack(localAudioTrackRef.current, new MediaStream([localAudioTrackRef.current]));
      } else if (isInitiator) {
        pc.addTransceiver('audio', { direction: 'sendrecv' });
      }
      if (activeOutgoingVideoTrackRef.current) {
        pc.addTrack(
          activeOutgoingVideoTrackRef.current,
          new MediaStream([activeOutgoingVideoTrackRef.current]),
        );
      } else if (isInitiator) {
        pc.addTransceiver('video', { direction: 'sendrecv' });
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendWs({
            type: 'webrtc:signal',
            targetId: remoteId,
            signalType: 'ice',
            payload: event.candidate.toJSON(),
          });
        }
      };

      const syncRemoteTrack = (track: MediaStreamTrack) => {
        setRemoteStreams((prev) => {
          const next = new Map(prev);
          const current = next.get(remoteId);
          if (current) {
            const kept = current
              .getTracks()
              .filter((t) => t.readyState !== 'ended' && (t.kind !== track.kind || t.id === track.id));
            if (!kept.some((t) => t.id === track.id)) {
              kept.push(track);
            }
            next.set(remoteId, new MediaStream(kept));
          } else {
            next.set(remoteId, new MediaStream([track]));
          }
          return next;
        });
      };

      pc.ontrack = (event) => {
        syncRemoteTrack(event.track);
        event.track.onunmute = () => syncRemoteTrack(event.track);
        event.track.onended = () => {
          setRemoteStreams((prev) => {
            const current = prev.get(remoteId);
            if (!current) return prev;
            const live = current.getTracks().filter((t) => t.readyState !== 'ended');
            const next = new Map(prev);
            next.set(remoteId, new MediaStream(live));
            return next;
          });
        };
      };

      pc.onnegotiationneeded = async () => {
        try {
          makingOfferRef.current.set(remoteId, true);
          await pc.setLocalDescription();
          if (pc.localDescription) {
            sendWs({
              type: 'webrtc:signal',
              targetId: remoteId,
              signalType: 'offer',
              payload: pc.localDescription.toJSON(),
            });
          }
        } catch {
          // Ignore transient negotiation errors
        } finally {
          makingOfferRef.current.set(remoteId, false);
        }
      };

      const schedulePeerRecovery = () => {
        const myId = selfIdRef.current;
        if (!myId || myId >= remoteId || intentionalLeaveRef.current) return;
        const me = participantsRef.current.find((p) => p.id === myId);
        const peer = participantsRef.current.find((p) => p.id === remoteId);
        if (!me || !peer) return;
        if ((me.breakoutRoomId ?? 'main') !== (peer.breakoutRoomId ?? 'main')) return;
        if (reconnectPeerTimersRef.current.has(remoteId)) return;

        const timerId = window.setTimeout(() => {
          reconnectPeerTimersRef.current.delete(remoteId);
          const curMyId = selfIdRef.current;
          const curMe = participantsRef.current.find((p) => p.id === curMyId);
          const curPeer = participantsRef.current.find((p) => p.id === remoteId);
          if (
            curMyId &&
            curMe &&
            curPeer &&
            (curMe.breakoutRoomId ?? 'main') === (curPeer.breakoutRoomId ?? 'main') &&
            !peersRef.current.has(remoteId) &&
            !intentionalLeaveRef.current
          ) {
            ensurePeerConnection(remoteId, true);
          }
        }, 1400);
        reconnectPeerTimersRef.current.set(remoteId, timerId);
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          const discTimer = disconnectTimersRef.current.get(remoteId);
          if (discTimer) {
            window.clearTimeout(discTimer);
            disconnectTimersRef.current.delete(remoteId);
          }
        } else if (pc.iceConnectionState === 'disconnected') {
          if (!disconnectTimersRef.current.has(remoteId)) {
            const timerId = window.setTimeout(() => {
              disconnectTimersRef.current.delete(remoteId);
              if (
                peersRef.current.get(remoteId) === pc &&
                (pc.iceConnectionState === 'disconnected' || pc.connectionState === 'disconnected') &&
                (selfIdRef.current ?? '') < remoteId &&
                typeof pc.restartIce === 'function'
              ) {
                pc.restartIce();
              }
            }, 2500);
            disconnectTimersRef.current.set(remoteId, timerId);
          }
        }
      };

      pc.onconnectionstatechange = () => {
        const nextState = pc.connectionState;
        setPeerConnectionStates((prev) => {
          const next = new Map(prev);
          next.set(remoteId, nextState);
          return next;
        });
        if (nextState === 'connected') {
          const discTimer = disconnectTimersRef.current.get(remoteId);
          if (discTimer) {
            window.clearTimeout(discTimer);
            disconnectTimersRef.current.delete(remoteId);
          }
        } else if (nextState === 'failed' || nextState === 'closed') {
          closePeerConnection(remoteId);
          schedulePeerRecovery();
        }
      };

      return pc;
    },
    [closePeerConnection, sendWs],
  );

  // Sync peer connections whenever participants or breakout scopes change
  const selfParticipant = useMemo(
    () => participants.find((p) => p.id === selfId) ?? null,
    [participants, selfId],
  );
  const currentScopeId = selfParticipant?.breakoutRoomId ?? 'main';

  useEffect(() => {
    if (!selfId) return;

    const sameScopePeers = participants.filter(
      (p) => p.id !== selfId && (p.breakoutRoomId ?? 'main') === currentScopeId,
    );

    // Comfort scaling for large Main Halls (up to 101 students + professor):
    // Small seminars (<= 24) use full mesh; larger lectures prioritize professor, TAs,
    // pinned/speaking/unmuted/raised-hand scholars, and seats visible on the current page.
    let targetPeers = sameScopePeers;
    if (sameScopePeers.length > 24) {
      const me = participants.find((p) => p.id === selfId);
      const isSelfEducator = Boolean(me?.isHost || me?.isCohost);
      const maxPeerSlots = isSelfEducator ? 36 : 24;
      const priority: Participant[] = [];
      const secondary: Participant[] = [];

      for (const peer of sameScopePeers) {
        const isPriority =
          peer.isHost ||
          Boolean(peer.isCohost) ||
          peer.id === pinnedParticipantId ||
          peer.id === activeSpeakerId ||
          peer.screenSharing ||
          peer.micOn ||
          peer.handRaisedAt !== null ||
          visiblePeerIdSet.has(peer.id);
        if (isPriority) {
          priority.push(peer);
        } else {
          secondary.push(peer);
        }
      }
      targetPeers = [...priority, ...secondary].slice(0, maxPeerSlots);
    }

    const allowedIds = new Set(targetPeers.map((p) => p.id));

    // Close connections for peers no longer in our active scope or priority window
    for (const peerId of Array.from(peersRef.current.keys())) {
      if (!allowedIds.has(peerId)) {
        closePeerConnection(peerId);
      }
    }

    // Initiate connections (staggered slightly when connecting many peers in large Main Halls)
    const pendingToInit = targetPeers.filter(
      (peer) => selfId < peer.id && !peersRef.current.has(peer.id),
    );
    const timers: number[] = [];
    pendingToInit.forEach((peer, index) => {
      if (pendingToInit.length <= 6) {
        ensurePeerConnection(peer.id);
      } else {
        const timerId = window.setTimeout(() => {
          if (!intentionalLeaveRef.current && !peersRef.current.has(peer.id)) {
            ensurePeerConnection(peer.id);
          }
        }, index * 35);
        timers.push(timerId);
      }
    });

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [
    participants,
    selfId,
    currentScopeId,
    pinnedParticipantId,
    activeSpeakerId,
    visiblePeerIdSet,
    closePeerConnection,
    ensurePeerConnection,
  ]);

  // Replace or add outgoing audio/video tracks & adapt video bitrate smoothly for crowded halls
  useEffect(() => {
    const scopeCount = participants.filter(
      (p) => (p.breakoutRoomId ?? 'main') === currentScopeId,
    ).length;
    const maxVideoBitrate =
      scopeCount > 45 ? 180_000 : scopeCount > 18 ? 320_000 : 750_000;

    for (const pc of peersRef.current.values()) {
      const senders = pc.getSenders();
      const transceivers = pc.getTransceivers();
      const videoTransceiver = transceivers.find(
        (t) => t.sender.track?.kind === 'video' || t.receiver.track?.kind === 'video',
      );
      const audioTransceiver = transceivers.find(
        (t) => t.sender.track?.kind === 'audio' || t.receiver.track?.kind === 'audio',
      );
      const videoSender = videoTransceiver?.sender ?? senders.find((s) => s.track?.kind === 'video');
      const audioSender = audioTransceiver?.sender ?? senders.find((s) => s.track?.kind === 'audio');

      if (activeOutgoingVideoTrack) {
        if (videoTransceiver && videoTransceiver.direction !== 'sendrecv') {
          videoTransceiver.direction = 'sendrecv';
        }
        if (videoSender) {
          videoSender.replaceTrack(activeOutgoingVideoTrack).catch(() => {});
          try {
            const params = videoSender.getParameters();
            if (params.encodings && params.encodings.length > 0) {
              params.encodings[0].maxBitrate = maxVideoBitrate;
              videoSender.setParameters(params).catch(() => {});
            }
          } catch {
            // Ignore browsers without setParameters bitrate support
          }
        } else {
          pc.addTrack(activeOutgoingVideoTrack, new MediaStream([activeOutgoingVideoTrack]));
        }
      } else if (videoSender) {
        videoSender.replaceTrack(null).catch(() => {});
      }

      if (localAudioTrack) {
        if (audioTransceiver && audioTransceiver.direction !== 'sendrecv') {
          audioTransceiver.direction = 'sendrecv';
        }
        if (audioSender) {
          audioSender.replaceTrack(localAudioTrack).catch(() => {});
        } else {
          pc.addTrack(localAudioTrack, new MediaStream([localAudioTrack]));
        }
      }
    }
  }, [activeOutgoingVideoTrack, localAudioTrack, participants, currentScopeId]);

  // Connect WebSocket & E2EE session lifecycle with keepalive + auto-reconnect
  useEffect(() => {
    let active = true;
    let socket: WebSocket | null = null;
    let pingTimer: number | null = null;
    let reconnectTimer: number | null = null;
    let retryAttempt = 0;
    let fatalError = false;
    intentionalLeaveRef.current = false;

    const clearSocketTimers = () => {
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (!active || intentionalLeaveRef.current || fatalError) return;
      if (reconnectTimer !== null) return;
      setIsReconnecting(true);
      const delay = Math.min(8000, 1000 * Math.pow(2, retryAttempt));
      retryAttempt += 1;
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        if (active && !intentionalLeaveRef.current && !fatalError) {
          void openSocket();
        }
      }, delay);
    };

    async function openSocket() {
      if (!active || intentionalLeaveRef.current || fatalError) return;
      try {
        if (!identityKeysRef.current || !publicKeyJwkRef.current) {
          const { keyPair, publicKeyJwk } = await generateIdentityKeyPair();
          if (!active) return;
          identityKeysRef.current = keyPair;
          publicKeyJwkRef.current = publicKeyJwk;
        }
        const publicKeyJwk = publicKeyJwkRef.current!;

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}/ws`;
        socket = new WebSocket(wsUrl);
        wsRef.current = socket;

        socket.onopen = () => {
          if (!active) return;
          retryAttempt = 0;
          setIsReconnecting(false);

          if (pingTimer !== null) window.clearInterval(pingTimer);
          pingTimer = window.setInterval(() => {
            if (socket && socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ type: 'ping' }));
            }
          }, 15000);

          const latestMedia = latestMediaRef.current;
          sendWs({
            type: 'room:join',
            roomCode,
            name: userName,
            role,
            title: hallTitleRef.current,
            isPublic: isPublicRef.current,
            hostAffiliation: hostAffiliationRef.current,
            micOn: latestMedia.micOn,
            camOn: latestMedia.camOn,
            filter: latestMedia.filter,
            publicKeyJwk,
            verificationToken,
            clientSessionId: clientSessionIdRef.current,
          });
        };

        socket.onmessage = async (event) => {
          if (!active) return;
          let msg: ServerWsMessage;
          try {
            msg = JSON.parse(String(event.data)) as ServerWsMessage;
          } catch {
            return;
          }

          if (msg.type === 'pong') return;

          switch (msg.type) {
            case 'room:error': {
              fatalError = true;
              setIsReconnecting(false);
              if (msg.code === 'UNAUTHORIZED') {
                onVerificationExpiredRef.current?.();
                break;
              }
              setTerminalReason(
                msg.code === 'ROOM_LOCKED'
                  ? 'locked'
                  : msg.code === 'HOST_EXISTS'
                  ? 'host-exists'
                  : msg.code === 'REMOVED'
                  ? 'removed'
                  : 'error',
              );
              setStatus('error');
              setErrorMessage(msg.message);
              break;
            }

            case 'room:waiting': {
              setStatus('waiting');
              setIsReconnecting(false);
              break;
            }

            case 'room:declined':
            case 'room:kicked':
            case 'room:ended': {
              fatalError = true;
              setIsReconnecting(false);
              for (const peerId of Array.from(peersRef.current.keys())) {
                closePeerConnection(peerId);
              }
              setTerminalReason(
                msg.type === 'room:kicked'
                  ? 'kicked'
                  : msg.type === 'room:ended'
                  ? 'ended'
                  : 'declined',
              );
              setStatus('error');
              setErrorMessage(msg.message);
              break;
            }

            case 'room:joined': {
              const previousSelfId = selfIdRef.current;
              if (previousSelfId && previousSelfId !== msg.selfId) {
                for (const peerId of Array.from(peersRef.current.keys())) {
                  closePeerConnection(peerId);
                }
              }

              selfIdRef.current = msg.selfId;
              setSelfId(msg.selfId);
              if (msg.hallTitle) {
                setResolvedHallTitle(msg.hallTitle);
              }
              setParticipants(msg.participants);
              setBreakoutRooms(msg.breakoutRooms);
              setPinnedParticipantId(msg.pinnedParticipantId);
              setWaitingRoomEnabled(msg.waitingRoomEnabled);
              setWaitingGuests(msg.waitingGuests);
              setRoomLocked(msg.roomLocked);
              setStudentChatEnabled(msg.studentChatEnabled);
              setBlackboardRestricted(msg.blackboardRestricted);
              setTerminalReason(null);
              prevWaitingIdsRef.current = new Set(msg.waitingGuests.map((g) => g.id));
              setStatus('connected');
              setIsReconnecting(false);

              const me = msg.participants.find((p) => p.id === msg.selfId);
              pendingEnvelopesRef.current = {
                scopeId: 'main',
                chalk: msg.chalkHistory,
                chat: msg.chatHistory,
              };

              if (roomKeyRef.current) {
                const fp = await computeSafetyFingerprint(roomKeyRef.current);
                if (active) {
                  setSafetyFingerprint(fp);
                  await flushPendingEncryptedHistory(roomKeyRef.current);
                }
              } else if (msg.participants.length === 1) {
                const freshKey = await generateRoomKey();
                roomKeyRef.current = freshKey;
                const fp = await computeSafetyFingerprint(freshKey);
                if (active) {
                  setSafetyFingerprint(fp);
                  await flushPendingEncryptedHistory(freshKey);
                }
              } else if (me?.isHost) {
                // Returning host after refresh: wait briefly for an existing peer to wrap room key, else generate fresh
                window.setTimeout(async () => {
                  if (!active || roomKeyRef.current) return;
                  const freshKey = await generateRoomKey();
                  roomKeyRef.current = freshKey;
                  const fp = await computeSafetyFingerprint(freshKey);
                  if (active) {
                    setSafetyFingerprint(fp);
                    await flushPendingEncryptedHistory(freshKey);
                  }
                }, 2200);
              }
              break;
            }

            case 'user:joined': {
              setParticipants((prev) => {
                if (prev.some((p) => p.id === msg.participant.id)) return prev;
                return [...prev, msg.participant];
              });
              if (msg.participant.id !== selfIdRef.current) {
                pushEntranceNotice(msg.participant, 'joined');
              }
              break;
            }

            case 'user:left': {
              closePeerConnection(msg.participantId);
              setParticipants((prev) =>
                prev
                  .filter((p) => p.id !== msg.participantId)
                  .map((p) =>
                    msg.newHostId && p.id === msg.newHostId
                      ? { ...p, isHost: true, isCohost: false }
                      : p,
                  ),
              );
              break;
            }

            case 'participant:updated': {
              setParticipants((prev) =>
                prev.map((p) => (p.id === msg.participant.id ? msg.participant : p)),
              );
              break;
            }

            case 'e2ee:request-key': {
              const key = roomKeyRef.current;
              const identity = identityKeysRef.current;
              const pubJwk = publicKeyJwkRef.current;
              if (!key || !identity || !pubJwk) break;
              try {
                const wrappedEnvelope = await wrapRoomKeyForPeer(
                  key,
                  identity.privateKey,
                  msg.requesterPublicKeyJwk,
                );
                sendWs({
                  type: 'e2ee:wrap-key',
                  targetId: msg.requesterId,
                  senderPublicKeyJwk: pubJwk,
                  wrappedEnvelope,
                });
              } catch {
                // Ignore wrap failure
              }
              break;
            }

            case 'e2ee:wrapped-key': {
              const identity = identityKeysRef.current;
              if (!identity) break;
              try {
                const unwrapped = await unwrapRoomKeyFromPeer(
                  msg.wrappedEnvelope,
                  identity.privateKey,
                  msg.senderPublicKeyJwk,
                );
                roomKeyRef.current = unwrapped;
                const fp = await computeSafetyFingerprint(unwrapped);
                if (active) {
                  setSafetyFingerprint(fp);
                  await flushPendingEncryptedHistory(unwrapped);
                }
              } catch {
                // Ignore unwrap error
              }
              break;
            }

            case 'webrtc:signal': {
              const pc = ensurePeerConnection(msg.fromId);
              try {
                if (msg.signalType === 'offer') {
                  const offerDesc = msg.payload as RTCSessionDescriptionInit;
                  const polite = (selfIdRef.current ?? '') < msg.fromId;
                  const offerCollision =
                    makingOfferRef.current.get(msg.fromId) || pc.signalingState !== 'stable';
                  if (offerCollision && !polite) {
                    return;
                  }
                  if (offerCollision && polite && pc.signalingState === 'have-local-offer') {
                    await pc.setLocalDescription({ type: 'rollback' });
                  }
                  await pc.setRemoteDescription(offerDesc);
                  const buffered = pendingIceRef.current.get(msg.fromId) ?? [];
                  pendingIceRef.current.delete(msg.fromId);
                  for (const cand of buffered) {
                    await pc.addIceCandidate(cand).catch(() => {});
                  }
                  await pc.setLocalDescription();
                  if (pc.localDescription) {
                    sendWs({
                      type: 'webrtc:signal',
                      targetId: msg.fromId,
                      signalType: 'answer',
                      payload: pc.localDescription.toJSON(),
                    });
                  }
                } else if (msg.signalType === 'answer') {
                  const answerDesc = msg.payload as RTCSessionDescriptionInit;
                  if (pc.signalingState === 'have-local-offer') {
                    await pc.setRemoteDescription(answerDesc);
                    const buffered = pendingIceRef.current.get(msg.fromId) ?? [];
                    pendingIceRef.current.delete(msg.fromId);
                    for (const cand of buffered) {
                      await pc.addIceCandidate(cand).catch(() => {});
                    }
                  }
                } else if (msg.signalType === 'ice') {
                  const candidate = msg.payload as RTCIceCandidateInit;
                  if (candidate) {
                    if (pc.remoteDescription) {
                      await pc.addIceCandidate(candidate);
                    } else {
                      const queue = pendingIceRef.current.get(msg.fromId) ?? [];
                      queue.push(candidate);
                      pendingIceRef.current.set(msg.fromId, queue);
                    }
                  }
                }
              } catch {
                // Ignore transient WebRTC state race
              }
              break;
            }

            case 'chat:message': {
              const key = roomKeyRef.current;
              if (!key) break;
              try {
                const payload = await decryptJson<DecryptedChatPayload>(key, msg.envelope);
                let addedNew = false;
                setChatMessages((prev) => {
                  if (prev.some((m) => m.id === payload.id)) return prev;
                  addedNew = true;
                  return [...prev, { ...payload, scopeId: msg.scopeId }];
                });
                if (
                  addedNew &&
                  payload.senderId !== selfIdRef.current &&
                  !isRoomChatOpenRef.current
                ) {
                  playMessageChime();
                  setIncomingChatNotice({
                    id: payload.id,
                    senderName: payload.senderName,
                    text: payload.text,
                    scopeId: msg.scopeId,
                  });
                  window.setTimeout(() => {
                    setIncomingChatNotice((curr) => (curr?.id === payload.id ? null : curr));
                  }, 5000);
                }
              } catch {
                // Ignore undecryptable envelope
              }
              break;
            }

            case 'dm:message': {
              const identity = identityKeysRef.current;
              const myId = selfIdRef.current;
              if (!identity || !myId || msg.recipientId !== myId || msg.senderId === myId) break;
              const sender = participantsRef.current.find((p) => p.id === msg.senderId);
              const senderPubJwk = msg.senderPublicKeyJwk ?? sender?.publicKeyJwk;
              if (!senderPubJwk) break;
              try {
                const payload = await decryptFromPeer<DecryptedDirectMessagePayload>(
                  identity.privateKey,
                  senderPubJwk,
                  msg.envelope,
                );
                if (payload.senderId !== msg.senderId || payload.recipientId !== myId) break;
                const partnerId = msg.senderId;
                setDirectMessages((prev) => {
                  const next = new Map(prev);
                  const existing = next.get(partnerId) ?? [];
                  if (existing.some((m) => m.id === payload.id)) return prev;
                  next.set(partnerId, [...existing, { ...payload, partnerId }]);
                  return next;
                });
                if (openDmPeerIdRef.current !== partnerId) {
                  playMessageChime();
                  setUnreadDmCounts((prev) => {
                    const next = new Map(prev);
                    next.set(partnerId, (next.get(partnerId) ?? 0) + 1);
                    return next;
                  });
                  setIncomingDmNotice({
                    partnerId,
                    senderName: sender?.name ?? payload.senderName,
                    text: payload.text,
                  });
                  window.setTimeout(() => {
                    setIncomingDmNotice((curr) =>
                      curr?.partnerId === partnerId ? null : curr,
                    );
                  }, 5000);
                }
              } catch {
                // Ignore undecryptable DM envelope
              }
              break;
            }

            case 'chalk:event': {
              const key = roomKeyRef.current;
              if (!key) break;
              try {
                const evt = await decryptJson<DecryptedChalkEvent>(key, msg.envelope);
                applyChalkEvent(evt);
              } catch {
                // Ignore undecryptable envelope
              }
              break;
            }

            case 'reaction:event': {
              const key = roomKeyRef.current;
              if (!key) break;
              try {
                const payload = await decryptJson<DecryptedReactionPayload>(key, msg.envelope);
                const reaction: FloatingReaction = {
                  id: payload.id,
                  emoji: payload.emoji,
                  senderName: payload.senderName,
                  leftPct: 16 + Math.random() * 68,
                  timestamp: payload.timestamp,
                };
                setFloatingReactions((prev) => [...prev.slice(-14), reaction]);
                window.setTimeout(() => {
                  setFloatingReactions((prev) => prev.filter((r) => r.id !== reaction.id));
                }, 2500);
              } catch {
                // Ignore undecryptable envelope
              }
              break;
            }

            case 'breakout:updated': {
              setBreakoutRooms(msg.breakoutRooms);
              setParticipants(msg.participants);
              if (msg.recallNotice) {
                playDeskBell();
                setRecallBanner(msg.recallNotice);
                window.setTimeout(() => setRecallBanner(null), 5000);
              }
              break;
            }

            case 'scope:history': {
              pendingEnvelopesRef.current = {
                scopeId: msg.scopeId,
                chalk: msg.chalkHistory,
                chat: msg.chatHistory,
              };
              if (roomKeyRef.current) {
                await flushPendingEncryptedHistory(roomKeyRef.current);
              }
              break;
            }

            case 'host:hands-lowered': {
              setParticipants((prev) => prev.map((p) => ({ ...p, handRaisedAt: null })));
              break;
            }

            case 'host:muted-all': {
              onForceMuteRef.current?.();
              setRecallBanner(`${msg.byHostName} muted all participants' microphones.`);
              window.setTimeout(() => setRecallBanner(null), 4000);
              break;
            }

            case 'host:mic-override': {
              onHostMicOverrideRef.current?.(msg.micOn, msg.byHostName);
              setRecallBanner(
                msg.micOn
                  ? `${msg.byHostName} unmuted your microphone.`
                  : `${msg.byHostName} muted your microphone.`,
              );
              window.setTimeout(() => setRecallBanner(null), 4000);
              break;
            }

            case 'host:cohost-updated': {
              setParticipants((prev) =>
                prev.map((p) =>
                  p.id === msg.participantId ? { ...p, isCohost: msg.isCohost } : p,
                ),
              );
              if (msg.participantId === selfIdRef.current) {
                setRecallBanner(
                  msg.isCohost
                    ? `${msg.byHostName} appointed you as Teaching Assistant (Co-Host).`
                    : `${msg.byHostName} removed your Teaching Assistant role.`,
                );
                window.setTimeout(() => setRecallBanner(null), 4500);
              }
              break;
            }

            case 'host:pinned': {
              setPinnedParticipantId(msg.participantId);
              break;
            }

            case 'waiting-room:updated': {
              setWaitingRoomEnabled(msg.waitingRoomEnabled);
              setWaitingGuests(msg.waitingGuests);
              const prevIds = prevWaitingIdsRef.current;
              const hasNewGuest = msg.waitingGuests.some((g) => !prevIds.has(g.id));
              prevWaitingIdsRef.current = new Set(msg.waitingGuests.map((g) => g.id));
              if (hasNewGuest) {
                playEntranceChime();
              }
              break;
            }

            case 'room:controls-updated': {
              setRoomLocked(msg.roomLocked);
              setStudentChatEnabled(msg.studentChatEnabled);
              setBlackboardRestricted(msg.blackboardRestricted);
              if (msg.notice) {
                setRecallBanner(msg.notice);
                window.setTimeout(() => setRecallBanner(null), 4200);
              }
              break;
            }
          }
        };

        socket.onerror = () => {
          // Wait for onclose to schedule non-destructive reconnect
        };

        socket.onclose = () => {
          if (pingTimer !== null) {
            window.clearInterval(pingTimer);
            pingTimer = null;
          }
          if (wsRef.current === socket) {
            wsRef.current = null;
          }
          scheduleReconnect();
        };
      } catch {
        if (!active) return;
        setStatus('error');
        setErrorMessage('Web Crypto E2EE initialization failed in this browser.');
      }
    }

    void openSocket();

    return () => {
      active = false;
      clearSocketTimers();
      for (const peerId of Array.from(peersRef.current.keys())) {
        closePeerConnection(peerId);
      }
      if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
        socket.close();
      }
    };
  }, [
    roomCode,
    userName,
    role,
    verificationToken,
    sendWs,
    ensurePeerConnection,
    closePeerConnection,
    pushEntranceNotice,
    applyChalkEvent,
    flushPendingEncryptedHistory,
  ]);

  // Active speaker volume detection across remote & local audio streams
  useEffect(() => {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    let ctx: AudioContext | null = null;
    const analysers = new Map<string, { analyser: AnalyserNode; source: MediaStreamAudioSourceNode }>();

    try {
      ctx = new AudioCtx();
    } catch {
      return;
    }

    const rebuildAnalysers = () => {
      if (!ctx) return;
      for (const item of analysers.values()) {
        try {
          item.source.disconnect();
        } catch {
          // Ignore
        }
      }
      analysers.clear();

      if (selfId && localAudioTrack && localAudioTrack.enabled) {
        try {
          const s = new MediaStream([localAudioTrack]);
          const src = ctx.createMediaStreamSource(s);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          analysers.set(selfId, { analyser, source: src });
        } catch {
          // Ignore
        }
      }

      for (const [peerId, stream] of remoteStreams.entries()) {
        const audioTracks = stream.getAudioTracks();
        if (audioTracks.length > 0) {
          try {
            const src = ctx.createMediaStreamSource(new MediaStream([audioTracks[0]]));
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;
            src.connect(analyser);
            analysers.set(peerId, { analyser, source: src });
          } catch {
            // Ignore
          }
        }
      }
    };

    rebuildAnalysers();
    const buf = new Uint8Array(128);

    const timer = window.setInterval(() => {
      let loudestId: string | null = null;
      let loudestLevel = 16; // minimum noise threshold
      for (const [id, { analyser }] of analysers.entries()) {
        analyser.getByteFrequencyData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i];
        const avg = sum / buf.length;
        if (avg > loudestLevel) {
          loudestLevel = avg;
          loudestId = id;
        }
      }
      if (loudestId) {
        setActiveSpeakerId(loudestId);
      }
    }, 350);

    return () => {
      window.clearInterval(timer);
      for (const item of analysers.values()) {
        try {
          item.source.disconnect();
        } catch {
          // Ignore
        }
      }
      ctx?.close().catch(() => {});
    };
  }, [remoteStreams, localAudioTrack, selfId]);

  const updateMediaState = useCallback(
    (micOn: boolean, camOn: boolean, screenSharing: boolean, filter: CameraFilterId) => {
      latestMediaRef.current = { micOn, camOn, screenSharing, filter };
      sendWs({ type: 'media:state', micOn, camOn, screenSharing, filter });
    },
    [sendWs],
  );

  const toggleHand = useCallback(
    (raised: boolean) => {
      if (raised) playDeskBell();
      sendWs({ type: 'hand:toggle', raised });
    },
    [sendWs],
  );

  const sendChatMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      const key = roomKeyRef.current;
      const me = participantsRef.current.find((p) => p.id === selfIdRef.current);
      if (!trimmed || !key || !me) return;

      const payload: DecryptedChatPayload = {
        id: crypto.randomUUID(),
        senderId: me.id,
        senderName: me.name,
        text: trimmed.slice(0, 800),
        timestamp: Date.now(),
      };
      const envelope = await encryptJson(key, payload);
      sendWs({
        type: 'chat:send',
        scopeId: me.breakoutRoomId ?? 'main',
        envelope,
      });
    },
    [sendWs],
  );

  const sendDirectMessage = useCallback(
    async (recipientId: string, text: string) => {
      const trimmed = text.trim();
      const identity = identityKeysRef.current;
      const me = participantsRef.current.find((p) => p.id === selfIdRef.current);
      const recipient = participantsRef.current.find((p) => p.id === recipientId);
      if (!trimmed || !identity || !me || !recipient || !recipient.publicKeyJwk) return;
      if (recipient.id === me.id) return;

      const payload: DecryptedDirectMessagePayload = {
        id: crypto.randomUUID(),
        senderId: me.id,
        senderName: me.name,
        recipientId: recipient.id,
        text: trimmed.slice(0, 800),
        timestamp: Date.now(),
      };
      const envelope = await encryptForPeer(identity.privateKey, recipient.publicKeyJwk, payload);
      setDirectMessages((prev) => {
        const next = new Map(prev);
        const existing = next.get(recipient.id) ?? [];
        next.set(recipient.id, [...existing, { ...payload, partnerId: recipient.id }]);
        return next;
      });
      sendWs({
        type: 'dm:send',
        recipientId: recipient.id,
        envelope,
      });
    },
    [sendWs],
  );

  const markDmRead = useCallback((partnerId: string) => {
    setUnreadDmCounts((prev) => {
      if (!prev.has(partnerId)) return prev;
      const next = new Map(prev);
      next.delete(partnerId);
      return next;
    });
    setIncomingDmNotice((curr) => (curr?.partnerId === partnerId ? null : curr));
  }, []);

  const sendReaction = useCallback(
    async (emoji: string) => {
      const key = roomKeyRef.current;
      const me = participantsRef.current.find((p) => p.id === selfIdRef.current);
      if (!key || !me) return;

      const payload: DecryptedReactionPayload = {
        id: crypto.randomUUID(),
        senderId: me.id,
        senderName: me.name,
        emoji,
        timestamp: Date.now(),
      };
      const envelope = await encryptJson(key, payload);
      sendWs({
        type: 'reaction:send',
        scopeId: me.breakoutRoomId ?? 'main',
        envelope,
      });
    },
    [sendWs],
  );

  const sendChalkEvent = useCallback(
    async (evt: DecryptedChalkEvent) => {
      applyChalkEvent(evt);
      const key = roomKeyRef.current;
      const me = participantsRef.current.find((p) => p.id === selfIdRef.current);
      if (!key || !me) return;
      const envelope = await encryptJson(key, evt);
      sendWs({
        type: 'chalk:send',
        scopeId: me.breakoutRoomId ?? 'main',
        envelope,
      });
    },
    [applyChalkEvent, sendWs],
  );

  const addChalkStroke = useCallback(
    (stroke: ChalkStroke) => {
      sendChalkEvent({ kind: 'stroke:add', stroke });
    },
    [sendChalkEvent],
  );

  const addChalkPage = useCallback(() => {
    const nextIdx = chalkPages.length + 1;
    const newPageId = `page-${Date.now().toString(36)}`;
    const title = `Lesson Page ${nextIdx}`;
    sendChalkEvent({ kind: 'page:add', page: { id: newPageId, title } });
    setActiveChalkPageId(newPageId);
  }, [chalkPages.length, sendChalkEvent]);

  const clearChalkPage = useCallback(
    (pageId: string) => {
      sendChalkEvent({ kind: 'page:clear', pageId });
    },
    [sendChalkEvent],
  );

  const undoChalkStroke = useCallback(
    (pageId: string) => {
      const page = chalkPages.find((p) => p.id === pageId);
      const meId = selfIdRef.current;
      if (!page || page.strokes.length === 0) return;
      const lastOwn = [...page.strokes].reverse().find((s) => s.senderId === meId) ??
        page.strokes[page.strokes.length - 1];
      if (!lastOwn) return;
      sendChalkEvent({ kind: 'stroke:undo', pageId, strokeId: lastOwn.id });
    },
    [chalkPages, sendChalkEvent],
  );

  const createBreakoutRooms = useCallback(
    (count: number, autoAssign: boolean) => {
      sendWs({ type: 'breakout:create', count, autoAssign });
    },
    [sendWs],
  );

  const switchBreakoutRoom = useCallback(
    (breakoutRoomId: string | null) => {
      sendWs({ type: 'breakout:switch', breakoutRoomId });
    },
    [sendWs],
  );

  const assignBreakoutRoom = useCallback(
    (participantId: string, breakoutRoomId: string | null) => {
      sendWs({ type: 'breakout:assign', participantId, breakoutRoomId });
    },
    [sendWs],
  );

  const recallAllBreakouts = useCallback(() => {
    sendWs({ type: 'breakout:recall-all' });
  }, [sendWs]);

  const closeAllBreakouts = useCallback(() => {
    sendWs({ type: 'breakout:close-all' });
  }, [sendWs]);

  const lowerAllHands = useCallback(() => {
    sendWs({ type: 'host:lower-all-hands' });
  }, [sendWs]);

  const muteAllParticipants = useCallback(() => {
    sendWs({ type: 'host:mute-all' });
  }, [sendWs]);

  const setParticipantMic = useCallback(
    (participantId: string, micOn: boolean) => {
      sendWs({ type: 'host:set-participant-mic', participantId, micOn });
    },
    [sendWs],
  );

  const setParticipantCohost = useCallback(
    (participantId: string, isCohost: boolean) => {
      sendWs({ type: 'host:set-cohost', participantId, isCohost });
    },
    [sendWs],
  );

  const dismissChatNotice = useCallback(() => {
    setIncomingChatNotice(null);
  }, []);

  const pinParticipant = useCallback(
    (participantId: string | null) => {
      sendWs({ type: 'host:pin-participant', participantId });
    },
    [sendWs],
  );

  const toggleWaitingRoom = useCallback(
    (enabled: boolean) => {
      sendWs({ type: 'host:toggle-waiting-room', enabled });
    },
    [sendWs],
  );

  const admitWaitingGuest = useCallback(
    (guestId: string | 'all') => {
      sendWs({ type: 'host:admit-waiting', guestId });
    },
    [sendWs],
  );

  const declineWaitingGuest = useCallback(
    (guestId: string) => {
      sendWs({ type: 'host:decline-waiting', guestId });
    },
    [sendWs],
  );

  const removeParticipant = useCallback(
    (participantId: string) => {
      sendWs({ type: 'host:remove-participant', participantId });
    },
    [sendWs],
  );

  const toggleRoomLock = useCallback(
    (locked: boolean) => {
      sendWs({ type: 'host:toggle-lock', locked });
    },
    [sendWs],
  );

  const toggleStudentChat = useCallback(
    (enabled: boolean) => {
      sendWs({ type: 'host:toggle-student-chat', enabled });
    },
    [sendWs],
  );

  const toggleBlackboardRestricted = useCallback(
    (restricted: boolean) => {
      sendWs({ type: 'host:toggle-blackboard-access', restricted });
    },
    [sendWs],
  );

  const setParticipantBlackboard = useCallback(
    (participantId: string, canDraw: boolean) => {
      sendWs({ type: 'host:set-participant-blackboard', participantId, canDraw });
    },
    [sendWs],
  );

  const endSessionForEveryone = useCallback(() => {
    intentionalLeaveRef.current = true;
    sendWs({ type: 'host:end-session' });
  }, [sendWs]);

  const leaveSession = useCallback(() => {
    intentionalLeaveRef.current = true;
    sendWs({ type: 'room:leave' });
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    onLeave();
  }, [onLeave, sendWs]);

  return {
    status,
    isReconnecting,
    errorMessage,
    terminalReason,
    selfId,
    hallTitle: resolvedHallTitle,
    selfParticipant,
    participants,
    maxCapacity: MAX_ROOM_CAPACITY,
    breakoutRooms,
    pinnedParticipantId,
    waitingRoomEnabled,
    waitingGuests,
    roomLocked,
    studentChatEnabled,
    blackboardRestricted,
    currentScopeId,
    chatMessages,
    directMessages,
    unreadDmCounts,
    incomingDmNotice,
    incomingChatNotice,
    dismissChatNotice,
    chalkPages,
    activeChalkPageId,
    setActiveChalkPageId,
    entranceNotices,
    floatingReactions,
    recallBanner,
    safetyFingerprint,
    remoteStreams,
    peerConnectionStates,
    activeSpeakerId,
    updateMediaState,
    toggleHand,
    sendChatMessage,
    sendDirectMessage,
    markDmRead,
    sendReaction,
    addChalkStroke,
    addChalkPage,
    clearChalkPage,
    undoChalkStroke,
    createBreakoutRooms,
    switchBreakoutRoom,
    assignBreakoutRoom,
    recallAllBreakouts,
    closeAllBreakouts,
    lowerAllHands,
    muteAllParticipants,
    setParticipantMic,
    setParticipantCohost,
    pinParticipant,
    toggleWaitingRoom,
    admitWaitingGuest,
    declineWaitingGuest,
    removeParticipant,
    toggleRoomLock,
    toggleStudentChat,
    toggleBlackboardRestricted,
    setParticipantBlackboard,
    endSessionForEveryone,
    leaveSession,
  };
}
