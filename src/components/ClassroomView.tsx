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
import { VideoTile } from './VideoTile';
import { AUDIO_CAPTURE_CONSTRAINTS, VIDEO_CAPTURE_CONSTRAINTS } from '../utils/media';

interface ClassroomViewProps {
  roomCode: string;
  userName: string;
  initialMicOn: boolean;
  initialCamOn: boolean;
  initialFilter: CameraFilterId;
  rawStream: MediaStream | null;
  verificationToken: string;
  onVerificationExpired?: () => void;
  onLeave: () => void;
}

const REACTION_EMOJIS = ['👏', '💡', '❤️', '🎓', '👍', '🔥', '📝', '✨'];

export const ClassroomView: React.FC<ClassroomViewProps> = ({
  roomCode,
  userName,
  initialMicOn,
  initialCamOn,
  initialFilter,
  rawStream,
  verificationToken,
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
    initialMicOn,
    initialCamOn,
    initialFilter,
    localAudioTrack,
    localVideoTrack: camOn ? filteredVideoTrack : null,
    screenVideoTrack,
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
        ctx.fillStyle = '#141715';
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
    () =>
      scopeParticipants.filter((p) => p.id !== spotlightParticipant?.id),
    [scopeParticipants, spotlightParticipant],
  );

  // Pagination for 56-seat gallery (16 per page on desktop, 6 per page on narrow screens)
  const seatsPerPage = 16;
  const totalGalleryPages = Math.max(1, Math.ceil(scopeParticipants.length / seatsPerPage));
  const clampedPage = Math.min(galleryPage, totalGalleryPages - 1);
  const pagedParticipants = scopeParticipants.slice(
    clampedPage * seatsPerPage,
    clampedPage * seatsPerPage + seatsPerPage,
  );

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

  if (session.status === 'waiting') {
    return (
      <div className="min-h-screen bg-[#141715] vintage-grain text-[#F4EFE6] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#1C211E] border border-[#D4943A]/30 rounded-2xl p-7 text-center space-y-5">
          <div className="w-14 h-14 rounded-full bg-[#23201B] border border-[#D4943A]/40 flex items-center justify-center mx-auto">
            <DoorClosed className="w-6 h-6 text-[#E8AE58]" />
          </div>
          <div className="space-y-2">
            <h2
              className="text-2xl font-semibold text-[#F4EFE6]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Waiting in the Lecture Foyer
            </h2>
            <p className="text-sm text-[#B7B0A2] leading-relaxed">
              The host for room <span className="font-mono text-[#E8AE58]">{roomCode}</span> has
              enabled the waiting foyer. You will enter the hall as soon as you are admitted.
            </p>
          </div>
          <div className="text-xs text-[#B7B0A2] flex items-center justify-center gap-2">
            <Lock className="w-3.5 h-3.5 text-[#D4943A]" />
            <span>Signed in as {userName}</span>
          </div>
          <button
            type="button"
            onClick={handleLeaveCall}
            className="min-h-[44px] px-5 rounded-xl bg-[#23201B] border border-[#D4943A]/25 hover:border-[#E8AE58] text-[#F4EFE6] font-medium text-sm cursor-pointer"
          >
            Leave Foyer
          </button>
        </div>
      </div>
    );
  }

  if (session.status === 'error') {
    return (
      <div className="min-h-screen bg-[#141715] text-[#F4EFE6] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#1C211E] border border-[#C84B31]/40 rounded-2xl p-6 text-center space-y-4">
          <h2
            className="text-xl font-semibold text-[#F4EFE6]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Unable to Enter Lecture Hall
          </h2>
          <p className="text-sm text-[#B7B0A2]">
            {session.errorMessage ?? 'Connection interrupted.'}
          </p>
          <button
            type="button"
            onClick={onLeave}
            className="min-h-[44px] px-5 rounded-xl bg-[#D4943A] text-[#141715] font-semibold text-sm cursor-pointer"
          >
            Return to Lobby
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen bg-[#141715] vintage-grain text-[#F4EFE6] flex flex-col overflow-hidden">
      <RemoteAudioSink remoteStreams={session.remoteStreams} />
      {/* Compact Top Lecture Bar */}
      <header className="h-14 px-3 sm:px-6 border-b border-[#D4943A]/15 bg-[#181B19] flex items-center justify-between gap-3 shrink-0 z-30">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={handleLeaveCall}
            aria-label="Leave lecture hall"
            className="min-w-[40px] min-h-[40px] rounded-xl text-[#B7B0A2] hover:text-[#F4EFE6] hover:bg-[#23201B] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <span
            className="hidden sm:inline text-lg font-semibold text-[#F4EFE6] whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Olden era
          </span>

          <button
            type="button"
            onClick={handleCopyCode}
            title="Copy room code"
            className="min-h-[36px] px-2.5 rounded-lg bg-[#23201B] border border-[#D4943A]/25 hover:border-[#E8AE58] text-xs font-mono text-[#F4EFE6] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>{roomCode}</span>
            {copiedCode ? (
              <Check className="w-3.5 h-3.5 text-[#E8AE58]" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-[#B7B0A2]" />
            )}
          </button>

          {activeScopeName && (
            <span className="text-xs font-medium text-[#E8AE58] truncate hidden md:inline">
              · {activeScopeName}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Gallery / Spotlight toggle */}
          <button
            type="button"
            onClick={() => {
              playMechanicalClick('on');
              setStageMode((prev) => (prev === 'gallery' ? 'spotlight' : 'gallery'));
            }}
            aria-label="Toggle 56-seat gallery view"
            className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              stageMode === 'gallery'
                ? 'bg-[#D4943A] text-[#141715] border-[#D4943A]'
                : 'bg-[#23201B] text-[#F4EFE6] border-[#D4943A]/20 hover:border-[#E8AE58]'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">
              {stageMode === 'gallery' ? 'Spotlight' : '56-Seat Grid'}
            </span>
          </button>

          {/* E2EE Shield */}
          <button
            type="button"
            onClick={() => {
              playMechanicalClick('on');
              setDrawerTab((t) => (t === 'security' ? 'none' : 'security'));
            }}
            title="Verify E2EE session key"
            aria-label="Verify end-to-end encryption"
            className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              drawerTab === 'security'
                ? 'bg-[#D4943A] text-[#141715] border-[#D4943A]'
                : 'bg-[#23201B] text-[#E8AE58] border-[#D4943A]/20 hover:border-[#E8AE58]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span className="hidden md:inline font-mono">E2EE</span>
          </button>

          {/* Participant Count */}
          <button
            type="button"
            onClick={() => {
              playMechanicalClick('on');
              setDrawerTab((t) => (t === 'people' ? 'none' : 'people'));
            }}
            aria-label="View class seats"
            className="min-h-[38px] px-2.5 rounded-lg bg-[#23201B] border border-[#D4943A]/20 hover:border-[#E8AE58] text-xs font-mono tabular-nums text-[#F4EFE6] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Users className="w-3.5 h-3.5 text-[#D4943A]" />
            <span>
              {session.participants.length} / {session.maxCapacity}
            </span>
          </button>
        </div>
      </header>

      {/* Active Breakout Room Sub-bar */}
      {activeScopeName && (
        <div className="px-4 py-2 bg-[#23201B] border-b border-[#D4943A]/25 flex items-center justify-between gap-3 text-xs shrink-0">
          <span className="text-[#E8AE58] font-medium">
            In Breakout Group · {activeScopeName}
          </span>
          <button
            type="button"
            onClick={() => {
              playMechanicalClick('on');
              session.switchBreakoutRoom(null);
            }}
            className="px-3 py-1 rounded-lg bg-[#D4943A] text-[#141715] font-semibold cursor-pointer whitespace-nowrap"
          >
            Return to Main Hall
          </button>
        </div>
      )}

      {/* Main Content Area: Stage + Optional Drawer */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {/* Stage Column */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 relative p-3 sm:p-5 pb-24 sm:pb-24">
          {/* Brief, Visible Participant Entrance Announcements (e.g. "Terry John joined the class") */}
          {session.entranceNotices.length > 0 && (
            <div
              aria-live="polite"
              className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-2 w-full max-w-sm px-4"
            >
              {session.entranceNotices.map((notice) => (
                <div
                  key={notice.id}
                  className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-[#23201B]/95 border border-[#D4943A]/55 shadow-xl text-[#F4EFE6] backdrop-blur-sm transition-all duration-200"
                >
                  <div className="w-7 h-7 rounded-full bg-[#D4943A] text-[#141715] flex items-center justify-center text-xs font-bold shrink-0">
                    {notice.initials}
                  </div>
                  <div className="flex items-center gap-1.5 text-sm font-medium">
                    <UserPlus className="w-3.5 h-3.5 text-[#E8AE58] shrink-0" />
                    <span>{notice.name} joined the class</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Reconnecting Banner, Breakout Recall Notice, Screen Share Notice */}
          {session.isReconnecting && (
            <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-xl bg-[#23201B]/95 border border-[#E8AE58]/60 text-[#E8AE58] text-xs font-medium shadow-lg text-center">
              Reconnecting to lecture hall…
            </div>
          )}

          {(session.recallBanner || screenShareNotice) && (
            <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-xl bg-[#D4943A] text-[#141715] text-xs font-semibold shadow-lg text-center">
              {session.recallBanner ?? screenShareNotice}
            </div>
          )}

          {(session.incomingDmNotice || session.incomingChatNotice) && (
            <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 w-[calc(100%-2rem)] max-w-md">
              {session.incomingDmNotice && (
                <button
                  type="button"
                  onClick={() => openDirectMessage(session.incomingDmNotice!.partnerId)}
                  className="w-full px-4 py-2 rounded-xl bg-[#23201B]/95 border border-[#E8AE58]/70 text-[#F4EFE6] text-xs font-medium shadow-xl inline-flex items-center justify-between gap-2 hover:bg-[#2E2A23] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Lock className="w-3.5 h-3.5 text-[#E8AE58] shrink-0" />
                    <span className="truncate">
                      <strong className="text-[#E8AE58]">
                        {session.incomingDmNotice.senderName}
                      </strong>{' '}
                      (private): {session.incomingDmNotice.text}
                    </span>
                  </span>
                  <span className="text-[#E8AE58] underline shrink-0">Reply</span>
                </button>
              )}

              {session.incomingChatNotice && (
                <button
                  type="button"
                  onClick={openRoomChat}
                  className="w-full px-4 py-2 rounded-xl bg-[#23201B]/95 border border-[#D4943A]/70 text-[#F4EFE6] text-xs font-medium shadow-xl inline-flex items-center justify-between gap-2 hover:bg-[#2E2A23] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <MessageSquare className="w-3.5 h-3.5 text-[#E8AE58] shrink-0" />
                    <span className="truncate">
                      <strong className="text-[#E8AE58]">
                        {session.incomingChatNotice.senderName}
                      </strong>
                      : {session.incomingChatNotice.text}
                    </span>
                  </span>
                  <span className="text-[#E8AE58] underline shrink-0">Open</span>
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
                <span className="mt-0.5 px-2 py-0.5 rounded bg-[#141715]/80 text-[10px] font-medium text-[#F4EFE6] whitespace-nowrap">
                  {r.senderName}
                </span>
              </div>
            ))}
          </div>

          {/* STAGE MODE 1: CHALKBOARD */}
          {stageMode === 'chalkboard' && session.selfId ? (
            <div className="flex-1 flex flex-col lg:flex-row gap-3 min-h-0">
              <div className="flex-1 min-h-0">
                <ChalkboardPanel
                  selfId={session.selfId}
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
                  <div className="flex-1 rounded-2xl bg-[#1C211E] border border-[#D4943A]/15 p-3.5 text-xs text-[#B7B0A2] space-y-2">
                    <div className="font-semibold text-[#E8AE58]">Lesson Chalkboard</div>
                    <p>
                      Draw formulas, diagrams, and annotations together. Click Export PNG anytime to
                      save the current slate page.
                    </p>
                  </div>
                </div>
              )}
            </div>
          ) : stageMode === 'gallery' ? (
            /* STAGE MODE 2: PAGINATED 56-SEAT GALLERY */
            <div className="flex-1 flex flex-col min-h-0 gap-3">
              <div className="flex items-center justify-between text-xs text-[#B7B0A2]">
                <span className="tabular-nums">
                  Seats {clampedPage * seatsPerPage + 1}–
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
                      className="min-w-[36px] min-h-[36px] rounded-lg border border-[#D4943A]/20 flex items-center justify-center disabled:opacity-35 cursor-pointer"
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
                      className="min-w-[36px] min-h-[36px] rounded-lg border border-[#D4943A]/20 flex items-center justify-center disabled:opacity-35 cursor-pointer"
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
            /* STAGE MODE 3: SPOTLIGHT (Default, mirrors screenshot focus) */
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
                  <div className="w-full h-full rounded-2xl bg-[#181D1A] border border-[#D4943A]/20 flex items-center justify-center">
                    <span className="text-sm text-[#B7B0A2]">Connecting to lecture hall...</span>
                  </div>
                )}
              </div>

              {scopeParticipants.length === 1 ? (
                <p className="text-center text-xs sm:text-sm text-[#B7B0A2] py-1">
                  You&apos;re the only one here. Share the room code{' '}
                  <span className="font-mono text-[#E8AE58]">{roomCode}</span> so your class can
                  join.
                </p>
              ) : (
                <div className="h-24 sm:h-28 flex items-center gap-2.5 overflow-x-auto lecture-scroll shrink-0 pb-1">
                  {otherStripParticipants.map((person) => (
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
                </div>
              )}
            </div>
          )}

          {/* Camera & Beauty Filter Popover */}
          {showFilterPicker && (
            <div className="absolute top-16 right-4 sm:right-8 z-30 w-72 max-h-[65vh] overflow-y-auto lecture-scroll bg-[#23201B] border border-[#D4943A]/35 rounded-2xl p-3 shadow-2xl space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[#E8AE58] px-1">
                <span className="inline-flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5" />
                  <span>Camera &amp; Beauty Filters</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowFilterPicker(false)}
                  className="text-[#B7B0A2] hover:text-[#F4EFE6] cursor-pointer"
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
                          ? 'bg-[#D4943A] text-[#141715] font-semibold'
                          : 'text-[#F4EFE6] hover:bg-[#1C211E]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div>{item.label}</div>
                        <div
                          className={`text-[10px] truncate ${
                            active ? 'text-[#141715]/80' : 'text-[#B7B0A2]'
                          }`}
                        >
                          {item.description}
                        </div>
                      </div>
                      <span
                        className={`font-mono text-[10px] shrink-0 ${
                          !active && item.category === 'beauty' ? 'text-[#E8AE58]' : ''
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
            <div className="absolute bottom-22 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-md bg-[#23201B] border border-[#D4943A]/45 rounded-2xl p-4 shadow-2xl space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <h3
                    className="text-base font-semibold text-[#F4EFE6]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    Present to Lecture Hall
                  </h3>
                  <p className="text-xs text-[#B7B0A2] leading-relaxed">
                    {shareStatusNote ??
                      'Share a visual slide, broadcast your chalkboard, or open in a standalone browser tab.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowShareModal(false)}
                  aria-label="Close share options"
                  className="min-w-[36px] min-h-[36px] rounded-xl text-[#B7B0A2] hover:text-[#F4EFE6] hover:bg-[#1C211E] flex items-center justify-center shrink-0 cursor-pointer"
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
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#D4943A] hover:bg-[#E8AE58] text-[#141715] font-semibold text-sm flex items-center justify-between cursor-pointer"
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
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#1C211E] border border-[#D4943A]/30 hover:border-[#E8AE58] text-[#F4EFE6] font-medium text-sm flex items-center justify-between cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <PenLine className="w-4 h-4 text-[#E8AE58]" />
                    <span>Broadcast Lesson Chalkboard</span>
                  </span>
                  <span className="text-[11px] text-[#B7B0A2]">Live stream</span>
                </button>

                {hasNativeDisplayCapture && (
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('on');
                      void startNativeScreenShare();
                    }}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#1C211E] border border-[#D4943A]/20 hover:border-[#E8AE58] text-[#F4EFE6] font-medium text-sm flex items-center justify-between cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <MonitorUp className="w-4 h-4 text-[#E8AE58]" />
                      <span>Retry Native Screen Capture</span>
                    </span>
                    <span className="text-[11px] text-[#B7B0A2]">Desktop browser</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleCopyRoomLink}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#181B19] border border-[#D4943A]/20 hover:border-[#E8AE58] text-[#F4EFE6] font-medium text-xs flex items-center justify-between cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    {copiedRoomLink ? (
                      <Check className="w-4 h-4 text-[#E8AE58]" />
                    ) : (
                      <Copy className="w-4 h-4 text-[#B7B0A2]" />
                    )}
                    <span>
                      {copiedRoomLink ? 'Room Link Copied!' : 'Copy Direct Room Link'}
                    </span>
                  </span>
                  <span className="text-[11px] text-[#B7B0A2]">Open in direct tab</span>
                </button>
              </div>
            </div>
          )}

          {/* Emoji Picker Popover */}
          {showEmojiPicker && (
            <div className="absolute bottom-22 left-1/2 -translate-x-1/2 z-30 bg-[#23201B] border border-[#D4943A]/35 rounded-2xl px-3 py-2 shadow-2xl flex items-center gap-1.5">
              {REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    session.sendReaction(emoji);
                    setShowEmojiPicker(false);
                  }}
                  className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-[#D4943A]/20 text-xl flex items-center justify-center transition-transform active:scale-90 cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

          {/* Floating Bottom Lecture Dock (Matches screenshot ergonomics + <=15% sticky height) */}
          <nav
            aria-label="Lecture hall controls"
            className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 max-w-[calc(100%-1rem)]"
          >
            <div className="px-2 py-1.5 rounded-full bg-[#23201B]/95 backdrop-blur-md border border-[#D4943A]/30 shadow-2xl flex items-center gap-1 sm:gap-1.5 overflow-x-auto">
              {/* Mic */}
              <button
                type="button"
                onClick={toggleMic}
                aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'}
                className={`min-w-[42px] min-h-[42px] sm:min-w-[44px] sm:min-h-[44px] rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  micOn
                    ? 'bg-[#2E2A23] text-[#F4EFE6] hover:bg-[#3A352C]'
                    : 'bg-[#C84B31] text-white hover:bg-[#B24028]'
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
                    ? 'bg-[#2E2A23] text-[#F4EFE6] hover:bg-[#3A352C]'
                    : 'bg-[#C84B31] text-white hover:bg-[#B24028]'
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
                    ? 'bg-[#D4943A] text-[#141715]'
                    : 'bg-[#2E2A23] text-[#F4EFE6] hover:bg-[#3A352C]'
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
                aria-label="Toggle lesson chalkboard"
                className={`min-w-[42px] min-h-[42px] sm:min-w-[44px] sm:min-h-[44px] rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  stageMode === 'chalkboard'
                    ? 'bg-[#D4943A] text-[#141715]'
                    : 'bg-[#2E2A23] text-[#F4EFE6] hover:bg-[#3A352C]'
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
                    ? 'bg-[#D4943A] text-[#141715]'
                    : 'bg-[#2E2A23] text-[#F4EFE6] hover:bg-[#3A352C]'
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
                aria-label="Send emoji reaction"
                className={`min-w-[42px] min-h-[42px] sm:min-w-[44px] sm:min-h-[44px] rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  showEmojiPicker
                    ? 'bg-[#D4943A] text-[#141715]'
                    : 'bg-[#2E2A23] text-[#F4EFE6] hover:bg-[#3A352C]'
                }`}
              >
                <SmilePlus className="w-4 h-4" />
              </button>

              {/* Encrypted Chat */}
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  setDrawerTab((t) => (t === 'chat' ? 'none' : 'chat'));
                }}
                aria-label="Open encrypted chat"
                className={`relative min-w-[42px] min-h-[42px] sm:min-w-[44px] sm:min-h-[44px] rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  drawerTab === 'chat'
                    ? 'bg-[#D4943A] text-[#141715]'
                    : 'bg-[#2E2A23] text-[#F4EFE6] hover:bg-[#3A352C]'
                }`}
              >
                <MessageSquare className="w-4 h-4" />
                {unreadChatCount + totalUnreadDms > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#E8AE58] text-[#141715] text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadChatCount + totalUnreadDms}
                  </span>
                )}
              </button>

              {/* Participants Roster Sidebar & Breakout Rooms */}
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  setDrawerTab((t) => (t === 'people' ? 'none' : 'people'));
                }}
                aria-label="Toggle 56-participant roster sidebar"
                className={`relative min-w-[42px] min-h-[42px] sm:min-w-[44px] sm:min-h-[44px] rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  drawerTab === 'people' || drawerTab === 'breakouts'
                    ? 'bg-[#D4943A] text-[#141715]'
                    : 'bg-[#2E2A23] text-[#F4EFE6] hover:bg-[#3A352C]'
                }`}
              >
                <Users className="w-4 h-4" />
                {(session.selfParticipant?.isHost || session.selfParticipant?.isCohost) &&
                  session.waitingGuests.length > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#E8AE58] text-[#141715] text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {session.waitingGuests.length}
                    </span>
                  )}
              </button>

              {/* Leave Call */}
              <button
                type="button"
                onClick={handleLeaveCall}
                aria-label="Leave lecture hall"
                className="min-w-[42px] min-h-[42px] sm:min-w-[44px] sm:min-h-[44px] rounded-full bg-[#C84B31] hover:bg-[#B24028] text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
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
