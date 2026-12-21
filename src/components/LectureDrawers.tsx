import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Check,
  ClipboardCheck,
  DoorClosed,
  DoorOpen,
  Film,
  Hand,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  PenLine,
  Pin,
  PinOff,
  Power,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Unlock,
  UserX,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  AttendancePermissionSet,
  BreakoutRoom,
  ChatMessage,
  DirectMessage,
  DrawerTab,
  MAX_ROOM_CAPACITY,
  Participant,
  PeerMediaLinkInfo,
  WaitingGuest,
} from '../types/classroom';
import { LinkClassification } from '../utils/links';
import { playMechanicalClick } from '../utils/sound';
import { AttendanceRegisterPanel } from './AttendanceRegisterPanel';
import { LectureArchivePanel } from './LectureArchivePanel';
import { RichMessageText } from './RichMessageText';
import { ScholarAvatar } from './ScholarAvatar';

interface LectureDrawersProps {
  openTab: DrawerTab;
  onSelectTab: (tab: DrawerTab) => void;
  onClose: () => void;
  selfId: string;
  isHost: boolean;
  isCohost: boolean;
  wsStatus: 'connecting' | 'waiting' | 'connected' | 'error';
  isReconnecting?: boolean;
  networkOnline?: boolean;
  audioOnlyMode?: boolean;
  peerConnectionStates: Map<string, RTCPeerConnectionState>;
  peerMediaLinks: Map<string, PeerMediaLinkInfo>;
  onRetryPeerMedia?: (peerId?: string) => void;
  participants: Participant[];
  scopeParticipants: Participant[];
  breakoutRooms: BreakoutRoom[];
  pinnedParticipantId: string | null;
  waitingRoomEnabled: boolean;
  waitingGuests: WaitingGuest[];
  roomLocked: boolean;
  studentChatEnabled: boolean;
  blackboardRestricted: boolean;
  currentScopeId: string;
  chatMessages: ChatMessage[];
  directMessages: Map<string, DirectMessage[]>;
  unreadDmCounts: Map<string, number>;
  activeDmPeerId: string | null;
  onSelectDmPeer: (peerId: string | null) => void;
  safetyFingerprint: string;
  sfxEnabled: boolean;
  onToggleSfx: () => void;
  onSendChat: (text: string) => void;
  onSendDirectMessage: (recipientId: string, text: string) => void;
  onLowerAllHands: () => void;
  onMuteAll: () => void;
  onSetParticipantMic: (participantId: string, micOn: boolean) => void;
  onSetParticipantCohost: (participantId: string, isCohost: boolean) => void;
  onPinParticipant: (participantId: string | null) => void;
  onToggleWaitingRoom: (enabled: boolean) => void;
  onAdmitWaiting: (guestId: string | 'all') => void;
  onDeclineWaiting: (guestId: string) => void;
  onRemoveParticipant: (participantId: string) => void;
  onToggleRoomLock: (locked: boolean) => void;
  onToggleStudentChat: (enabled: boolean) => void;
  onToggleBlackboardRestricted: (restricted: boolean) => void;
  onSetParticipantBlackboard: (participantId: string, canDraw: boolean) => void;
  onEndSessionForEveryone: () => void;
  onCreateBreakouts: (count: number, autoAssign: boolean) => void;
  onSwitchBreakout: (breakoutRoomId: string | null) => void;
  onAssignBreakout: (participantId: string, breakoutRoomId: string | null) => void;
  onRecallAllBreakouts: () => void;
  onCloseAllBreakouts: () => void;
  onSelectLink?: (link: LinkClassification) => void;
  roomCode: string;
  hallTitle: string;
  apiToken: string | null;
  attendancePermissions: AttendancePermissionSet;
  attendanceUpdatedTick: number;
  archiveRefreshSignal?: number;
  onOpenCloudSettings: () => void;
  onSetParticipantAttendancePermissions: (
    participantId: string,
    permissions: AttendancePermissionSet,
  ) => void;
}

export const LectureDrawers: React.FC<LectureDrawersProps> = ({
  openTab,
  onSelectTab,
  onClose,
  selfId,
  isHost,
  isCohost,
  wsStatus,
  isReconnecting = false,
  networkOnline = true,
  audioOnlyMode = false,
  peerConnectionStates,
  peerMediaLinks,
  onRetryPeerMedia,
  participants,
  scopeParticipants,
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
  activeDmPeerId,
  onSelectDmPeer,
  safetyFingerprint,
  sfxEnabled,
  onToggleSfx,
  onSendChat,
  onSendDirectMessage,
  onLowerAllHands,
  onMuteAll,
  onSetParticipantMic,
  onSetParticipantCohost,
  onPinParticipant,
  onToggleWaitingRoom,
  onAdmitWaiting,
  onDeclineWaiting,
  onRemoveParticipant,
  onToggleRoomLock,
  onToggleStudentChat,
  onToggleBlackboardRestricted,
  onSetParticipantBlackboard,
  onEndSessionForEveryone,
  onCreateBreakouts,
  onSwitchBreakout,
  onAssignBreakout,
  onRecallAllBreakouts,
  onCloseAllBreakouts,
  onSelectLink,
  roomCode,
  hallTitle,
  apiToken,
  attendancePermissions,
  attendanceUpdatedTick,
  archiveRefreshSignal = 0,
  onOpenCloudSettings,
  onSetParticipantAttendancePermissions,
}) => {
  const [draft, setDraft] = useState('');
  const [roomCount, setRoomCount] = useState(3);
  const [autoAssign, setAutoAssign] = useState(true);
  const [rosterSearch, setRosterSearch] = useState('');
  const [rosterFilter, setRosterFilter] = useState<'all' | 'raised' | 'scope'>('all');
  const [confirmEndSession, setConfirmEndSession] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const prevChatOpenContextRef = useRef<string>('');

  useEffect(() => {
    if (openTab === 'chat') {
      const ctx = `${openTab}:${activeDmPeerId ?? currentScopeId}`;
      const contextChanged = prevChatOpenContextRef.current !== ctx;
      prevChatOpenContextRef.current = ctx;
      const el = chatScrollRef.current;
      const nearBottom =
        !el || el.scrollHeight - el.scrollTop - el.clientHeight < 140;
      if (contextChanged || nearBottom) {
        chatEndRef.current?.scrollIntoView({
          behavior: contextChanged ? 'auto' : 'smooth',
        });
      }
    } else {
      prevChatOpenContextRef.current = '';
    }
    if (openTab !== 'people') {
      setConfirmEndSession(false);
    }
  }, [chatMessages, directMessages, activeDmPeerId, currentScopeId, openTab]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openTab !== 'none') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openTab, onClose]);

  if (openTab === 'none') return null;

  const raisedHands = participants
    .filter((p) => p.handRaisedAt !== null)
    .sort((a, b) => (a.handRaisedAt ?? 0) - (b.handRaisedAt ?? 0));

  const currentScopeLabel =
    currentScopeId === 'main'
      ? 'Main Hall'
      : breakoutRooms.find((r) => r.id === currentScopeId)?.name ?? 'Study Room';

  const visibleMessages = chatMessages.filter((m) => m.scopeId === currentScopeId);
  const totalUnreadDms = Array.from(unreadDmCounts.values()).reduce((sum, n) => sum + n, 0);
  const activeDmMessages = activeDmPeerId ? directMessages.get(activeDmPeerId) ?? [] : [];
  const activeDmPartner = activeDmPeerId
    ? participants.find((p) => p.id === activeDmPeerId) ?? null
    : null;
  const activeDmFallbackName =
    activeDmPartner?.name ??
    activeDmMessages.find((m) => m.senderId === activeDmPeerId)?.senderName ??
    'Member';

  const dmThreadIds = Array.from(
    new Set([
      ...Array.from(directMessages.keys()),
      ...Array.from(unreadDmCounts.keys()),
      ...(activeDmPeerId ? [activeDmPeerId] : []),
    ]),
  );

  const canManageWaitingRoom = isHost || isCohost;
  const canSendChat = isHost || isCohost || studentChatEnabled;
  const isConnectionPaused = !networkOnline || wsStatus !== 'connected' || isReconnecting;
  const hasSafetyFingerprint = Boolean(safetyFingerprint && safetyFingerprint !== 'Pending...');

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSendChat || !draft.trim()) return;
    playMechanicalClick('on');
    if (activeDmPeerId) {
      if (!activeDmPartner) return;
      onSendDirectMessage(activeDmPeerId, draft);
    } else {
      onSendChat(draft);
    }
    setDraft('');
    requestAnimationFrame(() => {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    });
  };

  return (
    <aside
      aria-label="Main Hall drawer"
      className="fixed inset-x-0 bottom-0 top-14 lg:static lg:inset-auto lg:w-[370px] z-40 flex flex-col bg-[var(--bg-surface)] border-t lg:border-t-0 lg:border-l border-[var(--border-strong)] rounded-t-3xl lg:rounded-none overflow-hidden shadow-2xl lg:shadow-none"
    >
      {/* Mobile grab handle */}
      <div className="lg:hidden w-10 h-1 bg-[var(--border-hover)] rounded-full mx-auto mt-2.5 mb-1 shrink-0" />

      {/* Drawer Tab Bar */}
      <div className="px-3 py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto lecture-scroll min-w-0">
          {[
            { id: 'chat' as const, label: 'Chat', icon: MessageSquare, badge: totalUnreadDms },
            {
              id: 'people' as const,
              label: `People (${participants.length})`,
              icon: Users,
              badge: canManageWaitingRoom ? waitingGuests.length : 0,
            },
            { id: 'archive' as const, label: 'Archive', icon: Film, badge: 0 },
            ...(isHost || (isCohost && attendancePermissions.viewAttendance)
              ? [
                  {
                    id: 'attendance' as const,
                    label: 'Register',
                    icon: ClipboardCheck,
                    badge: 0,
                  },
                ]
              : []),
            { id: 'breakouts' as const, label: 'Breakouts', icon: DoorOpen, badge: 0 },
            { id: 'security' as const, label: 'Privacy', icon: ShieldCheck, badge: 0 },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = openTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  onSelectTab(tab.id);
                }}
                className={`min-h-[38px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                {tab.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                      active ? 'bg-[var(--accent-contrast)] text-[var(--accent)]' : 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                    }`}
                  >
                    +{tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            playMechanicalClick('off');
            onClose();
          }}
          aria-label="Close drawer"
          className="min-w-[38px] min-h-[38px] rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center justify-center shrink-0 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* CHAT TAB (Classroom Chat + Private Direct Messages) */}
      {openTab === 'chat' && (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Channel / Private DM Selector Strip */}
          <div className="px-3 py-2 bg-[var(--bg-recessed)] border-b border-[var(--border-subtle)] flex items-center gap-1.5 overflow-x-auto lecture-scroll shrink-0">
            <button
              type="button"
              onClick={() => {
                playMechanicalClick('on');
                onSelectDmPeer(null);
              }}
              className={`min-h-[32px] px-2.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeDmPeerId === null
                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)] font-semibold'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-strong)] hover:text-[var(--text-primary)]'
              }`}
            >
              {currentScopeLabel}
            </button>

            {dmThreadIds.map((peerId) => {
              const p = participants.find((item) => item.id === peerId);
              const label =
                p?.name ??
                (directMessages.get(peerId) ?? []).find((m) => m.senderId === peerId)?.senderName ??
                'Member';
              const unread = unreadDmCounts.get(peerId) ?? 0;
              const active = activeDmPeerId === peerId;
              return (
                <button
                  key={peerId}
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    onSelectDmPeer(peerId);
                  }}
                  className={`min-h-[32px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)] font-semibold'
                      : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] hover:border-[var(--border-hover)]'
                  }`}
                >
                  <Lock className="w-3 h-3 shrink-0" />
                  <span className="max-w-[110px] truncate">{label}</span>
                  {unread > 0 && !active && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-[10px] font-bold tabular-nums">
                      {unread}
                    </span>
                  )}
                </button>
              );
            })}

            {participants.some((p) => p.id !== selfId) && (
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  onSelectTab('people');
                }}
                className="min-h-[32px] px-2.5 rounded-lg text-[11px] font-medium text-[var(--accent-text)] hover:bg-[var(--bg-elevated)] whitespace-nowrap shrink-0 cursor-pointer"
              >
                + Message person
              </button>
            )}
          </div>

          {isConnectionPaused && (
            <div
              role="status"
              aria-live="polite"
              className="px-3.5 py-2 bg-[var(--accent-soft)] border-b border-[var(--accent)]/35 flex items-start gap-2 text-[11px] leading-snug text-[var(--text-primary)] shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[var(--accent-text)] animate-spin shrink-0 mt-0.5" />
              <span>
                Connection paused, reconnecting. Recent encrypted messages stay saved here, and
                anything you send now is queued to deliver automatically.
              </span>
            </div>
          )}

          {activeDmPeerId ? (
            <>
              <div className="px-4 py-2 bg-[var(--bg-recessed)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('off');
                      onSelectDmPeer(null);
                    }}
                    aria-label="Back to room chat"
                    className="text-[var(--accent-text)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <Lock className="w-3 h-3 text-[var(--accent-text)] shrink-0" />
                    <span className="text-[var(--text-primary)] font-medium truncate">
                      Private with {activeDmFallbackName}
                    </span>
                  </span>
                </div>
                <span className="shrink-0">
                  {activeDmPartner ? 'E2EE · Saved' : 'Left class'}
                </span>
              </div>

              <div
                ref={chatScrollRef}
                className="flex-1 overflow-y-auto lecture-scroll p-4 space-y-3"
              >
                {activeDmMessages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center px-4 py-10">
                    <Lock className="w-7 h-7 text-[var(--text-muted)] mb-2" />
                    <p className="text-sm font-medium text-[var(--text-primary)]">
                      Private chat with {activeDmFallbackName}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)] mt-1">
                      Messages stay end-to-end encrypted directly between you and{' '}
                      {activeDmFallbackName} for this session.
                    </p>
                  </div>
                ) : (
                  activeDmMessages.map((msg) => {
                    const mine = msg.senderId === selfId;
                    const isPending = msg.deliveryStatus === 'pending';
                    const isFailed = msg.deliveryStatus === 'failed';
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                      >
                        <div className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] mb-1">
                          <span className="font-medium text-[var(--accent-text)]">
                            {mine ? 'You' : msg.senderName}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {new Date(msg.timestamp).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <div
                          className={`max-w-[85%] px-3.5 py-2 rounded-2xl text-sm leading-relaxed break-words ${
                            mine
                              ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                              : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)]'
                          } ${isPending ? 'opacity-80' : ''}`}
                        >
                          <RichMessageText
                            text={msg.text}
                            mine={mine}
                            onSelectLink={(cls) => onSelectLink?.(cls)}
                          />
                        </div>
                        {isPending && (
                          <span className="mt-1 text-[10px] text-[var(--text-secondary)]">
                            Queued encrypted · will send on reconnect
                          </span>
                        )}
                        {isFailed && (
                          <span className="mt-1 text-[10px] text-[var(--danger-text)]">
                            Not delivered (recipient left hall)
                          </span>
                        )}
                      </div>
                    );
                  })
                )}
                <div ref={chatEndRef} />
              </div>

              <form
                onSubmit={handleChatSubmit}
                className="p-3 border-t border-[var(--border-subtle)] bg-[var(--bg-recessed)] flex items-center gap-2 shrink-0"
              >
                <input
                  type="text"
                  value={draft}
                  disabled={!activeDmPartner || !canSendChat}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={
                    !canSendChat
                      ? 'Chat is paused by the professor'
                      : !activeDmPartner
                      ? `${activeDmFallbackName} left the class`
                      : isConnectionPaused
                      ? `Queue encrypted message for ${activeDmPartner.name}...`
                      : `Message ${activeDmPartner.name} privately...`
                  }
                  maxLength={800}
                  className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!draft.trim() || !activeDmPartner || !canSendChat}
                  aria-label="Send private message"
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-[var(--accent-contrast)] flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </>
          ) : (
            <>
              <div className="px-4 py-2 bg-[var(--bg-recessed)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
                <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                  <Lock className="w-3 h-3 text-[var(--accent-text)] shrink-0" />
                  <span className="truncate">
                    E2EE · {currentScopeLabel}
                    {hasSafetyFingerprint ? ` · ${safetyFingerprint.slice(0, 9)}` : ''}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    onSelectTab('security');
                  }}
                  title="View session encryption safety code"
                  className="tabular-nums shrink-0 text-[var(--accent-text)] hover:underline cursor-pointer"
                >
                  {scopeParticipants.length} present
                </button>
              </div>

              <div
                ref={chatScrollRef}
                className="flex-1 overflow-y-auto lecture-scroll p-4 space-y-3"
              >
                {visibleMessages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center px-4 py-10">
                    <MessageSquare className="w-7 h-7 text-[var(--text-muted)] mb-2" />
                    <p className="text-sm font-medium text-[var(--text-primary)]">No messages yet</p>
                    <p className="text-xs text-[var(--text-secondary)] mt-1">
                      Messages stay end-to-end encrypted and remembered for this session in{' '}
                      {currentScopeLabel}. Tap anyone in People to message privately.
                    </p>
                  </div>
                ) : (
                  visibleMessages.map((msg) => {
                    const mine = msg.senderId === selfId;
                    const isPending = msg.deliveryStatus === 'pending';
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                      >
                        <div className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] mb-1">
                          <span className="font-medium text-[var(--accent-text)]">
                            {mine ? 'You' : msg.senderName}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {new Date(msg.timestamp).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <div
                          className={`max-w-[85%] px-3.5 py-2 rounded-2xl text-sm leading-relaxed break-words ${
                            mine
                              ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                              : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)]'
                          } ${isPending ? 'opacity-80' : ''}`}
                        >
                          <RichMessageText
                            text={msg.text}
                            mine={mine}
                            onSelectLink={(cls) => onSelectLink?.(cls)}
                          />
                        </div>
                        {isPending && (
                          <span className="mt-1 text-[10px] text-[var(--text-secondary)]">
                            Queued encrypted · will send on reconnect
                          </span>
                        )}
                      </div>
                    );
                  })
                )}
                <div ref={chatEndRef} />
              </div>

              <form
                onSubmit={handleChatSubmit}
                className="p-3 border-t border-[var(--border-subtle)] bg-[var(--bg-recessed)] flex items-center gap-2 shrink-0"
              >
                <input
                  type="text"
                  value={draft}
                  disabled={!canSendChat}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={
                    !canSendChat
                      ? 'Chat is paused by the professor'
                      : isConnectionPaused
                      ? `Queue encrypted message for ${currentScopeLabel}...`
                      : `Message ${currentScopeLabel}...`
                  }
                  maxLength={800}
                  className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!draft.trim() || !canSendChat}
                  aria-label="Send message"
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-[var(--accent-contrast)] flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </>
          )}
        </div>
      )}

      {/* PEOPLE & ROSTER SIDEBAR TAB */}
      {openTab === 'people' && (() => {
        const searchTerm = rosterSearch.trim().toLowerCase();
        const filteredRoster = participants.filter((p) => {
          if (rosterFilter === 'raised' && p.handRaisedAt === null) return false;
          if (rosterFilter === 'scope' && (p.breakoutRoomId ?? 'main') !== currentScopeId) {
            return false;
          }
          if (searchTerm && !p.name.toLowerCase().includes(searchTerm)) return false;
          return true;
        });

        const getConnectionInfo = (person: Participant) => {
          if (person.id === selfId) {
            if (typeof navigator !== 'undefined' && !navigator.onLine) {
              return { label: 'Offline', tone: 'down' as const, canRetry: false };
            }
            if (isReconnecting) {
              return { label: 'Reconnecting Hall · Chat queuing', tone: 'pending' as const, canRetry: false };
            }
            if (wsStatus === 'connected') {
              return { label: 'In Hall · Chat Ready', tone: 'good' as const, canRetry: false };
            }
            if (wsStatus === 'connecting') {
              return { label: 'Joining Hall…', tone: 'pending' as const, canRetry: false };
            }
            return { label: 'Hall Disconnected', tone: 'down' as const, canRetry: false };
          }
          if (person.presenceState === 'reconnecting') {
            return { label: 'Seat Reconnecting', tone: 'down' as const, canRetry: false };
          }
          const personScope = person.breakoutRoomId ?? 'main';
          if (personScope !== currentScopeId) {
            return { label: 'In Breakout · Chat Ready', tone: 'breakout' as const, canRetry: false };
          }
          const mediaInfo = peerMediaLinks.get(person.id);
          const rtcState = mediaInfo?.rtcState ?? peerConnectionStates.get(person.id);
          if (mediaInfo?.status === 'standby') {
            return { label: 'In Hall · A/V Standby', tone: 'breakout' as const, canRetry: false };
          }
          if (mediaInfo?.status === 'failed') {
            return {
              label: audioOnlyMode ? 'In Hall · Audio Failed' : 'In Hall · A/V Failed',
              tone: 'down' as const,
              canRetry: true,
            };
          }
          if (mediaInfo?.isUnstable && mediaInfo?.status === 'connected') {
            return {
              label: audioOnlyMode ? 'In Hall · Audio Unstable' : 'In Hall · Unstable A/V',
              tone: 'pending' as const,
              canRetry: true,
            };
          }
          if (
            mediaInfo?.status === 'connected' ||
            (rtcState === 'connected' && mediaInfo?.status !== 'reconnecting')
          ) {
            return {
              label: audioOnlyMode ? 'In Hall · Audio-Only Live' : 'In Hall · A/V Live',
              tone: 'good' as const,
              canRetry: false,
            };
          }
          if (
            mediaInfo?.status === 'reconnecting' ||
            rtcState === 'disconnected' ||
            rtcState === 'failed' ||
            rtcState === 'closed'
          ) {
            return {
              label: audioOnlyMode ? 'In Hall · Audio Retry' : 'In Hall · Reconnecting A/V',
              tone: 'pending' as const,
              canRetry: true,
            };
          }
          return {
            label: audioOnlyMode ? 'In Hall · Audio Sync' : 'In Hall · Connecting A/V',
            tone: 'pending' as const,
            canRetry: false,
          };
        };

        return (
          <div className="flex-1 flex flex-col min-h-0">
            {/* Sticky Roster Summary, Search & Filter Bar */}
            <div className="p-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-recessed)] space-y-2.5 shrink-0">
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)] tabular-nums">
                <span className="font-medium text-[var(--text-primary)]">
                  Class roster · {participants.length} / {MAX_ROOM_CAPACITY}
                </span>
                {isHost && raisedHands.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('off');
                      onLowerAllHands();
                    }}
                    className="text-[var(--accent-text)] hover:text-[var(--text-primary)] font-medium cursor-pointer whitespace-nowrap"
                  >
                    Lower All Hands
                  </button>
                )}
              </div>

              {isHost ? (
                <div className="space-y-1.5 pt-0.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        playMechanicalClick('off');
                        onMuteAll();
                      }}
                      className="min-h-[34px] px-2.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--border-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <MicOff className="w-3.5 h-3.5 text-[var(--danger)]" />
                      <span>Mute All</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        playMechanicalClick(roomLocked ? 'off' : 'on');
                        onToggleRoomLock(!roomLocked);
                      }}
                      className={`min-h-[34px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                        roomLocked
                          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)] border-[var(--danger)]/45 font-semibold'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border-[var(--border-strong)] hover:border-[var(--border-hover)]'
                      }`}
                    >
                      {roomLocked ? (
                        <Lock className="w-3.5 h-3.5" />
                      ) : (
                        <Unlock className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                      )}
                      <span>{roomLocked ? 'Hall Locked' : 'Lock Hall'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        playMechanicalClick('on');
                        onToggleWaitingRoom(!waitingRoomEnabled);
                      }}
                      className={`min-h-[34px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                        waitingRoomEnabled
                          ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)] font-semibold'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border-[var(--border-strong)] hover:border-[var(--border-hover)]'
                      }`}
                    >
                      <DoorClosed className="w-3.5 h-3.5" />
                      <span>Waiting: {waitingRoomEnabled ? 'On' : 'Off'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        playMechanicalClick(studentChatEnabled ? 'off' : 'on');
                        onToggleStudentChat(!studentChatEnabled);
                      }}
                      className={`min-h-[34px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                        !studentChatEnabled
                          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)] border-[var(--danger)]/45 font-semibold'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border-[var(--border-strong)] hover:border-[var(--border-hover)]'
                      }`}
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Chat: {studentChatEnabled ? 'Open' : 'Paused'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        playMechanicalClick('on');
                        onToggleBlackboardRestricted(!blackboardRestricted);
                      }}
                      className={`min-h-[34px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                        blackboardRestricted
                          ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)] font-semibold'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border-[var(--border-strong)] hover:border-[var(--border-hover)]'
                      }`}
                    >
                      <PenLine className="w-3.5 h-3.5" />
                      <span>Board: {blackboardRestricted ? 'Prof/TA' : 'Everyone'}</span>
                    </button>

                    {!confirmEndSession ? (
                      <button
                        type="button"
                        onClick={() => {
                          playMechanicalClick('off');
                          setConfirmEndSession(true);
                        }}
                        className="min-h-[34px] px-2.5 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/45 hover:bg-[var(--danger)] hover:text-white text-xs font-semibold text-[var(--danger-text)] inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>End Session</span>
                      </button>
                    ) : (
                      <div className="grid grid-cols-2 gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            playMechanicalClick('off');
                            setConfirmEndSession(false);
                            onEndSessionForEveryone();
                          }}
                          className="min-h-[34px] px-1.5 rounded-xl bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-[11px] font-semibold text-white cursor-pointer"
                        >
                          End All
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmEndSession(false)}
                          className="min-h-[34px] px-1.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                isCohost && (
                  <div className="pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        playMechanicalClick('on');
                        onToggleWaitingRoom(!waitingRoomEnabled);
                      }}
                      className={`w-full min-h-[36px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                        waitingRoomEnabled
                          ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)] font-semibold'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border-[var(--border-strong)] hover:border-[var(--border-hover)]'
                      }`}
                    >
                      <DoorClosed className="w-3.5 h-3.5" />
                      <span>Waiting: {waitingRoomEnabled ? 'On' : 'Off'}</span>
                    </button>
                  </div>
                )
              )}

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={rosterSearch}
                  onChange={(e) => setRosterSearch(e.target.value)}
                  placeholder="Search participants..."
                  aria-label="Search participants"
                  className="w-full min-h-[38px] pl-8 pr-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div className="grid grid-cols-3 gap-1 bg-[var(--bg-input)] p-1 rounded-xl border border-[var(--border-subtle)]">
                {(
                  [
                    { id: 'all', label: `All (${participants.length})` },
                    { id: 'raised', label: `Hands (${raisedHands.length})` },
                    { id: 'scope', label: `Here (${scopeParticipants.length})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      playMechanicalClick('on');
                      setRosterFilter(item.id);
                    }}
                    className={`min-h-[32px] px-2 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                      rosterFilter === item.id
                        ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto lecture-scroll p-3.5 space-y-3">
              {/* Waiting Room Admission Queue (Host & Co-Host) */}
              {canManageWaitingRoom && waitingGuests.length > 0 && (
                <div className="bg-[var(--bg-elevated)] border border-[var(--accent)]/40 rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-text)]">
                      <DoorClosed className="w-3.5 h-3.5" />
                      <span>Waiting room ({waitingGuests.length})</span>
                    </div>
                    {waitingGuests.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          playMechanicalClick('on');
                          onAdmitWaiting('all');
                        }}
                        className="text-[11px] font-semibold text-[var(--accent-text)] hover:text-[var(--text-primary)] cursor-pointer whitespace-nowrap"
                      >
                        Admit All
                      </button>
                    )}
                  </div>
                  <div className="space-y-2">
                    {waitingGuests.map((guest) => (
                      <div
                        key={guest.id}
                        className="flex items-center justify-between gap-2 bg-[var(--bg-recessed)] border border-[var(--border-subtle)] rounded-lg p-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <ScholarAvatar
                            src={guest.avatarUrl}
                            initials={guest.initials}
                            alt={guest.name}
                            className="w-7 h-7 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-strong)] flex items-center justify-center text-[11px] font-semibold text-[var(--text-primary)] shrink-0"
                          />
                          <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                            {guest.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              playMechanicalClick('on');
                              onAdmitWaiting(guest.id);
                            }}
                            aria-label={`Admit ${guest.name}`}
                            className="min-h-[30px] px-2.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                            <span>Admit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              playMechanicalClick('off');
                              onDeclineWaiting(guest.id);
                            }}
                            aria-label={`Decline ${guest.name}`}
                            className="min-h-[30px] px-2 rounded-lg bg-[var(--danger-soft)] border border-[var(--danger)]/40 hover:bg-[var(--danger)] hover:text-white text-[var(--danger-text)] text-[11px] font-medium cursor-pointer transition-colors"
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Raised Hand Queue */}
              {raisedHands.length > 0 && rosterFilter !== 'raised' && (
                <div className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded-xl p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-text)]">
                    <Hand className="w-3.5 h-3.5" />
                    <span>Raised hands ({raisedHands.length})</span>
                  </div>
                  <div className="space-y-1">
                    {raisedHands.map((person, index) => (
                      <div
                        key={person.id}
                        className="flex items-center justify-between text-xs text-[var(--text-primary)] py-0.5"
                      >
                        <span className="truncate">
                          <span className="font-mono text-[var(--accent-text)] mr-2">#{index + 1}</span>
                          {person.name}
                          {person.id === selfId ? ' (you)' : ''}
                        </span>
                        <span className="text-[11px] text-[var(--accent-text)] shrink-0">Hand raised</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Connected Participant Rows */}
              {filteredRoster.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)] text-center py-8">
                  No participants match your current filter.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {filteredRoster.map((person) => {
                    const seatNumber = participants.findIndex((p) => p.id === person.id) + 1;
                    const roomName = person.breakoutRoomId
                      ? breakoutRooms.find((r) => r.id === person.breakoutRoomId)?.name ??
                        'Study Room'
                      : 'Main Hall';
                    const conn = getConnectionInfo(person);
                    const handRank =
                      person.handRaisedAt !== null
                        ? raisedHands.findIndex((h) => h.id === person.id) + 1
                        : null;
                    const isPinned = pinnedParticipantId === person.id;
                    const isOther = person.id !== selfId;
                    const unreadDm = unreadDmCounts.get(person.id) ?? 0;

                    return (
                      <div
                        key={person.id}
                        role={isOther ? 'button' : undefined}
                        tabIndex={isOther ? 0 : undefined}
                        onClick={
                          isOther
                            ? () => {
                                playMechanicalClick('on');
                                onSelectDmPeer(person.id);
                                onSelectTab('chat');
                              }
                            : undefined
                        }
                        onKeyDown={
                          isOther
                            ? (e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  playMechanicalClick('on');
                                  onSelectDmPeer(person.id);
                                  onSelectTab('chat');
                                }
                              }
                            : undefined
                        }
                        title={
                          isOther ? `Click to message ${person.name} privately` : undefined
                        }
                        className={`p-2.5 rounded-xl border transition-colors ${
                          isOther ? 'cursor-pointer hover:border-[var(--border-hover)]' : ''
                        } ${
                          isPinned
                            ? 'bg-[var(--bg-elevated)] border-[var(--accent)]/50'
                            : person.handRaisedAt !== null
                            ? 'bg-[var(--bg-elevated)] border-[var(--accent)]/35'
                            : 'bg-[var(--bg-recessed)] border-[var(--border-subtle)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2.5">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-6 text-[11px] font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                              {String(seatNumber).padStart(2, '0')}
                            </span>
                            <ScholarAvatar
                              src={person.avatarUrl}
                              initials={person.initials}
                              alt={person.name}
                              className="w-8 h-8 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-strong)] flex items-center justify-center text-xs font-semibold text-[var(--text-primary)] shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                                {person.name}
                                {person.id === selfId ? ' (you)' : ''}
                              </div>
                              <div className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1.5 flex-wrap">
                                {person.isHost && <span className="text-[var(--accent-text)]">Professor</span>}
                                {person.isHost && <span aria-hidden="true">·</span>}
                                {!person.isHost && person.isCohost && (
                                  <>
                                    <span className="text-[var(--accent-text)]">TA · Co-Host</span>
                                    <span aria-hidden="true">·</span>
                                  </>
                                )}
                                {isPinned && <span className="text-[var(--accent-text)]">Pinned</span>}
                                {isPinned && <span aria-hidden="true">·</span>}
                                <span>{roomName}</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {isOther && (
                              <span
                                aria-label={`Private message ${person.name}`}
                                className={`min-h-[26px] px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 ${
                                  unreadDm > 0
                                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] font-semibold'
                                    : 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border border-[var(--border-strong)]'
                                }`}
                              >
                                <MessageSquare className="w-3 h-3" />
                                <span>{unreadDm > 0 ? unreadDm : 'DM'}</span>
                              </span>
                            )}
                            {isHost && isOther ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  playMechanicalClick(person.micOn ? 'off' : 'on');
                                  onSetParticipantMic(person.id, !person.micOn);
                                }}
                                title={person.micOn ? `Mute ${person.name}` : `Unmute ${person.name}`}
                                aria-label={
                                  person.micOn ? `Mute ${person.name}` : `Unmute ${person.name}`
                                }
                                className={`min-h-[28px] px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                  person.micOn
                                    ? 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-strong)] hover:border-[var(--danger)] hover:text-[var(--danger-text)]'
                                    : 'bg-[var(--danger-soft)] text-[var(--danger-text)] border border-[var(--danger)]/40 hover:bg-[var(--accent)] hover:text-[var(--accent-contrast)] hover:border-[var(--accent)]'
                                }`}
                              >
                                {person.micOn ? (
                                  <>
                                    <Mic className="w-3 h-3" />
                                    <span>Mute</span>
                                  </>
                                ) : (
                                  <>
                                    <MicOff className="w-3 h-3" />
                                    <span>Unmute</span>
                                  </>
                                )}
                              </button>
                            ) : person.micOn ? (
                              <Mic className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-label="Mic on" />
                            ) : (
                              <MicOff
                                className="w-3.5 h-3.5 text-[var(--danger)]"
                                aria-label="Mic muted"
                              />
                            )}
                            {person.camOn ? (
                              <Video
                                className="w-3.5 h-3.5 text-[var(--text-secondary)]"
                                aria-label="Camera on"
                              />
                            ) : (
                              <VideoOff
                                className="w-3.5 h-3.5 text-[var(--text-muted)]"
                                aria-label="Camera off"
                              />
                            )}
                          </div>
                        </div>

                        {/* Professor per-seat actions */}
                        {isHost && isOther && !person.isHost && (() => {
                          const canBoard =
                            person.canUseBlackboard ?? !blackboardRestricted;
                          return (
                            <div className="mt-2 pt-1.5 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-1.5 pl-8">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  playMechanicalClick(person.isCohost ? 'off' : 'on');
                                  onSetParticipantCohost(person.id, !person.isCohost);
                                }}
                                aria-label={
                                  person.isCohost
                                    ? `Remove Teaching Assistant from ${person.name}`
                                    : `Appoint ${person.name} as Teaching Assistant`
                                }
                                className={`min-h-[26px] px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                  person.isCohost
                                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] font-semibold'
                                    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-strong)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]'
                                }`}
                              >
                                <Shield className="w-3 h-3" />
                                <span>{person.isCohost ? 'TA' : 'Appoint TA'}</span>
                              </button>

                              {!person.isCohost && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    playMechanicalClick(canBoard ? 'off' : 'on');
                                    onSetParticipantBlackboard(person.id, !canBoard);
                                  }}
                                  aria-label={
                                    canBoard
                                      ? `Disable blackboard for ${person.name}`
                                      : `Allow blackboard for ${person.name}`
                                  }
                                  className={`min-h-[26px] px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                    canBoard
                                      ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border border-[var(--accent)]/35 hover:border-[var(--accent)]'
                                      : 'bg-[var(--bg-input)] text-[var(--text-muted)] border border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                                  }`}
                                >
                                  <PenLine className="w-3 h-3" />
                                  <span>{canBoard ? 'Board On' : 'Board Off'}</span>
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  playMechanicalClick('on');
                                  onPinParticipant(isPinned ? null : person.id);
                                }}
                                aria-label={isPinned ? `Unpin ${person.name}` : `Pin ${person.name}`}
                                className={`min-h-[26px] px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                  isPinned
                                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] font-semibold'
                                    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-strong)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]'
                                }`}
                              >
                                {isPinned ? (
                                  <PinOff className="w-3 h-3" />
                                ) : (
                                  <Pin className="w-3 h-3" />
                                )}
                                <span>{isPinned ? 'Unpin' : 'Pin'}</span>
                              </button>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  playMechanicalClick('off');
                                  onRemoveParticipant(person.id);
                                }}
                                aria-label={`Remove ${person.name} from class`}
                                className="ml-auto min-h-[26px] px-2 rounded-lg bg-[var(--danger-soft)] border border-[var(--danger)]/35 hover:bg-[var(--danger)] hover:text-white text-[var(--danger-text)] text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
                              >
                                <UserX className="w-3 h-3" />
                                <span>Remove</span>
                              </button>

                              {person.isCohost && (() => {
                                const perms: AttendancePermissionSet = person.attendancePermissions ?? {
                                  viewAttendance: false,
                                  downloadReports: false,
                                  manageAttendance: false,
                                };
                                return (
                                  <div
                                    onClick={(e) => e.stopPropagation()}
                                    className="w-full mt-1 pt-1.5 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-1 text-[10px]"
                                  >
                                    <span className="text-[var(--text-muted)] mr-1">
                                      TA Register:
                                    </span>
                                    {(
                                      [
                                        { key: 'viewAttendance', label: 'View' },
                                        { key: 'downloadReports', label: 'Export' },
                                        { key: 'manageAttendance', label: 'Manage' },
                                      ] as const
                                    ).map((item) => {
                                      const enabled = perms[item.key];
                                      return (
                                        <button
                                          key={item.key}
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            playMechanicalClick(enabled ? 'off' : 'on');
                                            const next: AttendancePermissionSet = {
                                              ...perms,
                                              [item.key]: !enabled,
                                            };
                                            if (
                                              (next.downloadReports || next.manageAttendance) &&
                                              !next.viewAttendance
                                            ) {
                                              next.viewAttendance = true;
                                            }
                                            onSetParticipantAttendancePermissions(person.id, next);
                                          }}
                                          className={`min-h-[24px] px-2 rounded-md border font-medium cursor-pointer transition-colors ${
                                            enabled
                                              ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border-[var(--accent)]/45'
                                              : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                                          }`}
                                        >
                                          {item.label}: {enabled ? 'On' : 'Off'}
                                        </button>
                                      );
                                    })}
                                  </div>
                                );
                              })()}
                            </div>
                          );
                        })()}

                        {/* Connection status & Raise Hand status line */}
                        <div className="mt-2 pt-1.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[11px] pl-8">
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              conn.tone === 'good'
                                ? 'text-[var(--success-text)]'
                                : conn.tone === 'pending'
                                ? 'text-[var(--accent-text)]'
                                : conn.tone === 'down'
                                ? 'text-[var(--danger-text)]'
                                : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            {conn.tone === 'good' && <Wifi className="w-3 h-3" />}
                            {conn.tone === 'pending' && <RefreshCw className="w-3 h-3" />}
                            {conn.tone === 'down' && <WifiOff className="w-3 h-3" />}
                            {conn.tone === 'breakout' && <DoorOpen className="w-3 h-3" />}
                            <span>{conn.label}</span>
                            {conn.canRetry && onRetryPeerMedia && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  playMechanicalClick('on');
                                  onRetryPeerMedia(person.id);
                                }}
                                className="ml-1 px-1.5 py-0.5 rounded bg-[var(--accent)] text-[var(--accent-contrast)] text-[10px] font-semibold cursor-pointer"
                              >
                                Retry
                              </button>
                            )}
                          </span>

                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              person.handRaisedAt !== null
                                ? 'text-[var(--accent-text)]'
                                : 'text-[var(--text-muted)]'
                            }`}
                          >
                            <Hand className="w-3 h-3" />
                            <span>
                              {person.handRaisedAt !== null
                                ? `Hand raised${handRank ? ` (#${handRank})` : ''}`
                                : 'Hand lowered'}
                            </span>
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* BREAKOUT ROOMS TAB */}
      {openTab === 'breakouts' && (
        <div className="flex-1 overflow-y-auto lecture-scroll p-4 space-y-5">
          {isHost && (
            <div className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded-xl p-3.5 space-y-3">
              <div className="text-xs font-semibold text-[var(--accent-text)]">
                Breakout Controls
              </div>

              {breakoutRooms.length === 0 ? (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <label htmlFor="breakout-count" className="text-xs text-[var(--text-primary)]">
                      Breakout rooms (2–8)
                    </label>
                    <input
                      id="breakout-count"
                      type="number"
                      min={2}
                      max={8}
                      value={roomCount}
                      onChange={(e) =>
                        setRoomCount(Math.min(8, Math.max(2, Number(e.target.value) || 2)))
                      }
                      className="w-16 min-h-[36px] px-2 rounded-lg bg-[var(--bg-input)] border border-[var(--border-strong)] text-sm font-mono text-center text-[var(--text-primary)]"
                    />
                  </div>

                  <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoAssign}
                      onChange={(e) => setAutoAssign(e.target.checked)}
                      className="accent-[var(--accent)]"
                    />
                    <span>Automatically assign participants</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('on');
                      onCreateBreakouts(roomCount, autoAssign);
                    }}
                    className="w-full min-h-[42px] rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold cursor-pointer"
                  >
                    Open {roomCount} Rooms
                  </button>
                </>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('on');
                      onRecallAllBreakouts();
                    }}
                    className="min-h-[40px] px-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    <span>Recall All</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('off');
                      onCloseAllBreakouts();
                    }}
                    className="min-h-[40px] px-2.5 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/40 hover:bg-[var(--danger)] hover:text-white text-[var(--danger-text)] text-xs font-semibold cursor-pointer transition-colors"
                  >
                    Close Rooms
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Main Hall card */}
          <div className="space-y-2.5">
            <div className="p-3.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium text-[var(--text-primary)]">Main Hall</div>
                <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                  {participants.filter((p) => p.breakoutRoomId === null).length} participants
                </div>
              </div>
              {currentScopeId !== 'main' ? (
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    onSwitchBreakout(null);
                  }}
                  className="min-h-[38px] px-3 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold cursor-pointer"
                >
                  Return
                </button>
              ) : (
                <span className="text-xs font-medium text-[var(--accent-text)]">Active</span>
              )}
            </div>

            {breakoutRooms.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)] text-center py-6">
                {isHost
                  ? 'Open breakout rooms above to split the class into smaller groups.'
                  : 'No breakout rooms are open yet. The professor can open rooms anytime.'}
              </p>
            ) : (
              breakoutRooms.map((room) => {
                const members = participants.filter((p) => p.breakoutRoomId === room.id);
                const isHere = currentScopeId === room.id;
                return (
                  <div
                    key={room.id}
                    className={`p-3.5 rounded-xl border space-y-2.5 ${
                      isHere
                        ? 'bg-[var(--bg-elevated)] border-[var(--accent)]/60'
                        : 'bg-[var(--bg-recessed)] border-[var(--border-subtle)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-medium text-[var(--text-primary)]">{room.name}</div>
                        <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                          {members.length} {members.length === 1 ? 'member' : 'members'}
                        </div>
                      </div>
                      {isHere ? (
                        <span className="text-xs font-medium text-[var(--accent-text)]">Active</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            playMechanicalClick('on');
                            onSwitchBreakout(room.id);
                          }}
                          className="min-h-[38px] px-3 rounded-lg border border-[var(--border-strong)] text-[var(--accent-text)] hover:bg-[var(--bg-elevated)] text-xs font-semibold cursor-pointer"
                        >
                          Join
                        </button>
                      )}
                    </div>

                    {members.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 text-xs text-[var(--text-secondary)]">
                        {members.map((m, idx) => (
                          <span key={m.id}>
                            {m.name}
                            {idx < members.length - 1 ? ' · ' : ''}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {/* Host individual participant assignment */}
            {isHost && breakoutRooms.length > 0 && (
              <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
                <div className="text-xs font-medium text-[var(--text-secondary)]">Assign People</div>
                {participants
                  .filter((p) => p.id !== selfId)
                  .map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[var(--text-primary)] truncate">{p.name}</span>
                      <select
                        value={p.breakoutRoomId ?? 'main'}
                        onChange={(e) =>
                          onAssignBreakout(
                            p.id,
                            e.target.value === 'main' ? null : e.target.value,
                          )
                        }
                        className="min-h-[34px] px-2 rounded-lg bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
                      >
                        <option value="main">Main Hall</option>
                        {breakoutRooms.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PRIVACY & SOUND SETTINGS TAB */}
      {openTab === 'security' && (
        <div className="flex-1 overflow-y-auto lecture-scroll p-4 space-y-4">
          <div className="p-4 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--accent-text)]">
              <ShieldCheck className="w-4 h-4" />
              <span>Encrypted Main Hall</span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Audio and video stay peer-to-peer between participants. Messages, blackboard drawings,
              and reactions are encrypted before leaving your device.
            </p>
            <div className="pt-2">
              <div className="text-[11px] text-[var(--text-secondary)] mb-1">Verification code</div>
              <div className="px-3 py-2.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-strong)] font-mono text-base font-semibold tracking-wider text-[var(--text-primary)] text-center tabular-nums">
                {safetyFingerprint}
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] mt-1.5">
                Compare this code aloud to confirm everyone is in the same encrypted session.
              </p>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium text-[var(--text-primary)]">Sound Alerts</div>
              <div className="text-xs text-[var(--text-secondary)]">
                Chimes for hand raises, arrivals, and new messages
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleSfx}
              aria-label={sfxEnabled ? 'Mute sound alerts' : 'Enable sound alerts'}
              className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${
                sfxEnabled
                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
                  : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-strong)]'
              }`}
            >
              {sfxEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              <span>{sfxEnabled ? 'On' : 'Muted'}</span>
            </button>
          </div>
        </div>
      )}
      {/* LECTURE ARCHIVE TAB */}
      {openTab === 'archive' && (
        <LectureArchivePanel
          roomCode={roomCode}
          isHost={isHost}
          apiToken={apiToken}
          refreshSignal={archiveRefreshSignal}
          onOpenCloudSettings={onOpenCloudSettings}
          onSelectExternalLink={onSelectLink}
        />
      )}

      {/* ATTENDANCE REGISTER TAB */}
      {openTab === 'attendance' && (
        <AttendanceRegisterPanel
          roomCode={roomCode}
          hallTitle={hallTitle}
          isHost={isHost}
          isCohost={isCohost}
          attendancePermissions={attendancePermissions}
          apiToken={apiToken}
          attendanceUpdatedTick={attendanceUpdatedTick}
        />
      )}
    </aside>
  );
};
