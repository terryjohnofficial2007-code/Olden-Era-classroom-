import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Check,
  DoorClosed,
  DoorOpen,
  Hand,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldCheck,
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
  BreakoutRoom,
  DecryptedChatPayload,
  DirectMessage,
  DrawerTab,
  MAX_ROOM_CAPACITY,
  Participant,
  WaitingGuest,
} from '../types/classroom';
import { playMechanicalClick } from '../utils/sound';

interface LectureDrawersProps {
  openTab: DrawerTab;
  onSelectTab: (tab: DrawerTab) => void;
  onClose: () => void;
  selfId: string;
  isHost: boolean;
  isCohost: boolean;
  wsStatus: 'connecting' | 'waiting' | 'connected' | 'error';
  peerConnectionStates: Map<string, RTCPeerConnectionState>;
  participants: Participant[];
  scopeParticipants: Participant[];
  breakoutRooms: BreakoutRoom[];
  pinnedParticipantId: string | null;
  waitingRoomEnabled: boolean;
  waitingGuests: WaitingGuest[];
  currentScopeId: string;
  chatMessages: (DecryptedChatPayload & { scopeId: string })[];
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
  onCreateBreakouts: (count: number, autoAssign: boolean) => void;
  onSwitchBreakout: (breakoutRoomId: string | null) => void;
  onAssignBreakout: (participantId: string, breakoutRoomId: string | null) => void;
  onRecallAllBreakouts: () => void;
  onCloseAllBreakouts: () => void;
}

export const LectureDrawers: React.FC<LectureDrawersProps> = ({
  openTab,
  onSelectTab,
  onClose,
  selfId,
  isHost,
  isCohost,
  wsStatus,
  peerConnectionStates,
  participants,
  scopeParticipants,
  breakoutRooms,
  pinnedParticipantId,
  waitingRoomEnabled,
  waitingGuests,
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
  onCreateBreakouts,
  onSwitchBreakout,
  onAssignBreakout,
  onRecallAllBreakouts,
  onCloseAllBreakouts,
}) => {
  const [draft, setDraft] = useState('');
  const [roomCount, setRoomCount] = useState(3);
  const [autoAssign, setAutoAssign] = useState(true);
  const [rosterSearch, setRosterSearch] = useState('');
  const [rosterFilter, setRosterFilter] = useState<'all' | 'raised' | 'scope'>('all');
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (openTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages, directMessages, activeDmPeerId, openTab]);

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

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    playMechanicalClick('on');
    if (activeDmPeerId) {
      if (!activeDmPartner) return;
      onSendDirectMessage(activeDmPeerId, draft);
    } else {
      onSendChat(draft);
    }
    setDraft('');
  };

  const canManageWaitingRoom = isHost || isCohost;

  return (
    <aside
      aria-label="Classroom drawer"
      className="fixed inset-x-0 bottom-0 top-14 lg:static lg:inset-auto lg:w-[370px] z-40 flex flex-col bg-[#1C211E] border-t lg:border-t-0 lg:border-l border-[#D4943A]/20 rounded-t-3xl lg:rounded-none overflow-hidden shadow-2xl lg:shadow-none"
    >
      {/* Mobile grab handle */}
      <div className="lg:hidden w-10 h-1 bg-[#D4943A]/35 rounded-full mx-auto mt-2.5 mb-1 shrink-0" />

      {/* Drawer Tab Bar */}
      <div className="px-3 py-2.5 border-b border-[#D4943A]/15 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto">
          {(
            [
              { id: 'chat', label: 'Chat', icon: MessageSquare, badge: totalUnreadDms },
              {
                id: 'people',
                label: `Seats (${participants.length})`,
                icon: Users,
                badge: canManageWaitingRoom ? waitingGuests.length : 0,
              },
              { id: 'breakouts', label: 'Breakouts', icon: DoorOpen, badge: 0 },
              { id: 'security', label: 'E2EE', icon: ShieldCheck, badge: 0 },
            ] as const
          ).map((tab) => {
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
                    ? 'bg-[#D4943A] text-[#141715]'
                    : 'text-[#B7B0A2] hover:text-[#F4EFE6] hover:bg-[#242A26]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                {tab.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                      active ? 'bg-[#141715] text-[#E8AE58]' : 'bg-[#D4943A] text-[#141715]'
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
          className="min-w-[38px] min-h-[38px] rounded-lg text-[#B7B0A2] hover:text-[#F4EFE6] hover:bg-[#242A26] flex items-center justify-center shrink-0 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* CHAT TAB (Lecture Hall Chat + Private Direct Messages) */}
      {openTab === 'chat' && (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Channel / Private DM Selector Strip */}
          <div className="px-3 py-2 bg-[#161A18] border-b border-[#D4943A]/15 flex items-center gap-1.5 overflow-x-auto lecture-scroll shrink-0">
            <button
              type="button"
              onClick={() => {
                playMechanicalClick('on');
                onSelectDmPeer(null);
              }}
              className={`min-h-[32px] px-2.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeDmPeerId === null
                  ? 'bg-[#D4943A] text-[#141715] font-semibold'
                  : 'bg-[#1C211E] text-[#B7B0A2] border border-[#D4943A]/15 hover:text-[#F4EFE6]'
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
                      ? 'bg-[#D4943A] text-[#141715] font-semibold'
                      : 'bg-[#1C211E] text-[#F4EFE6] border border-[#D4943A]/20 hover:border-[#E8AE58]'
                  }`}
                >
                  <Lock className="w-3 h-3 shrink-0" />
                  <span className="max-w-[110px] truncate">{label}</span>
                  {unread > 0 && !active && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#E8AE58] text-[#141715] text-[10px] font-bold tabular-nums">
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
                className="min-h-[32px] px-2.5 rounded-lg text-[11px] font-medium text-[#E8AE58] hover:bg-[#242A26] whitespace-nowrap shrink-0 cursor-pointer"
              >
                + Pick Member
              </button>
            )}
          </div>

          {activeDmPeerId ? (
            <>
              <div className="px-4 py-2 bg-[#161A18] border-b border-[#D4943A]/10 flex items-center justify-between gap-2 text-[11px] text-[#B7B0A2]">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('off');
                      onSelectDmPeer(null);
                    }}
                    aria-label="Back to lecture chat"
                    className="text-[#E8AE58] hover:text-[#F4EFE6] inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <Lock className="w-3 h-3 text-[#D4943A] shrink-0" />
                    <span className="text-[#F4EFE6] font-medium truncate">
                      Private with {activeDmFallbackName}
                    </span>
                  </span>
                </div>
                <span className="shrink-0">
                  {activeDmPartner ? 'Direct E2EE' : 'Left hall'}
                </span>
              </div>

              <div className="flex-1 overflow-y-auto lecture-scroll p-4 space-y-3">
                {activeDmMessages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center px-4 py-10">
                    <Lock className="w-7 h-7 text-[#D4943A]/50 mb-2" />
                    <p className="text-sm font-medium text-[#F4EFE6]">
                      Private conversation with {activeDmFallbackName}
                    </p>
                    <p className="text-xs text-[#B7B0A2] mt-1">
                      Encrypted directly between your two devices. No one else in the hall can see
                      these messages.
                    </p>
                  </div>
                ) : (
                  activeDmMessages.map((msg) => {
                    const mine = msg.senderId === selfId;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                      >
                        <div className="flex items-center gap-2 text-[11px] text-[#B7B0A2] mb-1">
                          <span className="font-medium text-[#E8AE58]">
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
                              ? 'bg-[#D4943A] text-[#141715]'
                              : 'bg-[#252A27] text-[#F4EFE6] border border-[#D4943A]/15'
                          }`}
                        >
                          {msg.text}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={chatEndRef} />
              </div>

              <form
                onSubmit={handleChatSubmit}
                className="p-3 border-t border-[#D4943A]/15 bg-[#161A18] flex items-center gap-2 shrink-0"
              >
                <input
                  type="text"
                  value={draft}
                  disabled={!activeDmPartner}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={
                    activeDmPartner
                      ? `Message ${activeDmPartner.name} privately...`
                      : `${activeDmFallbackName} left the lecture hall`
                  }
                  maxLength={800}
                  className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#1C211E] border border-[#D4943A]/20 text-sm text-[#F4EFE6] placeholder:text-[#7E786D] focus:outline-none focus:border-[#E8AE58] disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!draft.trim() || !activeDmPartner}
                  aria-label="Send private message"
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-[#D4943A] hover:bg-[#E8AE58] disabled:opacity-40 text-[#141715] flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </>
          ) : (
            <>
              <div className="px-4 py-2 bg-[#161A18] border-b border-[#D4943A]/10 flex items-center justify-between text-[11px] text-[#B7B0A2]">
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="w-3 h-3 text-[#D4943A]" />
                  <span>Encrypted · {currentScopeLabel}</span>
                </span>
                <span className="tabular-nums">{scopeParticipants.length} in scope</span>
              </div>

              <div className="flex-1 overflow-y-auto lecture-scroll p-4 space-y-3">
                {visibleMessages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center px-4 py-10">
                    <MessageSquare className="w-7 h-7 text-[#D4943A]/50 mb-2" />
                    <p className="text-sm font-medium text-[#F4EFE6]">Quiet lecture notes</p>
                    <p className="text-xs text-[#B7B0A2] mt-1">
                      Messages sent here are end-to-end encrypted for {currentScopeLabel}. Click any
                      member in Seats to chat privately.
                    </p>
                  </div>
                ) : (
                  visibleMessages.map((msg) => {
                    const mine = msg.senderId === selfId;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                      >
                        <div className="flex items-center gap-2 text-[11px] text-[#B7B0A2] mb-1">
                          <span className="font-medium text-[#E8AE58]">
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
                              ? 'bg-[#D4943A] text-[#141715]'
                              : 'bg-[#252A27] text-[#F4EFE6] border border-[#D4943A]/15'
                          }`}
                        >
                          {msg.text}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={chatEndRef} />
              </div>

              <form
                onSubmit={handleChatSubmit}
                className="p-3 border-t border-[#D4943A]/15 bg-[#161A18] flex items-center gap-2 shrink-0"
              >
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={`Message ${currentScopeLabel}...`}
                  maxLength={800}
                  className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#1C211E] border border-[#D4943A]/20 text-sm text-[#F4EFE6] placeholder:text-[#7E786D] focus:outline-none focus:border-[#E8AE58]"
                />
                <button
                  type="submit"
                  disabled={!draft.trim()}
                  aria-label="Send message"
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-[#D4943A] hover:bg-[#E8AE58] disabled:opacity-40 text-[#141715] flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </>
          )}
        </div>
      )}

      {/* PEOPLE & 56-SEAT ROSTER SIDEBAR TAB */}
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
            if (wsStatus === 'connected') {
              return { label: 'Connected', tone: 'good' as const };
            }
            if (wsStatus === 'connecting') {
              return { label: 'Connecting', tone: 'pending' as const };
            }
            return { label: 'Disconnected', tone: 'down' as const };
          }
          const personScope = person.breakoutRoomId ?? 'main';
          if (personScope !== currentScopeId) {
            return { label: 'In Study Room', tone: 'breakout' as const };
          }
          const rtcState = peerConnectionStates.get(person.id);
          if (rtcState === 'connected') {
            return { label: 'Connected', tone: 'good' as const };
          }
          if (rtcState === 'disconnected' || rtcState === 'failed' || rtcState === 'closed') {
            return { label: 'Reconnecting', tone: 'down' as const };
          }
          return { label: 'Connecting', tone: 'pending' as const };
        };

        return (
          <div className="flex-1 flex flex-col min-h-0">
            {/* Sticky Roster Summary, Search & Filter Bar */}
            <div className="p-3.5 border-b border-[#D4943A]/15 bg-[#161A18] space-y-2.5 shrink-0">
              <div className="flex items-center justify-between gap-2 text-xs text-[#B7B0A2] tabular-nums">
                <span className="font-medium text-[#F4EFE6]">
                  Connected Roster · {participants.length} / {MAX_ROOM_CAPACITY}
                </span>
                {isHost && raisedHands.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('off');
                      onLowerAllHands();
                    }}
                    className="text-[#E8AE58] hover:text-[#F4EFE6] font-medium cursor-pointer whitespace-nowrap"
                  >
                    Lower All Hands
                  </button>
                )}
              </div>

              {canManageWaitingRoom && (
                <div className={`grid ${isHost ? 'grid-cols-2' : 'grid-cols-1'} gap-1.5 pt-0.5`}>
                  {isHost && (
                    <button
                      type="button"
                      onClick={() => {
                        playMechanicalClick('off');
                        onMuteAll();
                      }}
                      className="min-h-[36px] px-2.5 rounded-xl bg-[#23201B] border border-[#D4943A]/25 hover:border-[#E8AE58] text-xs font-medium text-[#F4EFE6] inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <MicOff className="w-3.5 h-3.5 text-[#C84B31]" />
                      <span>Mute All</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('on');
                      onToggleWaitingRoom(!waitingRoomEnabled);
                    }}
                    className={`min-h-[36px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                      waitingRoomEnabled
                        ? 'bg-[#D4943A] text-[#141715] border-[#D4943A] font-semibold'
                        : 'bg-[#23201B] text-[#F4EFE6] border-[#D4943A]/25 hover:border-[#E8AE58]'
                    }`}
                  >
                    <DoorClosed className="w-3.5 h-3.5" />
                    <span>Foyer: {waitingRoomEnabled ? 'On' : 'Off'}</span>
                  </button>
                </div>
              )}

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#7E786D] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={rosterSearch}
                  onChange={(e) => setRosterSearch(e.target.value)}
                  placeholder="Filter connected participants..."
                  aria-label="Filter connected participants"
                  className="w-full min-h-[38px] pl-8 pr-3 rounded-xl bg-[#1C211E] border border-[#D4943A]/20 text-xs text-[#F4EFE6] placeholder:text-[#7E786D] focus:outline-none focus:border-[#E8AE58]"
                />
              </div>

              <div className="grid grid-cols-3 gap-1 bg-[#141715] p-1 rounded-xl border border-[#D4943A]/15">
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
                        ? 'bg-[#D4943A] text-[#141715]'
                        : 'text-[#B7B0A2] hover:text-[#F4EFE6]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto lecture-scroll p-3.5 space-y-3">
              {/* Waiting Foyer Admission Queue (Host & Co-Host) */}
              {canManageWaitingRoom && waitingGuests.length > 0 && (
                <div className="bg-[#23201B] border border-[#E8AE58]/50 rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#E8AE58]">
                      <DoorClosed className="w-3.5 h-3.5" />
                      <span>Waiting Foyer ({waitingGuests.length})</span>
                    </div>
                    {waitingGuests.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          playMechanicalClick('on');
                          onAdmitWaiting('all');
                        }}
                        className="text-[11px] font-semibold text-[#E8AE58] hover:text-[#F4EFE6] cursor-pointer whitespace-nowrap"
                      >
                        Admit All
                      </button>
                    )}
                  </div>
                  <div className="space-y-2">
                    {waitingGuests.map((guest) => (
                      <div
                        key={guest.id}
                        className="flex items-center justify-between gap-2 bg-[#161A18] border border-[#D4943A]/15 rounded-lg p-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-7 h-7 rounded-full bg-[#2A2F2C] border border-[#D4943A]/35 flex items-center justify-center text-[11px] font-semibold text-[#F4EFE6] shrink-0">
                            {guest.initials}
                          </div>
                          <span className="text-xs font-medium text-[#F4EFE6] truncate">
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
                            className="min-h-[30px] px-2.5 rounded-lg bg-[#D4943A] hover:bg-[#E8AE58] text-[#141715] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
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
                            className="min-h-[30px] px-2 rounded-lg bg-[#C84B31]/20 border border-[#C84B31]/40 hover:bg-[#C84B31]/35 text-[#F28B76] text-[11px] font-medium cursor-pointer"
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
                <div className="bg-[#23201B] border border-[#D4943A]/30 rounded-xl p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#E8AE58]">
                    <Hand className="w-3.5 h-3.5" />
                    <span>Speaking Queue ({raisedHands.length})</span>
                  </div>
                  <div className="space-y-1">
                    {raisedHands.map((person, index) => (
                      <div
                        key={person.id}
                        className="flex items-center justify-between text-xs text-[#F4EFE6] py-0.5"
                      >
                        <span className="truncate">
                          <span className="font-mono text-[#E8AE58] mr-2">#{index + 1}</span>
                          {person.name}
                          {person.id === selfId ? ' (you)' : ''}
                        </span>
                        <span className="text-[11px] text-[#E8AE58] shrink-0">Hand raised</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 56-Seat Connected Participant Rows */}
              {filteredRoster.length === 0 ? (
                <p className="text-xs text-[#B7B0A2] text-center py-8">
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
                          isOther ? 'cursor-pointer hover:border-[#E8AE58]/60' : ''
                        } ${
                          isPinned
                            ? 'bg-[#23201B] border-[#E8AE58]/60'
                            : person.handRaisedAt !== null
                            ? 'bg-[#23201B] border-[#D4943A]/40'
                            : 'bg-[#161A18] border-[#D4943A]/10'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2.5">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-6 text-[11px] font-mono tabular-nums text-[#7E786D] shrink-0">
                              {String(seatNumber).padStart(2, '0')}
                            </span>
                            <div className="w-8 h-8 rounded-full bg-[#2A2F2C] border border-[#D4943A]/30 flex items-center justify-center text-xs font-semibold text-[#F4EFE6] shrink-0">
                              {person.initials}
                            </div>
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-[#F4EFE6] truncate">
                                {person.name}
                                {person.id === selfId ? ' (you)' : ''}
                              </div>
                              <div className="text-[11px] text-[#B7B0A2] flex items-center gap-1.5 flex-wrap">
                                {person.isHost && <span className="text-[#E8AE58]">Host</span>}
                                {person.isHost && <span aria-hidden="true">·</span>}
                                {!person.isHost && person.isCohost && (
                                  <>
                                    <span className="text-[#E8AE58]">Co-Host</span>
                                    <span aria-hidden="true">·</span>
                                  </>
                                )}
                                {isPinned && <span className="text-[#E8AE58]">Pinned</span>}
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
                                    ? 'bg-[#D4943A] text-[#141715] font-semibold'
                                    : 'bg-[#23201B] text-[#E8AE58] border border-[#D4943A]/20'
                                }`}
                              >
                                <MessageSquare className="w-3 h-3" />
                                <span>{unreadDm > 0 ? unreadDm : 'DM'}</span>
                              </span>
                            )}
                            {isHost && isOther && !person.isHost && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  playMechanicalClick(person.isCohost ? 'off' : 'on');
                                  onSetParticipantCohost(person.id, !person.isCohost);
                                }}
                                title={
                                  person.isCohost
                                    ? `Remove Co-Host from ${person.name}`
                                    : `Allow ${person.name} as Co-Host to admit waiting members`
                                }
                                aria-label={
                                  person.isCohost
                                    ? `Remove Co-Host from ${person.name}`
                                    : `Make ${person.name} Co-Host`
                                }
                                className={`min-h-[28px] px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                  person.isCohost
                                    ? 'bg-[#D4943A] text-[#141715] font-semibold'
                                    : 'bg-[#23201B] text-[#B7B0A2] border border-[#D4943A]/20 hover:border-[#E8AE58] hover:text-[#F4EFE6]'
                                }`}
                              >
                                <Shield className="w-3 h-3" />
                                <span>{person.isCohost ? 'Co-Host' : 'Make Co-Host'}</span>
                              </button>
                            )}
                            {isHost && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  playMechanicalClick('on');
                                  onPinParticipant(isPinned ? null : person.id);
                                }}
                                title={isPinned ? 'Unpin speaker' : 'Pin to spotlight'}
                                aria-label={isPinned ? `Unpin ${person.name}` : `Pin ${person.name}`}
                                className={`min-w-[28px] min-h-[28px] rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
                                  isPinned
                                    ? 'bg-[#D4943A] text-[#141715]'
                                    : 'text-[#B7B0A2] hover:text-[#F4EFE6] hover:bg-[#242A26]'
                                }`}
                              >
                                {isPinned ? (
                                  <PinOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Pin className="w-3.5 h-3.5" />
                                )}
                              </button>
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
                                    ? 'bg-[#23201B] text-[#B7B0A2] border border-[#D4943A]/20 hover:border-[#C84B31] hover:text-[#F28B76]'
                                    : 'bg-[#C84B31]/20 text-[#F28B76] border border-[#C84B31]/40 hover:bg-[#D4943A] hover:text-[#141715] hover:border-[#D4943A]'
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
                              <Mic className="w-3.5 h-3.5 text-[#B7B0A2]" aria-label="Mic on" />
                            ) : (
                              <MicOff
                                className="w-3.5 h-3.5 text-[#C84B31]"
                                aria-label="Mic muted"
                              />
                            )}
                            {person.camOn ? (
                              <Video
                                className="w-3.5 h-3.5 text-[#B7B0A2]"
                                aria-label="Camera on"
                              />
                            ) : (
                              <VideoOff
                                className="w-3.5 h-3.5 text-[#7E786D]"
                                aria-label="Camera off"
                              />
                            )}
                          </div>
                        </div>

                        {/* Connection status & Raise Hand status line */}
                        <div className="mt-2 pt-1.5 border-t border-[#D4943A]/10 flex items-center justify-between gap-2 text-[11px] pl-8">
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              conn.tone === 'good'
                                ? 'text-[#82C99E]'
                                : conn.tone === 'pending'
                                ? 'text-[#E8AE58]'
                                : conn.tone === 'down'
                                ? 'text-[#F28B76]'
                                : 'text-[#B7B0A2]'
                            }`}
                          >
                            {conn.tone === 'good' && <Wifi className="w-3 h-3" />}
                            {conn.tone === 'pending' && <RefreshCw className="w-3 h-3" />}
                            {conn.tone === 'down' && <WifiOff className="w-3 h-3" />}
                            {conn.tone === 'breakout' && <DoorOpen className="w-3 h-3" />}
                            <span>{conn.label}</span>
                          </span>

                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              person.handRaisedAt !== null
                                ? 'text-[#E8AE58]'
                                : 'text-[#7E786D]'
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
            <div className="bg-[#23201B] border border-[#D4943A]/25 rounded-xl p-3.5 space-y-3">
              <div className="text-xs font-semibold text-[#E8AE58]">
                Host Breakout Controls
              </div>

              {breakoutRooms.length === 0 ? (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <label htmlFor="breakout-count" className="text-xs text-[#F4EFE6]">
                      Study Rooms (2–8)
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
                      className="w-16 min-h-[36px] px-2 rounded-lg bg-[#141715] border border-[#D4943A]/30 text-sm font-mono text-center text-[#F4EFE6]"
                    />
                  </div>

                  <label className="flex items-center gap-2 text-xs text-[#B7B0A2] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoAssign}
                      onChange={(e) => setAutoAssign(e.target.checked)}
                      className="accent-[#D4943A]"
                    />
                    <span>Automatically distribute participants</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('on');
                      onCreateBreakouts(roomCount, autoAssign);
                    }}
                    className="w-full min-h-[42px] rounded-xl bg-[#D4943A] hover:bg-[#E8AE58] text-[#141715] text-xs font-semibold cursor-pointer"
                  >
                    Open {roomCount} Study Rooms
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
                    className="min-h-[40px] px-2.5 rounded-xl bg-[#D4943A] hover:bg-[#E8AE58] text-[#141715] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    <span>Recall Bell</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('off');
                      onCloseAllBreakouts();
                    }}
                    className="min-h-[40px] px-2.5 rounded-xl bg-[#C84B31]/20 border border-[#C84B31]/40 hover:bg-[#C84B31]/30 text-[#F4EFE6] text-xs font-semibold cursor-pointer"
                  >
                    Close Rooms
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Main Hall card */}
          <div className="space-y-2.5">
            <div className="p-3.5 rounded-xl bg-[#161A18] border border-[#D4943A]/20 flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium text-[#F4EFE6]">Main Lecture Hall</div>
                <div className="text-xs text-[#B7B0A2] tabular-nums">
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
                  className="min-h-[38px] px-3 rounded-lg bg-[#D4943A] text-[#141715] text-xs font-semibold cursor-pointer"
                >
                  Return
                </button>
              ) : (
                <span className="text-xs font-medium text-[#E8AE58]">Active</span>
              )}
            </div>

            {breakoutRooms.length === 0 ? (
              <p className="text-xs text-[#B7B0A2] text-center py-6">
                {isHost
                  ? 'Open study rooms above to split the class into small discussion groups.'
                  : 'No breakout study rooms are open yet. The host can open rooms anytime.'}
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
                        ? 'bg-[#23201B] border-[#E8AE58]'
                        : 'bg-[#161A18] border-[#D4943A]/15'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-medium text-[#F4EFE6]">{room.name}</div>
                        <div className="text-xs text-[#B7B0A2] tabular-nums">
                          {members.length} {members.length === 1 ? 'member' : 'members'}
                        </div>
                      </div>
                      {isHere ? (
                        <span className="text-xs font-medium text-[#E8AE58]">Active</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            playMechanicalClick('on');
                            onSwitchBreakout(room.id);
                          }}
                          className="min-h-[38px] px-3 rounded-lg border border-[#D4943A]/35 text-[#E8AE58] hover:bg-[#D4943A]/15 text-xs font-semibold cursor-pointer"
                        >
                          Join
                        </button>
                      )}
                    </div>

                    {members.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 text-xs text-[#B7B0A2]">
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
              <div className="pt-3 border-t border-[#D4943A]/15 space-y-2">
                <div className="text-xs font-medium text-[#B7B0A2]">Assign Seats</div>
                {participants
                  .filter((p) => p.id !== selfId)
                  .map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[#F4EFE6] truncate">{p.name}</span>
                      <select
                        value={p.breakoutRoomId ?? 'main'}
                        onChange={(e) =>
                          onAssignBreakout(
                            p.id,
                            e.target.value === 'main' ? null : e.target.value,
                          )
                        }
                        className="min-h-[34px] px-2 rounded-lg bg-[#141715] border border-[#D4943A]/25 text-xs text-[#F4EFE6]"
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

      {/* SECURITY & AUDIO SETTINGS TAB */}
      {openTab === 'security' && (
        <div className="flex-1 overflow-y-auto lecture-scroll p-4 space-y-4">
          <div className="p-4 rounded-xl bg-[#161A18] border border-[#D4943A]/25 space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#E8AE58]">
              <ShieldCheck className="w-4 h-4" />
              <span>End-to-End Encrypted Session</span>
            </div>
            <p className="text-xs text-[#B7B0A2] leading-relaxed">
              Audio & video streams are encrypted peer-to-peer via WebRTC DTLS-SRTP. Chat messages,
              chalkboard strokes, and emoji reactions are sealed client-side with AES-256-GCM using
              an ECDH P-256 exchanged room key.
            </p>
            <div className="pt-2">
              <div className="text-[11px] text-[#B7B0A2] mb-1">Session Safety Fingerprint</div>
              <div className="px-3 py-2.5 rounded-lg bg-[#141715] border border-[#D4943A]/20 font-mono text-base font-semibold tracking-wider text-[#F4EFE6] text-center tabular-nums">
                {safetyFingerprint}
              </div>
              <p className="text-[11px] text-[#B7B0A2] mt-1.5">
                Read this code aloud to confirm everyone holds the identical encryption key.
              </p>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#161A18] border border-[#D4943A]/20 flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium text-[#F4EFE6]">Tactile Lecture SFX</div>
              <div className="text-xs text-[#B7B0A2]">
                Bakelite switch clicks, desk bell, and entrance chime
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleSfx}
              aria-label={sfxEnabled ? 'Mute sound effects' : 'Enable sound effects'}
              className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${
                sfxEnabled
                  ? 'bg-[#D4943A] text-[#141715] border-[#D4943A]'
                  : 'bg-[#141715] text-[#B7B0A2] border-[#D4943A]/25'
              }`}
            >
              {sfxEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              <span>{sfxEnabled ? 'On' : 'Muted'}</span>
            </button>
          </div>
        </div>
      )}
    </aside>
  );
};
