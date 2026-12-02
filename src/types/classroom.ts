export type CameraFilterId =
  | 'natural'
  | 'super8'
  | 'polaroid74'
  | 'crt_noir'
  | 'porcelain_glow'
  | 'rose_quartz'
  | 'golden_hour'
  | 'velvet_bloom';

export type ClassroomRole = 'professor' | 'student';

export type StageViewMode = 'spotlight' | 'gallery' | 'chalkboard';

export type DrawerTab = 'none' | 'chat' | 'people' | 'breakouts' | 'security';

export interface Participant {
  id: string;
  name: string;
  initials: string;
  isHost: boolean;
  isCohost?: boolean;
  canUseBlackboard?: boolean;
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

export interface PublicHallListing {
  roomCode: string;
  title: string;
  hostName: string;
  hostAffiliation: string;
  participantCount: number;
  maxCapacity: number;
  roomLocked: boolean;
  waitingRoomEnabled: boolean;
  createdAt: number;
}

export interface FloatingReaction {
  id: string;
  emoji: string;
  senderName: string;
  leftPct: number;
  timestamp: number;
}

// 101 students + 1 professor = 102 total Main Hall seats
export const MAX_ROOM_CAPACITY = 102;
export const MAX_STUDENT_CAPACITY = 101;

export const CAMERA_FILTERS: {
  id: CameraFilterId;
  label: string;
  year: string;
  description: string;
  category: 'classic' | 'beauty';
}[] = [
  {
    id: 'natural',
    label: 'Original',
    year: 'Standard',
    description: 'No filter applied',
    category: 'classic',
  },
  {
    id: 'super8',
    label: 'Warm Film',
    year: 'Classic',
    description: 'Soft warm tone & gentle contrast',
    category: 'classic',
  },
  {
    id: 'polaroid74',
    label: 'Soft Amber',
    year: 'Classic',
    description: 'Warm highlights & subtle vignette',
    category: 'classic',
  },
  {
    id: 'crt_noir',
    label: 'Black & White',
    year: 'Classic',
    description: 'Clean monochrome tone',
    category: 'classic',
  },
  {
    id: 'porcelain_glow',
    label: 'Soft Glow',
    year: 'Beauty',
    description: 'Gentle skin smoothing & bright fill',
    category: 'beauty',
  },
  {
    id: 'rose_quartz',
    label: 'Rosy Glow',
    year: 'Beauty',
    description: 'Subtle rosy warmth & soft focus',
    category: 'beauty',
  },
  {
    id: 'golden_hour',
    label: 'Golden Hour',
    year: 'Beauty',
    description: 'Warm sunlit tone & soft clarity',
    category: 'beauty',
  },
  {
    id: 'velvet_bloom',
    label: 'Smooth Matte',
    year: 'Beauty',
    description: 'Even complexion & gentle warmth',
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
      role?: ClassroomRole;
      clientSessionId?: string;
      title?: string;
      isPublic?: boolean;
      hostAffiliation?: string;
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
      type: 'host:remove-participant';
      participantId: string;
    }
  | {
      type: 'host:toggle-lock';
      locked: boolean;
    }
  | {
      type: 'host:toggle-student-chat';
      enabled: boolean;
    }
  | {
      type: 'host:toggle-blackboard-access';
      restricted: boolean;
    }
  | {
      type: 'host:set-participant-blackboard';
      participantId: string;
      canDraw: boolean;
    }
  | {
      type: 'host:end-session';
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
      hallTitle: string;
      isPublic: boolean;
      maxCapacity: number;
      participants: Participant[];
      breakoutRooms: BreakoutRoom[];
      pinnedParticipantId: string | null;
      waitingRoomEnabled: boolean;
      waitingGuests: WaitingGuest[];
      roomLocked: boolean;
      studentChatEnabled: boolean;
      blackboardRestricted: boolean;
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
      type: 'room:kicked';
      message: string;
    }
  | {
      type: 'room:ended';
      message: string;
    }
  | {
      type: 'room:error';
      code:
        | 'ROOM_FULL'
        | 'ROOM_LOCKED'
        | 'HOST_EXISTS'
        | 'REMOVED'
        | 'INVALID_INPUT'
        | 'UNAUTHORIZED';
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
      type: 'room:controls-updated';
      roomLocked: boolean;
      studentChatEnabled: boolean;
      blackboardRestricted: boolean;
      notice?: string;
    }
  | {
      type: 'pong';
    };
