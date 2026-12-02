import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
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
}

interface WaitingPeer {
  guest: WaitingGuest;
  publicKeyJwk: JsonWebKey | null;
  ws: WebSocket;
  missedPongs: number;
  clientId: string;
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
  cohostClientIds: Set<string>;
  bannedClientIds: Set<string>;
  blackboardOverrides: Map<string, boolean>;
  emptyRoomTimer: ReturnType<typeof setTimeout> | null;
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
const EMPTY_ROOM_GRACE_MS = 45 * 1000;
const GATE_SECRET =
  process.env.SECURITY_GATE_SECRET || crypto.randomBytes(32).toString('hex');
const CHALLENGE_DIFFICULTY = 3; // Leading '000' hex nibbles (~4k SHA-256 iterations)
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const PASS_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

const rooms = new Map<string, RoomState>();
const consumedChallenges = new Map<string, number>();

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
      cohostClientIds: new Set(),
      bannedClientIds: new Set(),
      blackboardOverrides: new Map(),
      emptyRoomTimer: null,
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

function admitPeerIntoRoom(
  room: RoomState,
  peerId: string,
  participant: Participant,
  ws: WebSocket,
  missedPongs: number,
  clientId: string,
): void {
  room.peers.set(peerId, { participant, ws, missedPongs, clientId });

  sendToPeer(ws, {
    type: 'room:joined',
    selfId: peerId,
    roomCode: room.code,
    hallTitle: room.title,
    isPublic: room.isPublic,
    maxCapacity: MAX_ROOM_CAPACITY,
    participants: listParticipants(room),
    breakoutRooms: room.breakoutRooms,
    pinnedParticipantId: room.pinnedParticipantId,
    waitingRoomEnabled: room.waitingRoomEnabled,
    waitingGuests: canManageWaitingRoom(participant) ? listWaitingGuests(room) : [],
    roomLocked: room.roomLocked,
    studentChatEnabled: room.studentChatEnabled,
    blackboardRestricted: room.blackboardRestricted,
    chalkHistory: room.chalkHistory.get('main') ?? [],
    chatHistory: room.chatHistory.get('main') ?? [],
  });

  broadcastRoom(
    room,
    {
      type: 'user:joined',
      participant,
    },
    peerId,
  );

  // Request an existing peer (preferring host/co-host) to wrap the room E2EE key for the joiner
  if (participant.publicKeyJwk) {
    const existingPeers = Array.from(room.peers.values()).filter(
      (p) => p.participant.id !== peerId && p.participant.publicKeyJwk,
    );
    const keyHolder =
      existingPeers.find((p) => p.participant.isHost) ??
      existingPeers.find((p) => p.participant.isCohost) ??
      existingPeers[0];
    if (keyHolder) {
      sendToPeer(keyHolder.ws, {
        type: 'e2ee:request-key',
        requesterId: peerId,
        requesterPublicKeyJwk: participant.publicKeyJwk,
      });
    }
  }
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

function removePeerFromRoom(
  roomCode: string,
  peerId: string,
  isIntentionalLeave = false,
): void {
  const room = rooms.get(roomCode);
  if (!room) return;
  const departing = room.peers.get(peerId);
  if (!departing) return;

  room.peers.delete(peerId);

  if (room.peers.size === 0) {
    if (isIntentionalLeave && departing.participant.isHost) {
      if (room.emptyRoomTimer) {
        clearTimeout(room.emptyRoomTimer);
        room.emptyRoomTimer = null;
      }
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
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'olden-era-classroom' });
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

  app.get('/api/rooms/:code', (req, res) => {
    const code = String(req.params.code || '').trim().toLowerCase();
    if (!ROOM_CODE_REGEX.test(code)) {
      res.status(400).json({ error: 'Invalid invitation code format.' });
      return;
    }
    const room = rooms.get(code);
    res.json({
      roomCode: code,
      exists: Boolean(room),
      title: room ? room.title : null,
      hostName: room ? room.hostName : null,
      isPublic: Boolean(room?.isPublic),
      participantCount: room ? room.peers.size : 0,
      maxCapacity: MAX_ROOM_CAPACITY,
      breakoutCount: room ? room.breakoutRooms.length : 0,
      hasHost: Boolean(room && room.hostClientId),
      roomLocked: Boolean(room?.roomLocked),
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;
    if (pathname === '/ws') {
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
        if (peer.missedPongs >= 3) {
          peer.ws.terminate();
          removePeerFromRoom(roomCode, peerId);
          continue;
        }
        peer.missedPongs += 1;
        if (peer.ws.readyState === WebSocket.OPEN) {
          peer.ws.ping();
        }
      }
      for (const [guestId, waiting] of room.waitingPeers.entries()) {
        if (waiting.missedPongs >= 3) {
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
  }, 20000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  wss.on('connection', (ws) => {
    let activeRoomCode: string | null = null;
    let activePeerId: string | null = null;
    let waitingGuestId: string | null = null;
    let intentionalLeave = false;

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
        const clientId = rawClientId || crypto.randomUUID();
        const requestedRole = msg.role === 'professor' ? 'professor' : 'student';

        if (requestedRole === 'student') {
          const existingRoom = rooms.get(roomCode);
          if (!existingRoom || !existingRoom.hostClientId) {
            sendToPeer(ws, {
              type: 'room:error',
              code: 'UNAUTHORIZED',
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

        if (requestedRole === 'professor' && room.hostClientId && room.hostClientId !== clientId) {
          sendToPeer(ws, {
            type: 'room:error',
            code: 'HOST_EXISTS',
            message:
              'This lecture hall already has a professor. Please join from the Student tab.',
          });
          return;
        }

        // Clean up any stale socket belonging to the exact same clientSessionId before capacity/lock checks
        for (const [existingPeerId, existingPeer] of room.peers.entries()) {
          if (existingPeer.clientId === clientId) {
            room.peers.delete(existingPeerId);
            broadcastRoom(room, {
              type: 'user:left',
              participantId: existingPeerId,
              name: existingPeer.participant.name,
              newHostId: null,
            });
          }
        }
        for (const [existingGuestId, existingWaiting] of room.waitingPeers.entries()) {
          if (existingWaiting.clientId === clientId) {
            room.waitingPeers.delete(existingGuestId);
          }
        }

        if (room.peers.size >= MAX_ROOM_CAPACITY) {
          sendToPeer(ws, {
            type: 'room:error',
            code: 'ROOM_FULL',
            message: `This Main Hall is at its ${MAX_ROOM_CAPACITY}-seat capacity (101 students + professor).`,
          });
          return;
        }

        let isHost = false;
        if (requestedRole === 'professor') {
          room.hostClientId = clientId;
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

        if (room.roomLocked && !isHost && !isCohost) {
          sendToPeer(ws, {
            type: 'room:error',
            code: 'ROOM_LOCKED',
            message: 'This Main Hall is currently locked by the professor.',
          });
          return;
        }

        const peerId = crypto.randomUUID();
        const filter: CameraFilterId = VALID_FILTERS.has(msg.filter) ? msg.filter : 'natural';
        const publicKeyJwk =
          msg.publicKeyJwk && typeof msg.publicKeyJwk === 'object' ? msg.publicKeyJwk : null;

        // Professor and appointed TAs/Co-Hosts always bypass the waiting foyer
        if (!isHost && !isCohost && room.waitingRoomEnabled) {
          const guest: WaitingGuest = {
            id: peerId,
            name,
            initials: makeInitials(name),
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
          });
          broadcastWaitingRoomState(room);
          return;
        }

        const participant: Participant = {
          id: peerId,
          name,
          initials: makeInitials(name),
          isHost,
          isCohost,
          canUseBlackboard: computeCanUseBlackboard(room, clientId, isHost, isCohost),
          micOn: Boolean(msg.micOn),
          camOn: Boolean(msg.camOn),
          screenSharing: false,
          handRaisedAt: null,
          breakoutRoomId: null,
          filter,
          publicKeyJwk,
          joinedAt: Date.now(),
        };

        activeRoomCode = roomCode;
        activePeerId = peerId;
        admitPeerIntoRoom(room, peerId, participant, ws, 0, clientId);
        return;
      }

      if (msg.type === 'room:leave') {
        intentionalLeave = true;
        if (activeRoomCode && activePeerId) {
          const rCode = activeRoomCode;
          const pId = activePeerId;
          activePeerId = null;
          activeRoomCode = null;
          removePeerFromRoom(rCode, pId, true);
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
          broadcastRoom(room, {
            type: 'participant:updated',
            participant: currentPeer.participant,
          });
          break;
        }

        case 'hand:toggle': {
          currentPeer.participant.handRaisedAt = msg.raised ? Date.now() : null;
          broadcastRoom(room, {
            type: 'participant:updated',
            participant: currentPeer.participant,
          });
          break;
        }

        case 'webrtc:signal': {
          const target = room.peers.get(msg.targetId);
          if (!target) return;
          sendToPeer(target.ws, {
            type: 'webrtc:signal',
            fromId: activePeerId,
            signalType: msg.signalType,
            payload: msg.payload,
          });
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
          } else {
            room.cohostClientIds.delete(targetPeer.clientId);
          }
          targetPeer.participant.canUseBlackboard = computeCanUseBlackboard(
            room,
            targetPeer.clientId,
            false,
            nextCohost,
          );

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
              isHost: false,
              isCohost,
              canUseBlackboard: computeCanUseBlackboard(room, waiting.clientId, false, isCohost),
              micOn: waiting.guest.micOn,
              camOn: waiting.guest.camOn,
              screenSharing: false,
              handRaisedAt: null,
              breakoutRoomId: null,
              filter: waiting.guest.filter,
              publicKeyJwk: waiting.publicKeyJwk,
              joinedAt: Date.now(),
            };
            waiting.onAdmitted(waiting.guest.id);
            admitPeerIntoRoom(
              room,
              waiting.guest.id,
              participant,
              waiting.ws,
              waiting.missedPongs,
              waiting.clientId,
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

          room.peers.delete(msg.participantId);
          room.bannedClientIds.add(targetPeer.clientId);
          room.cohostClientIds.delete(targetPeer.clientId);
          room.blackboardOverrides.delete(targetPeer.clientId);

          if (room.pinnedParticipantId === msg.participantId) {
            room.pinnedParticipantId = null;
            broadcastRoom(room, { type: 'host:pinned', participantId: null });
          }

          sendToPeer(targetPeer.ws, {
            type: 'room:kicked',
            message: 'You were removed from the lecture hall by the professor.',
          });
          setTimeout(() => {
            if (targetPeer.ws.readyState === WebSocket.OPEN) {
              targetPeer.ws.close(4003, 'Removed by professor');
            }
          }, 150);

          broadcastRoom(room, {
            type: 'user:left',
            participantId: msg.participantId,
            name: targetPeer.participant.name,
            newHostId: null,
          });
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

          const endMessage = `${currentPeer.participant.name} ended the lecture session for everyone.`;
          const socketsToClose: WebSocket[] = [];

          for (const peer of room.peers.values()) {
            sendToPeer(peer.ws, {
              type: 'room:ended',
              message: endMessage,
            });
            socketsToClose.push(peer.ws);
          }
          for (const waiting of room.waitingPeers.values()) {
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
      if (activeRoomCode && activePeerId) {
        removePeerFromRoom(activeRoomCode, activePeerId, intentionalLeave);
      } else if (activeRoomCode && waitingGuestId) {
        removeWaitingGuest(activeRoomCode, waitingGuestId);
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server },
      },
      appType: 'spa',
    });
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
