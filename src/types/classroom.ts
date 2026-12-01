export type CameraFilterId =
  | 'natural'
  | 'super8'
  | 'polaroid74'
  | 'crt_noir'
  | 'porcelain_glow'
  | 'rose_quartz'
  | 'golden_hour'
  | 'velvet_bloom';

export type StageViewMode = 'spotlight' | 'gallery' | 'chalkboard';

export type DrawerTab = 'none' | 'chat' | 'people' | 'breakouts' | 'security';

export interface Participant {
  id: string;
  name: string;
  initials: string;
  isHost: boolean;
  isCohost?: boolean;
  micOn: boolean;
  camOn: boolean;
  screenSharing: boolean;
  handRaisedAt: number | null;
  breakoutRoomId: string | null;
  filter: CameraFilterId;
  publicKeyJwk: JsonWebKey | null;
  joinedAt: number;
}

export interface BreakoutRoom {
  id: string;
  name: string;
  createdAt: number;
}

export interface WaitingGuest {
  id: string;
  name: string;
  initials: string;
  micOn: boolean;
  camOn: boolean;
  filter: CameraFilterId;
  requestedAt: number;
}

export interface EncryptedEnvelope {
  iv: string;
  ciphertext: string;
}

export interface ChalkPoint {
  x: number; // Normalized 0..1
  y: number; // Normalized 0..1
}

export interface ChalkStroke {
  id: string;
  pageId: string;
  senderId: string;
  color: string;
  width: number;
  tool: 'chalk' | 'eraser';
  points: ChalkPoint[];
  timestamp: number;
}

export interface ChalkPage {
  id: string;
  title: string;
  strokes: ChalkStroke[];
}

export interface DecryptedChatPayload {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
}

export interface DecryptedDirectMessagePayload {
  id: string;
  senderId: string;
  senderName: string;
  recipientId: string;
  text: string;
  timestamp: number;
}

export interface DirectMessage extends DecryptedDirectMessagePayload {
  partnerId: string;
}

export interface DecryptedReactionPayload {
  id: string;
  senderId: string;
  senderName: string;
  emoji: string;
  timestamp: number;
}

export type DecryptedChalkEvent =
  | {
      kind: 'stroke:add';
      stroke: ChalkStroke;
    }
  | {
      kind: 'page:add';
      page: { id: string; title: string };
    }
  | {
      kind: 'page:clear';
      pageId: string;
    }
  | {
      kind: 'stroke:undo';
      pageId: string;
      strokeId: string;
    };

export interface EntranceNotice {
  id: string;
  participantId: string;
  name: string;
  initials: string;
  kind: 'joined' | 'returned';
  timestamp: number;
}

export interface FloatingReaction {
  id: string;
  emoji: string;
  senderName: string;
  leftPct: number;
  timestamp: number;
}

export const MAX_ROOM_CAPACITY = 56;

export const CAMERA_FILTERS: {
  id: CameraFilterId;
  label: string;
  year: string;
  description: string;
  category: 'classic' | 'beauty';
}[] = [
  {
    id: 'natural',
    label: 'Natural Optics',
    year: 'Clear',
    description: 'Unfiltered lens feed',
    category: 'classic',
  },
  {
    id: 'super8',
    label: 'Super 8 Sepia',
    year: '1972',
    description: 'Warm sepia tone & subtle film grain',
    category: 'classic',
  },
  {
    id: 'polaroid74',
    label: "Polaroid '74",
    year: '1974',
    description: 'Amber-washed highlights & soft edge vignette',
    category: 'classic',
  },
  {
    id: 'crt_noir',
    label: 'CRT Noir',
    year: '1976',
    description: 'Monochrome broadcast scanlines & contrast',
    category: 'classic',
  },
  {
    id: 'porcelain_glow',
    label: 'Porcelain Glow',
    year: 'Beauty',
    description: 'Soft-focus skin smoothing & luminous studio fill',
    category: 'beauty',
  },
  {
    id: 'rose_quartz',
    label: 'Rose Quartz',
    year: 'Beauty',
    description: 'Delicate rosy cheek warmth & pearlescent blur',
    category: 'beauty',
  },
  {
    id: 'golden_hour',
    label: 'Golden Hour',
    year: 'Beauty',
    description: 'Sun-kissed radiance & flattering amber softness',
    category: 'beauty',
  },
  {
    id: 'velvet_bloom',
    label: 'Velvet Bloom',
    year: 'Beauty',
    description: 'Airbrushed matte complexion & gentle peach glow',
    category: 'beauty',
  },
];

// Client -> Server WebSocket messages
export type ClientWsMessage =
  | {
      type: 'room:join';
      roomCode: string;
      name: string;
      micOn: boolean;
      camOn: boolean;
      filter: CameraFilterId;
      publicKeyJwk: JsonWebKey;
      verificationToken: string;
      clientSessionId?: string;
    }
  | {
      type: 'room:leave';
    }
  | {
      type: 'media:state';
      micOn: boolean;
      camOn: boolean;
      screenSharing: boolean;
      filter: CameraFilterId;
    }
  | {
      type: 'hand:toggle';
      raised: boolean;
    }
  | {
      type: 'webrtc:signal';
      targetId: string;
      signalType: 'offer' | 'answer' | 'ice';
      payload: unknown;
    }
  | {
      type: 'e2ee:wrap-key';
      targetId: string;
      senderPublicKeyJwk: JsonWebKey;
      wrappedEnvelope: EncryptedEnvelope;
    }
  | {
      type: 'chat:send';
      scopeId: string;
      envelope: EncryptedEnvelope;
    }
  | {
      type: 'dm:send';
      recipientId: string;
      envelope: EncryptedEnvelope;
    }
  | {
      type: 'chalk:send';
      scopeId: string;
      envelope: EncryptedEnvelope;
    }
  | {
      type: 'reaction:send';
      scopeId: string;
      envelope: EncryptedEnvelope;
    }
  | {
      type: 'breakout:create';
      count: number;
      autoAssign: boolean;
    }
  | {
      type: 'breakout:switch';
      breakoutRoomId: string | null;
    }
  | {
      type: 'breakout:assign';
      participantId: string;
      breakoutRoomId: string | null;
    }
  | {
      type: 'breakout:recall-all';
    }
  | {
      type: 'breakout:close-all';
    }
  | {
      type: 'host:lower-all-hands';
    }
  | {
      type: 'host:mute-all';
    }
  | {
      type: 'host:set-participant-mic';
      participantId: string;
      micOn: boolean;
    }
  | {
      type: 'host:set-cohost';
      participantId: string;
      isCohost: boolean;
    }
  | {
      type: 'host:pin-participant';
      participantId: string | null;
    }
  | {
      type: 'host:toggle-waiting-room';
      enabled: boolean;
    }
  | {
      type: 'host:admit-waiting';
      guestId: string | 'all';
    }
  | {
      type: 'host:decline-waiting';
      guestId: string;
    }
  | {
      type: 'ping';
    };

// Server -> Client WebSocket messages
export type ServerWsMessage =
  | {
      type: 'room:joined';
      selfId: string;
      roomCode: string;
      maxCapacity: number;
      participants: Participant[];
      breakoutRooms: BreakoutRoom[];
      pinnedParticipantId: string | null;
      waitingRoomEnabled: boolean;
      waitingGuests: WaitingGuest[];
      chalkHistory: EncryptedEnvelope[];
      chatHistory: { senderId: string; envelope: EncryptedEnvelope }[];
    }
  | {
      type: 'room:waiting';
      roomCode: string;
      guestId: string;
      name: string;
    }
  | {
      type: 'room:declined';
      message: string;
    }
  | {
      type: 'room:error';
      code: 'ROOM_FULL' | 'INVALID_INPUT' | 'UNAUTHORIZED';
      message: string;
    }
  | {
      type: 'user:joined';
      participant: Participant;
    }
  | {
      type: 'user:left';
      participantId: string;
      name: string;
      newHostId: string | null;
    }
  | {
      type: 'participant:updated';
      participant: Participant;
    }
  | {
      type: 'webrtc:signal';
      fromId: string;
      signalType: 'offer' | 'answer' | 'ice';
      payload: unknown;
    }
  | {
      type: 'e2ee:request-key';
      requesterId: string;
      requesterPublicKeyJwk: JsonWebKey;
    }
  | {
      type: 'e2ee:wrapped-key';
      fromId: string;
      senderPublicKeyJwk: JsonWebKey;
      wrappedEnvelope: EncryptedEnvelope;
    }
  | {
      type: 'chat:message';
      scopeId: string;
      senderId: string;
      envelope: EncryptedEnvelope;
    }
  | {
      type: 'dm:message';
      senderId: string;
      recipientId: string;
      senderPublicKeyJwk: JsonWebKey | null;
      envelope: EncryptedEnvelope;
    }
  | {
      type: 'chalk:event';
      scopeId: string;
      senderId: string;
      envelope: EncryptedEnvelope;
    }
  | {
      type: 'reaction:event';
      scopeId: string;
      senderId: string;
      envelope: EncryptedEnvelope;
    }
  | {
      type: 'breakout:updated';
      breakoutRooms: BreakoutRoom[];
      participants: Participant[];
      recallNotice?: string;
    }
  | {
      type: 'scope:history';
      scopeId: string;
      chalkHistory: EncryptedEnvelope[];
      chatHistory: { senderId: string; envelope: EncryptedEnvelope }[];
    }
  | {
      type: 'host:hands-lowered';
    }
  | {
      type: 'host:muted-all';
      byHostName: string;
    }
  | {
      type: 'host:mic-override';
      micOn: boolean;
      byHostName: string;
    }
  | {
      type: 'host:cohost-updated';
      participantId: string;
      isCohost: boolean;
      byHostName: string;
    }
  | {
      type: 'host:pinned';
      participantId: string | null;
    }
  | {
      type: 'waiting-room:updated';
      waitingRoomEnabled: boolean;
      waitingGuests: WaitingGuest[];
    }
  | {
      type: 'pong';
    };
