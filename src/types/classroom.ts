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

export type DrawerTab =
  | 'none'
  | 'chat'
  | 'people'
  | 'breakouts'
  | 'archive'
  | 'attendance'
  | 'security';

export type VideoQualityPreset = 'auto' | '480p' | '720p' | '1080p';

export type ResolvedVideoQuality = '480p' | '720p' | '1080p';

export type PerformanceProfilePreference = 'auto' | 'full' | 'balanced' | 'lite';

export type EffectivePerformanceProfile = 'full' | 'balanced' | 'lite';

export interface AudioProcessingPreferences {
  inputDeviceId: string;
  outputDeviceId: string;
  echoCancellation: boolean;
  noiseSuppression: boolean;
  autoGainControl: boolean;
  naturalVoiceMode: boolean;
}

export interface AudioTrackDiagnostics {
  hasLiveTrack: boolean;
  deviceLabel: string;
  echoCancellation: boolean | null;
  noiseSuppression: boolean | null;
  autoGainControl: boolean | null;
  sampleRate: number | null;
  channelCount: number | null;
}

export interface VideoQualityDiagnostics {
  requestedPreset: VideoQualityPreset;
  effectivePreset: ResolvedVideoQuality;
  capturedWidth: number | null;
  capturedHeight: number | null;
  capturedFps: number | null;
  negotiatedWidth: number | null;
  negotiatedHeight: number | null;
  negotiatedFps: number | null;
  outboundBitrateKbps: number | null;
  activeCodec: string | null;
  cappedByHardware: boolean;
  cappedByNetwork: boolean;
  cappedByProfile: boolean;
  statusNote: string | null;
}

export interface NetworkTelemetrySnapshot {
  online: boolean;
  rttMs: number | null;
  packetLossPct: number | null;
  downlinkMbps: number | null;
  effectiveType: string | null;
  health: 'good' | 'fair' | 'poor' | 'offline';
}

export type CaptionFontSize = 'sm' | 'md' | 'lg' | 'xl';
export type CaptionBackgroundStyle = 'dark' | 'contrast' | 'parchment';
export type CaptionPosition = 'bottom' | 'top';

export interface CaptionSettings {
  enabled: boolean;
  language: string;
  fontSize: CaptionFontSize;
  background: CaptionBackgroundStyle;
  position: CaptionPosition;
}

export interface DecryptedCaptionPayload {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  isFinal: boolean;
  language: string;
  timestamp: number;
}

export interface CaptionEntry extends DecryptedCaptionPayload {
  scopeId: string;
}

export interface EchoFeedbackWarning {
  id: string;
  kind: 'same-room' | 'acoustic-loop' | 'duplicate-track';
  title: string;
  message: string;
  suggestion: string;
}

export type AssistantActiveSurface =
  | 'default'
  | 'waiting_room'
  | 'media_audio'
  | 'media_video'
  | 'media_performance'
  | 'captions'
  | 'blackboard'
  | 'recording_setup'
  | 'recording_stop'
  | 'recording_processing'
  | 'recording_ready'
  | 'cloud_storage'
  | 'attendance'
  | 'archive'
  | 'people'
  | 'chat'
  | 'breakouts'
  | 'security'
  | 'share'
  | 'teacher_prep'
  | 'filters';

export interface AssistantScreenContext {
  view: 'security' | 'welcome' | 'lobby' | 'attendance_form' | 'classroom';
  activeSurface?: AssistantActiveSurface;
  role: ClassroomRole | 'both';
  isHost: boolean;
  isCohost: boolean;
  isPracticeMode: boolean;
  hallTitle?: string;
  stageMode?: StageViewMode;
  micOn?: boolean;
  camOn?: boolean;
  screenSharing?: boolean;
  hasScreenAudio?: boolean;
  screenAudioMuted?: boolean;
  recordingStatus?: 'idle' | RecordingLifecycleStatus;
  recordingSupported?: boolean;
  waitingRoomEnabled?: boolean;
  roomLocked?: boolean;
  studentChatEnabled?: boolean;
  blackboardRestricted?: boolean;
  canUseBlackboard?: boolean;
  canViewAttendance?: boolean;
  canDownloadAttendance?: boolean;
  canManageAttendance?: boolean;
  captionsEnabled?: boolean;
  speechSupported?: boolean;
  pipSupported?: boolean;
  pipActive?: boolean;
  browserFullscreenSupported?: boolean;
  isFocusFullscreen?: boolean;
  barsVisibility?: 'all' | 'hide-upper' | 'hide-lower' | 'hide-both';
  audioOnlyMode?: boolean;
  performanceProfile?: EffectivePerformanceProfile;
  videoQuality?: VideoQualityPreset;
  participantCount?: number;
  maxCapacity?: number;
  echoWarningActive?: boolean;
  speakerMuted?: boolean;
  spotlightIsScreenShare?: boolean;
  deviceClass?: 'mobile' | 'tablet' | 'desktop';
  themeMode?: 'light' | 'dark';
  hasCustomAvatar?: boolean;
  firebaseSignedIn?: boolean;
  savedHallsCount?: number;
  pwaInstalled?: boolean;
  isOnline?: boolean;
  liveControls?: string[];
}

export interface AttendancePermissionSet {
  viewAttendance: boolean;
  downloadReports: boolean;
  manageAttendance: boolean;
}

export type PresenceState = 'connected' | 'reconnecting';

export type MediaLinkStatus =
  | 'idle'
  | 'negotiating'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'failed'
  | 'standby'
  | 'breakout';

export type PeerInstabilityReason =
  | 'ice-disconnected'
  | 'ice-failed'
  | 'socket-reconnecting'
  | 'network-degraded';

export interface PeerMediaLinkInfo {
  status: MediaLinkStatus;
  rtcState: RTCPeerConnectionState | 'idle';
  iceState: RTCIceConnectionState | 'idle';
  hasAudio: boolean;
  hasVideo: boolean;
  retryCount: number;
  isUnstable?: boolean;
  instabilityReason?: PeerInstabilityReason | null;
  lastUpdatedAt: number;
}

export interface Participant {
  id: string;
  name: string;
  initials: string;
  avatarUrl?: string | null;
  isHost: boolean;
  isCohost?: boolean;
  canUseBlackboard?: boolean;
  attendancePermissions?: AttendancePermissionSet;
  micOn: boolean;
  camOn: boolean;
  screenSharing: boolean;
  handRaisedAt: number | null;
  breakoutRoomId: string | null;
  filter: CameraFilterId;
  publicKeyJwk: JsonWebKey | null;
  joinedAt: number;
  presenceState?: PresenceState;
  lastSeenAt?: number;
  sessionEpoch?: number;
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
  avatarUrl?: string | null;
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

export type ChatDeliveryStatus = 'sent' | 'pending' | 'failed';

export interface DecryptedChatPayload {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
}

export interface ChatMessage extends DecryptedChatPayload {
  scopeId: string;
  deliveryStatus?: ChatDeliveryStatus;
  hydratedFromSessionCache?: boolean;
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
  deliveryStatus?: ChatDeliveryStatus;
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
  avatarUrl?: string | null;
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
    description: 'Native resolution, zero processing overhead',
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
      avatarUrl?: string | null;
      publicKeyJwk: JsonWebKey;
      verificationToken: string;
      role?: ClassroomRole;
      clientSessionId?: string;
      seatToken?: string;
      instanceId?: string;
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
      avatarUrl?: string | null;
    }
  | {
      type: 'hand:toggle';
      raised: boolean;
    }
  | {
      type: 'webrtc:signal';
      targetId: string;
      signalType: 'offer' | 'answer' | 'ice' | 'renegotiate-request';
      payload: unknown;
    }
  | {
      type: 'e2ee:request-key';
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
      type: 'caption:send';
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
      type: 'host:set-attendance-permissions';
      participantId: string;
      permissions: AttendancePermissionSet;
    }
  | {
      type: 'host:recording-state';
      state: 'recording' | 'paused' | 'stopped';
      startedAt?: number;
      durationSec?: number;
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
      apiToken: string;
      seatToken?: string;
      roomCode: string;
      hallTitle: string;
      isPublic: boolean;
      maxCapacity: number;
      sameNetworkCount?: number;
      recordingState?: 'idle' | 'recording' | 'paused';
      recordingStartedAt?: number | null;
      recordingDurationSec?: number;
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
      type: 'room:api-token';
      apiToken: string;
      seatToken?: string;
    }
  | {
      type: 'recording:status';
      state: 'idle' | 'recording' | 'paused';
      lecturerName: string;
      startedAt: number | null;
      durationSec: number;
      notice?: string;
    }
  | {
      type: 'attendance:updated';
      roomCode: string;
      sessionId: string;
      submissionCount: number;
    }
  | {
      type: 'room:same-network';
      sameNetworkCount: number;
    }
  | {
      type: 'room:waiting';
      roomCode: string;
      guestId: string;
      name: string;
      waitingForHost?: boolean;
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
      type: 'room:superseded';
      message: string;
    }
  | {
      type: 'room:state-sync';
      participants: Participant[];
      breakoutRooms: BreakoutRoom[];
      pinnedParticipantId: string | null;
      waitingRoomEnabled: boolean;
      waitingGuests: WaitingGuest[];
      roomLocked: boolean;
      studentChatEnabled: boolean;
      blackboardRestricted: boolean;
    }
  | {
      type: 'room:error';
      code:
        | 'ROOM_FULL'
        | 'ROOM_LOCKED'
        | 'ROOM_NOT_FOUND'
        | 'HOST_EXISTS'
        | 'REMOVED'
        | 'INVALID_INPUT'
        | 'SESSION_SUPERSEDED'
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
      signalType: 'offer' | 'answer' | 'ice' | 'renegotiate-request';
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
      type: 'caption:event';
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

export type RecordingLifecycleStatus =
  | 'recording'
  | 'paused'
  | 'uploading'
  | 'processing'
  | 'ready'
  | 'failed';

export type StorageDestinationId =
  | 'server'
  | 'device'
  | 'google_drive'
  | 'onedrive'
  | 'dropbox';

export interface RecordingCaptureSummary {
  teacherAudio: boolean;
  teacherVideo: boolean;
  screenShare: boolean;
  classroomAudio: boolean;
  blackboardIncluded: boolean;
  note: string;
}

export interface CloudStorageFileRef {
  provider: 'google_drive' | 'onedrive' | 'dropbox';
  fileId: string;
  fileName: string;
  webUrl: string;
  folderName: string;
  uploadedAt: number;
  verified: boolean;
}

export interface LectureRecordingRecord {
  id: string;
  roomCode: string;
  hallTitle: string;
  title: string;
  description: string;
  lecturerName: string;
  createdAt: number;
  updatedAt: number;
  durationSec: number;
  status: RecordingLifecycleStatus;
  errorMessage: string | null;
  captureSummary: RecordingCaptureSummary;
  mimeType: string;
  ext: 'mp4' | 'webm';
  downloadFilename: string;
  fileSizeBytes: number;
  totalChunks: number | null;
  receivedChunks: number[];
  storageDestination: StorageDestinationId;
  cloudFile: CloudStorageFileRef | null;
  published: boolean;
  allowStudentDownload: boolean;
  hasCaptions: boolean;
  retentionExpiresAt: number | null;
}

export type AttendanceEntryStatus =
  | 'student_submitted'
  | 'teacher_verified'
  | 'manually_added';

export interface AttendanceEntryRecord {
  id: string;
  fullName: string;
  registrationNumber: string;
  email: string;
  submittedAt: number;
  status: AttendanceEntryStatus;
  recordedBy: string;
  updatedAt: number;
}

export interface AttendanceAuditEntry {
  id: string;
  timestamp: number;
  actorName: string;
  actorRole: 'professor' | 'ta' | 'student';
  action: string;
  details: string;
}

export interface AttendanceRosterItem {
  registrationNumber: string;
  fullName?: string;
}

export interface AttendanceSessionRecord {
  id: string;
  roomCode: string;
  classroomName: string;
  title: string;
  lecturerName: string;
  createdAt: number;
  closingTime: number | null;
  status: 'open' | 'closed';
  roster: AttendanceRosterItem[];
  submissions: AttendanceEntryRecord[];
  auditTrail: AttendanceAuditEntry[];
}

export interface CloudProviderAvailability {
  google_drive: {
    supported: boolean;
    mode: 'firebase_google_oauth';
    folderName: string;
    note: string;
  };
  onedrive: {
    supported: boolean;
    configured: boolean;
    note: string;
  };
  dropbox: {
    supported: boolean;
    configured: boolean;
    note: string;
  };
}
