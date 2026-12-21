import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { GoogleGenAI } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import {
  buildThirdPartyOAuthUrl,
  deleteFromGoogleDrive,
  deleteFromThirdPartyCloud,
  exchangeThirdPartyOAuthCode,
  getCloudProviderAvailability,
  uploadRecordingToDropbox,
  uploadRecordingToGoogleDrive,
  uploadRecordingToOneDrive,
} from './server/cloud.ts';
import {
  addManualAttendanceEntry,
  createAttendanceSession,
  createAuditEntry,
  createRecordingRecord,
  deleteRecordingFromArchive,
  editAttendanceEntry,
  finalizeRecordingUpload,
  getAttendanceSessionById,
  getRecordingById,
  listAttendanceSessionsForRoom,
  listRoomRecordings,
  loadPersistentStores,
  RECORDINGS_DIR,
  removeAttendanceEntry,
  runStorageRetentionCleanup,
  SAFE_ID_REGEX,
  safeResolveUnder,
  saveRecordingChunk,
  submitStudentAttendance,
  toPublicRecording,
  updateAttendanceSessionStatus,
  updateRecordingMetadata,
} from './server/storage.ts';
import {
  buildVelvetSystemPrompt,
  matchLocalVelvetAnswer,
  sanitizeAssistantContext,
  VELVET_KNOWLEDGE_REVISION,
} from './src/data/platformDocs.ts';
import {
  AssistantScreenContext,
  AttendancePermissionSet,
  BreakoutRoom,
  CameraFilterId,
  ClientWsMessage,
  EncryptedEnvelope,
  MAX_ROOM_CAPACITY,
  Participant,
  PublicHallListing,
  ServerWsMessage,
  WaitingGuest,
} from './src/types/classroom.ts';

interface ConnectedPeer {
  participant: Participant;
  ws: WebSocket;
  missedPongs: number;
  clientId: string;
  instanceId: string;
  networkHash: string;
}

interface WaitingPeer {
  guest: WaitingGuest;
  publicKeyJwk: JsonWebKey | null;
  ws: WebSocket;
  missedPongs: number;
  clientId: string;
  networkHash: string;
  onAdmitted: (peerId: string) => void;
}

interface RoomState {
  code: string;
  title: string;
  isPublic: boolean;
  hostName: string;
  hostAffiliation: string;
  createdAt: number;
  hostClientId: string;
  reservedByClientId: string;
  reservedExpiresAt: number;
  cohostClientIds: Set<string>;
  attendancePermissions: Map<string, AttendancePermissionSet>;
  admittedClientIds: Set<string>;
  bannedClientIds: Set<string>;
  blackboardOverrides: Map<string, boolean>;
  recordingState: 'idle' | 'recording' | 'paused';
  recordingStartedAt: number | null;
  recordingDurationSec: number;
  emptyRoomTimer: ReturnType<typeof setTimeout> | null;
  reconnectGraceTimers: Map<string, ReturnType<typeof setTimeout>>;
  peers: Map<string, ConnectedPeer>;
  waitingPeers: Map<string, WaitingPeer>;
  waitingRoomEnabled: boolean;
  roomLocked: boolean;
  studentChatEnabled: boolean;
  blackboardRestricted: boolean;
  pinnedParticipantId: string | null;
  breakoutRooms: BreakoutRoom[];
  chalkHistory: Map<string, EncryptedEnvelope[]>;
  chatHistory: Map<string, { senderId: string; envelope: EncryptedEnvelope }[]>;
}

const PORT = 3000;
const ROOM_CODE_REGEX = /^[a-z0-9-]{3,24}$/;
const VALID_FILTERS = new Set<CameraFilterId>([
  'natural',
  'super8',
  'polaroid74',
  'crt_noir',
  'porcelain_glow',
  'rose_quartz',
  'golden_hour',
  'velvet_bloom',
]);
const EMPTY_ROOM_GRACE_MS = 180 * 1000;
const RESERVE_ROOM_TTL_MS = 30 * 60 * 1000;
const RECONNECT_GRACE_MS = 30 * 1000;
const GATE_SECRET =
  process.env.SECURITY_GATE_SECRET || crypto.randomBytes(32).toString('hex');
const CHALLENGE_DIFFICULTY = 3; // Leading '000' hex nibbles (~4k SHA-256 iterations)
const CHALLENGE_TTL_MS = 15 * 60 * 1000;
const PASS_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

const rooms = new Map<string, RoomState>();
const consumedChallenges = new Map<string, number>();
const supersededSockets = new WeakSet<WebSocket>();

function signData(payload: string): string {
  return crypto.createHmac('sha256', GATE_SECRET).update(payload).digest('hex');
}

function constantTimeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function issuePassToken(): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + PASS_TOKEN_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({ id: crypto.randomUUID(), exp: expiresAt }),
    'utf8',
  ).toString('base64url');
  const sig = signData(`pass:${payload}`);
  return { token: `${payload}.${sig}`, expiresAt };
}

interface RoomApiClaims {
  roomCode: string;
  clientId: string;
  peerId: string;
  name: string;
  isHost: boolean;
  isCohost: boolean;
  attendancePerms: AttendancePermissionSet;
  exp: number;
}

const DEFAULT_ATTENDANCE_PERMS: AttendancePermissionSet = {
  viewAttendance: false,
  downloadReports: false,
  manageAttendance: false,
};

function getParticipantAttendancePerms(
  room: RoomState,
  clientId: string,
  isHost: boolean,
  isCohost: boolean,
): AttendancePermissionSet {
  if (isHost) {
    return { viewAttendance: true, downloadReports: true, manageAttendance: true };
  }
  if (!isCohost) return { ...DEFAULT_ATTENDANCE_PERMS };
  return room.attendancePermissions.get(clientId) ?? { ...DEFAULT_ATTENDANCE_PERMS };
}

function issueRoomApiToken(
  room: RoomState,
  peerId: string,
  clientId: string,
  participant: Participant,
): string {
  const claims: RoomApiClaims = {
    roomCode: room.code,
    clientId,
    peerId,
    name: participant.name,
    isHost: participant.isHost,
    isCohost: Boolean(participant.isCohost),
    attendancePerms: getParticipantAttendancePerms(
      room,
      clientId,
      participant.isHost,
      Boolean(participant.isCohost),
    ),
    exp: Date.now() + PASS_TOKEN_TTL_MS,
  };
  const payload = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sig = signData(`room-api:${payload}`);
  return `${payload}.${sig}`;
}

function verifyRoomApiToken(token: unknown): RoomApiClaims | null {
  if (typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payload || !sig) return null;
  const expected = signData(`room-api:${payload}`);
  if (!constantTimeMatch(sig, expected)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as Partial<RoomApiClaims>;
    if (
      typeof parsed.roomCode === 'string' &&
      typeof parsed.clientId === 'string' &&
      typeof parsed.exp === 'number' &&
      parsed.exp > Date.now()
    ) {
      return {
        roomCode: parsed.roomCode,
        clientId: parsed.clientId,
        peerId: typeof parsed.peerId === 'string' ? parsed.peerId : '',
        name: typeof parsed.name === 'string' ? parsed.name : 'Scholar',
        isHost: Boolean(parsed.isHost),
        isCohost: Boolean(parsed.isCohost),
        attendancePerms: parsed.attendancePerms ?? { ...DEFAULT_ATTENDANCE_PERMS },
        exp: parsed.exp,
      };
    }
    return null;
  } catch {
    return null;
  }
}

const MEDIA_TOKEN_TTL_MS = 15 * 60 * 1000;

interface SeatTokenClaims {
  purpose: 'seat';
  roomCode: string;
  clientId: string;
  isHost: boolean;
  exp: number;
}

function issueSeatToken(roomCode: string, clientId: string, isHost: boolean): string {
  const claims: SeatTokenClaims = {
    purpose: 'seat',
    roomCode,
    clientId,
    isHost,
    exp: Date.now() + PASS_TOKEN_TTL_MS,
  };
  const payload = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sig = signData(`seat:${payload}`);
  return `${payload}.${sig}`;
}

function verifySeatToken(
  token: unknown,
  expectedRoomCode: string,
  expectedClientId: string,
): SeatTokenClaims | null {
  if (typeof token !== 'string' || !expectedRoomCode || !expectedClientId) return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payload || !sig) return null;
  const expected = signData(`seat:${payload}`);
  if (!constantTimeMatch(sig, expected)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as Partial<SeatTokenClaims>;
    if (
      parsed.purpose === 'seat' &&
      parsed.roomCode === expectedRoomCode &&
      parsed.clientId === expectedClientId &&
      typeof parsed.exp === 'number' &&
      parsed.exp > Date.now()
    ) {
      return {
        purpose: 'seat',
        roomCode: parsed.roomCode,
        clientId: parsed.clientId,
        isHost: Boolean(parsed.isHost),
        exp: parsed.exp,
      };
    }
    return null;
  } catch {
    return null;
  }
}

interface MediaPlaybackClaims {
  purpose: 'recording-media';
  recordingId: string;
  roomCode: string;
  isHost: boolean;
  exp: number;
}

function issueMediaPlaybackToken(recordingId: string, claims: RoomApiClaims): string {
  const mediaClaims: MediaPlaybackClaims = {
    purpose: 'recording-media',
    recordingId,
    roomCode: claims.roomCode,
    isHost: claims.isHost,
    exp: Date.now() + MEDIA_TOKEN_TTL_MS,
  };
  const payload = Buffer.from(JSON.stringify(mediaClaims), 'utf8').toString('base64url');
  const sig = signData(`media:${payload}`);
  return `${payload}.${sig}`;
}

function verifyMediaPlaybackToken(
  token: unknown,
  expectedRecordingId: string,
): MediaPlaybackClaims | null {
  if (typeof token !== 'string' || !expectedRecordingId) return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payload || !sig) return null;
  const expected = signData(`media:${payload}`);
  if (!constantTimeMatch(sig, expected)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as Partial<MediaPlaybackClaims>;
    if (
      parsed.purpose === 'recording-media' &&
      parsed.recordingId === expectedRecordingId &&
      typeof parsed.roomCode === 'string' &&
      typeof parsed.exp === 'number' &&
      parsed.exp > Date.now()
    ) {
      return {
        purpose: 'recording-media',
        recordingId: parsed.recordingId,
        roomCode: parsed.roomCode,
        isHost: Boolean(parsed.isHost),
        exp: parsed.exp,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function extractRoomClaims(req: express.Request): RoomApiClaims | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const claims = verifyRoomApiToken(authHeader.slice(7).trim());
    if (claims) return claims;
  }
  return null;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const rateLimitStores = new Map<string, RateBucket>();
const wsConnectionsPerIp = new Map<string, number>();

function getClientIp(req: http.IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  const firstFwd = Array.isArray(fwd)
    ? fwd[0]
    : typeof fwd === 'string'
    ? fwd.split(',')[0]
    : '';
  return (firstFwd || req.socket.remoteAddress || 'unknown').trim().slice(0, 80);
}

function createRateLimiter(options: {
  keyPrefix: string;
  windowMs: number;
  max: number;
}): express.RequestHandler {
  return (req, res, next) => {
    const now = Date.now();
    if (rateLimitStores.size > 10000) {
      for (const [k, entry] of rateLimitStores.entries()) {
        if (entry.resetAt <= now) rateLimitStores.delete(k);
      }
      if (rateLimitStores.size > 10000) rateLimitStores.clear();
    }
    const key = `${options.keyPrefix}:${getClientIp(req)}`;
    const existing = rateLimitStores.get(key);
    if (!existing || existing.resetAt <= now) {
      rateLimitStores.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }
    existing.count += 1;
    if (existing.count > options.max) {
      res.setHeader(
        'Retry-After',
        String(Math.max(1, Math.ceil((existing.resetAt - now) / 1000))),
      );
      res.status(429).json({
        error: 'Too many requests in a short window. Please wait a few seconds and try again.',
      });
      return;
    }
    next();
  };
}

function verifyPassToken(token: unknown): boolean {
  if (typeof token !== 'string') return false;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return false;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payload || !sig) return false;
  const expected = signData(`pass:${payload}`);
  if (!constantTimeMatch(sig, expected)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      exp?: number;
    };
    return typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, ' ').slice(0, 40);
}

function makeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'OE';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function isValidEnvelope(env: unknown): env is EncryptedEnvelope {
  if (!env || typeof env !== 'object') return false;
  const candidate = env as Record<string, unknown>;
  return (
    typeof candidate.iv === 'string' &&
    candidate.iv.length > 0 &&
    candidate.iv.length <= 128 &&
    typeof candidate.ciphertext === 'string' &&
    candidate.ciphertext.length > 0 &&
    candidate.ciphertext.length <= 65536
  );
}

function sanitizeShortField(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, ' ').slice(0, maxLen);
}

const MAX_AVATAR_DATA_URL_LENGTH = 36000;
const SAFE_AVATAR_DATA_URL_REGEX =
  /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;

function sanitizeAvatarDataUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_AVATAR_DATA_URL_LENGTH) return null;
  if (!SAFE_AVATAR_DATA_URL_REGEX.test(trimmed)) return null;
  return trimmed;
}

function getOrCreateRoom(code: string): RoomState {
  let room = rooms.get(code);
  if (!room) {
    room = {
      code,
      title: 'Main Hall',
      isPublic: false,
      hostName: '',
      hostAffiliation: '',
      createdAt: Date.now(),
      hostClientId: '',
      reservedByClientId: '',
      reservedExpiresAt: 0,
      cohostClientIds: new Set(),
      attendancePermissions: new Map(),
      admittedClientIds: new Set(),
      bannedClientIds: new Set(),
      blackboardOverrides: new Map(),
      recordingState: 'idle',
      recordingStartedAt: null,
      recordingDurationSec: 0,
      emptyRoomTimer: null,
      reconnectGraceTimers: new Map(),
      peers: new Map(),
      waitingPeers: new Map(),
      waitingRoomEnabled: false,
      roomLocked: false,
      studentChatEnabled: true,
      blackboardRestricted: false,
      pinnedParticipantId: null,
      breakoutRooms: [],
      chalkHistory: new Map([['main', []]]),
      chatHistory: new Map([['main', []]]),
    };
    rooms.set(code, room);
  } else if (room.emptyRoomTimer) {
    clearTimeout(room.emptyRoomTimer);
    room.emptyRoomTimer = null;
  }
  return room;
}

function computeCanUseBlackboard(
  room: RoomState,
  clientId: string,
  isHost: boolean,
  isCohost: boolean,
): boolean {
  if (isHost || isCohost) return true;
  if (room.blackboardOverrides.has(clientId)) {
    return Boolean(room.blackboardOverrides.get(clientId));
  }
  return !room.blackboardRestricted;
}

function sendToPeer(ws: WebSocket, message: ServerWsMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(message));
  }
}

function broadcastRoom(room: RoomState, message: ServerWsMessage, excludeId?: string): void {
  const encoded = JSON.stringify(message);
  for (const [peerId, peer] of room.peers.entries()) {
    if (peerId !== excludeId && peer.ws.readyState === WebSocket.OPEN) {
      peer.ws.send(encoded);
    }
  }
}

function broadcastScope(
  room: RoomState,
  scopeId: string,
  message: ServerWsMessage,
  excludeId?: string,
): void {
  const encoded = JSON.stringify(message);
  for (const [peerId, peer] of room.peers.entries()) {
    const peerScope = peer.participant.breakoutRoomId ?? 'main';
    if (peerScope === scopeId && peerId !== excludeId && peer.ws.readyState === WebSocket.OPEN) {
      peer.ws.send(encoded);
    }
  }
}

function listParticipants(room: RoomState): Participant[] {
  return Array.from(room.peers.values()).map((p) => p.participant);
}

function listWaitingGuests(room: RoomState): WaitingGuest[] {
  return Array.from(room.waitingPeers.values()).map((w) => w.guest);
}

function canManageWaitingRoom(participant: Participant): boolean {
  return participant.isHost || Boolean(participant.isCohost);
}

function broadcastWaitingRoomState(room: RoomState): void {
  const guests = listWaitingGuests(room);
  for (const peer of room.peers.values()) {
    sendToPeer(peer.ws, {
      type: 'waiting-room:updated',
      waitingRoomEnabled: room.waitingRoomEnabled,
      waitingGuests: canManageWaitingRoom(peer.participant) ? guests : [],
    });
  }
}

function getRequestNetworkHash(req: http.IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  const firstFwd = Array.isArray(fwd) ? fwd[0] : typeof fwd === 'string' ? fwd.split(',')[0] : '';
  const rawAddr = (firstFwd || req.socket.remoteAddress || 'unknown').trim();
  return crypto.createHmac('sha256', GATE_SECRET).update(rawAddr).digest('hex').slice(0, 16);
}

function broadcastSameNetworkCounts(room: RoomState): void {
  const counts = new Map<string, number>();
  for (const peer of room.peers.values()) {
    counts.set(peer.networkHash, (counts.get(peer.networkHash) ?? 0) + 1);
  }
  for (const peer of room.peers.values()) {
    sendToPeer(peer.ws, {
      type: 'room:same-network',
      sameNetworkCount: counts.get(peer.networkHash) ?? 1,
    });
  }
}

function clearPeerReconnectGrace(room: RoomState, peerId: string): void {
  const existing = room.reconnectGraceTimers.get(peerId);
  if (existing) {
    clearTimeout(existing);
    room.reconnectGraceTimers.delete(peerId);
  }
}

function requestRoomKeyWrapForPeer(
  room: RoomState,
  peerId: string,
  publicKeyJwk: JsonWebKey | null,
): void {
  if (!publicKeyJwk) return;
  const existingPeers = Array.from(room.peers.values()).filter(
    (p) =>
      p.participant.id !== peerId &&
      p.participant.publicKeyJwk &&
      p.participant.presenceState !== 'reconnecting' &&
      p.ws.readyState === WebSocket.OPEN,
  );
  const keyHolder =
    existingPeers.find((p) => p.participant.isHost) ??
    existingPeers.find((p) => p.participant.isCohost) ??
    existingPeers[0];
  if (keyHolder) {
    sendToPeer(keyHolder.ws, {
      type: 'e2ee:request-key',
      requesterId: peerId,
      requesterPublicKeyJwk: publicKeyJwk,
    });
  }
}

function admitPeerIntoRoom(
  room: RoomState,
  peerId: string,
  participant: Participant,
  ws: WebSocket,
  missedPongs: number,
  clientId: string,
  instanceId: string,
  networkHash: string,
): void {
  if (room.emptyRoomTimer) {
    clearTimeout(room.emptyRoomTimer);
    room.emptyRoomTimer = null;
  }
  clearPeerReconnectGrace(room, peerId);
  participant.presenceState = 'connected';
  participant.lastSeenAt = Date.now();
  participant.sessionEpoch = participant.sessionEpoch ?? 1;

  room.admittedClientIds.add(clientId);
  room.peers.set(peerId, {
    participant,
    ws,
    missedPongs,
    clientId,
    instanceId,
    networkHash,
  });

  let sameNetworkCount = 0;
  for (const p of room.peers.values()) {
    if (p.networkHash === networkHash) sameNetworkCount += 1;
  }

  const scopeId = participant.breakoutRoomId ?? 'main';
  const apiToken = issueRoomApiToken(room, peerId, clientId, participant);
  const seatToken = issueSeatToken(room.code, clientId, participant.isHost);
  sendToPeer(ws, {
    type: 'room:joined',
    selfId: peerId,
    apiToken,
    seatToken,
    roomCode: room.code,
    hallTitle: room.title,
    isPublic: room.isPublic,
    maxCapacity: MAX_ROOM_CAPACITY,
    sameNetworkCount,
    recordingState: room.recordingState,
    recordingStartedAt: room.recordingStartedAt,
    recordingDurationSec: room.recordingDurationSec,
    participants: listParticipants(room),
    breakoutRooms: room.breakoutRooms,
    pinnedParticipantId: room.pinnedParticipantId,
    waitingRoomEnabled: room.waitingRoomEnabled,
    waitingGuests: canManageWaitingRoom(participant) ? listWaitingGuests(room) : [],
    roomLocked: room.roomLocked,
    studentChatEnabled: room.studentChatEnabled,
    blackboardRestricted: room.blackboardRestricted,
    chalkHistory: room.chalkHistory.get(scopeId) ?? [],
    chatHistory: room.chatHistory.get(scopeId) ?? [],
  });

  broadcastRoom(
    room,
    {
      type: 'user:joined',
      participant,
    },
    peerId,
  );
  broadcastSameNetworkCounts(room);
  requestRoomKeyWrapForPeer(room, peerId, participant.publicKeyJwk);
}

function removeWaitingGuest(roomCode: string, guestId: string): void {
  const room = rooms.get(roomCode);
  if (!room) return;
  if (!room.waitingPeers.delete(guestId)) return;
  if (room.peers.size === 0 && room.waitingPeers.size === 0 && !room.emptyRoomTimer) {
    room.emptyRoomTimer = setTimeout(() => {
      const current = rooms.get(roomCode);
      if (current && current.peers.size === 0 && current.waitingPeers.size === 0) {
        rooms.delete(roomCode);
      }
    }, EMPTY_ROOM_GRACE_MS);
    return;
  }
  broadcastWaitingRoomState(room);
}

function finalizePeerRemoval(
  roomCode: string,
  peerId: string,
  isIntentionalLeave = false,
): void {
  const room = rooms.get(roomCode);
  if (!room) return;
  clearPeerReconnectGrace(room, peerId);
  const departing = room.peers.get(peerId);
  if (!departing) return;

  room.peers.delete(peerId);

  if (room.peers.size === 0) {
    if (isIntentionalLeave && departing.participant.isHost) {
      if (room.emptyRoomTimer) {
        clearTimeout(room.emptyRoomTimer);
        room.emptyRoomTimer = null;
      }
      for (const timer of room.reconnectGraceTimers.values()) {
        clearTimeout(timer);
      }
      room.reconnectGraceTimers.clear();
      for (const waiting of room.waitingPeers.values()) {
        sendToPeer(waiting.ws, {
          type: 'room:declined',
          message: 'The professor left and closed the waiting foyer.',
        });
      }
      rooms.delete(roomCode);
      return;
    }

    // Hold room briefly on transient disconnect or while waiting for professor to join/return
    if (!room.emptyRoomTimer) {
      room.emptyRoomTimer = setTimeout(() => {
        const current = rooms.get(roomCode);
        if (current && current.peers.size === 0) {
          for (const timer of current.reconnectGraceTimers.values()) {
            clearTimeout(timer);
          }
          current.reconnectGraceTimers.clear();
          for (const waiting of current.waitingPeers.values()) {
            sendToPeer(waiting.ws, {
              type: 'room:declined',
              message: 'The lecture hall closed after inactivity.',
            });
          }
          rooms.delete(roomCode);
        }
      }, EMPTY_ROOM_GRACE_MS);
    }
    return;
  }

  if (room.pinnedParticipantId === peerId) {
    room.pinnedParticipantId = null;
    broadcastRoom(room, { type: 'host:pinned', participantId: null });
  }

  // Never auto-promote a student to Host if the professor leaves temporarily
  broadcastRoom(room, {
    type: 'user:left',
    participantId: peerId,
    name: departing.participant.name,
    newHostId: null,
  });
  broadcastSameNetworkCounts(room);
}

function markPeerReconnecting(roomCode: string, peerId: string, expectedWs?: WebSocket): void {
  const room = rooms.get(roomCode);
  if (!room) return;
  const peer = room.peers.get(peerId);
  if (!peer) return;
  if (expectedWs && peer.ws !== expectedWs) return;
  if (peer.participant.presenceState === 'reconnecting' && room.reconnectGraceTimers.has(peerId)) {
    return;
  }

  peer.participant.presenceState = 'reconnecting';
  peer.participant.lastSeenAt = Date.now();

  broadcastRoom(
    room,
    {
      type: 'participant:updated',
      participant: peer.participant,
    },
    peerId,
  );

  clearPeerReconnectGrace(room, peerId);
  const timer = setTimeout(() => {
    room.reconnectGraceTimers.delete(peerId);
    const currentRoom = rooms.get(roomCode);
    const currentPeer = currentRoom?.peers.get(peerId);
    if (currentRoom && currentPeer && currentPeer.participant.presenceState === 'reconnecting') {
      finalizePeerRemoval(roomCode, peerId, false);
    }
  }, RECONNECT_GRACE_MS);
  room.reconnectGraceTimers.set(peerId, timer);
}

async function startServer() {
  await loadPersistentStores();
  await runStorageRetentionCleanup();
  const retentionTimer = setInterval(() => {
    void runStorageRetentionCleanup();
  }, 60 * 60 * 1000);
  retentionTimer.unref();

  const rateCleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, entry] of rateLimitStores.entries()) {
      if (entry.resetAt <= now) rateLimitStores.delete(k);
    }
  }, 5 * 60 * 1000);
  rateCleanupTimer.unref();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(self), microphone=(self), display-capture=(self), fullscreen=(self)',
    );
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
    }
    next();
  });
  app.use(express.json({ limit: '512kb' }));
  app.use('/api/security', createRateLimiter({ keyPrefix: 'sec', windowMs: 60_000, max: 240 }));
  app.use('/api/velvet', createRateLimiter({ keyPrefix: 'velvet', windowMs: 60_000, max: 45 }));
  app.use('/api/rooms', createRateLimiter({ keyPrefix: 'rooms', windowMs: 60_000, max: 360 }));
  app.use('/api/halls', createRateLimiter({ keyPrefix: 'halls', windowMs: 60_000, max: 360 }));
  app.use('/api/attendance', createRateLimiter({ keyPrefix: 'att', windowMs: 60_000, max: 180 }));
  app.use('/api/recordings', createRateLimiter({ keyPrefix: 'rec', windowMs: 60_000, max: 360 }));
  app.use('/api/oauth', createRateLimiter({ keyPrefix: 'oauth', windowMs: 60_000, max: 40 }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'olden-era-classroom' });
  });

  app.get('/api/rtc-config', (_req, res) => {
    const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun3.l.google.com:19302' },
      { urls: 'stun:stun4.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
    ];
    const rawTurnUrls = process.env.TURN_URL?.trim();
    if (rawTurnUrls) {
      const turnList = rawTurnUrls
        .split(',')
        .map((u) => u.trim())
        .filter(Boolean);
      if (turnList.length > 0) {
        const turnEntry: { urls: string | string[]; username?: string; credential?: string } = {
          urls: turnList.length === 1 ? turnList[0] : turnList,
        };
        if (process.env.TURN_USERNAME?.trim()) {
          turnEntry.username = process.env.TURN_USERNAME.trim();
        }
        if (process.env.TURN_CREDENTIAL?.trim()) {
          turnEntry.credential = process.env.TURN_CREDENTIAL.trim();
        }
        iceServers.push(turnEntry);
      }
    }
    const extraJson = process.env.ICE_SERVERS_JSON?.trim();
    if (extraJson) {
      try {
        const parsed = JSON.parse(extraJson) as Array<{
          urls?: string | string[];
          username?: string;
          credential?: string;
        }>;
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item && (typeof item.urls === 'string' || Array.isArray(item.urls))) {
              iceServers.push({
                urls: item.urls,
                ...(typeof item.username === 'string' ? { username: item.username } : {}),
                ...(typeof item.credential === 'string' ? { credential: item.credential } : {}),
              });
            }
          }
        }
      } catch {
        // Ignore malformed optional ICE_SERVERS_JSON
      }
    }
    res.json({ iceServers });
  });

  app.post('/api/velvet', async (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid assistant request payload.' });
      return;
    }

    const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
    if (!rawMessage || rawMessage.length > 600) {
      res.status(400).json({ error: 'Question must be between 1 and 600 characters.' });
      return;
    }

    const rawCtx =
      body.context && typeof body.context === 'object'
        ? (body.context as Partial<AssistantScreenContext>)
        : {};
    const safeContext = sanitizeAssistantContext(rawCtx);

    // Server-side deterministic fast path when query clearly matches verified platform documentation
    const localAnswer = matchLocalVelvetAnswer(rawMessage, safeContext);
    if (localAnswer) {
      res.json({
        reply: localAnswer.answer,
        actions: localAnswer.actions,
        source: 'guide',
        revision: VELVET_KNOWLEDGE_REVISION,
      });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(503).json({
        error:
          'Ask Velvet AI needs GEMINI_API_KEY configured in Settings > Secrets. Core Olden Era guide topics remain available offline.',
      });
      return;
    }

    const systemInstruction = `${buildVelvetSystemPrompt(
      rawMessage,
      safeContext,
    )}\n\nResponse format: Lead directly with the answer in 1-2 sentences, use short numbered steps (max 4 steps) only for multi-step workflows, keep the reply concise (under 130 words), and be strictly honest if a control is restricted to another role or unsupported on the current device/browser.`;

    const rawHistory = Array.isArray(body.history) ? body.history.slice(-4) : [];
    const historyTurns = rawHistory
      .filter(
        (item): item is { role: 'user' | 'model'; text: string } =>
          Boolean(item) &&
          typeof item === 'object' &&
          (item.role === 'user' || item.role === 'model') &&
          typeof item.text === 'string' &&
          item.text.trim().length > 0,
      )
      .map((item) => ({
        role: item.role,
        text: item.text.trim().slice(0, 500),
      }));

    const callVelvetModel = async () => {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const promptInput =
        historyTurns.length > 0
          ? `${historyTurns
              .map((t) => `${t.role === 'user' ? 'User' : 'Velvet'}: ${t.text}`)
              .join('\n')}\nUser: ${rawMessage}`
          : rawMessage;

      return ai.interactions.create({
        model: 'gemini-helium',
        input: promptInput,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: 'minimal',
        },
        store: false,
      });
    };

    try {
      let interaction;
      try {
        interaction = await callVelvetModel();
      } catch (firstErr) {
        const firstStatus = (firstErr as { status?: number })?.status;
        if (firstStatus === 503) {
          await new Promise((resolve) => setTimeout(resolve, 400));
          interaction = await callVelvetModel();
        } else {
          throw firstErr;
        }
      }

      const replyText = interaction.output_text?.trim();
      if (!replyText) {
        res.status(502).json({
          error: 'Ask Velvet received an empty response. Please rephrase and try again.',
        });
        return;
      }

      res.json({ reply: replyText, source: 'ai', revision: VELVET_KNOWLEDGE_REVISION });
    } catch (err) {
      const status =
        typeof (err as { status?: number })?.status === 'number'
          ? (err as { status: number }).status
          : 502;
      let errMsg =
        err instanceof Error ? err.message : 'Unable to reach Gemini AI service right now.';
      if (errMsg.startsWith('{')) {
        try {
          const parsed = JSON.parse(errMsg) as { error?: { message?: string } };
          if (parsed.error?.message) errMsg = parsed.error.message;
        } catch {
          // Keep original string if not valid JSON
        }
      }
      const safeStatus = status >= 400 && status < 600 ? status : 502;
      res.status(safeStatus).json({ error: errMsg });
    }
  });

  app.get(['/dev-sw.js', '/sw.js'], (_req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.send(
      `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    await self.registration.unregister();
    const clients = await self.clients.matchAll({ type: 'window' });
    for (const client of clients) client.navigate(client.url);
  })());
});`,
    );
  });

  app.post('/api/security/challenge', (_req, res) => {
    const now = Date.now();
    for (const [id, exp] of consumedChallenges.entries()) {
      if (exp < now) consumedChallenges.delete(id);
    }

    const challengeId = crypto.randomBytes(8).toString('hex');
    const nonce = crypto.randomBytes(12).toString('hex');
    const expiresAt = now + CHALLENGE_TTL_MS;
    const sig = signData(`chal:${challengeId}:${nonce}:${CHALLENGE_DIFFICULTY}:${expiresAt}`);

    res.json({
      challengeId,
      nonce,
      difficulty: CHALLENGE_DIFFICULTY,
      expiresAt,
      sig,
    });
  });

  app.post('/api/security/verify', (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid verification request.' });
      return;
    }

    const challengeId = typeof body.challengeId === 'string' ? body.challengeId : '';
    const nonce = typeof body.nonce === 'string' ? body.nonce : '';
    const expiresAt = typeof body.expiresAt === 'number' ? body.expiresAt : 0;
    const sig = typeof body.sig === 'string' ? body.sig : '';
    const solution = typeof body.solution === 'string' ? body.solution : '';
    const humanConfirmed = body.humanConfirmed === true;

    if (
      !humanConfirmed ||
      !/^[a-f0-9]{16}$/.test(challengeId) ||
      !/^[a-f0-9]{24}$/.test(nonce) ||
      !solution ||
      solution.length > 64 ||
      expiresAt < Date.now()
    ) {
      res.status(400).json({ error: 'Security challenge expired or incomplete.' });
      return;
    }

    if (consumedChallenges.has(challengeId)) {
      res.status(400).json({ error: 'Challenge already used. Please retry.' });
      return;
    }

    const expectedSig = signData(
      `chal:${challengeId}:${nonce}:${CHALLENGE_DIFFICULTY}:${expiresAt}`,
    );
    if (!constantTimeMatch(sig, expectedSig)) {
      res.status(403).json({ error: 'Invalid verification signature.' });
      return;
    }

    const digestHex = crypto
      .createHash('sha256')
      .update(`${challengeId}:${nonce}:${solution}`)
      .digest('hex');

    if (!digestHex.startsWith('0'.repeat(CHALLENGE_DIFFICULTY))) {
      res.status(403).json({ error: 'Browser verification check did not pass.' });
      return;
    }

    consumedChallenges.set(challengeId, expiresAt);
    const { token, expiresAt: passExpiresAt } = issuePassToken();
    res.json({ ok: true, verificationToken: token, expiresAt: passExpiresAt });
  });

  app.get('/api/halls', (_req, res) => {
    const halls: PublicHallListing[] = [];
    for (const room of rooms.values()) {
      if (!room.isPublic || room.peers.size === 0) continue;
      halls.push({
        roomCode: room.code,
        title: room.title,
        hostName: room.hostName || 'Educator',
        hostAffiliation: room.hostAffiliation,
        participantCount: room.peers.size,
        maxCapacity: MAX_ROOM_CAPACITY,
        roomLocked: room.roomLocked,
        waitingRoomEnabled: room.waitingRoomEnabled,
        createdAt: room.createdAt,
      });
    }
    halls.sort((a, b) => b.participantCount - a.participantCount || b.createdAt - a.createdAt);
    res.json({ halls, maxCapacity: MAX_ROOM_CAPACITY });
  });

  app.post('/api/rooms/reserve', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!verifyPassToken(body.verificationToken)) {
      res.status(401).json({ error: 'Security check required before reserving a Main Hall code.' });
      return;
    }

    const code = String(body.roomCode || '').trim().toLowerCase();
    if (!ROOM_CODE_REGEX.test(code)) {
      res.status(400).json({ error: 'Invalid invitation code format.' });
      return;
    }

    const rawClientId =
      typeof body.clientSessionId === 'string'
        ? body.clientSessionId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
        : '';
    const clientSessionId = rawClientId.length >= 8 ? rawClientId : crypto.randomUUID();

    const existing = rooms.get(code);
    if (existing && existing.hostClientId && existing.hostClientId !== clientSessionId) {
      res.status(409).json({
        ok: false,
        hostExists: true,
        error: 'An educator is already actively hosting this Main Hall code.',
      });
      return;
    }

    const room = getOrCreateRoom(code);
    room.reservedByClientId = clientSessionId;
    room.reservedExpiresAt = Date.now() + RESERVE_ROOM_TTL_MS;

    const cleanTitle = sanitizeShortField(body.title, 72);
    const cleanHost = sanitizeName(body.hostName);
    const cleanAff = sanitizeShortField(body.hostAffiliation, 56);
    if (cleanTitle) {
      room.title = cleanTitle;
    } else if (cleanHost && room.title === 'Main Hall') {
      room.title = `${cleanHost}'s Main Hall`;
    }
    if (cleanHost && !room.hostName) room.hostName = cleanHost;
    if (cleanAff) room.hostAffiliation = cleanAff;

    if (room.peers.size === 0 && room.waitingPeers.size === 0) {
      if (room.emptyRoomTimer) clearTimeout(room.emptyRoomTimer);
      room.emptyRoomTimer = setTimeout(() => {
        const current = rooms.get(code);
        if (
          current &&
          current.peers.size === 0 &&
          current.waitingPeers.size === 0 &&
          !current.hostClientId &&
          current.reservedExpiresAt <= Date.now()
        ) {
          rooms.delete(code);
        }
      }, RESERVE_ROOM_TTL_MS + 1000);
    }

    res.json({
      ok: true,
      roomCode: code,
      reservedUntil: room.reservedExpiresAt,
    });
  });

  app.get('/api/rooms/:code', (req, res) => {
    const code = String(req.params.code || '').trim().toLowerCase();
    if (!ROOM_CODE_REGEX.test(code)) {
      res.status(400).json({ error: 'Invalid invitation code format.' });
      return;
    }
    const room = rooms.get(code);
    const hasActiveReservation = Boolean(
      room && room.reservedByClientId && room.reservedExpiresAt > Date.now(),
    );
    const hasHost = Boolean(room && room.hostClientId);
    const activeExists = Boolean(room && (hasHost || hasActiveReservation));
    res.json({
      roomCode: code,
      exists: activeExists,
      title: activeExists && room ? room.title : null,
      hostName: activeExists && room ? room.hostName : null,
      isPublic: Boolean(activeExists && room?.isPublic),
      participantCount: activeExists && room ? room.peers.size : 0,
      maxCapacity: MAX_ROOM_CAPACITY,
      breakoutCount: activeExists && room ? room.breakoutRooms.length : 0,
      hasHost,
      reservedByProfessor: Boolean(activeExists && !hasHost && hasActiveReservation),
      roomLocked: Boolean(activeExists && room?.roomLocked),
    });
  });

  // ============================================================================
  // CLOUD STORAGE AVAILABILITY & 3P OAUTH (OneDrive / Dropbox)
  // ============================================================================

  app.get('/api/cloud/providers', (_req, res) => {
    res.json({ providers: getCloudProviderAvailability() });
  });

  app.get('/api/oauth/:provider/url', (req, res) => {
    const provider = String(req.params.provider || '').toLowerCase();
    if (provider !== 'onedrive' && provider !== 'dropbox') {
      res.status(400).json({ error: 'Unsupported cloud provider.' });
      return;
    }
    const availability = getCloudProviderAvailability();
    if (provider === 'onedrive' && !availability.onedrive.configured) {
      res.status(400).json({ error: availability.onedrive.note });
      return;
    }
    if (provider === 'dropbox' && !availability.dropbox.configured) {
      res.status(400).json({ error: availability.dropbox.note });
      return;
    }
    const proto = req.headers['x-forwarded-proto']
      ? String(req.headers['x-forwarded-proto']).split(',')[0].trim()
      : req.protocol;
    const { url } = buildThirdPartyOAuthUrl(provider, req.headers.host, proto);
    res.json({ url });
  });

  app.get('/api/oauth/:provider/callback', async (req, res) => {
    const provider = String(req.params.provider || '').toLowerCase();
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const errDesc =
      typeof req.query.error_description === 'string'
        ? req.query.error_description
        : typeof req.query.error === 'string'
        ? req.query.error
        : '';

    const escapeScriptJson = (val: unknown) =>
      JSON.stringify(val).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');

    if ((provider !== 'onedrive' && provider !== 'dropbox') || errDesc || !code || !state) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(`<!doctype html><html><body><script>
        if (window.opener) {
          window.opener.postMessage(${escapeScriptJson({
            type: 'OLDEN_ERA_CLOUD_OAUTH',
            provider,
            error: errDesc || 'Cloud authentication cancelled or missing authorization code.',
          })}, window.location.origin);
        }
        window.close();
      </script><p>Authentication cancelled. You may close this window.</p></body></html>`);
      return;
    }

    try {
      const proto = req.headers['x-forwarded-proto']
        ? String(req.headers['x-forwarded-proto']).split(',')[0].trim()
        : req.protocol;
      const result = await exchangeThirdPartyOAuthCode(
        provider,
        code,
        state,
        req.headers.host,
        proto,
      );
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(`<!doctype html><html><body><script>
        if (window.opener) {
          window.opener.postMessage(${escapeScriptJson({
            type: 'OLDEN_ERA_CLOUD_OAUTH',
            provider,
            accessToken: result.accessToken,
            accountLabel: result.accountLabel,
          })}, window.location.origin);
        }
        window.close();
      </script><p>Connected! Returning to Olden Era...</p></body></html>`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Cloud OAuth exchange failed.';
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(`<!doctype html><html><body><script>
        if (window.opener) {
          window.opener.postMessage(${escapeScriptJson({
            type: 'OLDEN_ERA_CLOUD_OAUTH',
            provider,
            error: message,
          })}, window.location.origin);
        }
        window.close();
      </script><p>${message.replace(/</g, '&lt;')}</p></body></html>`);
    }
  });

  // ============================================================================
  // LECTURE RECORDING CHUNKED UPLOAD, PROCESSING, ARCHIVE & CLOUD EXPORT
  // ============================================================================

  app.post('/api/recordings/init', async (req, res) => {
    const claims = extractRoomClaims(req);
    if (!claims || !claims.isHost) {
      res.status(403).json({ error: 'Only the classroom professor or host can start lecture recording.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = sanitizeShortField(body.title, 120) || 'Lecture Recording';
    const hallTitle = sanitizeShortField(body.hallTitle, 80) || 'Main Hall';
    const description = sanitizeShortField(body.description, 500);
    const mimeType =
      typeof body.mimeType === 'string' && body.mimeType.includes('mp4')
        ? 'video/mp4'
        : 'video/webm';
    const ext: 'mp4' | 'webm' = mimeType === 'video/mp4' ? 'mp4' : 'webm';
    const rawCap =
      body.captureSummary && typeof body.captureSummary === 'object'
        ? (body.captureSummary as Record<string, unknown>)
        : {};
    const captionsVtt = typeof body.captionsVtt === 'string' ? body.captionsVtt.slice(0, 200_000) : null;
    const storageDestination =
      body.storageDestination === 'google_drive' ||
      body.storageDestination === 'onedrive' ||
      body.storageDestination === 'dropbox' ||
      body.storageDestination === 'device' ||
      body.storageDestination === 'server'
        ? body.storageDestination
        : 'server';

    const id = `rec-${crypto.randomBytes(6).toString('hex')}`;
    const now = Date.now();
    try {
      const record = await createRecordingRecord(
        {
          id,
          roomCode: claims.roomCode,
          hallTitle,
          title,
          description,
          lecturerName: claims.name,
          lecturerClientId: claims.clientId,
          createdAt: now,
          updatedAt: now,
          durationSec: 0,
          status: 'uploading',
          errorMessage: null,
          captureSummary: {
            teacherAudio: Boolean(rawCap.teacherAudio),
            teacherVideo: Boolean(rawCap.teacherVideo),
            screenShare: Boolean(rawCap.screenShare),
            classroomAudio: Boolean(rawCap.classroomAudio),
            blackboardIncluded: Boolean(rawCap.blackboardIncluded),
            note:
              sanitizeShortField(rawCap.note, 220) ||
              'Captures active lecture video/screen/blackboard stage and mixed classroom audio; private chats and DMs are excluded.',
          },
          mimeType,
          ext,
          downloadFilename: `${title.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 48) || 'Lecture'}-${hallTitle.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 32) || 'Hall'}.${ext}`,
          fileNameOnDisk: null,
          captionsFileOnDisk: null,
          fileSizeBytes: 0,
          sha256: null,
          totalChunks: null,
          receivedChunks: [],
          chunkSizeBytes: 2 * 1024 * 1024,
          storageDestination,
          cloudFile: null,
          published: false,
          allowStudentDownload: false,
          hasCaptions: Boolean(captionsVtt && captionsVtt.trim().length > 0),
          retentionExpiresAt: null,
        },
        captionsVtt,
      );
      res.status(201).json({ recording: toPublicRecording(record) });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to initialize lecture recording.',
      });
    }
  });

  app.get('/api/recordings/:id/status', async (req, res) => {
    const claims = extractRoomClaims(req);
    const id = String(req.params.id || '');
    if (!claims || !SAFE_ID_REGEX.test(id)) {
      res.status(401).json({ error: 'Unauthorized recording status check.' });
      return;
    }
    const rec = await getRecordingById(id);
    if (!rec || rec.roomCode !== claims.roomCode) {
      res.status(404).json({ error: 'Recording not found.' });
      return;
    }
    if (!claims.isHost && !rec.published) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    res.json({ recording: toPublicRecording(rec) });
  });

  app.post(
    '/api/recordings/:id/chunk',
    express.raw({ type: 'application/octet-stream', limit: '16mb' }),
    async (req, res) => {
      const claims = extractRoomClaims(req);
      const id = String(req.params.id || '');
      if (!claims || !claims.isHost || !SAFE_ID_REGEX.test(id)) {
        res.status(403).json({ error: 'Only the host can upload lecture chunks.' });
        return;
      }
      const rec = await getRecordingById(id);
      if (!rec || rec.roomCode !== claims.roomCode) {
        res.status(404).json({ error: 'Recording session not found.' });
        return;
      }
      const chunkIndex = Number(req.headers['x-chunk-index']);
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'Empty or invalid binary chunk.' });
        return;
      }
      try {
        const updated = await saveRecordingChunk(id, chunkIndex, req.body);
        res.json({
          ok: true,
          chunkIndex,
          receivedChunks: updated.receivedChunks,
          fileSizeBytes: updated.fileSizeBytes,
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Failed to store recording chunk.',
        });
      }
    },
  );

  app.post('/api/recordings/:id/finalize', async (req, res) => {
    const claims = extractRoomClaims(req);
    const id = String(req.params.id || '');
    if (!claims || !claims.isHost || !SAFE_ID_REGEX.test(id)) {
      res.status(403).json({ error: 'Only the host can finalize a recording.' });
      return;
    }
    const rec = await getRecordingById(id);
    if (!rec || rec.roomCode !== claims.roomCode) {
      res.status(404).json({ error: 'Recording not found.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const totalChunks = Number(body.totalChunks);
    const durationSec = Number(body.durationSec) || 1;
    const rawExt: 'mp4' | 'webm' =
      body.rawExt === 'mp4' || rec.ext === 'mp4' ? 'mp4' : 'webm';

    if (typeof body.captionsVtt === 'string' && body.captionsVtt.trim().length > 0) {
      try {
        const capName = `${id}.vtt`;
        const capPath = safeResolveUnder(RECORDINGS_DIR, capName);
        await fsp.writeFile(capPath, body.captionsVtt.slice(0, 200_000), 'utf8');
        rec.captionsFileOnDisk = capName;
        rec.hasCaptions = true;
      } catch {
        // Ignore caption write failure without blocking video processing
      }
    }

    try {
      const processed = await finalizeRecordingUpload(id, totalChunks, durationSec, rawExt);
      res.json({ recording: toPublicRecording(processed) });
    } catch (err) {
      const latest = await getRecordingById(id);
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Recording finalization failed.',
        recording: latest ? toPublicRecording(latest) : null,
      });
    }
  });

  app.get('/api/rooms/:code/recordings', async (req, res) => {
    const code = String(req.params.code || '').trim().toLowerCase();
    const claims = extractRoomClaims(req);
    if (!claims || claims.roomCode !== code) {
      res.status(401).json({ error: 'Classroom session authorization required.' });
      return;
    }
    const list = await listRoomRecordings(code, claims.isHost);
    res.json({ recordings: list.map(toPublicRecording) });
  });

  app.patch('/api/recordings/:id', async (req, res) => {
    const claims = extractRoomClaims(req);
    const id = String(req.params.id || '');
    if (!claims || !claims.isHost || !SAFE_ID_REGEX.test(id)) {
      res.status(403).json({ error: 'Only the professor/host can update recording settings.' });
      return;
    }
    const existing = await getRecordingById(id);
    if (!existing || existing.roomCode !== claims.roomCode) {
      res.status(404).json({ error: 'Recording not found.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (body.published === true && existing.status !== 'ready') {
      res.status(400).json({ error: 'Incomplete or failed recordings cannot be published.' });
      return;
    }

    const updated = await updateRecordingMetadata(id, {
      title: typeof body.title === 'string' ? body.title : undefined,
      description: typeof body.description === 'string' ? body.description : undefined,
      published: typeof body.published === 'boolean' ? body.published : undefined,
      allowStudentDownload:
        typeof body.allowStudentDownload === 'boolean' ? body.allowStudentDownload : undefined,
      storageDestination:
        body.storageDestination === 'server' ||
        body.storageDestination === 'device' ||
        body.storageDestination === 'google_drive' ||
        body.storageDestination === 'onedrive' ||
        body.storageDestination === 'dropbox'
          ? body.storageDestination
          : undefined,
    });
    res.json({ recording: updated ? toPublicRecording(updated) : null });
  });

  app.post('/api/recordings/:id/media-token', async (req, res) => {
    const claims = extractRoomClaims(req);
    const id = String(req.params.id || '');
    if (!claims || !SAFE_ID_REGEX.test(id)) {
      res.status(401).json({ error: 'Classroom authorization required.' });
      return;
    }
    const rec = await getRecordingById(id);
    if (!rec || rec.roomCode !== claims.roomCode) {
      res.status(404).json({ error: 'Recording not found.' });
      return;
    }
    if (!claims.isHost && !rec.published) {
      res.status(403).json({ error: 'This recording has not been published to students yet.' });
      return;
    }
    const mediaToken = issueMediaPlaybackToken(id, claims);
    res.json({ mediaToken, expiresInSec: Math.round(MEDIA_TOKEN_TTL_MS / 1000) });
  });

  app.get('/api/recordings/:id/captions.vtt', async (req, res) => {
    const id = String(req.params.id || '');
    if (!SAFE_ID_REGEX.test(id)) {
      res.status(400).end();
      return;
    }
    const claims = extractRoomClaims(req);
    const mediaClaims = claims ? null : verifyMediaPlaybackToken(req.query.mt, id);
    const authRoomCode = claims?.roomCode ?? mediaClaims?.roomCode ?? null;
    const authIsHost = claims?.isHost ?? mediaClaims?.isHost ?? false;
    if (!authRoomCode) {
      res.status(401).end();
      return;
    }
    const rec = await getRecordingById(id);
    if (!rec || rec.roomCode !== authRoomCode || (!authIsHost && !rec.published)) {
      res.status(403).end();
      return;
    }
    if (!rec.captionsFileOnDisk) {
      res.status(404).end();
      return;
    }
    try {
      const capPath = safeResolveUnder(RECORDINGS_DIR, rec.captionsFileOnDisk);
      const text = await fsp.readFile(capPath, 'utf8');
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.send(text);
    } catch {
      res.status(404).end();
    }
  });

  app.get('/api/recordings/:id/stream', async (req, res) => {
    const id = String(req.params.id || '');
    if (!SAFE_ID_REGEX.test(id)) {
      res.status(400).json({ error: 'Invalid recording identifier.' });
      return;
    }
    const claims = extractRoomClaims(req);
    const mediaClaims = claims ? null : verifyMediaPlaybackToken(req.query.mt, id);
    const authRoomCode = claims?.roomCode ?? mediaClaims?.roomCode ?? null;
    const authIsHost = claims?.isHost ?? mediaClaims?.isHost ?? false;
    if (!authRoomCode) {
      res.status(401).json({ error: 'Unauthorized playback or download request.' });
      return;
    }
    const rec = await getRecordingById(id);
    if (!rec || rec.roomCode !== authRoomCode) {
      res.status(404).json({ error: 'Recording not found.' });
      return;
    }
    if (rec.status !== 'ready' || !rec.fileNameOnDisk) {
      res.status(409).json({
        error: 'Recording is not ready or its local file has expired from temporary server storage.',
      });
      return;
    }
    if (!authIsHost && !rec.published) {
      res.status(403).json({ error: 'This recording has not been published to students yet.' });
      return;
    }
    const isDownload = req.query.download === '1';
    if (isDownload && !authIsHost && !rec.allowStudentDownload) {
      res.status(403).json({ error: 'Direct download is disabled by the lecturer for this recording.' });
      return;
    }

    let filePath: string;
    try {
      filePath = safeResolveUnder(RECORDINGS_DIR, rec.fileNameOnDisk);
    } catch {
      res.status(400).end();
      return;
    }

    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Video file missing on server.' });
      return;
    }

    const stat = await fsp.stat(filePath);
    const fileSize = stat.size;
    const rangeHeader = req.headers.range;

    res.setHeader('Content-Type', rec.mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=300');
    if (isDownload) {
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${rec.downloadFilename.replace(/"/g, '')}"`,
      );
    }

    if (rangeHeader && rangeHeader.startsWith('bytes=')) {
      const [startStr, endStr] = rangeHeader.replace('bytes=', '').split('-');
      const start = Math.max(0, Number.parseInt(startStr, 10) || 0);
      const end = endStr ? Math.min(fileSize - 1, Number.parseInt(endStr, 10)) : fileSize - 1;
      if (start > end || start >= fileSize) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    res.status(200);
    res.setHeader('Content-Length', String(fileSize));
    fs.createReadStream(filePath).pipe(res);
  });

  app.post('/api/recordings/:id/cloud/:provider', async (req, res) => {
    const claims = extractRoomClaims(req);
    const id = String(req.params.id || '');
    const provider = String(req.params.provider || '').toLowerCase();
    if (!claims || !claims.isHost || !SAFE_ID_REGEX.test(id)) {
      res.status(403).json({ error: 'Only the host can upload recordings to cloud storage.' });
      return;
    }
    if (provider !== 'google_drive' && provider !== 'onedrive' && provider !== 'dropbox') {
      res.status(400).json({ error: 'Unsupported cloud storage destination.' });
      return;
    }

    const rec = await getRecordingById(id);
    if (!rec || rec.roomCode !== claims.roomCode) {
      res.status(404).json({ error: 'Recording not found.' });
      return;
    }
    if (rec.status !== 'ready' || !rec.fileNameOnDisk) {
      res.status(400).json({ error: 'Only completed recordings can be uploaded to cloud storage.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const force = Boolean(body.force);
    if (!force && rec.cloudFile?.provider === provider && rec.cloudFile.verified) {
      res.json({ recording: toPublicRecording(rec), deduplicated: true });
      return;
    }

    const accessToken =
      typeof req.headers['x-cloud-access-token'] === 'string'
        ? req.headers['x-cloud-access-token'].trim()
        : '';
    if (!accessToken) {
      res.status(401).json({
        error: `Please connect your ${
          provider === 'google_drive'
            ? 'Google Drive'
            : provider === 'onedrive'
            ? 'OneDrive'
            : 'Dropbox'
        } account first.`,
        code: 'CLOUD_AUTH_REQUIRED',
      });
      return;
    }

    try {
      const cloudFile =
        provider === 'google_drive'
          ? await uploadRecordingToGoogleDrive(rec, accessToken)
          : provider === 'onedrive'
          ? await uploadRecordingToOneDrive(rec, accessToken)
          : await uploadRecordingToDropbox(rec, accessToken);

      const updated = await updateRecordingMetadata(id, {
        storageDestination: provider,
        cloudFile,
      });
      res.json({ recording: updated ? toPublicRecording(updated) : null });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cloud upload failed.';
      const isExpired =
        msg === 'GOOGLE_TOKEN_EXPIRED' ||
        msg === 'ONEDRIVE_TOKEN_EXPIRED' ||
        msg === 'DROPBOX_TOKEN_EXPIRED';
      res.status(isExpired ? 401 : 502).json({
        error: isExpired
          ? 'Your cloud session expired. Please reconnect your cloud storage account and retry.'
          : msg,
        code: isExpired ? msg : 'CLOUD_UPLOAD_FAILED',
      });
    }
  });

  app.delete('/api/recordings/:id', async (req, res) => {
    const claims = extractRoomClaims(req);
    const id = String(req.params.id || '');
    if (!claims || !claims.isHost || !SAFE_ID_REGEX.test(id)) {
      res.status(403).json({ error: 'Only the host can delete lecture recordings.' });
      return;
    }
    const rec = await getRecordingById(id);
    if (!rec || rec.roomCode !== claims.roomCode) {
      res.status(404).json({ error: 'Recording not found.' });
      return;
    }

    const deleteCloud = req.query.deleteCloud === 'true';
    if (deleteCloud && rec.cloudFile) {
      const accessToken =
        typeof req.headers['x-cloud-access-token'] === 'string'
          ? req.headers['x-cloud-access-token'].trim()
          : '';
      if (!accessToken) {
        res.status(401).json({
          error: 'Reconnect your cloud account to delete the remote cloud copy, or choose Archive-Only removal.',
          code: 'CLOUD_AUTH_REQUIRED',
        });
        return;
      }
      try {
        if (rec.cloudFile.provider === 'google_drive') {
          await deleteFromGoogleDrive(rec.cloudFile.fileId, accessToken);
        } else {
          await deleteFromThirdPartyCloud(
            rec.cloudFile.provider,
            rec.cloudFile.fileId,
            accessToken,
          );
        }
      } catch (err) {
        res.status(401).json({
          error:
            err instanceof Error
              ? err.message
              : 'Could not delete the file from connected cloud storage.',
        });
        return;
      }
    }

    await deleteRecordingFromArchive(id);
    res.json({ ok: true, deletedCloud: deleteCloud && Boolean(rec.cloudFile) });
  });

  // ============================================================================
  // DIGITAL ATTENDANCE REGISTER APIs
  // ============================================================================

  app.post('/api/attendance/sessions', async (req, res) => {
    const claims = extractRoomClaims(req);
    if (
      !claims ||
      (!claims.isHost && !(claims.isCohost && claims.attendancePerms.manageAttendance))
    ) {
      res.status(403).json({
        error: 'You do not have permission to create an attendance register for this hall.',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = sanitizeShortField(body.title, 120) || 'Lecture Attendance';
    const classroomName = sanitizeShortField(body.classroomName, 90) || 'Main Hall';
    const closingTime =
      typeof body.closingTime === 'number' && body.closingTime > Date.now()
        ? body.closingTime
        : null;
    const rawRoster = Array.isArray(body.roster) ? body.roster : [];
    const roster = rawRoster
      .filter(
        (r): r is { registrationNumber: string; fullName?: string } =>
          Boolean(r) &&
          typeof r === 'object' &&
          typeof (r as { registrationNumber?: unknown }).registrationNumber === 'string' &&
          (r as { registrationNumber: string }).registrationNumber.trim().length > 0,
      )
      .slice(0, 500)
      .map((r) => ({
        registrationNumber: r.registrationNumber.trim().slice(0, 48),
        fullName:
          typeof r.fullName === 'string' ? r.fullName.trim().slice(0, 80) : undefined,
      }));

    const id = `att-${crypto.randomBytes(5).toString('hex')}`;
    const actorRole = claims.isHost ? 'professor' : 'ta';
    const created = await createAttendanceSession({
      id,
      roomCode: claims.roomCode,
      classroomName,
      title,
      lecturerName: claims.name,
      lecturerClientId: claims.clientId,
      createdAt: Date.now(),
      closingTime,
      status: 'open',
      roster,
      submissions: [],
      auditTrail: [
        createAuditEntry(
          claims.name,
          actorRole,
          'Created attendance register',
          `${title} (${classroomName})`,
        ),
      ],
    });
    res.status(201).json({ session: created });
  });

  app.get('/api/attendance/sessions/:id', async (req, res) => {
    const id = String(req.params.id || '');
    const session = await getAttendanceSessionById(id);
    if (!session) {
      res.status(404).json({ error: 'Attendance register not found.' });
      return;
    }
    // Public view returns strictly session metadata (no student submissions / PII)
    res.json({
      session: {
        id: session.id,
        roomCode: session.roomCode,
        classroomName: session.classroomName,
        title: session.title,
        lecturerName: session.lecturerName,
        createdAt: session.createdAt,
        closingTime: session.closingTime,
        status: session.status,
        hasRosterValidation: session.roster.length > 0,
        submissionCount: session.submissions.length,
      },
    });
  });

  app.post('/api/attendance/sessions/:id/submit', async (req, res) => {
    const id = String(req.params.id || '');
    const body = (req.body ?? {}) as Record<string, unknown>;
    const fullName = typeof body.fullName === 'string' ? body.fullName : '';
    const registrationNumber =
      typeof body.registrationNumber === 'string' ? body.registrationNumber : '';
    const email = typeof body.email === 'string' ? body.email : '';

    const result = await submitStudentAttendance(id, {
      fullName,
      registrationNumber,
      email,
    });

    if (!result.ok) {
      res.status(result.statusCode).json({ error: result.error });
      return;
    }

    const room = rooms.get(result.session.roomCode);
    if (room) {
      broadcastRoom(room, {
        type: 'attendance:updated',
        roomCode: result.session.roomCode,
        sessionId: result.session.id,
        submissionCount: result.session.submissions.length,
      });
    }

    res.status(201).json({
      ok: true,
      message: 'Your attendance has been recorded successfully.',
      submissionId: result.entry.id,
      submittedAt: result.entry.submittedAt,
    });
  });

  app.get('/api/rooms/:code/attendance', async (req, res) => {
    const code = String(req.params.code || '').trim().toLowerCase();
    const claims = extractRoomClaims(req);
    if (!claims || claims.roomCode !== code) {
      res.status(401).json({ error: 'Classroom authorization required.' });
      return;
    }
    const canView = claims.isHost || (claims.isCohost && claims.attendancePerms.viewAttendance);
    if (!canView) {
      res.status(403).json({
        error: 'Attendance registers are restricted to the professor and authorized TAs.',
      });
      return;
    }

    const sessions = await listAttendanceSessionsForRoom(code);
    res.json({
      sessions,
      permissions: claims.isHost
        ? { viewAttendance: true, downloadReports: true, manageAttendance: true }
        : claims.attendancePerms,
    });
  });

  app.patch('/api/attendance/sessions/:id/status', async (req, res) => {
    const id = String(req.params.id || '');
    const claims = extractRoomClaims(req);
    const existing = await getAttendanceSessionById(id);
    if (!existing || !claims || claims.roomCode !== existing.roomCode) {
      res.status(404).json({ error: 'Attendance session not found.' });
      return;
    }
    const canManage = claims.isHost || (claims.isCohost && claims.attendancePerms.manageAttendance);
    if (!canManage) {
      res.status(403).json({ error: 'Missing permission to open or close this register.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const nextStatus = body.status === 'open' ? 'open' : 'closed';
    const closingTime =
      body.closingTime === null
        ? null
        : typeof body.closingTime === 'number'
        ? body.closingTime
        : undefined;

    const updated = await updateAttendanceSessionStatus(
      id,
      nextStatus,
      closingTime,
      claims.name,
      claims.isHost ? 'professor' : 'ta',
    );
    res.json({ session: updated });
  });

  app.post('/api/attendance/sessions/:id/entries', async (req, res) => {
    const id = String(req.params.id || '');
    const claims = extractRoomClaims(req);
    const existing = await getAttendanceSessionById(id);
    if (!existing || !claims || claims.roomCode !== existing.roomCode) {
      res.status(404).json({ error: 'Attendance session not found.' });
      return;
    }
    const canManage = claims.isHost || (claims.isCohost && claims.attendancePerms.manageAttendance);
    if (!canManage) {
      res.status(403).json({ error: 'Missing permission to manually add attendance entries.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = await addManualAttendanceEntry(
      id,
      {
        fullName: typeof body.fullName === 'string' ? body.fullName : '',
        registrationNumber:
          typeof body.registrationNumber === 'string' ? body.registrationNumber : '',
        email: typeof body.email === 'string' ? body.email : '',
      },
      claims.name,
      claims.isHost ? 'professor' : 'ta',
    );
    if (!result.ok) {
      res.status(result.statusCode).json({ error: result.error });
      return;
    }
    res.status(201).json({ entry: result.entry, session: result.session });
  });

  app.patch('/api/attendance/sessions/:id/entries/:entryId', async (req, res) => {
    const id = String(req.params.id || '');
    const entryId = String(req.params.entryId || '');
    const claims = extractRoomClaims(req);
    const existing = await getAttendanceSessionById(id);
    if (!existing || !claims || claims.roomCode !== existing.roomCode) {
      res.status(404).json({ error: 'Attendance session not found.' });
      return;
    }
    const canManage = claims.isHost || (claims.isCohost && claims.attendancePerms.manageAttendance);
    if (!canManage) {
      res.status(403).json({ error: 'Missing permission to edit attendance records.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = await editAttendanceEntry(
      id,
      entryId,
      {
        fullName: typeof body.fullName === 'string' ? body.fullName : undefined,
        registrationNumber:
          typeof body.registrationNumber === 'string' ? body.registrationNumber : undefined,
        email: typeof body.email === 'string' ? body.email : undefined,
        status:
          body.status === 'student_submitted' ||
          body.status === 'teacher_verified' ||
          body.status === 'manually_added'
            ? body.status
            : undefined,
      },
      claims.name,
      claims.isHost ? 'professor' : 'ta',
    );
    if (!result.ok) {
      res.status(result.statusCode).json({ error: result.error });
      return;
    }
    res.json({ entry: result.entry, session: result.session });
  });

  app.delete('/api/attendance/sessions/:id/entries/:entryId', async (req, res) => {
    const id = String(req.params.id || '');
    const entryId = String(req.params.entryId || '');
    const claims = extractRoomClaims(req);
    const existing = await getAttendanceSessionById(id);
    if (!existing || !claims || claims.roomCode !== existing.roomCode) {
      res.status(404).json({ error: 'Attendance session not found.' });
      return;
    }
    const canManage = claims.isHost || (claims.isCohost && claims.attendancePerms.manageAttendance);
    if (!canManage) {
      res.status(403).json({ error: 'Missing permission to remove attendance records.' });
      return;
    }
    const updated = await removeAttendanceEntry(
      id,
      entryId,
      claims.name,
      claims.isHost ? 'professor' : 'ta',
    );
    if (!updated) {
      res.status(404).json({ error: 'Attendance record not found.' });
      return;
    }
    res.json({ session: updated });
  });

  app.post('/api/attendance/sessions/:id/export-log', async (req, res) => {
    const id = String(req.params.id || '');
    const claims = extractRoomClaims(req);
    const existing = await getAttendanceSessionById(id);
    if (!existing || !claims || claims.roomCode !== existing.roomCode) {
      res.status(404).json({ error: 'Attendance session not found.' });
      return;
    }
    const canExport = claims.isHost || (claims.isCohost && claims.attendancePerms.downloadReports);
    if (!canExport) {
      res.status(403).json({ error: 'You do not have permission to download attendance reports.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const format = body.format === 'excel' ? 'Excel (.xlsx)' : 'PDF (.pdf)';
    existing.auditTrail.push(
      createAuditEntry(
        claims.name,
        claims.isHost ? 'professor' : 'ta',
        `Downloaded ${format} report`,
        `${existing.submissions.length} scholar record(s)`,
      ),
    );
    // Persist audit update cleanly
    await createAttendanceSession(existing);
    res.json({ ok: true, session: existing });
  });

  const normalizeOriginHost = (rawHost: string): string =>
    rawHost
      .trim()
      .toLowerCase()
      .replace(/:(?:80|443)$/, '');

  const collectAllowedWsHosts = (req: http.IncomingMessage): Set<string> => {
    const allowed = new Set<string>();
    if (typeof req.headers.host === 'string' && req.headers.host.trim()) {
      allowed.add(normalizeOriginHost(req.headers.host));
    }
    const xfHost = req.headers['x-forwarded-host'];
    const xfValues = Array.isArray(xfHost)
      ? xfHost
      : typeof xfHost === 'string'
      ? xfHost.split(',')
      : [];
    for (const entry of xfValues) {
      if (entry.trim()) allowed.add(normalizeOriginHost(entry));
    }
    if (process.env.APP_URL?.trim() && process.env.APP_URL.trim() !== 'MY_APP_URL') {
      try {
        allowed.add(normalizeOriginHost(new URL(process.env.APP_URL.trim()).host));
      } catch {
        // Ignore invalid APP_URL
      }
    }
    return allowed;
  };

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  server.on('upgrade', (req, socket, head) => {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;
    if (pathname === '/ws') {
      const originHeader = req.headers.origin;
      if (typeof originHeader === 'string' && originHeader.trim().length > 0) {
        let originValid = false;
        try {
          const parsedOrigin = new URL(originHeader);
          const originHost = normalizeOriginHost(parsedOrigin.host);
          const allowedHosts = collectAllowedWsHosts(req);
          if (allowedHosts.has(originHost)) {
            originValid = true;
          }
        } catch {
          originValid = false;
        }
        if (!originValid) {
          socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }
      }

      const clientIp = getClientIp(req);
      const activeForIp = wsConnectionsPerIp.get(clientIp) ?? 0;
      if (activeForIp >= 250) {
        socket.write('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else if (process.env.NODE_ENV === 'production') {
      socket.destroy();
    }
  });

  const heartbeatInterval = setInterval(() => {
    for (const [roomCode, room] of rooms.entries()) {
      for (const [peerId, peer] of room.peers.entries()) {
        if (peer.participant.presenceState === 'reconnecting') continue;
        if (peer.missedPongs >= 2) {
          peer.ws.terminate();
          markPeerReconnecting(roomCode, peerId, peer.ws);
          continue;
        }
        peer.missedPongs += 1;
        if (peer.ws.readyState === WebSocket.OPEN) {
          peer.ws.ping();
        }
      }
      for (const [guestId, waiting] of room.waitingPeers.entries()) {
        if (waiting.missedPongs >= 2) {
          waiting.ws.terminate();
          removeWaitingGuest(roomCode, guestId);
          continue;
        }
        waiting.missedPongs += 1;
        if (waiting.ws.readyState === WebSocket.OPEN) {
          waiting.ws.ping();
        }
      }
    }
  }, 10000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  wss.on('connection', (ws, req) => {
    const clientIp = getClientIp(req);
    wsConnectionsPerIp.set(clientIp, (wsConnectionsPerIp.get(clientIp) ?? 0) + 1);
    const peerNetworkHash = getRequestNetworkHash(req);
    let activeRoomCode: string | null = null;
    let activePeerId: string | null = null;
    let waitingGuestId: string | null = null;
    let intentionalLeave = false;
    let wsWindowStart = Date.now();
    let wsMsgCountInWindow = 0;

    const resetLiveness = () => {
      if (!activeRoomCode) return;
      const room = rooms.get(activeRoomCode);
      if (!room) return;
      if (activePeerId) {
        const peer = room.peers.get(activePeerId);
        if (peer) peer.missedPongs = 0;
      } else if (waitingGuestId) {
        const waiting = room.waitingPeers.get(waitingGuestId);
        if (waiting) waiting.missedPongs = 0;
      }
    };

    ws.on('pong', resetLiveness);

    ws.on('message', (rawData) => {
      const now = Date.now();
      if (now - wsWindowStart > 5000) {
        wsWindowStart = now;
        wsMsgCountInWindow = 0;
      }
      wsMsgCountInWindow += 1;
      if (wsMsgCountInWindow > 600) {
        return;
      }
      resetLiveness();

      let msg: ClientWsMessage;
      try {
        msg = JSON.parse(rawData.toString()) as ClientWsMessage;
      } catch {
        return;
      }

      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'ping') {
        sendToPeer(ws, { type: 'pong' });
        return;
      }

      if (msg.type === 'room:join') {
        if (activePeerId || waitingGuestId) return;

        if (!verifyPassToken(msg.verificationToken)) {
          sendToPeer(ws, {
            type: 'room:error',
            code: 'UNAUTHORIZED',
            message: 'Please complete the security verification check before joining a lecture hall.',
          });
          return;
        }

        const roomCode = String(msg.roomCode || '').trim().toLowerCase();
        const name = sanitizeName(msg.name);

        if (!ROOM_CODE_REGEX.test(roomCode) || name.length === 0) {
          sendToPeer(ws, {
            type: 'room:error',
            code: 'INVALID_INPUT',
            message: 'Enter your name and a valid room code (3-24 letters, numbers, or hyphens).',
          });
          return;
        }

        const rawClientId =
          typeof msg.clientSessionId === 'string'
            ? msg.clientSessionId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
            : '';
        const seatClaims = rawClientId
          ? verifySeatToken(msg.seatToken, roomCode, rawClientId)
          : null;
        let clientId = rawClientId || crypto.randomUUID();
        const instanceId =
          sanitizeShortField(msg.instanceId, 64).replace(/[^a-zA-Z0-9_-]/g, '') ||
          crypto.randomUUID();
        const requestedRole = msg.role === 'professor' ? 'professor' : 'student';

        if (requestedRole === 'student') {
          const existingRoom = rooms.get(roomCode);
          const hasActiveReservation = Boolean(
            existingRoom &&
              existingRoom.reservedByClientId &&
              existingRoom.reservedExpiresAt > Date.now(),
          );
          if (!existingRoom || (!existingRoom.hostClientId && !hasActiveReservation)) {
            sendToPeer(ws, {
              type: 'room:error',
              code: 'ROOM_NOT_FOUND',
              message:
                'Codes are exclusive to professors. Ask your professor for an active invitation code or join an Open Main Hall.',
            });
            return;
          }
        }

        const room = getOrCreateRoom(roomCode);

        if (room.bannedClientIds.has(clientId)) {
          sendToPeer(ws, {
            type: 'room:error',
            code: 'REMOVED',
            message: 'You were removed from this lecture hall by the professor and cannot rejoin.',
          });
          return;
        }

        if (requestedRole === 'professor' && room.hostClientId) {
          if (room.hostClientId !== clientId || !seatClaims || !seatClaims.isHost) {
            sendToPeer(ws, {
              type: 'room:error',
              code: 'HOST_EXISTS',
              message:
                'This lecture hall already has a professor. Please join from the Student tab.',
            });
            return;
          }
        }

        // Prevent unverified clientSessionId spoofing from matching an active seat or admission list
        if (
          !seatClaims &&
          (room.admittedClientIds.has(clientId) ||
            Array.from(room.peers.values()).some((p) => p.clientId === clientId) ||
            Array.from(room.waitingPeers.values()).some((w) => w.clientId === clientId))
        ) {
          clientId = crypto.randomUUID();
        }

        const filter: CameraFilterId = VALID_FILTERS.has(msg.filter) ? msg.filter : 'natural';
        const avatarUrl = sanitizeAvatarDataUrl(msg.avatarUrl);
        const candidateJwk =
          msg.publicKeyJwk && typeof msg.publicKeyJwk === 'object' ? msg.publicKeyJwk : null;
        const publicKeyJwk =
          candidateJwk && JSON.stringify(candidateJwk).length <= 2048 ? candidateJwk : null;

        // Supersede any stale waiting-room socket for the verified clientSessionId
        if (seatClaims) {
          for (const [existingGuestId, existingWaiting] of room.waitingPeers.entries()) {
            if (existingWaiting.clientId === clientId) {
              room.waitingPeers.delete(existingGuestId);
              if (existingWaiting.ws !== ws) {
                const oldWaitingWs = existingWaiting.ws;
                supersededSockets.add(oldWaitingWs);
                sendToPeer(oldWaitingWs, {
                  type: 'room:superseded',
                  message: 'Your waiting room seat was resumed in another tab or connection.',
                });
                setTimeout(() => {
                  if (
                    oldWaitingWs.readyState === WebSocket.OPEN ||
                    oldWaitingWs.readyState === WebSocket.CONNECTING
                  ) {
                    oldWaitingWs.close(4009, 'Session superseded');
                  }
                }, 50);
              }
            }
          }
        }

        // Check if this verified clientSessionId already holds an active or grace-window seat in the hall
        let matchedExistingEntry: [string, ConnectedPeer] | null = null;
        if (seatClaims) {
          for (const entry of room.peers.entries()) {
            if (entry[1].clientId === clientId) {
              matchedExistingEntry = entry;
              break;
            }
          }
        }

        let isHost = false;
        if (requestedRole === 'professor') {
          room.hostClientId = clientId;
          room.reservedByClientId = '';
          room.reservedExpiresAt = 0;
          room.cohostClientIds.delete(clientId);
          room.hostName = name;
          const cleanTitle = sanitizeShortField(msg.title, 72);
          if (cleanTitle) {
            room.title = cleanTitle;
          } else if (room.title === 'Main Hall') {
            room.title = `${name}'s Main Hall`;
          }
          if (typeof msg.isPublic === 'boolean') {
            room.isPublic = msg.isPublic;
          }
          const cleanAff = sanitizeShortField(msg.hostAffiliation, 56);
          if (cleanAff) {
            room.hostAffiliation = cleanAff;
          }
          isHost = true;
        }
        const isCohost = !isHost && room.cohostClientIds.has(clientId);
        const previouslyAdmitted = Boolean(seatClaims && room.admittedClientIds.has(clientId));

        if (matchedExistingEntry) {
          const [existingPeerId, existingPeer] = matchedExistingEntry;
          clearPeerReconnectGrace(room, existingPeerId);
          if (room.emptyRoomTimer) {
            clearTimeout(room.emptyRoomTimer);
            room.emptyRoomTimer = null;
          }
          if (existingPeer.ws !== ws) {
            const oldPeerWs = existingPeer.ws;
            supersededSockets.add(oldPeerWs);
            sendToPeer(oldPeerWs, {
              type: 'room:superseded',
              message: 'Your classroom session was resumed in another tab or window.',
            });
            setTimeout(() => {
              if (
                oldPeerWs.readyState === WebSocket.OPEN ||
                oldPeerWs.readyState === WebSocket.CONNECTING
              ) {
                oldPeerWs.close(4009, 'Session superseded');
              }
            }, 50);
          }

          const preservedBreakoutId =
            existingPeer.participant.breakoutRoomId &&
            room.breakoutRooms.some((r) => r.id === existingPeer.participant.breakoutRoomId)
              ? existingPeer.participant.breakoutRoomId
              : null;
          const epochChanged = existingPeer.instanceId !== instanceId;
          const nextEpoch = (existingPeer.participant.sessionEpoch ?? 1) + (epochChanged ? 1 : 0);

          const updatedParticipant: Participant = {
            ...existingPeer.participant,
            name,
            initials: makeInitials(name),
            avatarUrl:
              Object.prototype.hasOwnProperty.call(msg, 'avatarUrl') && msg.avatarUrl !== undefined
                ? avatarUrl
                : existingPeer.participant.avatarUrl ?? null,
            isHost: isHost || existingPeer.participant.isHost,
            isCohost: isHost ? false : isCohost,
            canUseBlackboard: computeCanUseBlackboard(
              room,
              clientId,
              isHost || existingPeer.participant.isHost,
              isCohost,
            ),
            attendancePermissions: getParticipantAttendancePerms(
              room,
              clientId,
              isHost || existingPeer.participant.isHost,
              isCohost,
            ),
            micOn: Boolean(msg.micOn),
            camOn: Boolean(msg.camOn),
            screenSharing: false,
            breakoutRoomId: preservedBreakoutId,
            filter,
            publicKeyJwk: publicKeyJwk ?? existingPeer.participant.publicKeyJwk,
            presenceState: 'connected',
            lastSeenAt: Date.now(),
            sessionEpoch: nextEpoch,
          };

          existingPeer.participant = updatedParticipant;
          existingPeer.ws = ws;
          existingPeer.missedPongs = 0;
          existingPeer.instanceId = instanceId;
          existingPeer.networkHash = peerNetworkHash;

          activeRoomCode = roomCode;
          activePeerId = existingPeerId;

          let sameNetworkCount = 0;
          for (const p of room.peers.values()) {
            if (p.networkHash === peerNetworkHash) sameNetworkCount += 1;
          }
          const scopeId = updatedParticipant.breakoutRoomId ?? 'main';
          const apiToken = issueRoomApiToken(room, existingPeerId, clientId, updatedParticipant);
          const seatToken = issueSeatToken(room.code, clientId, updatedParticipant.isHost);
          sendToPeer(ws, {
            type: 'room:joined',
            selfId: existingPeerId,
            apiToken,
            seatToken,
            roomCode: room.code,
            hallTitle: room.title,
            isPublic: room.isPublic,
            maxCapacity: MAX_ROOM_CAPACITY,
            sameNetworkCount,
            recordingState: room.recordingState,
            recordingStartedAt: room.recordingStartedAt,
            recordingDurationSec: room.recordingDurationSec,
            participants: listParticipants(room),
            breakoutRooms: room.breakoutRooms,
            pinnedParticipantId: room.pinnedParticipantId,
            waitingRoomEnabled: room.waitingRoomEnabled,
            waitingGuests: canManageWaitingRoom(updatedParticipant) ? listWaitingGuests(room) : [],
            roomLocked: room.roomLocked,
            studentChatEnabled: room.studentChatEnabled,
            blackboardRestricted: room.blackboardRestricted,
            chalkHistory: room.chalkHistory.get(scopeId) ?? [],
            chatHistory: room.chatHistory.get(scopeId) ?? [],
          });

          broadcastRoom(
            room,
            {
              type: 'participant:updated',
              participant: updatedParticipant,
            },
            existingPeerId,
          );
          broadcastSameNetworkCounts(room);
          requestRoomKeyWrapForPeer(room, existingPeerId, updatedParticipant.publicKeyJwk);
          return;
        }

        if (room.peers.size >= MAX_ROOM_CAPACITY) {
          sendToPeer(ws, {
            type: 'room:error',
            code: 'ROOM_FULL',
            message: `This Main Hall is at its ${MAX_ROOM_CAPACITY}-seat capacity (101 students + professor).`,
          });
          return;
        }

        if (room.roomLocked && !isHost && !isCohost && !previouslyAdmitted) {
          sendToPeer(ws, {
            type: 'room:error',
            code: 'ROOM_LOCKED',
            message: 'This Main Hall is currently locked by the professor.',
          });
          return;
        }

        const peerId = crypto.randomUUID();

        const waitingForHostToEnter =
          !isHost &&
          !isCohost &&
          !previouslyAdmitted &&
          !room.hostClientId &&
          room.reservedExpiresAt > Date.now();

        // Professor, appointed TAs/Co-Hosts, and previously admitted returning sessions bypass waiting foyer
        if (
          !isHost &&
          !isCohost &&
          !previouslyAdmitted &&
          (room.waitingRoomEnabled || waitingForHostToEnter)
        ) {
          const guest: WaitingGuest = {
            id: peerId,
            name,
            initials: makeInitials(name),
            avatarUrl,
            micOn: Boolean(msg.micOn),
            camOn: Boolean(msg.camOn),
            filter,
            requestedAt: Date.now(),
          };

          activeRoomCode = roomCode;
          waitingGuestId = peerId;

          room.waitingPeers.set(peerId, {
            guest,
            publicKeyJwk,
            ws,
            missedPongs: 0,
            clientId,
            networkHash: peerNetworkHash,
            onAdmitted: (admittedId: string) => {
              waitingGuestId = null;
              activePeerId = admittedId;
            },
          });

          sendToPeer(ws, {
            type: 'room:waiting',
            roomCode,
            guestId: peerId,
            name,
            waitingForHost: waitingForHostToEnter,
          });
          broadcastWaitingRoomState(room);
          return;
        }

        const participant: Participant = {
          id: peerId,
          name,
          initials: makeInitials(name),
          avatarUrl,
          isHost,
          isCohost,
          canUseBlackboard: computeCanUseBlackboard(room, clientId, isHost, isCohost),
          attendancePermissions: getParticipantAttendancePerms(room, clientId, isHost, isCohost),
          micOn: Boolean(msg.micOn),
          camOn: Boolean(msg.camOn),
          screenSharing: false,
          handRaisedAt: null,
          breakoutRoomId: null,
          filter,
          publicKeyJwk,
          joinedAt: Date.now(),
          presenceState: 'connected',
          lastSeenAt: Date.now(),
          sessionEpoch: 1,
        };

        activeRoomCode = roomCode;
        activePeerId = peerId;
        admitPeerIntoRoom(
          room,
          peerId,
          participant,
          ws,
          0,
          clientId,
          instanceId,
          peerNetworkHash,
        );

        // Auto-admit early-arrived students once the professor opens the hall (unless waiting room is enabled)
        if (isHost && !room.waitingRoomEnabled && room.waitingPeers.size > 0) {
          const earlyArrivals = Array.from(room.waitingPeers.values());
          for (const waiting of earlyArrivals) {
            if (room.peers.size >= MAX_ROOM_CAPACITY) {
              sendToPeer(waiting.ws, {
                type: 'room:error',
                code: 'ROOM_FULL',
                message: `This lecture hall is at its ${MAX_ROOM_CAPACITY}-seat capacity.`,
              });
              room.waitingPeers.delete(waiting.guest.id);
              continue;
            }
            room.waitingPeers.delete(waiting.guest.id);
            const guestCohost = room.cohostClientIds.has(waiting.clientId);
            const admittedParticipant: Participant = {
              id: waiting.guest.id,
              name: waiting.guest.name,
              initials: waiting.guest.initials,
              avatarUrl: waiting.guest.avatarUrl ?? null,
              isHost: false,
              isCohost: guestCohost,
              canUseBlackboard: computeCanUseBlackboard(
                room,
                waiting.clientId,
                false,
                guestCohost,
              ),
              attendancePermissions: getParticipantAttendancePerms(
                room,
                waiting.clientId,
                false,
                guestCohost,
              ),
              micOn: waiting.guest.micOn,
              camOn: waiting.guest.camOn,
              screenSharing: false,
              handRaisedAt: null,
              breakoutRoomId: null,
              filter: waiting.guest.filter,
              publicKeyJwk: waiting.publicKeyJwk,
              joinedAt: Date.now(),
              presenceState: 'connected',
              lastSeenAt: Date.now(),
              sessionEpoch: 1,
            };
            waiting.onAdmitted(waiting.guest.id);
            admitPeerIntoRoom(
              room,
              waiting.guest.id,
              admittedParticipant,
              waiting.ws,
              waiting.missedPongs,
              waiting.clientId,
              crypto.randomUUID(),
              waiting.networkHash,
            );
          }
          broadcastWaitingRoomState(room);
        }
        return;
      }

      if (msg.type === 'room:leave') {
        intentionalLeave = true;
        if (activeRoomCode && activePeerId) {
          const rCode = activeRoomCode;
          const pId = activePeerId;
          activePeerId = null;
          activeRoomCode = null;
          finalizePeerRemoval(rCode, pId, true);
        } else if (activeRoomCode && waitingGuestId) {
          const rCode = activeRoomCode;
          const gId = waitingGuestId;
          waitingGuestId = null;
          activeRoomCode = null;
          removeWaitingGuest(rCode, gId);
        }
        return;
      }

      if (!activeRoomCode || !activePeerId) return;
      const room = rooms.get(activeRoomCode);
      const currentPeer = room?.peers.get(activePeerId);
      if (!room || !currentPeer) return;

      switch (msg.type) {
        case 'media:state': {
          currentPeer.participant.micOn = Boolean(msg.micOn);
          currentPeer.participant.camOn = Boolean(msg.camOn);
          currentPeer.participant.screenSharing = Boolean(msg.screenSharing);
          currentPeer.participant.filter = VALID_FILTERS.has(msg.filter)
            ? msg.filter
            : currentPeer.participant.filter;
          if (
            Object.prototype.hasOwnProperty.call(msg, 'avatarUrl') &&
            msg.avatarUrl !== undefined
          ) {
            currentPeer.participant.avatarUrl = sanitizeAvatarDataUrl(msg.avatarUrl);
          }
          currentPeer.participant.lastSeenAt = Date.now();
          broadcastRoom(room, {
            type: 'participant:updated',
            participant: currentPeer.participant,
          });
          break;
        }

        case 'hand:toggle': {
          currentPeer.participant.handRaisedAt = msg.raised ? Date.now() : null;
          currentPeer.participant.lastSeenAt = Date.now();
          broadcastRoom(room, {
            type: 'participant:updated',
            participant: currentPeer.participant,
          });
          break;
        }

        case 'webrtc:signal': {
          if (typeof msg.targetId !== 'string' || msg.targetId === activePeerId) return;
          if (
            msg.signalType !== 'offer' &&
            msg.signalType !== 'answer' &&
            msg.signalType !== 'ice' &&
            msg.signalType !== 'renegotiate-request'
          ) {
            return;
          }
          try {
            if (JSON.stringify(msg.payload ?? null).length > 32768) return;
          } catch {
            return;
          }
          const target = room.peers.get(msg.targetId);
          if (!target || target.ws.readyState !== WebSocket.OPEN) return;
          sendToPeer(target.ws, {
            type: 'webrtc:signal',
            fromId: activePeerId,
            signalType: msg.signalType,
            payload: msg.payload,
          });
          break;
        }

        case 'e2ee:request-key': {
          requestRoomKeyWrapForPeer(room, activePeerId, currentPeer.participant.publicKeyJwk);
          break;
        }

        case 'e2ee:wrap-key': {
          const target = room.peers.get(msg.targetId);
          if (!target || !isValidEnvelope(msg.wrappedEnvelope)) return;
          sendToPeer(target.ws, {
            type: 'e2ee:wrapped-key',
            fromId: activePeerId,
            senderPublicKeyJwk: msg.senderPublicKeyJwk,
            wrappedEnvelope: msg.wrappedEnvelope,
          });
          break;
        }

        case 'chat:send': {
          if (
            !room.studentChatEnabled &&
            !currentPeer.participant.isHost &&
            !currentPeer.participant.isCohost
          ) {
            return;
          }
          if (!isValidEnvelope(msg.envelope)) return;
          const scopeId = currentPeer.participant.breakoutRoomId ?? 'main';
          const list = room.chatHistory.get(scopeId) ?? [];
          list.push({ senderId: activePeerId, envelope: msg.envelope });
          if (list.length > 150) list.shift();
          room.chatHistory.set(scopeId, list);

          broadcastScope(room, scopeId, {
            type: 'chat:message',
            scopeId,
            senderId: activePeerId,
            envelope: msg.envelope,
          });
          break;
        }

        case 'dm:send': {
          if (
            !room.studentChatEnabled &&
            !currentPeer.participant.isHost &&
            !currentPeer.participant.isCohost
          ) {
            return;
          }
          if (
            typeof msg.recipientId !== 'string' ||
            msg.recipientId === activePeerId ||
            !isValidEnvelope(msg.envelope)
          ) {
            return;
          }
          const targetPeer = room.peers.get(msg.recipientId);
          if (!targetPeer) return;
          sendToPeer(targetPeer.ws, {
            type: 'dm:message',
            senderId: activePeerId,
            recipientId: targetPeer.participant.id,
            senderPublicKeyJwk: currentPeer.participant.publicKeyJwk,
            envelope: msg.envelope,
          });
          break;
        }

        case 'chalk:send': {
          if (!currentPeer.participant.canUseBlackboard) return;
          if (!isValidEnvelope(msg.envelope)) return;
          const scopeId = currentPeer.participant.breakoutRoomId ?? 'main';
          const list = room.chalkHistory.get(scopeId) ?? [];
          list.push(msg.envelope);
          if (list.length > 800) list.shift();
          room.chalkHistory.set(scopeId, list);

          broadcastScope(
            room,
            scopeId,
            {
              type: 'chalk:event',
              scopeId,
              senderId: activePeerId,
              envelope: msg.envelope,
            },
            activePeerId,
          );
          break;
        }

        case 'reaction:send': {
          if (!isValidEnvelope(msg.envelope)) return;
          const scopeId = currentPeer.participant.breakoutRoomId ?? 'main';
          broadcastScope(room, scopeId, {
            type: 'reaction:event',
            scopeId,
            senderId: activePeerId,
            envelope: msg.envelope,
          });
          break;
        }

        case 'caption:send': {
          if (!isValidEnvelope(msg.envelope)) return;
          const scopeId = currentPeer.participant.breakoutRoomId ?? 'main';
          broadcastScope(room, scopeId, {
            type: 'caption:event',
            scopeId,
            senderId: activePeerId,
            envelope: msg.envelope,
          });
          break;
        }

        case 'breakout:create': {
          if (!currentPeer.participant.isHost) return;
          const count = Math.min(8, Math.max(2, Math.floor(Number(msg.count) || 2)));
          const newRooms: BreakoutRoom[] = Array.from({ length: count }, (_, idx) => ({
            id: `study-${idx + 1}`,
            name: `Study Room ${idx + 1}`,
            createdAt: Date.now(),
          }));
          room.breakoutRooms = newRooms;

          for (const br of newRooms) {
            if (!room.chalkHistory.has(br.id)) room.chalkHistory.set(br.id, []);
            if (!room.chatHistory.has(br.id)) room.chatHistory.set(br.id, []);
          }

          if (msg.autoAssign) {
            const nonHosts = Array.from(room.peers.values()).filter((p) => !p.participant.isHost);
            nonHosts.forEach((peer, index) => {
              peer.participant.breakoutRoomId = newRooms[index % newRooms.length].id;
            });
          }

          broadcastRoom(room, {
            type: 'breakout:updated',
            breakoutRooms: room.breakoutRooms,
            participants: listParticipants(room),
          });

          // Send scope history to anyone moved into a breakout room
          for (const peer of room.peers.values()) {
            const scopeId = peer.participant.breakoutRoomId ?? 'main';
            sendToPeer(peer.ws, {
              type: 'scope:history',
              scopeId,
              chalkHistory: room.chalkHistory.get(scopeId) ?? [],
              chatHistory: room.chatHistory.get(scopeId) ?? [],
            });
          }
          break;
        }

        case 'breakout:switch': {
          const targetId = msg.breakoutRoomId;
          if (targetId !== null && !room.breakoutRooms.some((r) => r.id === targetId)) {
            return;
          }
          currentPeer.participant.breakoutRoomId = targetId;
          const scopeId = targetId ?? 'main';

          broadcastRoom(room, {
            type: 'breakout:updated',
            breakoutRooms: room.breakoutRooms,
            participants: listParticipants(room),
          });

          sendToPeer(currentPeer.ws, {
            type: 'scope:history',
            scopeId,
            chalkHistory: room.chalkHistory.get(scopeId) ?? [],
            chatHistory: room.chatHistory.get(scopeId) ?? [],
          });
          break;
        }

        case 'breakout:assign': {
          if (!currentPeer.participant.isHost) return;
          const targetPeer = room.peers.get(msg.participantId);
          if (!targetPeer) return;
          if (
            msg.breakoutRoomId !== null &&
            !room.breakoutRooms.some((r) => r.id === msg.breakoutRoomId)
          ) {
            return;
          }
          targetPeer.participant.breakoutRoomId = msg.breakoutRoomId;
          const scopeId = msg.breakoutRoomId ?? 'main';

          broadcastRoom(room, {
            type: 'breakout:updated',
            breakoutRooms: room.breakoutRooms,
            participants: listParticipants(room),
          });

          sendToPeer(targetPeer.ws, {
            type: 'scope:history',
            scopeId,
            chalkHistory: room.chalkHistory.get(scopeId) ?? [],
            chatHistory: room.chatHistory.get(scopeId) ?? [],
          });
          break;
        }

        case 'breakout:recall-all': {
          if (!currentPeer.participant.isHost) return;
          for (const peer of room.peers.values()) {
            peer.participant.breakoutRoomId = null;
          }
          broadcastRoom(room, {
            type: 'breakout:updated',
            breakoutRooms: room.breakoutRooms,
            participants: listParticipants(room),
            recallNotice: `${currentPeer.participant.name} rang the bell to reconvene in the Main Hall.`,
          });
          for (const peer of room.peers.values()) {
            sendToPeer(peer.ws, {
              type: 'scope:history',
              scopeId: 'main',
              chalkHistory: room.chalkHistory.get('main') ?? [],
              chatHistory: room.chatHistory.get('main') ?? [],
            });
          }
          break;
        }

        case 'breakout:close-all': {
          if (!currentPeer.participant.isHost) return;
          for (const peer of room.peers.values()) {
            peer.participant.breakoutRoomId = null;
          }
          room.breakoutRooms = [];
          broadcastRoom(room, {
            type: 'breakout:updated',
            breakoutRooms: [],
            participants: listParticipants(room),
            recallNotice: 'Breakout study rooms closed. All seats returned to Main Hall.',
          });
          for (const peer of room.peers.values()) {
            sendToPeer(peer.ws, {
              type: 'scope:history',
              scopeId: 'main',
              chalkHistory: room.chalkHistory.get('main') ?? [],
              chatHistory: room.chatHistory.get('main') ?? [],
            });
          }
          break;
        }

        case 'host:lower-all-hands': {
          if (!currentPeer.participant.isHost) return;
          for (const peer of room.peers.values()) {
            peer.participant.handRaisedAt = null;
          }
          broadcastRoom(room, {
            type: 'breakout:updated',
            breakoutRooms: room.breakoutRooms,
            participants: listParticipants(room),
          });
          broadcastRoom(room, { type: 'host:hands-lowered' });
          break;
        }

        case 'host:mute-all': {
          if (!currentPeer.participant.isHost) return;
          for (const peer of room.peers.values()) {
            if (!peer.participant.isHost) {
              peer.participant.micOn = false;
            }
          }
          broadcastRoom(room, {
            type: 'breakout:updated',
            breakoutRooms: room.breakoutRooms,
            participants: listParticipants(room),
          });
          broadcastRoom(
            room,
            {
              type: 'host:muted-all',
              byHostName: currentPeer.participant.name,
            },
            activePeerId,
          );
          break;
        }

        case 'host:set-participant-mic': {
          if (!currentPeer.participant.isHost) return;
          if (typeof msg.participantId !== 'string' || msg.participantId === activePeerId) return;
          const targetPeer = room.peers.get(msg.participantId);
          if (!targetPeer) return;
          const nextMicOn = Boolean(msg.micOn);
          targetPeer.participant.micOn = nextMicOn;
          broadcastRoom(room, {
            type: 'participant:updated',
            participant: targetPeer.participant,
          });
          sendToPeer(targetPeer.ws, {
            type: 'host:mic-override',
            micOn: nextMicOn,
            byHostName: currentPeer.participant.name,
          });
          break;
        }

        case 'host:set-cohost': {
          if (!currentPeer.participant.isHost) return;
          if (typeof msg.participantId !== 'string' || msg.participantId === activePeerId) return;
          const targetPeer = room.peers.get(msg.participantId);
          if (!targetPeer || targetPeer.participant.isHost) return;

          const nextCohost = Boolean(msg.isCohost);
          targetPeer.participant.isCohost = nextCohost;
          if (nextCohost) {
            room.cohostClientIds.add(targetPeer.clientId);
            if (!room.attendancePermissions.has(targetPeer.clientId)) {
              room.attendancePermissions.set(targetPeer.clientId, {
                viewAttendance: false,
                downloadReports: false,
                manageAttendance: false,
              });
            }
          } else {
            room.cohostClientIds.delete(targetPeer.clientId);
            room.attendancePermissions.delete(targetPeer.clientId);
          }
          targetPeer.participant.attendancePermissions = getParticipantAttendancePerms(
            room,
            targetPeer.clientId,
            false,
            nextCohost,
          );
          targetPeer.participant.canUseBlackboard = computeCanUseBlackboard(
            room,
            targetPeer.clientId,
            false,
            nextCohost,
          );

          sendToPeer(targetPeer.ws, {
            type: 'room:api-token',
            apiToken: issueRoomApiToken(
              room,
              targetPeer.participant.id,
              targetPeer.clientId,
              targetPeer.participant,
            ),
          });
          broadcastRoom(room, {
            type: 'participant:updated',
            participant: targetPeer.participant,
          });
          broadcastRoom(room, {
            type: 'host:cohost-updated',
            participantId: targetPeer.participant.id,
            isCohost: nextCohost,
            byHostName: currentPeer.participant.name,
          });
          broadcastWaitingRoomState(room);
          break;
        }

        case 'host:set-attendance-permissions': {
          if (!currentPeer.participant.isHost) return;
          if (typeof msg.participantId !== 'string' || msg.participantId === activePeerId) return;
          const targetPeer = room.peers.get(msg.participantId);
          if (!targetPeer || targetPeer.participant.isHost || !targetPeer.participant.isCohost) {
            return;
          }
          const rawPerms = msg.permissions;
          const sanitizedPerms: AttendancePermissionSet = {
            viewAttendance: Boolean(rawPerms?.viewAttendance || rawPerms?.manageAttendance || rawPerms?.downloadReports),
            downloadReports: Boolean(rawPerms?.downloadReports),
            manageAttendance: Boolean(rawPerms?.manageAttendance),
          };
          room.attendancePermissions.set(targetPeer.clientId, sanitizedPerms);
          targetPeer.participant.attendancePermissions = sanitizedPerms;

          sendToPeer(targetPeer.ws, {
            type: 'room:api-token',
            apiToken: issueRoomApiToken(
              room,
              targetPeer.participant.id,
              targetPeer.clientId,
              targetPeer.participant,
            ),
          });
          broadcastRoom(room, {
            type: 'participant:updated',
            participant: targetPeer.participant,
          });
          break;
        }

        case 'host:recording-state': {
          if (!currentPeer.participant.isHost) return;
          const prevState = room.recordingState;
          if (msg.state === 'recording') {
            room.recordingState = 'recording';
            room.recordingStartedAt =
              typeof msg.startedAt === 'number' ? msg.startedAt : Date.now();
            room.recordingDurationSec =
              typeof msg.durationSec === 'number' ? msg.durationSec : 0;
          } else if (msg.state === 'paused') {
            room.recordingState = 'paused';
            room.recordingDurationSec =
              typeof msg.durationSec === 'number' ? msg.durationSec : room.recordingDurationSec;
          } else {
            room.recordingState = 'idle';
            room.recordingStartedAt = null;
            room.recordingDurationSec = 0;
          }

          const notice =
            msg.state === 'recording' && prevState === 'idle'
              ? `${currentPeer.participant.name} started recording this lecture (stage video, screen/blackboard & classroom audio).`
              : msg.state === 'recording' && prevState === 'paused'
              ? `${currentPeer.participant.name} resumed lecture recording.`
              : msg.state === 'paused'
              ? `${currentPeer.participant.name} paused lecture recording.`
              : `${currentPeer.participant.name} stopped lecture recording.`;

          broadcastRoom(room, {
            type: 'recording:status',
            state: room.recordingState,
            lecturerName: currentPeer.participant.name,
            startedAt: room.recordingStartedAt,
            durationSec: room.recordingDurationSec,
            notice,
          });
          break;
        }

        case 'host:pin-participant': {
          if (!currentPeer.participant.isHost) return;
          const targetId = msg.participantId;
          if (targetId !== null && !room.peers.has(targetId)) return;
          room.pinnedParticipantId = targetId;
          broadcastRoom(room, {
            type: 'host:pinned',
            participantId: targetId,
          });
          break;
        }

        case 'host:toggle-waiting-room': {
          if (!canManageWaitingRoom(currentPeer.participant)) return;
          room.waitingRoomEnabled = Boolean(msg.enabled);
          broadcastWaitingRoomState(room);
          break;
        }

        case 'host:admit-waiting': {
          if (!canManageWaitingRoom(currentPeer.participant)) return;
          const guestsToAdmit =
            msg.guestId === 'all'
              ? Array.from(room.waitingPeers.values())
              : room.waitingPeers.has(msg.guestId)
              ? [room.waitingPeers.get(msg.guestId)!]
              : [];

          for (const waiting of guestsToAdmit) {
            if (room.peers.size >= MAX_ROOM_CAPACITY) {
              sendToPeer(waiting.ws, {
                type: 'room:error',
                code: 'ROOM_FULL',
                message: `This lecture hall is at its ${MAX_ROOM_CAPACITY}-seat capacity.`,
              });
              room.waitingPeers.delete(waiting.guest.id);
              continue;
            }

            room.waitingPeers.delete(waiting.guest.id);
            const isCohost = room.cohostClientIds.has(waiting.clientId);
            const participant: Participant = {
              id: waiting.guest.id,
              name: waiting.guest.name,
              initials: waiting.guest.initials,
              avatarUrl: waiting.guest.avatarUrl ?? null,
              isHost: false,
              isCohost,
              canUseBlackboard: computeCanUseBlackboard(room, waiting.clientId, false, isCohost),
              attendancePermissions: getParticipantAttendancePerms(
                room,
                waiting.clientId,
                false,
                isCohost,
              ),
              micOn: waiting.guest.micOn,
              camOn: waiting.guest.camOn,
              screenSharing: false,
              handRaisedAt: null,
              breakoutRoomId: null,
              filter: waiting.guest.filter,
              publicKeyJwk: waiting.publicKeyJwk,
              joinedAt: Date.now(),
              presenceState: 'connected',
              lastSeenAt: Date.now(),
              sessionEpoch: 1,
            };
            waiting.onAdmitted(waiting.guest.id);
            admitPeerIntoRoom(
              room,
              waiting.guest.id,
              participant,
              waiting.ws,
              waiting.missedPongs,
              waiting.clientId,
              crypto.randomUUID(),
              waiting.networkHash,
            );
          }

          broadcastWaitingRoomState(room);
          break;
        }

        case 'host:decline-waiting': {
          if (!canManageWaitingRoom(currentPeer.participant)) return;
          const waiting = room.waitingPeers.get(msg.guestId);
          if (!waiting) return;
          room.waitingPeers.delete(msg.guestId);
          supersededSockets.add(waiting.ws);
          sendToPeer(waiting.ws, {
            type: 'room:declined',
            message: 'The professor or teaching assistant declined admission to this lecture hall.',
          });
          broadcastWaitingRoomState(room);
          break;
        }

        case 'host:remove-participant': {
          if (!currentPeer.participant.isHost) return;
          if (typeof msg.participantId !== 'string' || msg.participantId === activePeerId) return;
          const targetPeer = room.peers.get(msg.participantId);
          if (!targetPeer || targetPeer.participant.isHost) return;

          clearPeerReconnectGrace(room, msg.participantId);
          room.peers.delete(msg.participantId);
          room.bannedClientIds.add(targetPeer.clientId);
          room.admittedClientIds.delete(targetPeer.clientId);
          room.cohostClientIds.delete(targetPeer.clientId);
          room.blackboardOverrides.delete(targetPeer.clientId);

          if (room.pinnedParticipantId === msg.participantId) {
            room.pinnedParticipantId = null;
            broadcastRoom(room, { type: 'host:pinned', participantId: null });
          }

          const oldTargetWs = targetPeer.ws;
          supersededSockets.add(oldTargetWs);
          sendToPeer(oldTargetWs, {
            type: 'room:kicked',
            message: 'You were removed from the lecture hall by the professor.',
          });
          setTimeout(() => {
            if (oldTargetWs.readyState === WebSocket.OPEN) {
              oldTargetWs.close(4003, 'Removed by professor');
            }
          }, 150);

          broadcastRoom(room, {
            type: 'user:left',
            participantId: msg.participantId,
            name: targetPeer.participant.name,
            newHostId: null,
          });
          broadcastSameNetworkCounts(room);
          break;
        }

        case 'host:toggle-lock': {
          if (!currentPeer.participant.isHost) return;
          room.roomLocked = Boolean(msg.locked);
          broadcastRoom(room, {
            type: 'room:controls-updated',
            roomLocked: room.roomLocked,
            studentChatEnabled: room.studentChatEnabled,
            blackboardRestricted: room.blackboardRestricted,
            notice: room.roomLocked
              ? `${currentPeer.participant.name} locked the Main Hall.`
              : `${currentPeer.participant.name} unlocked the Main Hall.`,
          });
          break;
        }

        case 'host:toggle-student-chat': {
          if (!currentPeer.participant.isHost) return;
          room.studentChatEnabled = Boolean(msg.enabled);
          broadcastRoom(room, {
            type: 'room:controls-updated',
            roomLocked: room.roomLocked,
            studentChatEnabled: room.studentChatEnabled,
            blackboardRestricted: room.blackboardRestricted,
            notice: room.studentChatEnabled
              ? 'Student chat enabled by the professor.'
              : 'Student chat paused by the professor.',
          });
          break;
        }

        case 'host:toggle-blackboard-access': {
          if (!currentPeer.participant.isHost) return;
          room.blackboardRestricted = Boolean(msg.restricted);
          room.blackboardOverrides.clear();

          for (const peer of room.peers.values()) {
            const nextCanDraw = computeCanUseBlackboard(
              room,
              peer.clientId,
              peer.participant.isHost,
              Boolean(peer.participant.isCohost),
            );
            if (peer.participant.canUseBlackboard !== nextCanDraw) {
              peer.participant.canUseBlackboard = nextCanDraw;
              broadcastRoom(room, {
                type: 'participant:updated',
                participant: peer.participant,
              });
            }
          }

          broadcastRoom(room, {
            type: 'room:controls-updated',
            roomLocked: room.roomLocked,
            studentChatEnabled: room.studentChatEnabled,
            blackboardRestricted: room.blackboardRestricted,
            notice: room.blackboardRestricted
              ? 'Blackboard set to Professor & TAs only.'
              : 'Blackboard opened to all students.',
          });
          break;
        }

        case 'host:set-participant-blackboard': {
          if (!currentPeer.participant.isHost) return;
          if (typeof msg.participantId !== 'string' || msg.participantId === activePeerId) return;
          const targetPeer = room.peers.get(msg.participantId);
          if (!targetPeer || targetPeer.participant.isHost || targetPeer.participant.isCohost) {
            return;
          }

          const nextCanDraw = Boolean(msg.canDraw);
          room.blackboardOverrides.set(targetPeer.clientId, nextCanDraw);
          targetPeer.participant.canUseBlackboard = nextCanDraw;

          broadcastRoom(room, {
            type: 'participant:updated',
            participant: targetPeer.participant,
          });
          sendToPeer(targetPeer.ws, {
            type: 'room:controls-updated',
            roomLocked: room.roomLocked,
            studentChatEnabled: room.studentChatEnabled,
            blackboardRestricted: room.blackboardRestricted,
            notice: nextCanDraw
              ? `${currentPeer.participant.name} allowed you to draw on the blackboard.`
              : `${currentPeer.participant.name} paused your blackboard access.`,
          });
          break;
        }

        case 'host:end-session': {
          if (!currentPeer.participant.isHost) return;
          if (room.emptyRoomTimer) {
            clearTimeout(room.emptyRoomTimer);
            room.emptyRoomTimer = null;
          }
          for (const timer of room.reconnectGraceTimers.values()) {
            clearTimeout(timer);
          }
          room.reconnectGraceTimers.clear();

          const endMessage = `${currentPeer.participant.name} ended the lecture session for everyone.`;
          const socketsToClose: WebSocket[] = [];

          for (const peer of room.peers.values()) {
            supersededSockets.add(peer.ws);
            sendToPeer(peer.ws, {
              type: 'room:ended',
              message: endMessage,
            });
            socketsToClose.push(peer.ws);
          }
          for (const waiting of room.waitingPeers.values()) {
            supersededSockets.add(waiting.ws);
            sendToPeer(waiting.ws, {
              type: 'room:ended',
              message: endMessage,
            });
            socketsToClose.push(waiting.ws);
          }

          rooms.delete(room.code);
          activeRoomCode = null;
          activePeerId = null;
          waitingGuestId = null;
          intentionalLeave = true;

          setTimeout(() => {
            for (const s of socketsToClose) {
              if (s.readyState === WebSocket.OPEN) {
                s.close(4000, 'Session ended');
              }
            }
          }, 150);
          break;
        }
      }
    });

    ws.on('close', () => {
      const remaining = (wsConnectionsPerIp.get(clientIp) ?? 1) - 1;
      if (remaining <= 0) {
        wsConnectionsPerIp.delete(clientIp);
      } else {
        wsConnectionsPerIp.set(clientIp, remaining);
      }
      if (supersededSockets.has(ws)) return;
      if (activeRoomCode && activePeerId) {
        if (intentionalLeave) {
          finalizePeerRemoval(activeRoomCode, activePeerId, true);
        } else {
          markPeerReconnecting(activeRoomCode, activePeerId, ws);
        }
      } else if (activeRoomCode && waitingGuestId) {
        removeWaitingGuest(activeRoomCode, waitingGuestId);
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const hmrEnabled = process.env.DISABLE_HMR === 'false';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrEnabled ? { server } : false,
        ws: hmrEnabled ? { server } : false,
      },
      appType: 'spa',
    });

    if (!hmrEnabled) {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed?.code) {
            next();
            return;
          }
          const patched = transformed.code.replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR disabled in preview */',
          );
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          res.send(patched);
        } catch {
          next();
        }
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Olden era lecture server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
