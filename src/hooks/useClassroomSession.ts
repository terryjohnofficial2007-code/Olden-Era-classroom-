import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AttendancePermissionSet,
  BreakoutRoom,
  CameraFilterId,
  CaptionEntry,
  ChalkPage,
  ChalkStroke,
  ChatMessage,
  ClassroomRole,
  ClientWsMessage,
  DecryptedCaptionPayload,
  DecryptedChalkEvent,
  DecryptedChatPayload,
  DecryptedDirectMessagePayload,
  DecryptedReactionPayload,
  DirectMessage,
  EchoFeedbackWarning,
  EncryptedEnvelope,
  EntranceNotice,
  FloatingReaction,
  MAX_ROOM_CAPACITY,
  MediaLinkStatus,
  Participant,
  PeerInstabilityReason,
  PeerMediaLinkInfo,
  ServerWsMessage,
  WaitingGuest,
} from '../types/classroom';
import {
  computeSafetyFingerprint,
  decryptForSelf,
  decryptFromPeer,
  decryptJson,
  encryptForPeer,
  encryptForSelf,
  encryptJson,
  generateIdentityKeyPair,
  generateRoomKey,
  unwrapRoomKeyFromPeer,
  wrapRoomKeyForPeer,
} from '../utils/crypto';
import {
  loadE2eeSessionSnapshot,
  patchE2eeSessionSnapshot,
  PersistedEncryptedChatEnvelope,
  PersistedQueuedOutgoingMessage,
} from '../utils/chatPersistence';
import { sanitizeAvatarDataUrl } from '../utils/avatar';
import { getOrCreateClientSessionId, getOrCreatePersistentChatOwnerId } from '../utils/rooms';
import { playDeskBell, playEntranceChime, playMessageChime } from '../utils/sound';

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun3.l.google.com:19302' },
  { urls: 'stun:stun4.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const PEER_WATCHDOG_MS = 12000;
const MAX_AUTO_RECOVERY_ATTEMPTS = 5;

function createRuntimeInstanceId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `inst-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function getSeatTokenStorageKey(roomCode: string): string {
  return `olden_era_seat_token_${roomCode.trim().toLowerCase()}`;
}

function getStoredSeatToken(roomCode: string): string | undefined {
  try {
    const val = window.sessionStorage.getItem(getSeatTokenStorageKey(roomCode));
    return val && val.includes('.') ? val : undefined;
  } catch {
    return undefined;
  }
}

function saveStoredSeatToken(roomCode: string, seatToken?: string): void {
  if (!seatToken) return;
  try {
    window.sessionStorage.setItem(getSeatTokenStorageKey(roomCode), seatToken);
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function clearStoredSeatToken(roomCode: string): void {
  try {
    window.sessionStorage.removeItem(getSeatTokenStorageKey(roomCode));
  } catch {
    // Ignore storage access errors cleanly
  }
}

export interface WebRtcStatsSample {
  rttMs: number | null;
  packetLossPct: number | null;
  negotiatedWidth: number | null;
  negotiatedHeight: number | null;
  negotiatedFps: number | null;
  outboundBitrateKbps: number | null;
  activeCodec: string | null;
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
  initialAvatarUrl?: string | null;
  localAudioTrack: MediaStreamTrack | null;
  localVideoTrack: MediaStreamTrack | null;
  screenVideoTrack: MediaStreamTrack | null;
  hasScreenAudio?: boolean;
  visiblePeerIds?: string[];
  openDmPeerId?: string | null;
  isRoomChatOpen?: boolean;
  maxVideoBitrateBps?: number;
  maxVideoFps?: number;
  maxPeerSlots?: number;
  audioOnlyMode?: boolean;
  onStatsSample?: (sample: WebRtcStatsSample) => void;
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
  initialAvatarUrl = null,
  localAudioTrack,
  localVideoTrack,
  screenVideoTrack,
  hasScreenAudio = false,
  visiblePeerIds = [],
  openDmPeerId = null,
  isRoomChatOpen = false,
  maxVideoBitrateBps,
  maxVideoFps = 30,
  maxPeerSlots = 28,
  audioOnlyMode = false,
  onStatsSample,
  verificationToken,
  onVerificationExpired,
  onForceMute,
  onHostMicOverride,
  onLeave,
}: UseClassroomSessionOptions) {
  const [status, setStatus] = useState<'connecting' | 'waiting' | 'connected' | 'error'>('connecting');
  const [waitingForHost, setWaitingForHost] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [terminalReason, setTerminalReason] = useState<
    | 'declined'
    | 'kicked'
    | 'ended'
    | 'locked'
    | 'host-exists'
    | 'removed'
    | 'room-not-found'
    | 'superseded'
    | 'error'
    | null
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
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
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
  const [peerMediaLinks, setPeerMediaLinks] = useState<Map<string, PeerMediaLinkInfo>>(new Map());
  const [activeSpeakerId, setActiveSpeakerId] = useState<string | null>(null);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [sameNetworkCount, setSameNetworkCount] = useState(1);
  const [echoWarning, setEchoWarning] = useState<EchoFeedbackWarning | null>(null);
  const [echoDismissedUntil, setEchoDismissedUntil] = useState(0);
  const [captions, setCaptions] = useState<CaptionEntry[]>([]);
  const [apiToken, setApiToken] = useState<string | null>(null);
  const [roomRecordingStatus, setRoomRecordingStatus] = useState<{
    state: 'idle' | 'recording' | 'paused';
    lecturerName: string;
    startedAt: number | null;
    durationSec: number;
    notice: string | null;
  }>({
    state: 'idle',
    lecturerName: '',
    startedAt: null,
    durationSec: 0,
    notice: null,
  });
  const [attendanceUpdatedTick, setAttendanceUpdatedTick] = useState(0);

  const onStatsSampleRef = useRef(onStatsSample);
  onStatsSampleRef.current = onStatsSample;
  const audioOnlyModeRef = useRef(audioOnlyMode);
  audioOnlyModeRef.current = audioOnlyMode;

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
  const chatOwnerIdRef = useRef<string>(getOrCreatePersistentChatOwnerId());
  const instanceIdRef = useRef<string>(createRuntimeInstanceId());
  const iceServersRef = useRef<RTCIceServer[]>(DEFAULT_ICE_SERVERS);

  const wsRef = useRef<WebSocket | null>(null);
  const statusRef = useRef(status);
  statusRef.current = status;
  const intentionalLeaveRef = useRef(false);
  const hasJoinedOnceRef = useRef(false);
  const selfIdRef = useRef<string | null>(null);
  const knownSelfIdsRef = useRef<Set<string>>(new Set());
  const identityKeysRef = useRef<CryptoKeyPair | null>(null);
  const publicKeyJwkRef = useRef<JsonWebKey | null>(null);
  const roomKeyRef = useRef<CryptoKey | null>(null);
  const cachedRoomEnvelopesRef = useRef<PersistedEncryptedChatEnvelope[]>([]);
  const pendingOutgoingChatRef = useRef<PersistedQueuedOutgoingMessage[]>([]);
  const pendingOutgoingDmRef = useRef<
    { id: string; recipientId: string; envelope: EncryptedEnvelope }[]
  >([]);
  const directMessagesRef = useRef<Map<string, DirectMessage[]>>(directMessages);
  directMessagesRef.current = directMessages;
  const chatMessagesRef = useRef<ChatMessage[]>(chatMessages);
  chatMessagesRef.current = chatMessages;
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
  const avatarUrlRef = useRef<string | null>(sanitizeAvatarDataUrl(initialAvatarUrl));
  avatarUrlRef.current = sanitizeAvatarDataUrl(initialAvatarUrl);
  const pendingEnvelopesRef = useRef<{
    scopeId: string;
    chalk: EncryptedEnvelope[];
    chat: { senderId: string; envelope: EncryptedEnvelope }[];
  }>({ scopeId: 'main', chalk: [], chat: [] });

  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const makingOfferRef = useRef<Map<string, boolean>>(new Map());
  const ignoreOfferRef = useRef<Set<string>>(new Set());
  const suppressNegotiationRef = useRef<Set<string>>(new Set());
  const pendingNegotiationRef = useRef<Set<string>>(new Set());
  const pendingIceRestartRef = useRef<Set<string>>(new Set());
  const signalingQueuesRef = useRef<Map<string, Promise<void>>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const disconnectTimersRef = useRef<Map<string, number>>(new Map());
  const reconnectPeerTimersRef = useRef<Map<string, number>>(new Map());
  const watchdogTimersRef = useRef<Map<string, number>>(new Map());
  const retryCountsRef = useRef<Map<string, number>>(new Map());
  const failedPeersRef = useRef<Set<string>>(new Set());
  const degradedPeersRef = useRef<Map<string, number>>(new Map());
  const prevPeerStatsRef = useRef<Map<string, { lost: number; received: number }>>(new Map());
  const allowedPeerIdsRef = useRef<Set<string>>(new Set());
  const standbyPeerIdsRef = useRef<Set<string>>(new Set());
  const peerEpochsRef = useRef<Map<string, number>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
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
        avatarUrl: participant.avatarUrl ?? null,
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

  const mergeChatMessages = useCallback(
    (prev: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] => {
      if (incoming.length === 0) return prev;
      const byId = new Map<string, ChatMessage>();
      const knownSelf = knownSelfIdsRef.current;
      const currentSelf = selfIdRef.current;

      const normalizeSender = (m: ChatMessage): ChatMessage => {
        if (currentSelf && knownSelf.has(m.senderId) && m.senderId !== currentSelf) {
          return { ...m, senderId: currentSelf };
        }
        return m;
      };

      for (const item of prev) {
        byId.set(item.id, normalizeSender(item));
      }
      for (const item of incoming) {
        const normalized = normalizeSender(item);
        const existing = byId.get(normalized.id);
        if (!existing) {
          byId.set(normalized.id, normalized);
        } else if (existing.deliveryStatus === 'pending' && normalized.deliveryStatus !== 'pending') {
          byId.set(normalized.id, { ...normalized, deliveryStatus: 'sent' });
        }
      }
      return Array.from(byId.values())
        .sort((a, b) => a.timestamp - b.timestamp)
        .slice(-200);
    },
    [],
  );

  const persistDmVaultSnapshot = useCallback(
    async (dmMap: Map<string, DirectMessage[]>) => {
      const identity = identityKeysRef.current;
      const pubJwk = publicKeyJwkRef.current;
      if (!identity || !pubJwk) return;
      const flattened = Array.from(dmMap.values())
        .flat()
        .filter((m) => m.deliveryStatus !== 'failed')
        .sort((a, b) => a.timestamp - b.timestamp)
        .slice(-150);
      try {
        const dmVault =
          flattened.length > 0 ? await encryptForSelf(identity.privateKey, pubJwk, flattened) : null;
        void patchE2eeSessionSnapshot(roomCode, chatOwnerIdRef.current, () => ({
          dmVault,
        }));
      } catch {
        // Ignore transient vault encryption error
      }
    },
    [roomCode],
  );

  const persistChatVault = useCallback(
    async (messages: ChatMessage[]) => {
      const identity = identityKeysRef.current;
      const pubJwk = publicKeyJwkRef.current;
      if (!identity || !pubJwk) return;
      const toStore = messages
        .filter((m) => m.deliveryStatus !== 'failed')
        .sort((a, b) => a.timestamp - b.timestamp)
        .slice(-500);
      if (toStore.length === 0) return;
      try {
        const chatVault = await encryptForSelf(identity.privateKey, pubJwk, toStore);
        void patchE2eeSessionSnapshot(roomCode, chatOwnerIdRef.current, () => ({
          chatVault,
        }));
      } catch {
        // Ignore transient vault encryption error
      }
    },
    [roomCode],
  );

  useEffect(() => {
    if (chatMessages.length === 0) return;
    const timer = window.setTimeout(() => {
      void persistChatVault(chatMessages);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [chatMessages, persistChatVault]);

  const persistRoomEnvelopesIncremental = useCallback(
    (entries: PersistedEncryptedChatEnvelope[]) => {
      if (entries.length === 0) return;
      const map = new Map<string, PersistedEncryptedChatEnvelope>();
      for (const existing of cachedRoomEnvelopesRef.current) {
        map.set(existing.id, existing);
      }
      for (const entry of entries) {
        map.set(entry.id, entry);
      }
      const nextList = Array.from(map.values())
        .sort((a, b) => a.timestamp - b.timestamp)
        .slice(-500);
      cachedRoomEnvelopesRef.current = nextList;
      void patchE2eeSessionSnapshot(roomCode, chatOwnerIdRef.current, () => ({
        roomEnvelopes: nextList,
      }));
    },
    [roomCode],
  );

  const persistSessionKeys = useCallback(() => {
    const identity = identityKeysRef.current;
    const pubJwk = publicKeyJwkRef.current;
    const rKey = roomKeyRef.current;
    void patchE2eeSessionSnapshot(roomCode, chatOwnerIdRef.current, () => ({
      selfId: selfIdRef.current,
      knownSelfIds: Array.from(knownSelfIdsRef.current),
      ...(identity && pubJwk
        ? {
            identityPrivateKey: identity.privateKey,
            identityPublicKey: identity.publicKey,
            identityPublicKeyJwk: pubJwk,
          }
        : {}),
      ...(rKey ? { roomKey: rKey } : {}),
    }));
  }, [roomCode]);

  const flushPendingOutgoingMessages = useCallback(() => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    const queuedChat = [...pendingOutgoingChatRef.current];
    if (queuedChat.length > 0) {
      pendingOutgoingChatRef.current = [];
      for (const item of queuedChat) {
        sendWs({
          type: 'chat:send',
          scopeId: item.scopeId,
          envelope: item.envelope,
        });
      }
      void patchE2eeSessionSnapshot(roomCode, chatOwnerIdRef.current, () => ({
        queuedOutgoing: [],
      }));
    }

    const queuedDms = [...pendingOutgoingDmRef.current];
    if (queuedDms.length > 0) {
      pendingOutgoingDmRef.current = [];
      for (const item of queuedDms) {
        const target = participantsRef.current.find((p) => p.id === item.recipientId);
        if (target && target.publicKeyJwk) {
          sendWs({
            type: 'dm:send',
            recipientId: item.recipientId,
            envelope: item.envelope,
          });
          setDirectMessages((prev) => {
            const list = prev.get(item.recipientId);
            if (!list) return prev;
            const next = new Map(prev);
            next.set(
              item.recipientId,
              list.map((m) => (m.id === item.id ? { ...m, deliveryStatus: 'sent' } : m)),
            );
            void persistDmVaultSnapshot(next);
            return next;
          });
        } else {
          setDirectMessages((prev) => {
            const list = prev.get(item.recipientId);
            if (!list) return prev;
            const next = new Map(prev);
            next.set(
              item.recipientId,
              list.map((m) => (m.id === item.id ? { ...m, deliveryStatus: 'failed' } : m)),
            );
            return next;
          });
        }
      }
    }
  }, [persistDmVaultSnapshot, roomCode, sendWs]);

  const flushPendingEncryptedHistory = useCallback(
    async (key: CryptoKey) => {
      const pending = pendingEnvelopesRef.current;
      const scopeId = pending.scopeId;
      const decodedChat: ChatMessage[] = [];
      const persistedEntries: PersistedEncryptedChatEnvelope[] = [];

      for (const item of pending.chat) {
        try {
          const payload = await decryptJson<DecryptedChatPayload>(key, item.envelope);
          decodedChat.push({ ...payload, scopeId, deliveryStatus: 'sent' });
          persistedEntries.push({
            id: payload.id,
            scopeId,
            senderId: payload.senderId,
            timestamp: payload.timestamp,
            envelope: item.envelope,
          });
        } catch {
          // Ignore envelopes encrypted under older/different epochs
        }
      }
      if (decodedChat.length > 0) {
        setChatMessages((prev) => mergeChatMessages(prev, decodedChat));
        persistRoomEnvelopesIncremental(persistedEntries);
      }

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
    [applyChalkEvent, mergeChatMessages, persistRoomEnvelopesIncremental],
  );

  const syncPeerMediaLink = useCallback((peerId: string) => {
    const myId = selfIdRef.current;
    const me = myId ? participantsRef.current.find((p) => p.id === myId) : null;
    const peer = participantsRef.current.find((p) => p.id === peerId);

    if (!peer) {
      setPeerMediaLinks((prev) => {
        if (!prev.has(peerId)) return prev;
        const next = new Map(prev);
        next.delete(peerId);
        return next;
      });
      return;
    }

    const pc = peersRef.current.get(peerId);
    const stream = remoteStreamsRef.current.get(peerId);
    const hasAudio = Boolean(stream?.getAudioTracks().some((t) => t.readyState === 'live'));
    const hasVideo = Boolean(stream?.getVideoTracks().some((t) => t.readyState === 'live'));
    const retryCount = retryCountsRef.current.get(peerId) ?? 0;

    let linkStatus: MediaLinkStatus = 'idle';
    if (me && (peer.breakoutRoomId ?? 'main') !== (me.breakoutRoomId ?? 'main')) {
      linkStatus = 'breakout';
    } else if (standbyPeerIdsRef.current.has(peerId)) {
      linkStatus = 'standby';
    } else if (pc) {
      if (pc.connectionState === 'connected') {
        linkStatus = 'connected';
      } else if (failedPeersRef.current.has(peerId) || pc.connectionState === 'failed') {
        linkStatus = 'failed';
      } else if (
        peer.presenceState === 'reconnecting' ||
        pc.connectionState === 'disconnected' ||
        pc.iceConnectionState === 'disconnected' ||
        retryCount > 0
      ) {
        linkStatus = 'reconnecting';
      } else if (pc.signalingState !== 'stable' || makingOfferRef.current.get(peerId)) {
        linkStatus = 'negotiating';
      } else {
        linkStatus = 'connecting';
      }
    } else if (failedPeersRef.current.has(peerId)) {
      linkStatus = 'failed';
    } else if (peer.presenceState === 'reconnecting') {
      linkStatus = 'reconnecting';
    } else if (allowedPeerIdsRef.current.has(peerId)) {
      linkStatus = retryCount > 0 ? 'reconnecting' : 'connecting';
    } else {
      linkStatus = 'standby';
    }

    const inOtherBreakout = Boolean(
      me && (peer.breakoutRoomId ?? 'main') !== (me.breakoutRoomId ?? 'main'),
    );
    const inStandby = standbyPeerIdsRef.current.has(peerId);

    let isUnstable = false;
    let instabilityReason: PeerInstabilityReason | null = null;
    if (!inOtherBreakout && !inStandby) {
      if (peer.presenceState === 'reconnecting') {
        isUnstable = true;
        instabilityReason = 'socket-reconnecting';
      } else if (
        failedPeersRef.current.has(peerId) ||
        pc?.connectionState === 'failed' ||
        pc?.iceConnectionState === 'failed'
      ) {
        isUnstable = true;
        instabilityReason = 'ice-failed';
      } else if (
        pc?.iceConnectionState === 'disconnected' ||
        pc?.connectionState === 'disconnected' ||
        retryCount > 0
      ) {
        isUnstable = true;
        instabilityReason = 'ice-disconnected';
      } else if ((degradedPeersRef.current.get(peerId) ?? 0) >= 2) {
        isUnstable = true;
        instabilityReason = 'network-degraded';
      }
    }

    const nextInfo: PeerMediaLinkInfo = {
      status: linkStatus,
      rtcState: pc ? pc.connectionState : 'idle',
      iceState: pc ? pc.iceConnectionState : 'idle',
      hasAudio,
      hasVideo,
      retryCount,
      isUnstable,
      instabilityReason,
      lastUpdatedAt: Date.now(),
    };

    setPeerMediaLinks((prev) => {
      const existing = prev.get(peerId);
      if (
        existing &&
        existing.status === nextInfo.status &&
        existing.rtcState === nextInfo.rtcState &&
        existing.iceState === nextInfo.iceState &&
        existing.hasAudio === nextInfo.hasAudio &&
        existing.hasVideo === nextInfo.hasVideo &&
        existing.retryCount === nextInfo.retryCount &&
        Boolean(existing.isUnstable) === Boolean(nextInfo.isUnstable) &&
        (existing.instabilityReason ?? null) === (nextInfo.instabilityReason ?? null)
      ) {
        return prev;
      }
      const next = new Map(prev);
      next.set(peerId, nextInfo);
      return next;
    });
  }, []);

  const enqueuePeerSignal = useCallback((peerId: string, task: () => Promise<void>) => {
    const prev = signalingQueuesRef.current.get(peerId) ?? Promise.resolve();
    const next = prev
      .then(task, task)
      .catch(() => {
        // Keep queue unblocked even after transient SDP/ICE failure
      });
    signalingQueuesRef.current.set(peerId, next);
    return next;
  }, []);

  const closePeerConnection = useCallback(
    (peerId: string, options?: { preserveRetryState?: boolean }) => {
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
      const watchTimer = watchdogTimersRef.current.get(peerId);
      if (watchTimer) {
        window.clearTimeout(watchTimer);
        watchdogTimersRef.current.delete(peerId);
      }

      const pc = peersRef.current.get(peerId);
      if (pc) {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onnegotiationneeded = null;
        pc.onsignalingstatechange = null;
        pc.onconnectionstatechange = null;
        pc.oniceconnectionstatechange = null;
        pc.onicecandidateerror = null;
        try {
          pc.close();
        } catch {
          // Ignore close error
        }
        peersRef.current.delete(peerId);
      }

      makingOfferRef.current.delete(peerId);
      ignoreOfferRef.current.delete(peerId);
      suppressNegotiationRef.current.delete(peerId);
      pendingNegotiationRef.current.delete(peerId);
      pendingIceRestartRef.current.delete(peerId);
      pendingIceRef.current.delete(peerId);
      prevPeerStatsRef.current.delete(peerId);

      if (!options?.preserveRetryState) {
        retryCountsRef.current.delete(peerId);
        failedPeersRef.current.delete(peerId);
        degradedPeersRef.current.delete(peerId);
        signalingQueuesRef.current.delete(peerId);
      }

      remoteStreamsRef.current.delete(peerId);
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
      syncPeerMediaLink(peerId);
    },
    [syncPeerMediaLink],
  );

  const runPeerNegotiation = useCallback(
    (remoteId: string, pc: RTCPeerConnection, options?: { iceRestart?: boolean }) => {
      if (options?.iceRestart) {
        pendingIceRestartRef.current.add(remoteId);
      }
      return enqueuePeerSignal(remoteId, async () => {
        if (peersRef.current.get(remoteId) !== pc || pc.signalingState === 'closed') return;
        if (suppressNegotiationRef.current.has(remoteId)) return;
        if (pc.signalingState !== 'stable') {
          pendingNegotiationRef.current.add(remoteId);
          return;
        }
        const wantsIceRestart = Boolean(
          options?.iceRestart || pendingIceRestartRef.current.has(remoteId),
        );
        pendingIceRestartRef.current.delete(remoteId);
        try {
          makingOfferRef.current.set(remoteId, true);
          syncPeerMediaLink(remoteId);
          if (wantsIceRestart) {
            if (typeof pc.restartIce === 'function') {
              pc.restartIce();
            }
            const offer = await pc.createOffer({ iceRestart: true });
            await pc.setLocalDescription(offer);
          } else {
            await pc.setLocalDescription();
          }
          if (pc.localDescription && peersRef.current.get(remoteId) === pc) {
            sendWs({
              type: 'webrtc:signal',
              targetId: remoteId,
              signalType: 'offer',
              payload: pc.localDescription.toJSON(),
            });
          }
        } catch {
          // Ignore transient negotiation errors; watchdog retries if needed
        } finally {
          makingOfferRef.current.set(remoteId, false);
          syncPeerMediaLink(remoteId);
        }
      });
    },
    [enqueuePeerSignal, sendWs, syncPeerMediaLink],
  );

  const ensurePeerConnectionRef = useRef<
    ((remoteId: string, mode?: 'initiator' | 'answerer') => RTCPeerConnection) | null
  >(null);
  const armPeerWatchdogRef = useRef<(remoteId: string, pc: RTCPeerConnection) => void>(() => {});

  const armPeerWatchdog = useCallback(
    (remoteId: string, pc: RTCPeerConnection) => {
      const prevTimer = watchdogTimersRef.current.get(remoteId);
      if (prevTimer) {
        window.clearTimeout(prevTimer);
        watchdogTimersRef.current.delete(remoteId);
      }

      if (pc.connectionState === 'connected') {
        retryCountsRef.current.set(remoteId, 0);
        failedPeersRef.current.delete(remoteId);
        syncPeerMediaLink(remoteId);
        return;
      }

      const timerId = window.setTimeout(() => {
        watchdogTimersRef.current.delete(remoteId);
        if (peersRef.current.get(remoteId) !== pc || intentionalLeaveRef.current) return;
        if (!allowedPeerIdsRef.current.has(remoteId)) return;
        if (pc.connectionState === 'connected') return;

        const remoteParticipant = participantsRef.current.find((p) => p.id === remoteId);
        if (!remoteParticipant) return;
        if (remoteParticipant.presenceState === 'reconnecting') {
          // Wait quietly while remote socket is in server grace reconnect window
          armPeerWatchdog(remoteId, pc);
          syncPeerMediaLink(remoteId);
          return;
        }

        const nextAttempt = (retryCountsRef.current.get(remoteId) ?? 0) + 1;
        retryCountsRef.current.set(remoteId, nextAttempt);

        if (nextAttempt > MAX_AUTO_RECOVERY_ATTEMPTS) {
          failedPeersRef.current.add(remoteId);
          syncPeerMediaLink(remoteId);
          return;
        }

        const isInitiator = (selfIdRef.current ?? '') < remoteId;
        if (nextAttempt <= 2 && pc.connectionState !== 'failed' && pc.connectionState !== 'closed') {
          if (isInitiator) {
            if (typeof pc.restartIce === 'function') {
              pc.restartIce();
            }
            if (pc.signalingState === 'stable') {
              void runPeerNegotiation(remoteId, pc);
            }
          } else {
            sendWs({
              type: 'webrtc:signal',
              targetId: remoteId,
              signalType: 'renegotiate-request',
              payload: { reason: 'watchdog-stall', freshPeer: false },
            });
          }
          armPeerWatchdog(remoteId, pc);
          syncPeerMediaLink(remoteId);
          return;
        }

        // Escalate to clean RTCPeerConnection rebuild
        closePeerConnection(remoteId, { preserveRetryState: true });
        if (isInitiator) {
          ensurePeerConnectionRef.current?.(remoteId, 'initiator');
        } else {
          sendWs({
            type: 'webrtc:signal',
            targetId: remoteId,
            signalType: 'renegotiate-request',
            payload: { reason: 'watchdog-rebuild', freshPeer: true },
          });
        }
        syncPeerMediaLink(remoteId);
      }, PEER_WATCHDOG_MS);

      watchdogTimersRef.current.set(remoteId, timerId);
    },
    [closePeerConnection, runPeerNegotiation, sendWs, syncPeerMediaLink],
  );
  armPeerWatchdogRef.current = armPeerWatchdog;

  const ensurePeerConnection = useCallback(
    (remoteId: string, mode: 'initiator' | 'answerer' = 'initiator'): RTCPeerConnection => {
      const existing = peersRef.current.get(remoteId);
      if (
        existing &&
        existing.connectionState !== 'closed' &&
        existing.connectionState !== 'failed' &&
        existing.signalingState !== 'closed'
      ) {
        return existing;
      }
      if (existing) {
        closePeerConnection(remoteId, { preserveRetryState: true });
      }

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
        iceCandidatePoolSize: 4,
      });
      peersRef.current.set(remoteId, pc);
      failedPeersRef.current.delete(remoteId);
      setPeerConnectionStates((prev) => {
        const next = new Map(prev);
        next.set(remoteId, pc.connectionState);
        return next;
      });
      syncPeerMediaLink(remoteId);

      // Only pre-attach local sendrecv transceivers on the initiator before initial offer.
      // Answerers bind local tracks cleanly onto the remote-created transceivers right after setRemoteDescription(offer)
      // to avoid dual-offer collision storms.
      if (mode === 'initiator') {
        if (localAudioTrackRef.current) {
          pc.addTrack(localAudioTrackRef.current, new MediaStream([localAudioTrackRef.current]));
        } else {
          pc.addTransceiver('audio', { direction: 'sendrecv' });
        }
        if (activeOutgoingVideoTrackRef.current) {
          pc.addTrack(
            activeOutgoingVideoTrackRef.current,
            new MediaStream([activeOutgoingVideoTrackRef.current]),
          );
        } else {
          pc.addTransceiver('video', { direction: 'sendrecv' });
        }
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
        if (track.kind === 'video' && audioOnlyModeRef.current) {
          track.enabled = false;
        }
        const current = remoteStreamsRef.current.get(remoteId);
        const kept = current
          ? current
              .getTracks()
              .filter((t) => t.readyState !== 'ended' && (t.kind !== track.kind || t.id === track.id))
          : [];
        if (!kept.some((t) => t.id === track.id)) {
          kept.push(track);
        }
        const nextStream = new MediaStream(kept);
        remoteStreamsRef.current.set(remoteId, nextStream);
        setRemoteStreams((prev) => {
          const next = new Map(prev);
          next.set(remoteId, nextStream);
          return next;
        });
        syncPeerMediaLink(remoteId);
      };

      pc.ontrack = (event) => {
        syncRemoteTrack(event.track);
        event.track.onunmute = () => syncRemoteTrack(event.track);
        event.track.onended = () => {
          const current = remoteStreamsRef.current.get(remoteId);
          if (!current) return;
          const live = current.getTracks().filter((t) => t.readyState !== 'ended');
          const nextStream = new MediaStream(live);
          remoteStreamsRef.current.set(remoteId, nextStream);
          setRemoteStreams((prev) => {
            const next = new Map(prev);
            next.set(remoteId, nextStream);
            return next;
          });
          syncPeerMediaLink(remoteId);
        };
      };

      pc.onnegotiationneeded = () => {
        if (suppressNegotiationRef.current.has(remoteId)) return;
        void runPeerNegotiation(remoteId, pc);
      };

      pc.onsignalingstatechange = () => {
        if (pc.signalingState === 'stable' && pendingNegotiationRef.current.has(remoteId)) {
          pendingNegotiationRef.current.delete(remoteId);
          void runPeerNegotiation(remoteId, pc);
        }
        syncPeerMediaLink(remoteId);
      };

      const schedulePeerRecovery = () => {
        const myId = selfIdRef.current;
        if (!myId || intentionalLeaveRef.current) return;
        const me = participantsRef.current.find((p) => p.id === myId);
        const peer = participantsRef.current.find((p) => p.id === remoteId);
        if (!me || !peer) return;
        if ((me.breakoutRoomId ?? 'main') !== (peer.breakoutRoomId ?? 'main')) return;
        if (!allowedPeerIdsRef.current.has(remoteId)) return;
        if (reconnectPeerTimersRef.current.has(remoteId)) return;

        const attemptCount = (retryCountsRef.current.get(remoteId) ?? 0) + 1;
        retryCountsRef.current.set(remoteId, attemptCount);
        if (attemptCount > MAX_AUTO_RECOVERY_ATTEMPTS) {
          failedPeersRef.current.add(remoteId);
          syncPeerMediaLink(remoteId);
          return;
        }

        const backoffMs = Math.min(6000, 1200 * attemptCount);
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
            allowedPeerIdsRef.current.has(remoteId) &&
            !peersRef.current.has(remoteId) &&
            !intentionalLeaveRef.current
          ) {
            if (curMyId < remoteId) {
              ensurePeerConnectionRef.current?.(remoteId, 'initiator');
            } else {
              sendWs({
                type: 'webrtc:signal',
                targetId: remoteId,
                signalType: 'renegotiate-request',
                payload: { reason: 'peer-recovery', freshPeer: true },
              });
            }
          }
        }, backoffMs);
        reconnectPeerTimersRef.current.set(remoteId, timerId);
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          const discTimer = disconnectTimersRef.current.get(remoteId);
          if (discTimer) {
            window.clearTimeout(discTimer);
            disconnectTimersRef.current.delete(remoteId);
          }
          retryCountsRef.current.set(remoteId, 0);
          failedPeersRef.current.delete(remoteId);
        } else if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
          if (!disconnectTimersRef.current.has(remoteId)) {
            const delayMs = pc.iceConnectionState === 'failed' ? 600 : 2200;
            const timerId = window.setTimeout(() => {
              disconnectTimersRef.current.delete(remoteId);
              if (peersRef.current.get(remoteId) !== pc) return;
              if (
                pc.iceConnectionState === 'disconnected' ||
                pc.iceConnectionState === 'failed' ||
                pc.connectionState === 'disconnected'
              ) {
                if ((selfIdRef.current ?? '') < remoteId) {
                  if (typeof pc.restartIce === 'function') {
                    pc.restartIce();
                  }
                  if (pc.signalingState === 'stable') {
                    void runPeerNegotiation(remoteId, pc);
                  }
                } else {
                  sendWs({
                    type: 'webrtc:signal',
                    targetId: remoteId,
                    signalType: 'renegotiate-request',
                    payload: {
                      reason: `ice-${pc.iceConnectionState}`,
                      freshPeer: pc.iceConnectionState === 'failed',
                    },
                  });
                }
              }
            }, delayMs);
            disconnectTimersRef.current.set(remoteId, timerId);
          }
        }
        syncPeerMediaLink(remoteId);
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
          const watchTimer = watchdogTimersRef.current.get(remoteId);
          if (watchTimer) {
            window.clearTimeout(watchTimer);
            watchdogTimersRef.current.delete(remoteId);
          }
          retryCountsRef.current.set(remoteId, 0);
          failedPeersRef.current.delete(remoteId);
          syncPeerMediaLink(remoteId);
        } else if (nextState === 'failed' || nextState === 'closed') {
          closePeerConnection(remoteId, { preserveRetryState: true });
          schedulePeerRecovery();
        } else {
          armPeerWatchdog(remoteId, pc);
          syncPeerMediaLink(remoteId);
        }
      };

      armPeerWatchdog(remoteId, pc);
      return pc;
    },
    [armPeerWatchdog, closePeerConnection, runPeerNegotiation, sendWs, syncPeerMediaLink],
  );
  ensurePeerConnectionRef.current = ensurePeerConnection;

  const retryPeerMedia = useCallback(
    (targetPeerId?: string) => {
      const myId = selfIdRef.current;
      if (!myId) return;
      const targets = targetPeerId
        ? [targetPeerId]
        : Array.from(allowedPeerIdsRef.current).filter((id) => {
            const pc = peersRef.current.get(id);
            return !pc || pc.connectionState !== 'connected';
          });

      for (const peerId of targets) {
        if (!allowedPeerIdsRef.current.has(peerId)) continue;
        retryCountsRef.current.set(peerId, 0);
        failedPeersRef.current.delete(peerId);
        degradedPeersRef.current.delete(peerId);
        closePeerConnection(peerId);
        if (myId < peerId) {
          ensurePeerConnection(peerId, 'initiator');
        } else {
          sendWs({
            type: 'webrtc:signal',
            targetId: peerId,
            signalType: 'renegotiate-request',
            payload: { reason: 'manual-retry', freshPeer: true },
          });
          syncPeerMediaLink(peerId);
        }
      }
    },
    [closePeerConnection, ensurePeerConnection, sendWs, syncPeerMediaLink],
  );

  const restartPeerIce = useCallback(
    (peerId: string) => {
      const myId = selfIdRef.current;
      if (!myId || (!allowedPeerIdsRef.current.has(peerId) && !peersRef.current.has(peerId))) {
        return;
      }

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

      retryCountsRef.current.set(peerId, 0);
      failedPeersRef.current.delete(peerId);
      ignoreOfferRef.current.delete(peerId);
      degradedPeersRef.current.delete(peerId);

      const pc = peersRef.current.get(peerId);
      if (
        !pc ||
        pc.connectionState === 'closed' ||
        pc.connectionState === 'failed' ||
        pc.signalingState === 'closed'
      ) {
        closePeerConnection(peerId, { preserveRetryState: true });
        if (myId < peerId) {
          ensurePeerConnection(peerId, 'initiator');
        } else {
          sendWs({
            type: 'webrtc:signal',
            targetId: peerId,
            signalType: 'renegotiate-request',
            payload: { reason: 'manual-ice-restart', iceRestart: true, freshPeer: true },
          });
          syncPeerMediaLink(peerId);
        }
        return;
      }

      if (myId < peerId) {
        void enqueuePeerSignal(peerId, async () => {
          if (peersRef.current.get(peerId) !== pc || pc.signalingState === 'closed') return;
          if (pc.signalingState === 'have-local-offer') {
            await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
          }
          if (pc.signalingState !== 'stable') {
            closePeerConnection(peerId, { preserveRetryState: true });
            ensurePeerConnection(peerId, 'initiator');
            return;
          }
          try {
            makingOfferRef.current.set(peerId, true);
            syncPeerMediaLink(peerId);
            if (typeof pc.restartIce === 'function') {
              pc.restartIce();
            }
            const offer = await pc.createOffer({ iceRestart: true });
            await pc.setLocalDescription(offer);
            if (pc.localDescription && peersRef.current.get(peerId) === pc) {
              sendWs({
                type: 'webrtc:signal',
                targetId: peerId,
                signalType: 'offer',
                payload: pc.localDescription.toJSON(),
              });
            }
            armPeerWatchdog(peerId, pc);
          } catch {
            closePeerConnection(peerId, { preserveRetryState: true });
            ensurePeerConnection(peerId, 'initiator');
          } finally {
            makingOfferRef.current.set(peerId, false);
            syncPeerMediaLink(peerId);
          }
        });
      } else {
        if (typeof pc.restartIce === 'function') {
          pc.restartIce();
        }
        sendWs({
          type: 'webrtc:signal',
          targetId: peerId,
          signalType: 'renegotiate-request',
          payload: { reason: 'manual-ice-restart', iceRestart: true, freshPeer: false },
        });
        armPeerWatchdog(peerId, pc);
        syncPeerMediaLink(peerId);
      }
    },
    [
      armPeerWatchdog,
      closePeerConnection,
      enqueuePeerSignal,
      ensurePeerConnection,
      sendWs,
      syncPeerMediaLink,
    ],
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
    if (sameScopePeers.length > maxPeerSlots) {
      const me = participants.find((p) => p.id === selfId);
      const isSelfEducator = Boolean(me?.isHost || me?.isCohost);
      const effectiveSlots = isSelfEducator ? Math.max(maxPeerSlots, 24) : maxPeerSlots;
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
      targetPeers = [...priority, ...secondary].slice(0, effectiveSlots);
    }

    const allowedIds = new Set(targetPeers.map((p) => p.id));
    allowedPeerIdsRef.current = allowedIds;
    standbyPeerIdsRef.current = new Set(
      sameScopePeers.filter((p) => !allowedIds.has(p.id)).map((p) => p.id),
    );

    // Close connections for peers no longer in our active scope or priority window
    for (const peerId of Array.from(peersRef.current.keys())) {
      if (!allowedIds.has(peerId)) {
        closePeerConnection(peerId);
      }
    }

    // Refresh link status for all participants in the room
    for (const peer of participants) {
      if (peer.id !== selfId) {
        syncPeerMediaLink(peer.id);
      }
    }

    // Initiate connections (staggered slightly when connecting many peers in large Main Halls)
    const pendingToInit = targetPeers.filter(
      (peer) => selfId < peer.id && !peersRef.current.has(peer.id) && !failedPeersRef.current.has(peer.id),
    );
    const timers: number[] = [];
    pendingToInit.forEach((peer, index) => {
      if (pendingToInit.length <= 6) {
        ensurePeerConnection(peer.id, 'initiator');
      } else {
        const timerId = window.setTimeout(() => {
          if (!intentionalLeaveRef.current && !peersRef.current.has(peer.id)) {
            ensurePeerConnection(peer.id, 'initiator');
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
    maxPeerSlots,
    closePeerConnection,
    ensurePeerConnection,
    syncPeerMediaLink,
  ]);

  // Replace or add outgoing audio/video tracks & apply verified bitrate/framerate encoding ceiling
  useEffect(() => {
    const scopeCount = participants.filter(
      (p) => (p.breakoutRoomId ?? 'main') === currentScopeId,
    ).length;
    const crowdingMaxBitrate =
      scopeCount > 45 ? 250_000 : scopeCount > 18 ? 600_000 : 3_500_000;
    const requestedCeiling = maxVideoBitrateBps ?? 1_800_000;
    const targetBitrate = Math.min(requestedCeiling, crowdingMaxBitrate);

    for (const [peerId, pc] of peersRef.current.entries()) {
      if (pc.signalingState === 'closed' || pc.connectionState === 'closed') continue;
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

      let triggerRenegotiation = false;

      if (activeOutgoingVideoTrack) {
        if (
          videoTransceiver &&
          videoTransceiver.currentDirection &&
          videoTransceiver.currentDirection !== 'sendrecv' &&
          videoTransceiver.currentDirection !== 'sendonly'
        ) {
          triggerRenegotiation = true;
        }
        if (videoTransceiver && videoTransceiver.direction !== 'sendrecv') {
          videoTransceiver.direction = 'sendrecv';
        }
        if (videoSender) {
          videoSender.replaceTrack(activeOutgoingVideoTrack).catch(() => {});
          try {
            const params = videoSender.getParameters();
            if (!params.encodings || params.encodings.length === 0) {
              params.encodings = [{}];
            }
            params.encodings[0].maxBitrate = targetBitrate;
            params.encodings[0].maxFramerate = maxVideoFps;
            params.encodings[0].scaleResolutionDownBy = 1.0;
            params.degradationPreference = 'maintain-resolution';
            videoSender.setParameters(params).catch(() => {});
          } catch {
            // Ignore browsers without full setParameters support
          }
        } else {
          pc.addTrack(activeOutgoingVideoTrack, new MediaStream([activeOutgoingVideoTrack]));
        }
      } else if (videoSender) {
        videoSender.replaceTrack(null).catch(() => {});
      }

      if (localAudioTrack) {
        if (
          audioTransceiver &&
          audioTransceiver.currentDirection &&
          audioTransceiver.currentDirection !== 'sendrecv' &&
          audioTransceiver.currentDirection !== 'sendonly'
        ) {
          triggerRenegotiation = true;
        }
        if (audioTransceiver && audioTransceiver.direction !== 'sendrecv') {
          audioTransceiver.direction = 'sendrecv';
        }
        if (audioSender) {
          audioSender.replaceTrack(localAudioTrack).catch(() => {});
          try {
            const audioParams = audioSender.getParameters();
            if (!audioParams.encodings || audioParams.encodings.length === 0) {
              audioParams.encodings = [{}];
            }
            audioParams.encodings[0].maxBitrate = hasScreenAudio ? 128_000 : 48_000;
            audioSender.setParameters(audioParams).catch(() => {});
          } catch {
            // Ignore browsers without audio setParameters support
          }
        } else {
          pc.addTrack(localAudioTrack, new MediaStream([localAudioTrack]));
        }
      } else if (audioSender) {
        audioSender.replaceTrack(null).catch(() => {});
      }

      if (triggerRenegotiation && !suppressNegotiationRef.current.has(peerId)) {
        void runPeerNegotiation(peerId, pc);
      }
    }
  }, [
    activeOutgoingVideoTrack,
    localAudioTrack,
    hasScreenAudio,
    participants,
    currentScopeId,
    maxVideoBitrateBps,
    maxVideoFps,
    runPeerNegotiation,
  ]);

  // Pause/resume decoding incoming remote video tracks in Audio-Only Lecture Mode
  useEffect(() => {
    for (const stream of remoteStreams.values()) {
      for (const track of stream.getVideoTracks()) {
        track.enabled = !audioOnlyMode;
      }
    }
  }, [remoteStreams, audioOnlyMode]);

  // Trigger clean ICE restart or peer retry when network comes back online after a drop
  useEffect(() => {
    const handleOnline = () => {
      for (const peerId of Array.from(allowedPeerIdsRef.current)) {
        const pc = peersRef.current.get(peerId);
        if (!pc) {
          if (failedPeersRef.current.has(peerId)) {
            retryPeerMedia(peerId);
          }
          continue;
        }
        if (
          pc.iceConnectionState === 'disconnected' ||
          pc.iceConnectionState === 'failed' ||
          pc.connectionState === 'disconnected' ||
          pc.connectionState === 'failed'
        ) {
          retryCountsRef.current.set(peerId, 0);
          failedPeersRef.current.delete(peerId);
          if ((selfIdRef.current ?? '') < peerId) {
            if (typeof pc.restartIce === 'function') {
              pc.restartIce();
            }
            if (pc.signalingState === 'stable') {
              void runPeerNegotiation(peerId, pc);
            }
          } else {
            sendWs({
              type: 'webrtc:signal',
              targetId: peerId,
              signalType: 'renegotiate-request',
              payload: { reason: 'network-online', freshPeer: pc.connectionState === 'failed' },
            });
          }
          syncPeerMediaLink(peerId);
        }
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [retryPeerMedia, runPeerNegotiation, sendWs, syncPeerMediaLink]);

  // Poll WebRTC getStats() for verifiable negotiated resolution, bitrate, RTT, and packet loss
  useEffect(() => {
    let lastBytesSent = 0;
    let lastSampleAt = 0;

    const timer = window.setInterval(async () => {
      const pcs = Array.from(peersRef.current.values());
      if (pcs.length === 0) {
        onStatsSampleRef.current?.({
          rttMs: null,
          packetLossPct: null,
          negotiatedWidth: null,
          negotiatedHeight: null,
          negotiatedFps: null,
          outboundBitrateKbps: null,
          activeCodec: null,
        });
        return;
      }

      const firstConnected =
        pcs.find((p) => p.connectionState === 'connected') ?? pcs[0];

      try {
        const stats = await firstConnected.getStats();
        let rttMs: number | null = null;
        let packetsLost = 0;
        let packetsReceived = 0;
        let negotiatedWidth: number | null = null;
        let negotiatedHeight: number | null = null;
        let negotiatedFps: number | null = null;
        let bytesSentTotal = 0;
        let outboundCodecId: string | null = null;
        let activeCodec: string | null = null;

        stats.forEach((report) => {
          if (
            report.type === 'candidate-pair' &&
            report.state === 'succeeded' &&
            typeof report.currentRoundTripTime === 'number'
          ) {
            rttMs = Math.round(report.currentRoundTripTime * 1000);
          } else if (report.type === 'remote-inbound-rtp') {
            if (typeof report.packetsLost === 'number') packetsLost += Math.max(0, report.packetsLost);
            if (typeof report.packetsReceived === 'number') {
              packetsReceived += Math.max(0, report.packetsReceived);
            }
          } else if (report.type === 'inbound-rtp' && report.kind === 'video') {
            if (typeof report.packetsLost === 'number') packetsLost += Math.max(0, report.packetsLost);
            if (typeof report.packetsReceived === 'number') {
              packetsReceived += Math.max(0, report.packetsReceived);
            }
          } else if (report.type === 'outbound-rtp' && report.kind === 'video') {
            if (typeof report.frameWidth === 'number' && report.frameWidth > 0) {
              negotiatedWidth = report.frameWidth;
            }
            if (typeof report.frameHeight === 'number' && report.frameHeight > 0) {
              negotiatedHeight = report.frameHeight;
            }
            if (typeof report.framesPerSecond === 'number' && report.framesPerSecond > 0) {
              negotiatedFps = Math.round(report.framesPerSecond);
            }
            if (typeof report.bytesSent === 'number') {
              bytesSentTotal += report.bytesSent;
            }
            if (typeof report.codecId === 'string') {
              outboundCodecId = report.codecId;
            }
          }
        });

        if (outboundCodecId) {
          const codecReport = stats.get(outboundCodecId) as { mimeType?: string } | undefined;
          if (codecReport?.mimeType) {
            activeCodec = codecReport.mimeType.replace('video/', '');
          }
        }

        const now = performance.now();
        let outboundBitrateKbps: number | null = null;
        if (lastSampleAt > 0 && bytesSentTotal >= lastBytesSent && now > lastSampleAt) {
          const deltaBits = (bytesSentTotal - lastBytesSent) * 8;
          const deltaSec = (now - lastSampleAt) / 1000;
          outboundBitrateKbps = Math.round(deltaBits / deltaSec / 1000);
        }
        lastBytesSent = bytesSentTotal;
        lastSampleAt = now;

        const totalPackets = packetsLost + packetsReceived;
        const packetLossPct =
          totalPackets > 20 ? Number(((packetsLost / totalPackets) * 100).toFixed(1)) : 0;

        onStatsSampleRef.current?.({
          rttMs,
          packetLossPct,
          negotiatedWidth,
          negotiatedHeight,
          negotiatedFps,
          outboundBitrateKbps,
          activeCodec,
        });

        // Evaluate per-peer network degradation using delta packet loss and RTT hysteresis
        const entries = Array.from(peersRef.current.entries());
        for (const [peerId, peerPc] of entries) {
          if (peerPc.signalingState === 'closed' || peerPc.connectionState !== 'connected') {
            continue;
          }
          try {
            const peerStats = peerPc === firstConnected ? stats : await peerPc.getStats();
            let peerRttMs: number | null = null;
            let pLost = 0;
            let pReceived = 0;
            peerStats.forEach((rep) => {
              if (
                rep.type === 'candidate-pair' &&
                rep.state === 'succeeded' &&
                typeof rep.currentRoundTripTime === 'number'
              ) {
                peerRttMs = Math.round(rep.currentRoundTripTime * 1000);
              } else if (rep.type === 'remote-inbound-rtp') {
                if (typeof rep.packetsLost === 'number') pLost += Math.max(0, rep.packetsLost);
                if (typeof rep.packetsReceived === 'number') {
                  pReceived += Math.max(0, rep.packetsReceived);
                }
              } else if (rep.type === 'inbound-rtp' && rep.kind === 'video') {
                if (typeof rep.packetsLost === 'number') pLost += Math.max(0, rep.packetsLost);
                if (typeof rep.packetsReceived === 'number') {
                  pReceived += Math.max(0, rep.packetsReceived);
                }
              }
            });

            const prevSample = prevPeerStatsRef.current.get(peerId);
            prevPeerStatsRef.current.set(peerId, { lost: pLost, received: pReceived });
            let deltaLossPct: number | null = null;
            if (prevSample) {
              const dLost = Math.max(0, pLost - prevSample.lost);
              const dRecv = Math.max(0, pReceived - prevSample.received);
              const dTotal = dLost + dRecv;
              if (dTotal >= 20) {
                deltaLossPct = (dLost / dTotal) * 100;
              }
            }

            const sampleDegraded =
              (peerRttMs !== null && peerRttMs >= 650) ||
              (deltaLossPct !== null && deltaLossPct >= 8);
            const prevCount = degradedPeersRef.current.get(peerId) ?? 0;
            const nextCount = sampleDegraded ? Math.min(3, prevCount + 1) : 0;

            if (nextCount > 0) {
              degradedPeersRef.current.set(peerId, nextCount);
            } else {
              degradedPeersRef.current.delete(peerId);
            }

            const wasUnstable = prevCount >= 2;
            const nowUnstable = nextCount >= 2;
            if (wasUnstable !== nowUnstable) {
              syncPeerMediaLink(peerId);
            }
          } catch {
            // Ignore transient per-peer getStats error
          }
        }
      } catch {
        // Ignore transient getStats error
      }
    }, 2500);

    return () => window.clearInterval(timer);
  }, [syncPeerMediaLink]);

  // Connect WebSocket & E2EE session lifecycle with keepalive + auto-reconnect
  useEffect(() => {
    let active = true;
    let socket: WebSocket | null = null;
    let pingTimer: number | null = null;
    let reconnectTimer: number | null = null;
    let zombieProbeTimer: number | null = null;
    let lastPongAt = Date.now();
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
      if (zombieProbeTimer !== null) {
        window.clearTimeout(zombieProbeTimer);
        zombieProbeTimer = null;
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

    const hydrationPromise = (async () => {
      const snapshot = await loadE2eeSessionSnapshot(roomCode, chatOwnerIdRef.current);
      if (!active || !snapshot) return;

      for (const sid of snapshot.knownSelfIds ?? []) {
        knownSelfIdsRef.current.add(sid);
      }
      if (snapshot.selfId) {
        knownSelfIdsRef.current.add(snapshot.selfId);
        if (!selfIdRef.current) {
          selfIdRef.current = snapshot.selfId;
          setSelfId(snapshot.selfId);
        }
      }
      if (
        !identityKeysRef.current &&
        snapshot.identityPrivateKey &&
        snapshot.identityPublicKey &&
        snapshot.identityPublicKeyJwk
      ) {
        identityKeysRef.current = {
          privateKey: snapshot.identityPrivateKey,
          publicKey: snapshot.identityPublicKey,
        };
        publicKeyJwkRef.current = snapshot.identityPublicKeyJwk;
      }
      if (!roomKeyRef.current && snapshot.roomKey) {
        roomKeyRef.current = snapshot.roomKey;
        try {
          const fp = await computeSafetyFingerprint(snapshot.roomKey);
          if (active) setSafetyFingerprint(fp);
        } catch {
          // Ignore fingerprint computation error on cached key
        }
      }

      if (snapshot.roomEnvelopes.length > 0 && roomKeyRef.current) {
        cachedRoomEnvelopesRef.current = snapshot.roomEnvelopes;
        const hydratedMessages: ChatMessage[] = [];
        for (const item of snapshot.roomEnvelopes) {
          try {
            const payload = await decryptJson<DecryptedChatPayload>(
              roomKeyRef.current,
              item.envelope,
            );
            hydratedMessages.push({
              ...payload,
              scopeId: item.scopeId,
              deliveryStatus: 'sent',
              hydratedFromSessionCache: true,
            });
          } catch {
            // Ignore envelopes from mismatched key
          }
        }
        if (active && hydratedMessages.length > 0) {
          setChatMessages((prev) => mergeChatMessages(prev, hydratedMessages));
        }
      }

      if (snapshot.queuedOutgoing.length > 0 && roomKeyRef.current) {
        const restoredQueue: PersistedQueuedOutgoingMessage[] = [];
        const queuedMessages: ChatMessage[] = [];
        for (const item of snapshot.queuedOutgoing) {
          try {
            const payload = await decryptJson<DecryptedChatPayload>(
              roomKeyRef.current,
              item.envelope,
            );
            restoredQueue.push(item);
            queuedMessages.push({
              ...payload,
              scopeId: item.scopeId,
              deliveryStatus: 'pending',
              hydratedFromSessionCache: true,
            });
          } catch {
            // Ignore unreadable queued item
          }
        }
        if (active && restoredQueue.length > 0) {
          pendingOutgoingChatRef.current = restoredQueue;
          setChatMessages((prev) => mergeChatMessages(prev, queuedMessages));
        }
      }

      if (snapshot.chatVault && identityKeysRef.current && publicKeyJwkRef.current) {
        try {
          const savedMessages = await decryptForSelf<ChatMessage[]>(
            identityKeysRef.current.privateKey,
            publicKeyJwkRef.current,
            snapshot.chatVault,
          );
          if (active && Array.isArray(savedMessages) && savedMessages.length > 0) {
            const validSaved = savedMessages
              .filter(
                (m) =>
                  m &&
                  typeof m.id === 'string' &&
                  typeof m.scopeId === 'string' &&
                  typeof m.text === 'string',
              )
              .map((m) => ({
                ...m,
                deliveryStatus: 'sent' as const,
                hydratedFromSessionCache: true,
              }));
            if (validSaved.length > 0) {
              setChatMessages((prev) => mergeChatMessages(prev, validSaved));
            }
          }
        } catch {
          // Ignore unreadable historical chat vault
        }
      }

      if (snapshot.dmVault && identityKeysRef.current && publicKeyJwkRef.current) {
        try {
          const savedDms = await decryptForSelf<DirectMessage[]>(
            identityKeysRef.current.privateKey,
            publicKeyJwkRef.current,
            snapshot.dmVault,
          );
          if (active && Array.isArray(savedDms) && savedDms.length > 0) {
            setDirectMessages((prev) => {
              const next = new Map(prev);
              for (const dm of savedDms) {
                if (!dm || typeof dm.id !== 'string' || typeof dm.partnerId !== 'string') {
                  continue;
                }
                const list = next.get(dm.partnerId) ?? [];
                if (!list.some((existing) => existing.id === dm.id)) {
                  next.set(
                    dm.partnerId,
                    [...list, { ...dm, deliveryStatus: 'sent' as const }].sort(
                      (a, b) => a.timestamp - b.timestamp,
                    ),
                  );
                }
              }
              return next;
            });
          }
        } catch {
          // Ignore unreadable DM vault
        }
      }
    })();

    async function openSocket() {
      if (!active || intentionalLeaveRef.current || fatalError) return;
      try {
        await hydrationPromise;
        try {
          const controller = new AbortController();
          const timeout = window.setTimeout(() => controller.abort(), 5000);
          const rtcRes = await fetch('/api/rtc-config', { signal: controller.signal });
          window.clearTimeout(timeout);
          if (rtcRes.ok) {
            const rtcData = (await rtcRes.json()) as { iceServers?: RTCIceServer[] };
            if (Array.isArray(rtcData.iceServers) && rtcData.iceServers.length > 0) {
              iceServersRef.current = rtcData.iceServers;
            }
          }
        } catch {
          // Keep reliable fallback STUN servers
        }
        if (!active || intentionalLeaveRef.current || fatalError) return;

        if (!identityKeysRef.current || !publicKeyJwkRef.current) {
          const { keyPair, publicKeyJwk } = await generateIdentityKeyPair();
          if (!active) return;
          identityKeysRef.current = keyPair;
          publicKeyJwkRef.current = publicKeyJwk;
          persistSessionKeys();
        }
        const publicKeyJwk = publicKeyJwkRef.current!;

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}/ws`;
        socket = new WebSocket(wsUrl);
        wsRef.current = socket;

        socket.onopen = () => {
          if (!active) return;
          retryAttempt = 0;
          lastPongAt = Date.now();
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
            avatarUrl: avatarUrlRef.current,
            publicKeyJwk,
            verificationToken,
            clientSessionId: clientSessionIdRef.current,
            seatToken: getStoredSeatToken(roomCode),
            instanceId: instanceIdRef.current,
          });
        };

        socket.onmessage = async (event) => {
          if (!active) return;
          lastPongAt = Date.now();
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
              setWaitingForHost(false);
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
                  : msg.code === 'ROOM_NOT_FOUND'
                  ? 'room-not-found'
                  : msg.code === 'SESSION_SUPERSEDED'
                  ? 'superseded'
                  : 'error',
              );
              setStatus('error');
              setErrorMessage(msg.message);
              break;
            }

            case 'room:superseded': {
              fatalError = true;
              setIsReconnecting(false);
              setWaitingForHost(false);
              for (const peerId of Array.from(peersRef.current.keys())) {
                closePeerConnection(peerId);
              }
              setTerminalReason('superseded');
              setStatus('error');
              setErrorMessage(msg.message);
              break;
            }

            case 'room:waiting': {
              setWaitingForHost(Boolean(msg.waitingForHost));
              setStatus('waiting');
              setIsReconnecting(false);
              break;
            }

            case 'room:declined':
            case 'room:kicked':
            case 'room:ended': {
              fatalError = true;
              clearStoredSeatToken(roomCode);
              setIsReconnecting(false);
              setWaitingForHost(false);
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
              const isFreshJoin = !hasJoinedOnceRef.current;
              hasJoinedOnceRef.current = true;

              if (previousSelfId && previousSelfId !== msg.selfId) {
                for (const peerId of Array.from(peersRef.current.keys())) {
                  closePeerConnection(peerId);
                }
              }

              selfIdRef.current = msg.selfId;
              knownSelfIdsRef.current.add(msg.selfId);
              setSelfId(msg.selfId);
              // Reconcile any cached own messages sent under an earlier peerId in this same session
              setChatMessages((prev) => mergeChatMessages(prev, []));
              setApiToken(msg.apiToken ?? null);
              saveStoredSeatToken(roomCode, msg.seatToken);
              if (msg.hallTitle) {
                setResolvedHallTitle(msg.hallTitle);
              }
              for (const p of msg.participants) {
                if (typeof p.sessionEpoch === 'number') {
                  peerEpochsRef.current.set(p.id, p.sessionEpoch);
                }
              }
              setParticipants(msg.participants);
              setBreakoutRooms(msg.breakoutRooms);
              setPinnedParticipantId(msg.pinnedParticipantId);
              setWaitingRoomEnabled(msg.waitingRoomEnabled);
              setWaitingGuests(msg.waitingGuests);
              setRoomLocked(msg.roomLocked);
              setStudentChatEnabled(msg.studentChatEnabled);
              setBlackboardRestricted(msg.blackboardRestricted);
              if (msg.recordingState) {
                setRoomRecordingStatus({
                  state: msg.recordingState,
                  lecturerName: msg.participants.find((p) => p.isHost)?.name || 'Lecturer',
                  startedAt: msg.recordingStartedAt ?? null,
                  durationSec: msg.recordingDurationSec ?? 0,
                  notice:
                    msg.recordingState === 'recording'
                      ? 'This lecture is currently being recorded.'
                      : msg.recordingState === 'paused'
                      ? 'Lecture recording is currently paused.'
                      : null,
                });
              }
              if (typeof msg.sameNetworkCount === 'number') {
                setSameNetworkCount(msg.sameNetworkCount);
              }
              setTerminalReason(null);
              prevWaitingIdsRef.current = new Set(msg.waitingGuests.map((g) => g.id));
              setWaitingForHost(false);
              setStatus('connected');
              setIsReconnecting(false);

              const me = msg.participants.find((p) => p.id === msg.selfId);
              const joinedScopeId = me?.breakoutRoomId ?? 'main';
              pendingEnvelopesRef.current = {
                scopeId: joinedScopeId,
                chalk: msg.chalkHistory,
                chat: msg.chatHistory,
              };

              if (roomKeyRef.current) {
                const fp = await computeSafetyFingerprint(roomKeyRef.current);
                if (active) {
                  setSafetyFingerprint(fp);
                  persistSessionKeys();
                  await flushPendingEncryptedHistory(roomKeyRef.current);
                  flushPendingOutgoingMessages();
                }
              } else if (msg.participants.length === 1) {
                const freshKey = await generateRoomKey();
                roomKeyRef.current = freshKey;
                const fp = await computeSafetyFingerprint(freshKey);
                if (active) {
                  setSafetyFingerprint(fp);
                  persistSessionKeys();
                  await flushPendingEncryptedHistory(freshKey);
                  flushPendingOutgoingMessages();
                }
              } else {
                persistSessionKeys();
                // Retry E2EE key request automatically if keyholder hasn't wrapped within 1.4s
                window.setTimeout(async () => {
                  if (!active || roomKeyRef.current) return;
                  if (wsRef.current?.readyState === WebSocket.OPEN) {
                    sendWs({ type: 'e2ee:request-key' });
                  }
                  if (me?.isHost) {
                    window.setTimeout(async () => {
                      if (!active || roomKeyRef.current) return;
                      const freshKey = await generateRoomKey();
                      roomKeyRef.current = freshKey;
                      const fp = await computeSafetyFingerprint(freshKey);
                      if (active) {
                        setSafetyFingerprint(fp);
                        persistSessionKeys();
                        await flushPendingEncryptedHistory(freshKey);
                        flushPendingOutgoingMessages();
                      }
                    }, 1200);
                  }
                }, 1400);
              }

              // If reconnecting after a dropped WebSocket, repair any non-connected peer links cleanly
              if (!isFreshJoin) {
                for (const [peerId, pc] of peersRef.current.entries()) {
                  if (pc.connectionState !== 'connected') {
                    if (msg.selfId < peerId) {
                      if (typeof pc.restartIce === 'function') pc.restartIce();
                      if (pc.signalingState === 'stable') void runPeerNegotiation(peerId, pc);
                    } else {
                      sendWs({
                        type: 'webrtc:signal',
                        targetId: peerId,
                        signalType: 'renegotiate-request',
                        payload: { reason: 'ws-reconnected', freshPeer: false },
                      });
                    }
                  }
                }
              }
              break;
            }

            case 'room:state-sync': {
              setParticipants(msg.participants);
              setBreakoutRooms(msg.breakoutRooms);
              setPinnedParticipantId(msg.pinnedParticipantId);
              setWaitingRoomEnabled(msg.waitingRoomEnabled);
              setWaitingGuests(msg.waitingGuests);
              setRoomLocked(msg.roomLocked);
              setStudentChatEnabled(msg.studentChatEnabled);
              setBlackboardRestricted(msg.blackboardRestricted);
              break;
            }

            case 'user:joined': {
              if (typeof msg.participant.sessionEpoch === 'number') {
                peerEpochsRef.current.set(msg.participant.id, msg.participant.sessionEpoch);
              }
              setParticipants((prev) => {
                if (prev.some((p) => p.id === msg.participant.id)) {
                  return prev.map((p) => (p.id === msg.participant.id ? msg.participant : p));
                }
                return [...prev, msg.participant];
              });
              if (msg.participant.id !== selfIdRef.current) {
                pushEntranceNotice(msg.participant, 'joined');
              }
              break;
            }

            case 'user:left': {
              peerEpochsRef.current.delete(msg.participantId);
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
              const incoming = msg.participant;
              const prevEpoch = peerEpochsRef.current.get(incoming.id);
              const nextEpoch = incoming.sessionEpoch ?? 1;
              const epochChanged =
                incoming.id !== selfIdRef.current &&
                prevEpoch !== undefined &&
                prevEpoch !== nextEpoch;
              peerEpochsRef.current.set(incoming.id, nextEpoch);

              setParticipants((prev) => {
                const exists = prev.some((p) => p.id === incoming.id);
                if (!exists) return [...prev, incoming];
                return prev.map((p) => (p.id === incoming.id ? incoming : p));
              });

              if (epochChanged) {
                // Remote peer reloaded/resumed with a new runtime instance; rebuild stale PC cleanly
                closePeerConnection(incoming.id);
                if (
                  selfIdRef.current &&
                  selfIdRef.current < incoming.id &&
                  allowedPeerIdsRef.current.has(incoming.id)
                ) {
                  ensurePeerConnection(incoming.id, 'initiator');
                }
              } else if (incoming.id !== selfIdRef.current) {
                syncPeerMediaLink(incoming.id);
              }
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
                  persistSessionKeys();
                  await flushPendingEncryptedHistory(unwrapped);
                  flushPendingOutgoingMessages();
                }
              } catch {
                // Ignore unwrap error
              }
              break;
            }

            case 'webrtc:signal': {
              const fromId = msg.fromId;
              if (msg.signalType === 'renegotiate-request') {
                const reqPayload =
                  msg.payload && typeof msg.payload === 'object'
                    ? (msg.payload as {
                        freshPeer?: boolean;
                        iceRestart?: boolean;
                        reason?: string;
                      })
                    : {};
                void enqueuePeerSignal(fromId, async () => {
                  const existingPc = peersRef.current.get(fromId);
                  if (
                    reqPayload.freshPeer ||
                    !existingPc ||
                    existingPc.connectionState === 'failed' ||
                    existingPc.connectionState === 'closed' ||
                    existingPc.signalingState === 'closed'
                  ) {
                    closePeerConnection(fromId, { preserveRetryState: true });
                    ensurePeerConnection(fromId, 'initiator');
                  } else {
                    if (reqPayload.iceRestart && existingPc.signalingState === 'have-local-offer') {
                      await existingPc.setLocalDescription({ type: 'rollback' }).catch(() => {});
                    }
                    if (typeof existingPc.restartIce === 'function') {
                      existingPc.restartIce();
                    }
                    if (existingPc.signalingState === 'stable') {
                      makingOfferRef.current.set(fromId, true);
                      try {
                        if (reqPayload.iceRestart) {
                          const offer = await existingPc.createOffer({ iceRestart: true });
                          await existingPc.setLocalDescription(offer);
                        } else {
                          await existingPc.setLocalDescription();
                        }
                        if (existingPc.localDescription && peersRef.current.get(fromId) === existingPc) {
                          sendWs({
                            type: 'webrtc:signal',
                            targetId: fromId,
                            signalType: 'offer',
                            payload: existingPc.localDescription.toJSON(),
                          });
                        }
                        armPeerWatchdogRef.current(fromId, existingPc);
                      } finally {
                        makingOfferRef.current.set(fromId, false);
                        syncPeerMediaLink(fromId);
                      }
                    } else {
                      if (reqPayload.iceRestart) {
                        pendingIceRestartRef.current.add(fromId);
                      }
                      pendingNegotiationRef.current.add(fromId);
                    }
                  }
                });
                break;
              }

              void enqueuePeerSignal(fromId, async () => {
                if (msg.signalType === 'offer') {
                  const offerDesc = msg.payload as RTCSessionDescriptionInit;
                  const existingPc = peersRef.current.get(fromId);
                  const isFreshPc =
                    !existingPc ||
                    existingPc.connectionState === 'closed' ||
                    existingPc.connectionState === 'failed' ||
                    existingPc.signalingState === 'closed';
                  const pc = isFreshPc
                    ? ensurePeerConnection(fromId, 'answerer')
                    : existingPc;

                  const polite = (selfIdRef.current ?? '') < fromId;
                  const offerCollision =
                    makingOfferRef.current.get(fromId) || pc.signalingState !== 'stable';
                  if (offerCollision && !polite) {
                    ignoreOfferRef.current.add(fromId);
                    return;
                  }
                  ignoreOfferRef.current.delete(fromId);

                  try {
                    suppressNegotiationRef.current.add(fromId);
                    if (offerCollision && polite && pc.signalingState === 'have-local-offer') {
                      await pc.setLocalDescription({ type: 'rollback' });
                    }
                    await pc.setRemoteDescription(offerDesc);

                    // Bind local media onto remote-created transceivers before creating answer
                    const transceivers = pc.getTransceivers();
                    const audioT = transceivers.find(
                      (t) => t.receiver.track?.kind === 'audio' || t.sender.track?.kind === 'audio',
                    );
                    const videoT = transceivers.find(
                      (t) => t.receiver.track?.kind === 'video' || t.sender.track?.kind === 'video',
                    );
                    if (audioT) {
                      if (audioT.direction !== 'sendrecv') audioT.direction = 'sendrecv';
                      await audioT.sender
                        .replaceTrack(localAudioTrackRef.current ?? null)
                        .catch(() => {});
                    } else if (localAudioTrackRef.current) {
                      pc.addTrack(
                        localAudioTrackRef.current,
                        new MediaStream([localAudioTrackRef.current]),
                      );
                    }
                    if (videoT) {
                      if (videoT.direction !== 'sendrecv') videoT.direction = 'sendrecv';
                      await videoT.sender
                        .replaceTrack(activeOutgoingVideoTrackRef.current ?? null)
                        .catch(() => {});
                    } else if (activeOutgoingVideoTrackRef.current) {
                      pc.addTrack(
                        activeOutgoingVideoTrackRef.current,
                        new MediaStream([activeOutgoingVideoTrackRef.current]),
                      );
                    }

                    const buffered = pendingIceRef.current.get(fromId) ?? [];
                    pendingIceRef.current.delete(fromId);
                    for (const cand of buffered) {
                      await pc.addIceCandidate(cand).catch(() => {});
                    }

                    await pc.setLocalDescription();
                    if (pc.localDescription && peersRef.current.get(fromId) === pc) {
                      sendWs({
                        type: 'webrtc:signal',
                        targetId: fromId,
                        signalType: 'answer',
                        payload: pc.localDescription.toJSON(),
                      });
                    }
                  } catch {
                    // Transient offer race; watchdog will recover cleanly if stall persists
                  } finally {
                    suppressNegotiationRef.current.delete(fromId);
                    syncPeerMediaLink(fromId);
                  }
                } else if (msg.signalType === 'answer') {
                  const pc = peersRef.current.get(fromId);
                  if (!pc || pc.signalingState === 'closed') return;
                  const answerDesc = msg.payload as RTCSessionDescriptionInit;
                  try {
                    if (pc.signalingState === 'have-local-offer') {
                      ignoreOfferRef.current.delete(fromId);
                      await pc.setRemoteDescription(answerDesc);
                      const buffered = pendingIceRef.current.get(fromId) ?? [];
                      pendingIceRef.current.delete(fromId);
                      for (const cand of buffered) {
                        await pc.addIceCandidate(cand).catch(() => {});
                      }
                    }
                  } catch {
                    // Ignore transient answer race
                  } finally {
                    syncPeerMediaLink(fromId);
                  }
                } else if (msg.signalType === 'ice') {
                  if (ignoreOfferRef.current.has(fromId)) return;
                  const candidate = msg.payload as RTCIceCandidateInit;
                  if (!candidate) return;
                  const pc = peersRef.current.get(fromId);
                  if (pc && pc.remoteDescription && pc.signalingState !== 'closed') {
                    await pc.addIceCandidate(candidate).catch(() => {});
                  } else {
                    const queue = pendingIceRef.current.get(fromId) ?? [];
                    if (queue.length < 64) {
                      queue.push(candidate);
                      pendingIceRef.current.set(fromId, queue);
                    }
                  }
                }
              });
              break;
            }

            case 'chat:message': {
              const key = roomKeyRef.current;
              if (!key) break;
              try {
                const payload = await decryptJson<DecryptedChatPayload>(key, msg.envelope);
                let addedNew = false;
                setChatMessages((prev) => {
                  const existing = prev.find((m) => m.id === payload.id);
                  if (!existing) {
                    addedNew = true;
                  } else if (existing.deliveryStatus !== 'pending') {
                    return prev;
                  }
                  return mergeChatMessages(prev, [
                    { ...payload, scopeId: msg.scopeId, deliveryStatus: 'sent' },
                  ]);
                });
                persistRoomEnvelopesIncremental([
                  {
                    id: payload.id,
                    scopeId: msg.scopeId,
                    senderId: payload.senderId,
                    timestamp: payload.timestamp,
                    envelope: msg.envelope,
                  },
                ]);
                if (
                  addedNew &&
                  payload.senderId !== selfIdRef.current &&
                  !knownSelfIdsRef.current.has(payload.senderId) &&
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
                  next.set(partnerId, [
                    ...existing,
                    { ...payload, partnerId, deliveryStatus: 'sent' as const },
                  ]);
                  void persistDmVaultSnapshot(next);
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

            case 'caption:event': {
              const key = roomKeyRef.current;
              if (!key) break;
              try {
                const payload = await decryptJson<DecryptedCaptionPayload>(key, msg.envelope);
                const entry: CaptionEntry = { ...payload, scopeId: msg.scopeId };
                setCaptions((prev) => {
                  const idx = prev.findIndex((c) => c.id === entry.id);
                  if (idx >= 0) {
                    const next = [...prev];
                    next[idx] = entry;
                    return next.slice(-24);
                  }
                  return [...prev.slice(-23), entry];
                });
              } catch {
                // Ignore undecryptable caption envelope
              }
              break;
            }

            case 'room:same-network': {
              setSameNetworkCount(msg.sameNetworkCount);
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

            case 'room:api-token': {
              setApiToken(msg.apiToken);
              saveStoredSeatToken(roomCode, msg.seatToken);
              break;
            }

            case 'recording:status': {
              setRoomRecordingStatus({
                state: msg.state,
                lecturerName: msg.lecturerName,
                startedAt: msg.startedAt,
                durationSec: msg.durationSec,
                notice: msg.notice ?? null,
              });
              if (msg.notice) {
                setRecallBanner(msg.notice);
                window.setTimeout(() => setRecallBanner(null), 5000);
              }
              break;
            }

            case 'attendance:updated': {
              setAttendanceUpdatedTick((t) => t + 1);
              break;
            }
          }
        };

        socket.onerror = () => {
          // Wait for onclose to schedule non-destructive reconnect
        };

        socket.onclose = (closeEvt) => {
          if (pingTimer !== null) {
            window.clearInterval(pingTimer);
            pingTimer = null;
          }
          if (wsRef.current === socket) {
            wsRef.current = null;
          }
          if (closeEvt.code === 4009) {
            fatalError = true;
            setIsReconnecting(false);
            for (const peerId of Array.from(peersRef.current.keys())) {
              closePeerConnection(peerId);
            }
            setTerminalReason('superseded');
            setStatus('error');
            setErrorMessage(
              (prev) =>
                prev ?? 'This classroom session was opened in another tab or window.',
            );
            return;
          }
          if (closeEvt.code === 4000 || closeEvt.code === 4003) {
            fatalError = true;
            setIsReconnecting(false);
            return;
          }
          scheduleReconnect();
        };
      } catch {
        if (!active) return;
        setStatus('error');
        setErrorMessage('Web Crypto E2EE initialization failed in this browser.');
      }
    }

    const reconcileForegroundSession = () => {
      if (!active || intentionalLeaveRef.current || fatalError) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

      // Restart or signal recovery for broken WebRTC peer connections without touching healthy streams
      for (const [peerId, pc] of peersRef.current.entries()) {
        if (
          pc.iceConnectionState === 'disconnected' ||
          pc.iceConnectionState === 'failed' ||
          pc.connectionState === 'disconnected' ||
          pc.connectionState === 'failed'
        ) {
          retryCountsRef.current.set(peerId, 0);
          failedPeersRef.current.delete(peerId);
          if ((selfIdRef.current ?? '') < peerId) {
            if (typeof pc.restartIce === 'function') pc.restartIce();
            if (pc.signalingState === 'stable') void runPeerNegotiation(peerId, pc);
          } else {
            sendWs({
              type: 'webrtc:signal',
              targetId: peerId,
              signalType: 'renegotiate-request',
              payload: { reason: 'foreground-resume', freshPeer: pc.connectionState === 'failed' },
            });
          }
          syncPeerMediaLink(peerId);
        }
      }

      const currentWs = wsRef.current;
      if (!currentWs || currentWs.readyState === WebSocket.CLOSED || currentWs.readyState === WebSocket.CLOSING) {
        if (reconnectTimer !== null) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        retryAttempt = 0;
        setIsReconnecting(true);
        void openSocket();
        return;
      }

      // Probe an open WebSocket on return from background to catch mobile OS-frozen sockets promptly
      if (currentWs.readyState === WebSocket.OPEN) {
        const probeSentAt = Date.now();
        try {
          currentWs.send(JSON.stringify({ type: 'ping' }));
        } catch {
          currentWs.close();
          return;
        }
        if (zombieProbeTimer !== null) window.clearTimeout(zombieProbeTimer);
        zombieProbeTimer = window.setTimeout(() => {
          zombieProbeTimer = null;
          if (!active || intentionalLeaveRef.current || fatalError) return;
          if (wsRef.current === currentWs && lastPongAt < probeSentAt) {
            setIsReconnecting(true);
            try {
              currentWs.close();
            } catch {
              // Ignore
            }
          }
        }, 3500);
      }
    };

    const handleVisibilityResume = () => {
      if (document.visibilityState === 'visible') {
        reconcileForegroundSession();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityResume);
    window.addEventListener('focus', reconcileForegroundSession);
    window.addEventListener('pageshow', reconcileForegroundSession);

    void openSocket();

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibilityResume);
      window.removeEventListener('focus', reconcileForegroundSession);
      window.removeEventListener('pageshow', reconcileForegroundSession);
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
    runPeerNegotiation,
    enqueuePeerSignal,
    syncPeerMediaLink,
    pushEntranceNotice,
    applyChalkEvent,
    flushPendingEncryptedHistory,
    flushPendingOutgoingMessages,
    mergeChatMessages,
    persistDmVaultSnapshot,
    persistRoomEnvelopesIncremental,
    persistSessionKeys,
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
    let overlapFeedbackTicks = 0;

    const timer = window.setInterval(() => {
      let loudestId: string | null = null;
      let loudestLevel = 16; // minimum noise threshold
      let localLevel = 0;
      let loudestRemoteLevel = 0;

      for (const [id, { analyser }] of analysers.entries()) {
        analyser.getByteFrequencyData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i];
        const avg = sum / buf.length;
        if (id === selfId) {
          localLevel = avg;
        } else if (avg > loudestRemoteLevel) {
          loudestRemoteLevel = avg;
        }
        if (avg > loudestLevel) {
          loudestLevel = avg;
          loudestId = id;
        }
      }
      if (loudestId) {
        setActiveSpeakerId(loudestId);
      }

      // Correlate sustained overlap between unmuted local mic & remote audio playback
      // to detect acoustic speaker-to-mic feedback loops without auto-muting anyone.
      const hasSimultaneousLoop = localLevel > 36 && loudestRemoteLevel > 36;
      if (hasSimultaneousLoop) {
        overlapFeedbackTicks += 1;
      } else {
        overlapFeedbackTicks = Math.max(0, overlapFeedbackTicks - 1);
      }

      if (overlapFeedbackTicks >= 6 && Date.now() > echoDismissedUntil) {
        overlapFeedbackTicks = 0;
        setEchoWarning((prev) =>
          prev?.kind === 'acoustic-loop'
            ? prev
            : {
                id: `echo-${Date.now()}`,
                kind: 'acoustic-loop',
                title: 'Possible audio echo detected',
                message:
                  'Your microphone is picking up classroom speaker sound, which can cause echo for participants.',
                suggestion:
                  'Plug in headphones, lower speaker volume, or mute your mic when listening.',
              },
        );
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
  }, [remoteStreams, localAudioTrack, selfId, echoDismissedUntil]);

  // Warn gently if multiple unmuted devices appear on the same room/network without auto-muting
  useEffect(() => {
    if (Date.now() < echoDismissedUntil) return;
    const unmutedInScope = participants.filter(
      (p) => (p.breakoutRoomId ?? 'main') === currentScopeId && p.micOn,
    );
    if (
      sameNetworkCount > 1 &&
      Boolean(selfParticipant?.micOn) &&
      unmutedInScope.length >= 2
    ) {
      setEchoWarning((prev) =>
        prev
          ? prev
          : {
              id: `same-room-${Date.now()}`,
              kind: 'same-room',
              title: 'Multiple devices on the same network',
              message:
                'Another participant may be in the same room with their microphone active, which can create echo.',
              suggestion:
                'Use headphones or keep only one device unmuted in the room. Open Audio Check to verify.',
            },
      );
    } else {
      setEchoWarning((prev) => (prev?.kind === 'same-room' ? null : prev));
    }
  }, [sameNetworkCount, participants, currentScopeId, selfParticipant?.micOn, echoDismissedUntil]);

  const updateMediaState = useCallback(
    (
      micOn: boolean,
      camOn: boolean,
      screenSharing: boolean,
      filter: CameraFilterId,
      nextAvatarUrl?: string | null,
    ) => {
      latestMediaRef.current = { micOn, camOn, screenSharing, filter };
      if (nextAvatarUrl !== undefined) {
        avatarUrlRef.current = sanitizeAvatarDataUrl(nextAvatarUrl);
      }
      sendWs({
        type: 'media:state',
        micOn,
        camOn,
        screenSharing,
        filter,
        ...(nextAvatarUrl !== undefined ? { avatarUrl: avatarUrlRef.current } : {}),
      });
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
      const senderId = me?.id ?? selfIdRef.current;
      const senderName = me?.name ?? userName;
      if (!trimmed || !key || !senderId) return;

      const scopeId = me?.breakoutRoomId ?? 'main';
      const payload: DecryptedChatPayload = {
        id: crypto.randomUUID(),
        senderId,
        senderName,
        text: trimmed.slice(0, 800),
        timestamp: Date.now(),
      };
      const envelope = await encryptJson(key, payload);
      const isSocketOpen =
        wsRef.current?.readyState === WebSocket.OPEN && statusRef.current === 'connected';

      if (isSocketOpen) {
        setChatMessages((prev) =>
          mergeChatMessages(prev, [{ ...payload, scopeId, deliveryStatus: 'sent' }]),
        );
        persistRoomEnvelopesIncremental([
          {
            id: payload.id,
            scopeId,
            senderId: payload.senderId,
            timestamp: payload.timestamp,
            envelope,
          },
        ]);
        sendWs({
          type: 'chat:send',
          scopeId,
          envelope,
        });
        return;
      }

      // Briefly disconnected or reconnecting: queue encrypted envelope and surface immediately in sidebar
      const queuedItem: PersistedQueuedOutgoingMessage = {
        id: payload.id,
        scopeId,
        timestamp: payload.timestamp,
        envelope,
      };
      pendingOutgoingChatRef.current = [...pendingOutgoingChatRef.current, queuedItem];
      setChatMessages((prev) =>
        mergeChatMessages(prev, [{ ...payload, scopeId, deliveryStatus: 'pending' }]),
      );
      void patchE2eeSessionSnapshot(roomCode, chatOwnerIdRef.current, () => ({
        queuedOutgoing: pendingOutgoingChatRef.current,
      }));
    },
    [mergeChatMessages, persistRoomEnvelopesIncremental, roomCode, sendWs, userName],
  );

  const sendDirectMessage = useCallback(
    async (recipientId: string, text: string) => {
      const trimmed = text.trim();
      const identity = identityKeysRef.current;
      const me = participantsRef.current.find((p) => p.id === selfIdRef.current);
      const senderId = me?.id ?? selfIdRef.current;
      const senderName = me?.name ?? userName;
      const recipient = participantsRef.current.find((p) => p.id === recipientId);
      if (!trimmed || !identity || !senderId || !recipient || !recipient.publicKeyJwk) return;
      if (recipient.id === senderId) return;

      const payload: DecryptedDirectMessagePayload = {
        id: crypto.randomUUID(),
        senderId,
        senderName,
        recipientId: recipient.id,
        text: trimmed.slice(0, 800),
        timestamp: Date.now(),
      };
      const envelope = await encryptForPeer(identity.privateKey, recipient.publicKeyJwk, payload);
      const isSocketOpen =
        wsRef.current?.readyState === WebSocket.OPEN && statusRef.current === 'connected';

      setDirectMessages((prev) => {
        const next = new Map(prev);
        const existing = next.get(recipient.id) ?? [];
        next.set(recipient.id, [
          ...existing,
          {
            ...payload,
            partnerId: recipient.id,
            deliveryStatus: isSocketOpen ? ('sent' as const) : ('pending' as const),
          },
        ]);
        void persistDmVaultSnapshot(next);
        return next;
      });

      if (isSocketOpen) {
        sendWs({
          type: 'dm:send',
          recipientId: recipient.id,
          envelope,
        });
      } else {
        pendingOutgoingDmRef.current = [
          ...pendingOutgoingDmRef.current,
          { id: payload.id, recipientId: recipient.id, envelope },
        ];
      }
    },
    [persistDmVaultSnapshot, sendWs, userName],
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

  const sendCaption = useCallback(
    async (id: string, text: string, isFinal: boolean, language: string) => {
      const cleanText = text.trim();
      const me = participantsRef.current.find((p) => p.id === selfIdRef.current);
      if (!cleanText || !me) return;

      const payload: DecryptedCaptionPayload = {
        id,
        senderId: me.id,
        senderName: me.name,
        text: cleanText.slice(0, 400),
        isFinal,
        language,
        timestamp: Date.now(),
      };
      const scopeId = me.breakoutRoomId ?? 'main';

      // Update local captions immediately so presenter sees their own live captions even in solo/practice halls
      const entry: CaptionEntry = { ...payload, scopeId };
      setCaptions((prev) => {
        const idx = prev.findIndex((c) => c.id === entry.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = entry;
          return next.slice(-24);
        }
        return [...prev.slice(-23), entry];
      });

      const key = roomKeyRef.current;
      if (!key) return;
      const envelope = await encryptJson(key, payload);
      sendWs({
        type: 'caption:send',
        scopeId,
        envelope,
      });
    },
    [sendWs],
  );

  const dismissEchoWarning = useCallback(() => {
    setEchoWarning(null);
    setEchoDismissedUntil(Date.now() + 90_000);
  }, []);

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

  const setParticipantAttendancePermissions = useCallback(
    (participantId: string, permissions: AttendancePermissionSet) => {
      sendWs({ type: 'host:set-attendance-permissions', participantId, permissions });
    },
    [sendWs],
  );

  const broadcastRecordingState = useCallback(
    (state: 'recording' | 'paused' | 'stopped', startedAt?: number, durationSec?: number) => {
      sendWs({ type: 'host:recording-state', state, startedAt, durationSec });
    },
    [sendWs],
  );

  const endSessionForEveryone = useCallback(() => {
    intentionalLeaveRef.current = true;
    clearStoredSeatToken(roomCode);
    void persistChatVault(chatMessagesRef.current);
    sendWs({ type: 'host:end-session' });
  }, [persistChatVault, roomCode, sendWs]);

  const leaveSession = useCallback(() => {
    intentionalLeaveRef.current = true;
    clearStoredSeatToken(roomCode);
    void persistChatVault(chatMessagesRef.current);
    sendWs({ type: 'room:leave' });
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    onLeave();
  }, [onLeave, persistChatVault, roomCode, sendWs]);

  return {
    status,
    waitingForHost,
    isReconnecting,
    errorMessage,
    terminalReason,
    selfId,
    apiToken,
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
    peerMediaLinks,
    retryPeerMedia,
    restartPeerIce,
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
    setParticipantAttendancePermissions,
    broadcastRecordingState,
    roomRecordingStatus,
    attendanceUpdatedTick,
    endSessionForEveryone,
    leaveSession,
    captions,
    sendCaption,
    sameNetworkCount,
    echoWarning,
    dismissEchoWarning,
  };
}
