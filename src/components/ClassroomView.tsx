import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  DoorClosed,
  Film,
  Hand,
  Image as ImageIcon,
  LayoutGrid,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  PenLine,
  PhoneOff,
  ShieldCheck,
  SmilePlus,
  UserPlus,
  Users,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { useClassroomSession } from '../hooks/useClassroomSession';
import { useFilteredStream } from '../hooks/useFilteredStream';
import {
  CAMERA_FILTERS,
  CameraFilterId,
  ClassroomRole,
  DrawerTab,
  StageViewMode,
} from '../types/classroom';
import {
  isSfxEnabled,
  playMechanicalClick,
  setSfxEnabled,
} from '../utils/sound';
import { ChalkboardPanel } from './ChalkboardPanel';
import { LectureDrawers } from './LectureDrawers';
import { RemoteAudioSink } from './RemoteAudioSink';
import { ThemeMode, ThemeToggle } from './ThemeToggle';
import { VideoTile } from './VideoTile';
import { AUDIO_CAPTURE_CONSTRAINTS, VIDEO_CAPTURE_CONSTRAINTS } from '../utils/media';

interface ClassroomViewProps {
  roomCode: string;
  userName: string;
  role: ClassroomRole;
  hallTitle?: string;
  isPublic?: boolean;
  hostAffiliation?: string;
  initialMicOn: boolean;
  initialCamOn: boolean;
  initialFilter: CameraFilterId;
  rawStream: MediaStream | null;
  verificationToken: string;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onVerificationExpired?: () => void;
  onLeave: () => void;
}

const REACTION_EMOJIS = ['👏', '💡', '❤️', '🎓', '👍', '🔥', '📝', '✨'];
const MAX_SPOTLIGHT_STRIP_TILES = 12;

export const ClassroomView: React.FC<ClassroomViewProps> = ({
  roomCode,
  userName,
  role,
  hallTitle,
  isPublic = false,
  hostAffiliation,
  initialMicOn,
  initialCamOn,
  initialFilter,
  rawStream,
  verificationToken,
  theme,
  onToggleTheme,
  onVerificationExpired,
  onLeave,
}) => {
  const [micOn, setMicOn] = useState(initialMicOn);
  const [camOn, setCamOn] = useState(initialCamOn);
  const [filter, setFilter] = useState<CameraFilterId>(initialFilter);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [stageMode, setStageMode] = useState<StageViewMode>('spotlight');
  const [drawerTab, setDrawerTab] = useState<DrawerTab>(() =>
    typeof window !== 'undefined' && window.innerWidth >= 1024 ? 'people' : 'none',
  );
  const [showFilterPicker, setShowFilterPicker] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [galleryPage, setGalleryPage] = useState(0);
  const [sfxOn, setSfxOn] = useState(isSfxEnabled());
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [activeDmPeerId, setActiveDmPeerId] = useState<string | null>(null);
  const [screenShareNotice, setScreenShareNotice] = useState<string | null>(null);
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareStatusNote, setShareStatusNote] = useState<string | null>(null);
  const [copiedRoomLink, setCopiedRoomLink] = useState(false);
  const [activeRawStream, setActiveRawStream] = useState<MediaStream | null>(rawStream);
  const [visiblePeerIds, setVisiblePeerIds] = useState<string[]>([]);

  const rawStreamRef = useRef<MediaStream | null>(activeRawStream);
  rawStreamRef.current = activeRawStream;
  const slideInputRef = useRef<HTMLInputElement | null>(null);
  const shareCleanupRef = useRef<(() => void) | null>(null);

  const { processedStream, videoTrack: filteredVideoTrack } = useFilteredStream(
    activeRawStream,
    filter,
    camOn,
  );

  const localAudioTrack = useMemo(
    () => activeRawStream?.getAudioTracks()[0] ?? null,
    [activeRawStream],
  );
  const screenVideoTrack = useMemo(
    () => screenStream?.getVideoTracks()[0] ?? null,
    [screenStream],
  );

  const stateSyncRef = useRef({ camOn, micOn, screenStream, filter });
  stateSyncRef.current = { camOn, micOn, screenStream, filter };
  const sessionUpdateMediaRef = useRef<
    ((mic: boolean, cam: boolean, screen: boolean, flt: CameraFilterId) => void) | null
  >(null);

  const ensureLiveAudioTrack = useCallback(async (enableTrack: boolean): Promise<boolean> => {
    const current = rawStreamRef.current;
    const liveAudioTracks = current
      ? current.getAudioTracks().filter((t) => t.readyState === 'live')
      : [];

    if (liveAudioTracks.length > 0) {
      liveAudioTracks.forEach((t) => {
        t.enabled = enableTrack;
      });
      return true;
    }

    try {
      const audioStream = await navigator.mediaDevices.getUserMedia({
        audio: AUDIO_CAPTURE_CONSTRAINTS,
      });
      const newTrack = audioStream.getAudioTracks()[0];
      if (!newTrack) return false;
      newTrack.enabled = enableTrack;

      if (current) {
        current.getAudioTracks().forEach((oldTrack) => {
          if (oldTrack.readyState !== 'live') {
            try {
              oldTrack.stop();
            } catch {
              // Ignore
            }
          }
        });
      }

      const liveVideoTracks = current
        ? current.getVideoTracks().filter((t) => t.readyState === 'live')
        : [];
      const nextStream = new MediaStream([...liveVideoTracks, newTrack]);
      rawStreamRef.current = nextStream;
      setActiveRawStream(nextStream);
      return true;
    } catch {
      return false;
    }
  }, []);

  const handleForceMute = useCallback(() => {
    if (rawStreamRef.current) {
      rawStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = false;
      });
    }
    setMicOn(false);
    playMechanicalClick('off');
  }, []);

  const handleHostMicOverride = useCallback(
    async (nextMicOn: boolean) => {
      const { camOn: curCam, screenStream: curScreen, filter: curFilter } = stateSyncRef.current;

      if (!nextMicOn) {
        if (rawStreamRef.current) {
          rawStreamRef.current.getAudioTracks().forEach((t) => {
            t.enabled = false;
          });
        }
        setMicOn(false);
        playMechanicalClick('off');
        sessionUpdateMediaRef.current?.(false, curCam, Boolean(curScreen), curFilter);
        return;
      }

      const ready = await ensureLiveAudioTrack(true);
      if (ready) {
        setMicOn(true);
        playMechanicalClick('on');
        sessionUpdateMediaRef.current?.(true, curCam, Boolean(curScreen), curFilter);
        return;
      }

      setMicOn(false);
      sessionUpdateMediaRef.current?.(false, curCam, Boolean(curScreen), curFilter);
      setScreenShareNotice('Host unmuted you, but microphone permission is blocked in your browser.');
      window.setTimeout(() => setScreenShareNotice(null), 4000);
    },
    [ensureLiveAudioTrack],
  );

  const session = useClassroomSession({
    roomCode,
    userName,
    role,
    hallTitle,
    isPublic,
    hostAffiliation,
    initialMicOn,
    initialCamOn,
    initialFilter,
    localAudioTrack,
    localVideoTrack: camOn ? filteredVideoTrack : null,
    screenVideoTrack,
    visiblePeerIds,
    openDmPeerId: drawerTab === 'chat' ? activeDmPeerId : null,
    isRoomChatOpen: drawerTab === 'chat' && activeDmPeerId === null,
    verificationToken,
    onVerificationExpired,
    onForceMute: handleForceMute,
    onHostMicOverride: handleHostMicOverride,
    onLeave,
  });

  sessionUpdateMediaRef.current = session.updateMediaState;

  const openDirectMessage = useCallback(
    (peerId: string) => {
      playMechanicalClick('on');
      setActiveDmPeerId(peerId);
      session.markDmRead(peerId);
      setDrawerTab('chat');
    },
    [session],
  );

  const openRoomChat = useCallback(() => {
    playMechanicalClick('on');
    setActiveDmPeerId(null);
    session.dismissChatNotice();
    setDrawerTab('chat');
  }, [session]);

  useEffect(() => {
    if (drawerTab === 'chat' && activeDmPeerId) {
      session.markDmRead(activeDmPeerId);
    } else if (drawerTab === 'chat' && activeDmPeerId === null) {
      session.dismissChatNotice();
    }
  }, [drawerTab, activeDmPeerId, session.markDmRead, session.dismissChatNotice]);

  const latestChalkRef = useRef({
    pages: session.chalkPages,
    activePageId: session.activeChalkPageId,
  });
  latestChalkRef.current = {
    pages: session.chalkPages,
    activePageId: session.activeChalkPageId,
  };

  useEffect(() => {
    return () => {
      shareCleanupRef.current?.();
      shareCleanupRef.current = null;
    };
  }, []);

  const prevChatCountRef = useRef(0);
  useEffect(() => {
    const scopeMessages = session.chatMessages.filter(
      (m) => m.scopeId === session.currentScopeId,
    );
    if (drawerTab === 'chat' && activeDmPeerId === null) {
      setUnreadChatCount(0);
      prevChatCountRef.current = scopeMessages.length;
    } else if (scopeMessages.length > prevChatCountRef.current) {
      setUnreadChatCount((c) => c + (scopeMessages.length - prevChatCountRef.current));
      prevChatCountRef.current = scopeMessages.length;
    }
  }, [session.chatMessages, session.currentScopeId, drawerTab, activeDmPeerId]);

  const totalUnreadDms = useMemo(
    () => Array.from(session.unreadDmCounts.values()).reduce((sum, n) => sum + n, 0),
    [session.unreadDmCounts],
  );

  // Recover cleanly if OS/browser ends the active microphone track mid-lecture (e.g. headset switch)
  useEffect(() => {
    if (!localAudioTrack) return;
    let cancelled = false;
    const handleTrackEnded = () => {
      if (cancelled) return;
      if (!stateSyncRef.current.micOn) return;
      void (async () => {
        const recovered = await ensureLiveAudioTrack(true);
        if (cancelled) return;
        if (!recovered) {
          const { camOn: curCam, screenStream: curScreen, filter: curFilter } = stateSyncRef.current;
          setMicOn(false);
          sessionUpdateMediaRef.current?.(false, curCam, Boolean(curScreen), curFilter);
          setScreenShareNotice('Microphone disconnected. Tap the mic button to reconnect audio.');
          window.setTimeout(() => setScreenShareNotice(null), 4500);
        }
      })();
    };
    localAudioTrack.addEventListener('ended', handleTrackEnded);
    return () => {
      cancelled = true;
      localAudioTrack.removeEventListener('ended', handleTrackEnded);
    };
  }, [localAudioTrack, ensureLiveAudioTrack]);

  // Keep mic/cam hardware track enabled flags synced & recover ended audio tracks
  const toggleMic = useCallback(async () => {
    const next = !micOn;
    if (!next) {
      playMechanicalClick('off');
      if (rawStreamRef.current) {
        rawStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
      }
      setMicOn(false);
      session.updateMediaState(false, camOn, Boolean(screenStream), filter);
      return;
    }

    const ready = await ensureLiveAudioTrack(true);
    if (!ready) {
      setMicOn(false);
      session.updateMediaState(false, camOn, Boolean(screenStream), filter);
      setScreenShareNotice('Microphone is unavailable or blocked in this browser.');
      window.setTimeout(() => setScreenShareNotice(null), 3500);
      return;
    }

    playMechanicalClick('on');
    setMicOn(true);
    session.updateMediaState(true, camOn, Boolean(screenStream), filter);
  }, [micOn, camOn, screenStream, filter, session, ensureLiveAudioTrack]);

  const toggleCam = useCallback(async () => {
    const next = !camOn;
    playMechanicalClick(next ? 'on' : 'off');

    const hasLiveVideo = Boolean(
      rawStreamRef.current?.getVideoTracks().some((t) => t.readyState === 'live'),
    );

    if (next && !hasLiveVideo) {
      try {
        const vid = await navigator.mediaDevices.getUserMedia({
          video: VIDEO_CAPTURE_CONSTRAINTS,
        });
        const newTrack = vid.getVideoTracks()[0];
        if (newTrack) {
          const liveAudioTracks = rawStreamRef.current
            ? rawStreamRef.current.getAudioTracks().filter((t) => t.readyState === 'live')
            : [];
          const nextStream = new MediaStream([...liveAudioTracks, newTrack]);
          rawStreamRef.current = nextStream;
          setActiveRawStream(nextStream);
        }
      } catch {
        setScreenShareNotice('Camera hardware unavailable in this browser.');
        window.setTimeout(() => setScreenShareNotice(null), 3500);
        return;
      }
    } else if (rawStreamRef.current) {
      rawStreamRef.current.getVideoTracks().forEach((t) => {
        t.enabled = next;
      });
    }

    setCamOn(next);
    session.updateMediaState(micOn, next, Boolean(screenStream), filter);
  }, [camOn, micOn, screenStream, filter, session]);

  const handleSelectFilter = (nextFilter: CameraFilterId) => {
    playMechanicalClick('on');
    setFilter(nextFilter);
    setShowFilterPicker(false);
    session.updateMediaState(micOn, camOn, Boolean(screenStream), nextFilter);
  };

  const stopScreenShare = useCallback(() => {
    shareCleanupRef.current?.();
    shareCleanupRef.current = null;
    if (screenStream) {
      screenStream.getTracks().forEach((t) => t.stop());
      setScreenStream(null);
      session.updateMediaState(micOn, camOn, false, filter);
    }
  }, [screenStream, micOn, camOn, filter, session]);

  const attachScreenStream = useCallback(
    (stream: MediaStream, cleanup?: () => void) => {
      shareCleanupRef.current?.();
      shareCleanupRef.current = cleanup ?? null;
      const track = stream.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          shareCleanupRef.current?.();
          shareCleanupRef.current = null;
          setScreenStream(null);
          session.updateMediaState(micOn, camOn, false, filter);
        };
      }
      setScreenStream(stream);
      setStageMode('spotlight');
      setShowShareModal(false);
      setShareStatusNote(null);
      session.updateMediaState(micOn, camOn, true, filter);
    },
    [micOn, camOn, filter, session],
  );

  const hasNativeDisplayCapture =
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getDisplayMedia === 'function';

  const startNativeScreenShare = async () => {
    if (!hasNativeDisplayCapture) {
      setShareStatusNote(
        'Live OS screen capture is unavailable in this mobile browser. Present a photo/slide or broadcast the chalkboard below.',
      );
      setShowShareModal(true);
      return;
    }

    try {
      const display = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      attachScreenStream(display);
    } catch (err) {
      const errName = err instanceof DOMException ? err.name : '';
      if (errName === 'AbortError') {
        // User dismissed the browser screen picker cleanly
        return;
      }
      const inIframe = typeof window !== 'undefined' && window.self !== window.top;
      setShareStatusNote(
        inIframe
          ? 'This embedded preview blocks live OS screen capture. Copy the room link to open in a full browser tab, or present a slide/chalkboard below.'
          : 'Screen capture permission was blocked by this browser. Grant screen recording permission to retry, or present a slide/chalkboard below.',
      );
      setShowShareModal(true);
    }
  };

  const toggleScreenShare = async () => {
    playMechanicalClick(screenStream ? 'off' : 'on');
    if (screenStream) {
      stopScreenShare();
      return;
    }
    await startNativeScreenShare();
  };

  const handleSlideFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof canvas.captureStream !== 'function') {
      setScreenShareNotice('Canvas presentation stream is unavailable on this browser.');
      window.setTimeout(() => setScreenShareNotice(null), 3500);
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const drawSlide = () => {
        ctx.fillStyle = '#131417';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const pad = 28;
        const maxW = canvas.width - pad * 2;
        const maxH = canvas.height - pad * 2;
        const scale = Math.min(maxW / img.width, maxH / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        const dx = (canvas.width - drawW) / 2;
        const dy = (canvas.height - drawH) / 2;
        ctx.drawImage(img, dx, dy, drawW, drawH);
      };

      drawSlide();
      const stream = canvas.captureStream(15);
      const timerId = window.setInterval(drawSlide, 400);
      attachScreenStream(stream, () => {
        window.clearInterval(timerId);
        URL.revokeObjectURL(objectUrl);
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setScreenShareNotice('Could not load that image file. Try a PNG or JPG image.');
      window.setTimeout(() => setScreenShareNotice(null), 3500);
    };
    img.src = objectUrl;
  };

  const startChalkboardBroadcast = () => {
    playMechanicalClick('on');
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof canvas.captureStream !== 'function') {
      setShowShareModal(false);
      setStageMode('chalkboard');
      return;
    }

    const drawChalkFrame = () => {
      const { pages, activePageId } = latestChalkRef.current;
      const page = pages.find((p) => p.id === activePageId) ?? pages[0];
      ctx.fillStyle = '#1D352B';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.strokeStyle = 'rgba(212, 148, 58, 0.35)';
      ctx.lineWidth = 4;
      ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

      if (page) {
        ctx.fillStyle = 'rgba(244, 239, 230, 0.65)';
        ctx.font = '600 18px sans-serif';
        ctx.fillText(`Olden era · ${page.title}`, 28, 38);

        for (const stroke of page.strokes) {
          if (stroke.points.length === 0) continue;
          ctx.strokeStyle = stroke.tool === 'eraser' ? '#1D352B' : stroke.color;
          ctx.lineWidth = Math.max(2, stroke.width * 1.4);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          const p0 = stroke.points[0];
          ctx.moveTo(p0.x * canvas.width, p0.y * canvas.height);
          for (let i = 1; i < stroke.points.length; i++) {
            const pt = stroke.points[i];
            ctx.lineTo(pt.x * canvas.width, pt.y * canvas.height);
          }
          ctx.stroke();
        }
      }
    };

    drawChalkFrame();
    const stream = canvas.captureStream(15);
    const timerId = window.setInterval(drawChalkFrame, 250);
    attachScreenStream(stream, () => {
      window.clearInterval(timerId);
    });
  };

  const handleCopyRoomLink = async () => {
    playMechanicalClick('on');
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedRoomLink(true);
      window.setTimeout(() => setCopiedRoomLink(false), 2200);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleCopyCode = async () => {
    playMechanicalClick('on');
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Fallback
    }
  };

  const handleLeaveCall = () => {
    playMechanicalClick('off');
    shareCleanupRef.current?.();
    shareCleanupRef.current = null;
    if (screenStream) {
      screenStream.getTracks().forEach((t) => t.stop());
    }
    session.leaveSession();
  };

  // Participants in the current scope (Main Hall or Study Room X)
  const scopeParticipants = useMemo(
    () =>
      session.participants.filter(
        (p) => (p.breakoutRoomId ?? 'main') === session.currentScopeId,
      ),
    [session.participants, session.currentScopeId],
  );

  // Determine spotlight participant: host pin -> screen sharer -> active speaker -> first other -> self
  const spotlightParticipant = useMemo(() => {
    if (session.pinnedParticipantId) {
      const pinned = scopeParticipants.find((p) => p.id === session.pinnedParticipantId);
      if (pinned) return pinned;
    }
    const sharer = scopeParticipants.find((p) => p.screenSharing);
    if (sharer) return sharer;
    if (session.activeSpeakerId) {
      const speaker = scopeParticipants.find((p) => p.id === session.activeSpeakerId);
      if (speaker) return speaker;
    }
    const firstOther = scopeParticipants.find((p) => p.id !== session.selfId);
    return firstOther ?? session.selfParticipant;
  }, [
    scopeParticipants,
    session.pinnedParticipantId,
    session.activeSpeakerId,
    session.selfId,
    session.selfParticipant,
  ]);

  const otherStripParticipants = useMemo(
    () => scopeParticipants.filter((p) => p.id !== spotlightParticipant?.id),
    [scopeParticipants, spotlightParticipant],
  );

  const visibleStripParticipants = useMemo(
    () => otherStripParticipants.slice(0, MAX_SPOTLIGHT_STRIP_TILES),
    [otherStripParticipants],
  );
  const hiddenStripCount = Math.max(
    0,
    otherStripParticipants.length - visibleStripParticipants.length,
  );

  // Pagination for 102-seat gallery (16 per page)
  const seatsPerPage = 16;
  const totalGalleryPages = Math.max(1, Math.ceil(scopeParticipants.length / seatsPerPage));
  const clampedPage = Math.min(galleryPage, totalGalleryPages - 1);
  const pagedParticipants = scopeParticipants.slice(
    clampedPage * seatsPerPage,
    clampedPage * seatsPerPage + seatsPerPage,
  );

  useEffect(() => {
    const nextIds =
      stageMode === 'gallery'
        ? pagedParticipants.map((p) => p.id)
        : stageMode === 'chalkboard'
        ? spotlightParticipant
          ? [spotlightParticipant.id]
          : []
        : [
            ...(spotlightParticipant ? [spotlightParticipant.id] : []),
            ...visibleStripParticipants.map((p) => p.id),
          ];
    const filtered = nextIds.filter((id) => id !== session.selfId);
    setVisiblePeerIds((prev) => {
      if (prev.length === filtered.length && prev.every((id, idx) => id === filtered[idx])) {
        return prev;
      }
      return filtered;
    });
  }, [stageMode, pagedParticipants, spotlightParticipant, visibleStripParticipants, session.selfId]);

  const selfHandRaised = Boolean(session.selfParticipant?.handRaisedAt !== null);
  const activeScopeName =
    session.currentScopeId === 'main'
      ? null
      : session.breakoutRooms.find((r) => r.id === session.currentScopeId)?.name ?? 'Study Room';

  const getStreamForParticipant = (participantId: string, isScreen: boolean): MediaStream | null => {
    if (participantId === session.selfId) {
      if ((isScreen || Boolean(screenStream)) && screenStream) return screenStream;
      return camOn ? processedStream : null;
    }
    return session.remoteStreams.get(participantId) ?? null;
  };

  const canDrawOnBlackboard = Boolean(
    session.selfParticipant?.isHost ||
      session.selfParticipant?.isCohost ||
      (session.selfParticipant?.canUseBlackboard ?? !session.blackboardRestricted),
  );

  if (session.status === 'waiting') {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl p-7 text-center space-y-5 shadow-sm">
          <div className="w-14 h-14 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-strong)] flex items-center justify-center mx-auto">
            <DoorClosed className="w-6 h-6 text-[var(--accent-text)]" />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-semibold text-[var(--text-primary)]">
              Waiting for the educator
            </h2>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              Main Hall <span className="font-mono text-[var(--accent-text)]">{roomCode}</span> has a
              waiting room enabled. You&apos;ll enter as soon as you&apos;re admitted.
            </p>
          </div>
          <div className="text-xs text-[var(--text-secondary)] flex items-center justify-center gap-2">
            <Lock className="w-3.5 h-3.5 text-[var(--accent-text)]" />
            <span>Joining as {userName}</span>
          </div>
          <button
            type="button"
            onClick={handleLeaveCall}
            className="min-h-[44px] px-5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--border-hover)] text-[var(--text-primary)] font-medium text-sm cursor-pointer"
          >
            Leave
          </button>
        </div>
      </div>
    );
  }

  if (session.status === 'error') {
    const errorTitle =
      session.terminalReason === 'ended'
        ? 'Main Hall Session Ended'
        : session.terminalReason === 'kicked' || session.terminalReason === 'removed'
        ? 'Removed from Main Hall'
        : session.terminalReason === 'locked'
        ? 'Main Hall is Locked'
        : session.terminalReason === 'host-exists'
        ? 'Educator Already Hosting'
        : session.terminalReason === 'declined'
        ? 'Admission Declined'
        : 'Unable to Join Main Hall';

    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[var(--bg-surface)] border border-[var(--danger)]/35 rounded-2xl p-6 text-center space-y-4 shadow-sm">
          <h2 className="text-xl font-semibold text-[var(--text-primary)]">{errorTitle}</h2>
          <p className="text-sm text-[var(--text-secondary)]">
            {session.errorMessage ?? 'Connection interrupted.'}
          </p>
          <button
            type="button"
            onClick={onLeave}
            className="min-h-[44px] px-5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] font-semibold text-sm cursor-pointer"
          >
            Back to Lobby
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col overflow-hidden">
      <RemoteAudioSink remoteStreams={session.remoteStreams} />
      {/* Compact Top Main Hall Bar */}
      <header className="h-14 px-3 sm:px-6 border-b border-[var(--border-subtle)] bg-[var(--bg-header)] flex items-center justify-between gap-3 shrink-0 z-30">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={handleLeaveCall}
            aria-label="Leave Main Hall"
            className="min-w-[40px] min-h-[40px] rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <span
            className="hidden sm:inline text-base font-semibold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Olden Era
          </span>

          {session.selfParticipant?.isHost && (
            <button
              type="button"
              onClick={handleCopyCode}
              title="Copy invitation code"
              className="min-h-[36px] px-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--border-hover)] text-xs font-mono text-[var(--text-primary)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{roomCode}</span>
              {copiedCode ? (
                <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
              )}
            </button>
          )}

          {session.roomLocked && (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--danger-soft)] border border-[var(--danger)]/40 text-[11px] font-medium text-[var(--danger-text)] whitespace-nowrap shrink-0">
              <Lock className="w-3 h-3" />
              <span className="hidden sm:inline">Locked</span>
            </span>
          )}

          {activeScopeName ? (
            <span className="text-xs font-medium text-[var(--accent-text)] truncate hidden md:inline">
              · {activeScopeName}
            </span>
          ) : (
            <span className="text-xs text-[var(--text-secondary)] truncate hidden lg:inline">
              · {session.hallTitle}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />

          {/* Gallery / Spotlight toggle */}
          <button
            type="button"
            onClick={() => {
              playMechanicalClick('on');
              setStageMode((prev) => (prev === 'gallery' ? 'spotlight' : 'gallery'));
            }}
            aria-label="Toggle gallery view"
            className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              stageMode === 'gallery'
                ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
                : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border-[var(--border-strong)] hover:border-[var(--border-hover)]'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">
              {stageMode === 'gallery' ? 'Spotlight' : 'Grid'}
            </span>
          </button>

          {/* Privacy Shield */}
          <button
            type="button"
            onClick={() => {
              playMechanicalClick('on');
              setDrawerTab((t) => (t === 'security' ? 'none' : 'security'));
            }}
            title="Check session privacy"
            aria-label="Check session privacy"
            className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              drawerTab === 'security'
                ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
                : 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border-[var(--border-strong)] hover:border-[var(--border-hover)]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Privacy</span>
          </button>

          {/* Participant Count */}
          <button
            type="button"
            onClick={() => {
              playMechanicalClick('on');
              setDrawerTab((t) => (t === 'people' ? 'none' : 'people'));
            }}
            aria-label="View Main Hall roster"
            className="min-h-[38px] px-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--border-hover)] text-xs font-mono tabular-nums text-[var(--text-primary)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Users className="w-3.5 h-3.5 text-[var(--accent-text)]" />
            <span>
              {session.participants.length} / {session.maxCapacity}
            </span>
          </button>
        </div>
      </header>

      {/* Active Breakout Room Sub-bar */}
      {activeScopeName && (
        <div className="px-4 py-2 bg-[var(--bg-surface)] border-b border-[var(--border-strong)] flex items-center justify-between gap-3 text-xs shrink-0">
          <span className="text-[var(--accent-text)] font-medium">
            In Study Room · {activeScopeName}
          </span>
          <button
            type="button"
            onClick={() => {
              playMechanicalClick('on');
              session.switchBreakoutRoom(null);
            }}
            className="px-3 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] font-semibold cursor-pointer whitespace-nowrap"
          >
            Return to Main Hall
          </button>
        </div>
      )}

      {/* Main Content Area: Stage + Optional Drawer */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {/* Stage Column */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 relative p-3 sm:p-5 pb-24 sm:pb-24">
          {/* Brief, Visible Participant Entrance Announcements */}
          {session.entranceNotices.length > 0 && (
            <div
              aria-live="polite"
              className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-2 w-full max-w-sm px-4"
            >
              {session.entranceNotices.map((notice) => (
                <div
                  key={notice.id}
                  className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-[var(--bg-surface)]/95 border border-[var(--border-strong)] shadow-xl text-[var(--text-primary)] backdrop-blur-sm transition-all duration-200"
                >
                  <div className="w-7 h-7 rounded-full bg-[var(--accent)] text-[var(--accent-contrast)] flex items-center justify-center text-xs font-bold shrink-0">
                    {notice.initials}
                  </div>
                  <div className="flex items-center gap-1.5 text-sm font-medium">
                    <UserPlus className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                    <span>{notice.name} entered the Main Hall</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Reconnecting Banner, Breakout Recall Notice, Screen Share Notice */}
          {session.isReconnecting && (
            <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-xl bg-[var(--bg-surface)]/95 border border-[var(--accent)]/50 text-[var(--accent-text)] text-xs font-medium shadow-lg text-center">
              Reconnecting to Main Hall…
            </div>
          )}

          {(session.recallBanner || screenShareNotice) && (
            <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold shadow-lg text-center">
              {session.recallBanner ?? screenShareNotice}
            </div>
          )}

          {(session.incomingDmNotice || session.incomingChatNotice) && (
            <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 w-[calc(100%-2rem)] max-w-md">
              {session.incomingDmNotice && (
                <button
                  type="button"
                  onClick={() => openDirectMessage(session.incomingDmNotice!.partnerId)}
                  className="w-full px-4 py-2 rounded-xl bg-[var(--bg-surface)]/95 border border-[var(--accent)]/50 text-[var(--text-primary)] text-xs font-medium shadow-xl inline-flex items-center justify-between gap-2 hover:bg-[var(--bg-elevated)] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Lock className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                    <span className="truncate">
                      <strong className="text-[var(--accent-text)]">
                        {session.incomingDmNotice.senderName}
                      </strong>{' '}
                      (private): {session.incomingDmNotice.text}
                    </span>
                  </span>
                  <span className="text-[var(--accent-text)] underline shrink-0">Reply</span>
                </button>
              )}

              {session.incomingChatNotice && (
                <button
                  type="button"
                  onClick={openRoomChat}
                  className="w-full px-4 py-2 rounded-xl bg-[var(--bg-surface)]/95 border border-[var(--border-strong)] text-[var(--text-primary)] text-xs font-medium shadow-xl inline-flex items-center justify-between gap-2 hover:bg-[var(--bg-elevated)] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <MessageSquare className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                    <span className="truncate">
                      <strong className="text-[var(--accent-text)]">
                        {session.incomingChatNotice.senderName}
                      </strong>
                      : {session.incomingChatNotice.text}
                    </span>
                  </span>
                  <span className="text-[var(--accent-text)] underline shrink-0">Open</span>
                </button>
              )}
            </div>
          )}

          {/* Floating Emoji Reactions */}
          <div className="pointer-events-none absolute inset-x-0 bottom-24 top-12 z-20 overflow-hidden">
            {session.floatingReactions.map((r) => (
              <div
                key={r.id}
                style={{ left: `${r.leftPct}%` }}
                className="absolute bottom-2 flex flex-col items-center animate-reaction-float"
              >
                <span className="text-3xl sm:text-4xl drop-shadow">{r.emoji}</span>
                <span className="mt-0.5 px-2 py-0.5 rounded bg-[var(--bg-surface)]/90 border border-[var(--border-strong)] text-[10px] font-medium text-[var(--text-primary)] whitespace-nowrap shadow-sm">
                  {r.senderName}
                </span>
              </div>
            ))}
          </div>

          {/* STAGE MODE 1: BLACKBOARD */}
          {stageMode === 'chalkboard' && session.selfId ? (
            <div className="flex-1 flex flex-col lg:flex-row gap-3 min-h-0">
              <div className="flex-1 min-h-0">
                <ChalkboardPanel
                  selfId={session.selfId}
                  canDraw={canDrawOnBlackboard}
                  pages={session.chalkPages}
                  activePageId={session.activeChalkPageId}
                  onSelectPage={session.setActiveChalkPageId}
                  onAddPage={session.addChalkPage}
                  onAddStroke={session.addChalkStroke}
                  onUndoStroke={session.undoChalkStroke}
                  onClearPage={session.clearChalkPage}
                />
              </div>
              {spotlightParticipant && (
                <div className="hidden lg:flex flex-col w-64 gap-3 shrink-0">
                  <div className="h-44">
                    <VideoTile
                      participant={spotlightParticipant}
                      stream={getStreamForParticipant(
                        spotlightParticipant.id,
                        spotlightParticipant.screenSharing,
                      )}
                      isSelf={spotlightParticipant.id === session.selfId}
                      isSpeaking={session.activeSpeakerId === spotlightParticipant.id}
                      isPinned={session.pinnedParticipantId === spotlightParticipant.id}
                      canPin={Boolean(session.selfParticipant?.isHost)}
                      canManageMic={Boolean(session.selfParticipant?.isHost)}
                      onTogglePin={() => {
                        playMechanicalClick('on');
                        session.pinParticipant(
                          session.pinnedParticipantId === spotlightParticipant.id
                            ? null
                            : spotlightParticipant.id,
                        );
                      }}
                      onToggleMic={() => {
                        playMechanicalClick(spotlightParticipant.micOn ? 'off' : 'on');
                        session.setParticipantMic(
                          spotlightParticipant.id,
                          !spotlightParticipant.micOn,
                        );
                      }}
                      compact
                      onOpenFilterPicker={
                        spotlightParticipant.id === session.selfId
                          ? () => setShowFilterPicker((v) => !v)
                          : undefined
                      }
                      onOpenDirectMessage={
                        spotlightParticipant.id !== session.selfId
                          ? () => openDirectMessage(spotlightParticipant.id)
                          : undefined
                      }
                    />
                  </div>
                  <div className="flex-1 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-3.5 text-xs text-[var(--text-secondary)] space-y-2">
                    <div className="font-semibold text-[var(--text-primary)]">Class Blackboard</div>
                    <p>
                      Write formulas, sketch diagrams, or export any page as an image.
                    </p>
                  </div>
                </div>
              )}
            </div>
          ) : stageMode === 'gallery' ? (
            /* STAGE MODE 2: PAGINATED GALLERY */
            <div className="flex-1 flex flex-col min-h-0 gap-3">
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span className="tabular-nums">
                  Showing {clampedPage * seatsPerPage + 1}–
                  {Math.min((clampedPage + 1) * seatsPerPage, scopeParticipants.length)} of{' '}
                  {scopeParticipants.length} (Max {session.maxCapacity})
                </span>
                {totalGalleryPages > 1 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={clampedPage === 0}
                      onClick={() => {
                        playMechanicalClick('on');
                        setGalleryPage((p) => Math.max(0, p - 1));
                      }}
                      className="min-w-[36px] min-h-[36px] rounded-lg border border-[var(--border-strong)] flex items-center justify-center disabled:opacity-35 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="font-mono tabular-nums px-1">
                      {clampedPage + 1} / {totalGalleryPages}
                    </span>
                    <button
                      type="button"
                      disabled={clampedPage >= totalGalleryPages - 1}
                      onClick={() => {
                        playMechanicalClick('on');
                        setGalleryPage((p) => Math.min(totalGalleryPages - 1, p + 1));
                      }}
                      className="min-w-[36px] min-h-[36px] rounded-lg border border-[var(--border-strong)] flex items-center justify-center disabled:opacity-35 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              <div
                className={`flex-1 min-h-0 overflow-y-auto lecture-scroll grid gap-2.5 auto-rows-[minmax(140px,1fr)] ${
                  pagedParticipants.length <= 1
                    ? 'grid-cols-1 max-w-3xl w-full mx-auto'
                    : pagedParticipants.length <= 4
                    ? 'grid-cols-1 sm:grid-cols-2'
                    : pagedParticipants.length <= 9
                    ? 'grid-cols-2 md:grid-cols-3'
                    : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'
                }`}
              >
                {pagedParticipants.map((person) => (
                  <VideoTile
                    key={person.id}
                    participant={person}
                    stream={getStreamForParticipant(person.id, person.screenSharing)}
                    isSelf={person.id === session.selfId}
                    isSpeaking={session.activeSpeakerId === person.id}
                    isPinned={session.pinnedParticipantId === person.id}
                    canPin={Boolean(session.selfParticipant?.isHost)}
                    canManageMic={Boolean(session.selfParticipant?.isHost)}
                    onTogglePin={() => {
                      playMechanicalClick('on');
                      session.pinParticipant(
                        session.pinnedParticipantId === person.id ? null : person.id,
                      );
                    }}
                    onToggleMic={() => {
                      playMechanicalClick(person.micOn ? 'off' : 'on');
                      session.setParticipantMic(person.id, !person.micOn);
                    }}
                    compact={pagedParticipants.length > 4}
                    onOpenFilterPicker={
                      person.id === session.selfId
                        ? () => setShowFilterPicker((v) => !v)
                        : undefined
                    }
                    onOpenDirectMessage={
                      person.id !== session.selfId
                        ? () => openDirectMessage(person.id)
                        : undefined
                    }
                  />
                ))}
              </div>
            </div>
          ) : (
            /* STAGE MODE 3: SPOTLIGHT */
            <div className="flex-1 flex flex-col min-h-0 gap-3 max-w-5xl w-full mx-auto">
              <div className="flex-1 min-h-0 relative">
                {spotlightParticipant ? (
                  <VideoTile
                    participant={spotlightParticipant}
                    stream={getStreamForParticipant(
                      spotlightParticipant.id,
                      spotlightParticipant.screenSharing,
                    )}
                    isSelf={spotlightParticipant.id === session.selfId}
                    isSpeaking={session.activeSpeakerId === spotlightParticipant.id}
                    isPinned={session.pinnedParticipantId === spotlightParticipant.id}
                    canPin={Boolean(session.selfParticipant?.isHost)}
                    canManageMic={Boolean(session.selfParticipant?.isHost)}
                    onTogglePin={() => {
                      playMechanicalClick('on');
                      session.pinParticipant(
                        session.pinnedParticipantId === spotlightParticipant.id
                          ? null
                          : spotlightParticipant.id,
                      );
                    }}
                    onToggleMic={() => {
                      playMechanicalClick(spotlightParticipant.micOn ? 'off' : 'on');
                      session.setParticipantMic(
                        spotlightParticipant.id,
                        !spotlightParticipant.micOn,
                      );
                    }}
                    onOpenFilterPicker={
                      spotlightParticipant.id === session.selfId
                        ? () => setShowFilterPicker((v) => !v)
                        : undefined
                    }
                    onOpenDirectMessage={
                      spotlightParticipant.id !== session.selfId
                        ? () => openDirectMessage(spotlightParticipant.id)
                        : undefined
                    }
                  />
                ) : (
                  <div className="w-full h-full rounded-2xl bg-[var(--bg-header)] border border-[var(--border-strong)] flex items-center justify-center">
                    <span className="text-sm text-[var(--text-secondary)]">Connecting to Main Hall...</span>
                  </div>
                )}
              </div>

              {scopeParticipants.length === 1 ? (
                <p className="text-center text-xs sm:text-sm text-[var(--text-secondary)] py-1">
                  {session.selfParticipant?.isHost ? (
                    <>
                      You&apos;re the only one here. Share your exclusive invitation code{' '}
                      <span className="font-mono text-[var(--accent-text)]">{roomCode}</span> so
                      scholars can enter.
                    </>
                  ) : (
                    <>You&apos;re the only one in this Main Hall right now.</>
                  )}
                </p>
              ) : (
                <div className="h-24 sm:h-28 flex items-center gap-2.5 overflow-x-auto lecture-scroll shrink-0 pb-1">
                  {visibleStripParticipants.map((person) => (
                    <div key={person.id} className="w-32 sm:w-40 h-full shrink-0">
                      <VideoTile
                        participant={person}
                        stream={getStreamForParticipant(person.id, person.screenSharing)}
                        isSelf={person.id === session.selfId}
                        isSpeaking={session.activeSpeakerId === person.id}
                        isPinned={session.pinnedParticipantId === person.id}
                        canPin={Boolean(session.selfParticipant?.isHost)}
                        canManageMic={Boolean(session.selfParticipant?.isHost)}
                        onTogglePin={() => {
                          playMechanicalClick('on');
                          session.pinParticipant(
                            session.pinnedParticipantId === person.id ? null : person.id,
                          );
                        }}
                        onToggleMic={() => {
                          playMechanicalClick(person.micOn ? 'off' : 'on');
                          session.setParticipantMic(person.id, !person.micOn);
                        }}
                        compact
                        onOpenFilterPicker={
                          person.id === session.selfId
                            ? () => setShowFilterPicker((v) => !v)
                            : undefined
                        }
                        onOpenDirectMessage={
                          person.id !== session.selfId
                            ? () => openDirectMessage(person.id)
                            : undefined
                        }
                      />
                    </div>
                  ))}
                  {hiddenStripCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        playMechanicalClick('on');
                        setStageMode('gallery');
                      }}
                      className="w-36 sm:w-44 h-full shrink-0 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] hover:border-[var(--accent)] px-3 flex flex-col items-center justify-center gap-1 text-center cursor-pointer transition-colors"
                    >
                      <span className="text-xs font-semibold text-[var(--accent-text)] tabular-nums">
                        +{hiddenStripCount} more
                      </span>
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        View all seats in Grid
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Camera & Beauty Filter Popover */}
          {showFilterPicker && (
            <div className="absolute top-16 right-4 sm:right-8 z-30 w-72 max-h-[65vh] overflow-y-auto lecture-scroll bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl p-3 shadow-2xl space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)] px-1">
                <span className="inline-flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  <span>Camera filters</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowFilterPicker(false)}
                  className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Close
                </button>
              </div>
              <div className="space-y-1">
                {CAMERA_FILTERS.map((item) => {
                  const active = filter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectFilter(item.id)}
                      className={`w-full px-3 py-2 rounded-xl text-left text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                        active
                          ? 'bg-[var(--accent)] text-[var(--accent-contrast)] font-semibold'
                          : 'text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div>{item.label}</div>
                        <div
                          className={`text-[10px] truncate ${
                            active ? 'text-[var(--accent-contrast)]/80' : 'text-[var(--text-secondary)]'
                          }`}
                        >
                          {item.description}
                        </div>
                      </div>
                      <span
                        className={`text-[10px] shrink-0 ${
                          !active && item.category === 'beauty' ? 'text-[var(--accent-text)]' : ''
                        }`}
                      >
                        {item.year}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Hidden Slide/Image Picker Input for Cross-Device Presentation */}
          <input
            ref={slideInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleSlideFileSelected}
          />

          {/* Share Screen / Present Visual Fallback Modal */}
          {showShareModal && (
            <div className="absolute bottom-22 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-md bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl p-4 shadow-2xl space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-[var(--text-primary)]">
                    Share with Main Hall
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {shareStatusNote ??
                      'Share a photo or slide, present the blackboard, or open in a standalone browser tab.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowShareModal(false)}
                  aria-label="Close share options"
                  className="min-w-[36px] min-h-[36px] rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    slideInputRef.current?.click();
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] font-semibold text-sm flex items-center justify-between cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <ImageIcon className="w-4 h-4" />
                    <span>Share Photo or Slide</span>
                  </span>
                  <span className="text-[11px] font-medium opacity-80">Works on all devices</span>
                </button>

                <button
                  type="button"
                  onClick={startChalkboardBroadcast}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--border-hover)] text-[var(--text-primary)] font-medium text-sm flex items-center justify-between cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <PenLine className="w-4 h-4 text-[var(--accent-text)]" />
                    <span>Share Blackboard</span>
                  </span>
                  <span className="text-[11px] text-[var(--text-secondary)]">Live stream</span>
                </button>

                {hasNativeDisplayCapture && (
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('on');
                      void startNativeScreenShare();
                    }}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--border-hover)] text-[var(--text-primary)] font-medium text-sm flex items-center justify-between cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <MonitorUp className="w-4 h-4 text-[var(--accent-text)]" />
                      <span>Share Screen</span>
                    </span>
                    <span className="text-[11px] text-[var(--text-secondary)]">Desktop browser</span>
                  </button>
                )}

                {session.selfParticipant?.isHost && (
                  <button
                    type="button"
                    onClick={handleCopyRoomLink}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-strong)] hover:border-[var(--border-hover)] text-[var(--text-primary)] font-medium text-xs flex items-center justify-between cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      {copiedRoomLink ? (
                        <Check className="w-4 h-4 text-[var(--accent-text)]" />
                      ) : (
                        <Copy className="w-4 h-4 text-[var(--text-secondary)]" />
                      )}
                      <span>
                        {copiedRoomLink ? 'Room Link Copied!' : 'Copy Room Link'}
                      </span>
                    </span>
                    <span className="text-[11px] text-[var(--text-secondary)]">Open in new tab</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Emoji Picker Popover */}
          {showEmojiPicker && (
            <div className="absolute bottom-22 left-1/2 -translate-x-1/2 z-30 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl px-3 py-2 shadow-2xl flex items-center gap-1.5">
              {REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    session.sendReaction(emoji);
                    setShowEmojiPicker(false);
                  }}
                  className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-[var(--bg-elevated)] text-xl flex items-center justify-center transition-transform active:scale-90 cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

          {/* Floating Bottom Control Dock */}
          <nav
            aria-label="Classroom controls"
            className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 max-w-[calc(100%-1rem)]"
          >
            <div className="px-2 py-1.5 rounded-full bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-strong)] shadow-2xl flex items-center gap-1 sm:gap-1.5 overflow-x-auto">
              {/* Mic */}
              <button
                type="button"
                onClick={toggleMic}
                aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'}
                className={`min-w-[42px] min-h-[42px] sm:min-w-[44px] sm:min-h-[44px] rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  micOn
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated-hover)]'
                    : 'bg-[var(--danger)] text-white hover:bg-[var(--danger-hover)]'
                }`}
              >
                {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
              </button>

              {/* Camera */}
              <button
                type="button"
                onClick={toggleCam}
                aria-label={camOn ? 'Turn camera off' : 'Turn camera on'}
                className={`min-w-[42px] min-h-[42px] sm:min-w-[44px] sm:min-h-[44px] rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  camOn
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated-hover)]'
                    : 'bg-[var(--danger)] text-white hover:bg-[var(--danger-hover)]'
                }`}
              >
                {camOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
              </button>

              {/* Screen Share */}
              <button
                type="button"
                onClick={toggleScreenShare}
                aria-label={screenStream ? 'Stop screen sharing' : 'Share screen'}
                className={`min-w-[42px] min-h-[42px] sm:min-w-[44px] sm:min-h-[44px] rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  screenStream
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated-hover)]'
                }`}
              >
                <MonitorUp className="w-4 h-4" />
              </button>

              {/* Chalkboard */}
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  setStageMode((m) => (m === 'chalkboard' ? 'spotlight' : 'chalkboard'));
                }}
                aria-label="Toggle blackboard"
                className={`min-w-[42px] min-h-[42px] sm:min-w-[44px] sm:min-h-[44px] rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  stageMode === 'chalkboard'
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated-hover)]'
                }`}
              >
                <PenLine className="w-4 h-4" />
              </button>

              {/* Raise Hand */}
              <button
                type="button"
                onClick={() => {
                  const next = !selfHandRaised;
                  if (!next) playMechanicalClick('off');
                  session.toggleHand(next);
                }}
                aria-label={selfHandRaised ? 'Lower hand' : 'Raise hand'}
                className={`min-w-[42px] min-h-[42px] sm:min-w-[44px] sm:min-h-[44px] rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  selfHandRaised
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated-hover)]'
                }`}
              >
                <Hand className="w-4 h-4" />
              </button>

              {/* Emoji Reactions */}
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  setShowEmojiPicker((v) => !v);
                }}
                aria-label="Send reaction"
                className={`min-w-[42px] min-h-[42px] sm:min-w-[44px] sm:min-h-[44px] rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  showEmojiPicker
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated-hover)]'
                }`}
              >
                <SmilePlus className="w-4 h-4" />
              </button>

              {/* Chat */}
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  setDrawerTab((t) => (t === 'chat' ? 'none' : 'chat'));
                }}
                aria-label="Open chat"
                className={`relative min-w-[42px] min-h-[42px] sm:min-w-[44px] sm:min-h-[44px] rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  drawerTab === 'chat'
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated-hover)]'
                }`}
              >
                <MessageSquare className="w-4 h-4" />
                {unreadChatCount + totalUnreadDms > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadChatCount + totalUnreadDms}
                  </span>
                )}
              </button>

              {/* People & Breakouts */}
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  setDrawerTab((t) => (t === 'people' ? 'none' : 'people'));
                }}
                aria-label="Toggle roster sidebar"
                className={`relative min-w-[42px] min-h-[42px] sm:min-w-[44px] sm:min-h-[44px] rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  drawerTab === 'people' || drawerTab === 'breakouts'
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated-hover)]'
                }`}
              >
                <Users className="w-4 h-4" />
                {(session.selfParticipant?.isHost || session.selfParticipant?.isCohost) &&
                  session.waitingGuests.length > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {session.waitingGuests.length}
                    </span>
                  )}
              </button>

              {/* Leave Call */}
              <button
                type="button"
                onClick={handleLeaveCall}
                aria-label="Leave Main Hall"
                className="min-w-[42px] min-h-[42px] sm:min-w-[44px] sm:min-h-[44px] rounded-full bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              >
                <PhoneOff className="w-4 h-4" />
              </button>
            </div>
          </nav>
        </main>

        {/* Responsive Side / Bottom Drawer */}
        {session.selfId && (
          <LectureDrawers
            openTab={drawerTab}
            onSelectTab={setDrawerTab}
            onClose={() => setDrawerTab('none')}
            selfId={session.selfId}
            isHost={Boolean(session.selfParticipant?.isHost)}
            isCohost={Boolean(session.selfParticipant?.isCohost)}
            wsStatus={session.status}
            peerConnectionStates={session.peerConnectionStates}
            participants={session.participants}
            scopeParticipants={scopeParticipants}
            breakoutRooms={session.breakoutRooms}
            pinnedParticipantId={session.pinnedParticipantId}
            waitingRoomEnabled={session.waitingRoomEnabled}
            waitingGuests={session.waitingGuests}
            roomLocked={session.roomLocked}
            studentChatEnabled={session.studentChatEnabled}
            blackboardRestricted={session.blackboardRestricted}
            currentScopeId={session.currentScopeId}
            chatMessages={session.chatMessages}
            directMessages={session.directMessages}
            unreadDmCounts={session.unreadDmCounts}
            activeDmPeerId={activeDmPeerId}
            onSelectDmPeer={(peerId) => {
              setActiveDmPeerId(peerId);
              if (peerId) session.markDmRead(peerId);
            }}
            safetyFingerprint={session.safetyFingerprint}
            sfxEnabled={sfxOn}
            onToggleSfx={() => {
              const next = !sfxOn;
              setSfxEnabled(next);
              setSfxOn(next);
              if (next) playMechanicalClick('on');
            }}
            onSendChat={session.sendChatMessage}
            onSendDirectMessage={session.sendDirectMessage}
            onLowerAllHands={session.lowerAllHands}
            onMuteAll={session.muteAllParticipants}
            onSetParticipantMic={session.setParticipantMic}
            onSetParticipantCohost={session.setParticipantCohost}
            onPinParticipant={session.pinParticipant}
            onToggleWaitingRoom={session.toggleWaitingRoom}
            onAdmitWaiting={session.admitWaitingGuest}
            onDeclineWaiting={session.declineWaitingGuest}
            onRemoveParticipant={session.removeParticipant}
            onToggleRoomLock={session.toggleRoomLock}
            onToggleStudentChat={session.toggleStudentChat}
            onToggleBlackboardRestricted={session.toggleBlackboardRestricted}
            onSetParticipantBlackboard={session.setParticipantBlackboard}
            onEndSessionForEveryone={session.endSessionForEveryone}
            onCreateBreakouts={session.createBreakoutRooms}
            onSwitchBreakout={session.switchBreakoutRoom}
            onAssignBreakout={session.assignBreakoutRoom}
            onRecallAllBreakouts={session.recallAllBreakouts}
            onCloseAllBreakouts={session.closeAllBreakouts}
          />
        )}
      </div>
    </div>
  );
};
