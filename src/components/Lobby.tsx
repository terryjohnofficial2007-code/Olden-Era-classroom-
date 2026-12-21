import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Camera,
  CameraOff,
  Check,
  Compass,
  Film,
  Globe2,
  GraduationCap,
  ImagePlus,
  Lock,
  Mic,
  MicOff,
  Play,
  RefreshCw,
  Shield,
  Sliders,
  Trash2,
  Users,
} from 'lucide-react';
import { getSavedHalls, LocalSavedHall, removeSavedHallLocal } from '../utils/savedHalls';
import { useFilteredStream } from '../hooks/useFilteredStream';
import {
  AudioProcessingPreferences,
  CAMERA_FILTERS,
  CameraFilterId,
  ClassroomRole,
  EffectivePerformanceProfile,
  MAX_ROOM_CAPACITY,
  MAX_STUDENT_CAPACITY,
  NetworkTelemetrySnapshot,
  PerformanceProfilePreference,
  PublicHallListing,
  VideoQualityDiagnostics,
  VideoQualityPreset,
} from '../types/classroom';
import { VelvetActionId } from '../data/platformDocs';
import {
  applyVideoQualityConstraints,
  buildAudioConstraints,
  buildVideoConstraints,
  clampQualityToProfileAndNetwork,
  inspectAudioTrackDiagnostics,
  VIDEO_QUALITY_SPECS,
} from '../utils/media';
import { pickFreshQuote } from '../utils/quotes';
import { processGalleryAvatarFile, sanitizeAvatarDataUrl } from '../utils/avatar';
import {
  extractRoomCode,
  getOrCreateClientSessionId,
  isValidRoomCode,
  normalizeRoomCodeInput,
} from '../utils/rooms';
import { playMechanicalClick } from '../utils/sound';
import { AskVelvetWidget } from './AskVelvetWidget';
import { BookstoreButton } from './BookstoreButton';
import { MediaSettingsPanel } from './MediaSettingsPanel';
import { PWAInstallButton } from './PWAInstallButton';
import { ScholarAvatar } from './ScholarAvatar';
import { ShareLinkButton } from './ShareLinkButton';
import { TeacherOnboardingModal } from './TeacherOnboardingModal';
import { ThemeMode, ThemeToggle } from './ThemeToggle';
import { ScholarRolePreference } from './WelcomePage';

interface LobbyProps {
  verificationToken?: string;
  initialName: string;
  initialAffiliation?: string;
  initialAvatarUrl?: string | null;
  onChangeAvatarUrl?: (next: string | null) => void;
  initialRoomCode: string;
  initialSelectedHallTitle?: string;
  initialRole?: ClassroomRole;
  rolePreference?: ScholarRolePreference;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenWelcome?: () => void;
  audioPrefs: AudioProcessingPreferences;
  onChangeAudioPrefs: (next: AudioProcessingPreferences) => void;
  videoQuality: VideoQualityPreset;
  onChangeVideoQuality: (preset: VideoQualityPreset) => void;
  audioOnlyMode: boolean;
  onToggleAudioOnlyMode: (enabled: boolean) => void;
  performancePreference: PerformanceProfilePreference;
  detectedProfile: EffectivePerformanceProfile;
  effectiveProfile: EffectivePerformanceProfile;
  onChangePerformancePreference: (pref: PerformanceProfilePreference) => void;
  networkTelemetry: NetworkTelemetrySnapshot;
  hardwareInfo: { cores: number | null; memoryGb: number | null };
  maxVideoFps: number;
  maxFilterFps: number;
  onJoin: (config: {
    name: string;
    roomCode: string;
    role: ClassroomRole;
    practiceMode?: boolean;
    hallTitle?: string;
    isPublic?: boolean;
    hostAffiliation?: string;
    micOn: boolean;
    camOn: boolean;
    filter: CameraFilterId;
    avatarUrl?: string | null;
    rawStream: MediaStream | null;
  }) => void;
}

const SAMPLE_WORDS = ['oak', 'elm', 'ivy', 'brass', 'folio', 'slate', 'quill', 'reed'];

function generateRoomCode(): string {
  const word = SAMPLE_WORDS[Math.floor(Math.random() * SAMPLE_WORDS.length)];
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${word}-${suffix}`;
}

export const Lobby: React.FC<LobbyProps> = ({
  verificationToken,
  initialName,
  initialAffiliation = '',
  initialAvatarUrl = null,
  onChangeAvatarUrl,
  initialRoomCode,
  initialSelectedHallTitle,
  initialRole,
  rolePreference = 'both',
  theme,
  onToggleTheme,
  onOpenWelcome,
  audioPrefs,
  onChangeAudioPrefs,
  videoQuality,
  onChangeVideoQuality,
  audioOnlyMode,
  onToggleAudioOnlyMode,
  performancePreference,
  detectedProfile,
  effectiveProfile,
  onChangePerformancePreference,
  networkTelemetry,
  hardwareInfo,
  maxVideoFps,
  maxFilterFps,
  onJoin,
}) => {
  const [savedHalls, setSavedHalls] = useState<LocalSavedHall[]>(getSavedHalls);
  const [role, setRole] = useState<ClassroomRole>(
    () => initialRole ?? (initialRoomCode ? 'student' : 'professor'),
  );
  const [name, setName] = useState(initialName);
  const [affiliation, setAffiliation] = useState(initialAffiliation);
  const [hallTitle, setHallTitle] = useState('');
  const [isPublicHall, setIsPublicHall] = useState(false);
  const normalizedInitialCode = extractRoomCode(initialRoomCode);
  const [professorCode, setProfessorCode] = useState(() =>
    initialRole === 'professor' && normalizedInitialCode
      ? normalizedInitialCode
      : generateRoomCode(),
  );
  const [studentCode, setStudentCode] = useState(() =>
    initialRole !== 'professor' && !initialSelectedHallTitle ? normalizedInitialCode : '',
  );
  const [selectedOpenHall, setSelectedOpenHall] = useState<{
    roomCode: string;
    title: string;
    hostName?: string;
  } | null>(() =>
    initialSelectedHallTitle && normalizedInitialCode
      ? { roomCode: normalizedInitialCode, title: initialSelectedHallTitle }
      : null,
  );
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [filter, setFilter] = useState<CameraFilterId>('super8');
  const [rawStream, setRawStream] = useState<MediaStream | null>(null);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [capturedDim, setCapturedDim] = useState<{
    width: number | null;
    height: number | null;
    fps: number | null;
    exactMatched: boolean;
  }>({ width: null, height: null, fps: null, exactMatched: true });
  const [showMediaStudio, setShowMediaStudio] = useState(false);
  const [mediaStudioTab, setMediaStudioTab] = useState<'audio' | 'video' | 'performance'>('audio');
  const [showTeacherGuide, setShowTeacherGuide] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(() =>
    sanitizeAvatarDataUrl(initialAvatarUrl),
  );
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  useEffect(() => {
    setAvatarUrl(sanitizeAvatarDataUrl(initialAvatarUrl));
  }, [initialAvatarUrl]);

  useEffect(() => {
    if (!name.trim() && initialName.trim()) {
      setName(initialName);
    }
  }, [initialName, name]);

  useEffect(() => {
    if (!affiliation.trim() && initialAffiliation.trim()) {
      setAffiliation(initialAffiliation);
    }
  }, [initialAffiliation, affiliation]);

  const [roomOccupancy, setRoomOccupancy] = useState<{
    code: string;
    exists: boolean;
    title?: string;
    hostName?: string;
    participantCount: number;
    hasHost: boolean;
    reservedByProfessor?: boolean;
    roomLocked: boolean;
  } | null>(null);
  const [openHalls, setOpenHalls] = useState<PublicHallListing[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [quote, setQuote] = useState(() => pickFreshQuote());

  useEffect(() => {
    const cleanInit = extractRoomCode(initialRoomCode);
    if (initialSelectedHallTitle && cleanInit) {
      setSelectedOpenHall({ roomCode: cleanInit, title: initialSelectedHallTitle });
      setStudentCode('');
    } else {
      setSelectedOpenHall(null);
      if (initialRole !== 'professor') {
        setStudentCode(cleanInit);
      }
    }
  }, [initialRoomCode, initialSelectedHallTitle, initialRole]);

  const activeRoomCode =
    role === 'professor'
      ? extractRoomCode(professorCode)
      : selectedOpenHall?.roomCode ?? extractRoomCode(studentCode);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const rawStreamRef = useRef<MediaStream | null>(null);
  const handedOffStreamRef = useRef(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const micOnRef = useRef(micOn);
  micOnRef.current = micOn;

  const handleAvatarChange = useCallback(
    (next: string | null) => {
      const clean = sanitizeAvatarDataUrl(next);
      setAvatarUrl(clean);
      onChangeAvatarUrl?.(clean);
    },
    [onChangeAvatarUrl],
  );

  const handleAvatarFileSelected = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      setAvatarError(null);
      setAvatarBusy(true);
      try {
        const processed = await processGalleryAvatarFile(file);
        playMechanicalClick('on');
        handleAvatarChange(processed);
      } catch (err) {
        setAvatarError(err instanceof Error ? err.message : 'Could not use selected image.');
      } finally {
        setAvatarBusy(false);
      }
    },
    [handleAvatarChange],
  );

  const qualityClamp = useMemo(
    () =>
      clampQualityToProfileAndNetwork(videoQuality, {
        profile: effectiveProfile,
        scopeCount: 1,
        rttMs: networkTelemetry.rttMs,
        packetLossPct: networkTelemetry.packetLossPct,
        downlinkMbps: networkTelemetry.downlinkMbps,
      }),
    [videoQuality, effectiveProfile, networkTelemetry],
  );

  const { processedStream } = useFilteredStream(rawStream, filter, camOn, {
    liteMode: effectiveProfile === 'lite',
    maxFps: maxFilterFps,
  });

  // Initial media acquisition honoring saved audio preferences and quality preset
  useEffect(() => {
    let mounted = true;
    async function initDevices() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaNotice(
          'Camera & microphone unavailable in this browser. You can still join in listen mode.',
        );
        setCamOn(false);
        setMicOn(false);
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: buildVideoConstraints(qualityClamp.effective, maxVideoFps),
          audio: buildAudioConstraints(audioPrefs),
        });
        if (!mounted) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        rawStreamRef.current = stream;
        setRawStream(stream);
        const vTrack = stream.getVideoTracks()[0];
        if (vTrack) {
          const settings = vTrack.getSettings();
          const h = typeof settings.height === 'number' ? settings.height : null;
          setCapturedDim({
            width: typeof settings.width === 'number' ? settings.width : null,
            height: h,
            fps: typeof settings.frameRate === 'number' ? Math.round(settings.frameRate) : null,
            exactMatched:
              h !== null ? h >= VIDEO_QUALITY_SPECS[qualityClamp.effective].height * 0.9 : true,
          });
        }
        setMediaNotice(null);
      } catch {
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({
            audio: buildAudioConstraints(audioPrefs),
          });
          if (!mounted) {
            audioOnly.getTracks().forEach((t) => t.stop());
            return;
          }
          rawStreamRef.current = audioOnly;
          setRawStream(audioOnly);
          setCamOn(false);
          setMediaNotice('No camera detected. Joined with microphone ready.');
        } catch {
          if (!mounted) return;
          setCamOn(false);
          setMicOn(false);
          setMediaNotice('Camera & mic permission blocked. You can still enter and participate.');
        }
      }
    }

    initDevices();

    return () => {
      mounted = false;
      if (!handedOffStreamRef.current && rawStreamRef.current) {
        rawStreamRef.current.getTracks().forEach((t) => t.stop());
        rawStreamRef.current = null;
      }
    };
    // Initial capture runs once on Lobby mount; subsequent updates run in targeted effects below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-apply video quality constraints cleanly when user selects 480p/720p/1080p/Auto or performance profile changes
  useEffect(() => {
    const vTrack = rawStream?.getVideoTracks().find((t) => t.readyState === 'live');
    if (!vTrack || !camOn) return;
    let cancelled = false;
    void applyVideoQualityConstraints(vTrack, qualityClamp.effective, maxVideoFps).then((res) => {
      if (!cancelled) {
        setCapturedDim({
          width: res.width,
          height: res.height,
          fps: res.frameRate,
          exactMatched: res.exactMatched,
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [rawStream, camOn, qualityClamp.effective, maxVideoFps]);

  // Swap/reconfigure audio track cleanly when microphone device or AEC/Natural Voice toggles change
  const audioSignature = `${audioPrefs.inputDeviceId}|${audioPrefs.echoCancellation}|${audioPrefs.noiseSuppression}|${audioPrefs.autoGainControl}|${audioPrefs.naturalVoiceMode}`;
  const prevAudioSignatureRef = useRef(audioSignature);
  useEffect(() => {
    if (prevAudioSignatureRef.current === audioSignature) return;
    prevAudioSignatureRef.current = audioSignature;
    if (!navigator.mediaDevices?.getUserMedia) return;

    let cancelled = false;
    void (async () => {
      try {
        const nextAudioStream = await navigator.mediaDevices.getUserMedia({
          audio: buildAudioConstraints(audioPrefs),
        });
        const newAudioTrack = nextAudioStream.getAudioTracks()[0];
        if (!newAudioTrack || cancelled) {
          nextAudioStream.getTracks().forEach((t) => t.stop());
          return;
        }
        newAudioTrack.enabled = micOnRef.current;

        const current = rawStreamRef.current;
        if (current) {
          current.getAudioTracks().forEach((t) => {
            try {
              t.stop();
            } catch {
              // Ignore
            }
          });
        }
        const liveVideos = current
          ? current.getVideoTracks().filter((t) => t.readyState === 'live')
          : [];
        const combined = new MediaStream([...liveVideos, newAudioTrack]);
        rawStreamRef.current = combined;
        setRawStream(combined);
      } catch {
        setMediaNotice('Could not switch microphone input. Keeping previous active microphone.');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [audioSignature, audioPrefs]);

  useEffect(() => {
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = camOn ? processedStream : null;
    }
  }, [processedStream, camOn]);

  const fetchOpenHalls = useCallback(async () => {
    try {
      const res = await fetch('/api/halls');
      if (res.ok) {
        const data = (await res.json()) as { halls?: PublicHallListing[] };
        setOpenHalls(Array.isArray(data.halls) ? data.halls : []);
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  useEffect(() => {
    if (role === 'student') {
      void fetchOpenHalls();
    }
  }, [role, fetchOpenHalls]);

  const reserveProfessorRoomCode = useCallback(async () => {
    if (role !== 'professor' || !verificationToken) return;
    const clean = extractRoomCode(professorCode);
    if (!isValidRoomCode(clean)) return;
    try {
      await fetch('/api/rooms/reserve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomCode: clean,
          verificationToken,
          clientSessionId: getOrCreateClientSessionId(),
          title: hallTitle.trim() || undefined,
          hostName: name.trim() || undefined,
          hostAffiliation: affiliation.trim() || undefined,
        }),
      });
    } catch {
      // Ignore silent reservation network hiccups
    }
  }, [role, verificationToken, professorCode, hallTitle, name, affiliation]);

  useEffect(() => {
    if (role !== 'professor' || !verificationToken) return;
    const clean = extractRoomCode(professorCode);
    if (!isValidRoomCode(clean)) return;
    const timer = window.setTimeout(() => {
      void reserveProfessorRoomCode();
    }, 380);
    return () => window.clearTimeout(timer);
  }, [role, verificationToken, professorCode, reserveProfessorRoomCode]);

  useEffect(() => {
    const clean = extractRoomCode(activeRoomCode);
    if (!isValidRoomCode(clean)) {
      setRoomOccupancy(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(clean)}`);
        if (res.ok && !cancelled) {
          const data = await res.json();
          if (cancelled) return;
          setRoomOccupancy({
            code: clean,
            exists: Boolean(data.exists),
            title: typeof data.title === 'string' ? data.title : undefined,
            hostName: typeof data.hostName === 'string' ? data.hostName : undefined,
            participantCount: Number(data.participantCount) || 0,
            hasHost: Boolean(data.hasHost),
            reservedByProfessor: Boolean(data.reservedByProfessor),
            roomLocked: Boolean(data.roomLocked),
          });
        }
      } catch {
        if (!cancelled) setRoomOccupancy(null);
      }
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeRoomCode]);

  const localAudioTrack = useMemo(
    () => rawStream?.getAudioTracks().find((t) => t.readyState === 'live') ?? null,
    [rawStream],
  );
  const audioDiagnostics = useMemo(
    () => inspectAudioTrackDiagnostics(localAudioTrack),
    [localAudioTrack],
  );

  const videoDiagnostics: VideoQualityDiagnostics = useMemo(() => {
    const spec = VIDEO_QUALITY_SPECS[qualityClamp.effective];
    const cappedByHardware =
      camOn &&
      capturedDim.height !== null &&
      capturedDim.height < Math.round(spec.height * 0.85);

    let statusNote: string | null = null;
    if (qualityClamp.cappedByProfile) {
      statusNote = `${effectiveProfile.toUpperCase()} performance profile caps broadcast at ${spec.label} to keep this device responsive.`;
    } else if (qualityClamp.cappedByNetwork) {
      statusNote = `Network conditions reduced target resolution to ${spec.label} for steadier audio.`;
    } else if (cappedByHardware) {
      statusNote = `This webcam hardware delivered ${capturedDim.width} × ${capturedDim.height} instead of ${spec.width} × ${spec.height}.`;
    } else if (camOn && filter !== 'natural' && effectiveProfile !== 'lite') {
      statusNote = 'Using a styled camera filter. Select "Original" for uncropped native sensor frames.';
    }

    return {
      requestedPreset: videoQuality,
      effectivePreset: qualityClamp.effective,
      capturedWidth: camOn ? capturedDim.width : null,
      capturedHeight: camOn ? capturedDim.height : null,
      capturedFps: camOn ? capturedDim.fps : null,
      negotiatedWidth: null,
      negotiatedHeight: null,
      negotiatedFps: null,
      outboundBitrateKbps: null,
      activeCodec: null,
      cappedByHardware,
      cappedByNetwork: qualityClamp.cappedByNetwork,
      cappedByProfile: qualityClamp.cappedByProfile,
      statusNote,
    };
  }, [videoQuality, qualityClamp, camOn, capturedDim, effectiveProfile, filter]);

  const toggleMic = () => {
    const next = !micOn;
    playMechanicalClick(next ? 'on' : 'off');
    if (rawStreamRef.current) {
      rawStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = next;
      });
    }
    setMicOn(next);
  };

  const toggleCam = () => {
    const next = !camOn;
    playMechanicalClick(next ? 'on' : 'off');
    if (rawStreamRef.current) {
      rawStreamRef.current.getVideoTracks().forEach((t) => {
        t.enabled = next;
      });
    }
    setCamOn(next);
  };

  const launchPracticeHall = useCallback(() => {
    playMechanicalClick('on');
    const practiceAuthor = name.trim() || 'Educator';
    handedOffStreamRef.current = true;
    onJoin({
      name: practiceAuthor,
      roomCode: `practice-${generateRoomCode()}`,
      role: 'professor',
      practiceMode: true,
      hallTitle: 'Solo Practice Main Hall',
      isPublic: false,
      hostAffiliation: affiliation.trim() || undefined,
      micOn,
      camOn,
      filter,
      avatarUrl,
      rawStream: rawStreamRef.current,
    });
  }, [name, affiliation, micOn, camOn, filter, avatarUrl, onJoin]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const cleanCode = extractRoomCode(activeRoomCode);

    if (!trimmedName) {
      setFormError('Please enter your name so the Main Hall knows who joined.');
      return;
    }
    if (!isValidRoomCode(cleanCode)) {
      setFormError(
        role === 'professor'
          ? 'Main Hall code must be 3–24 letters, numbers, or hyphens.'
          : 'Enter an active code from your professor or choose an Open Main Hall below.',
      );
      return;
    }

    let latestOccupancy = roomOccupancy?.code === cleanCode ? roomOccupancy : null;
    if (role === 'student') {
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(cleanCode)}`);
        if (res.ok) {
          const data = await res.json();
          latestOccupancy = {
            code: cleanCode,
            exists: Boolean(data.exists),
            title: typeof data.title === 'string' ? data.title : undefined,
            hostName: typeof data.hostName === 'string' ? data.hostName : undefined,
            participantCount: Number(data.participantCount) || 0,
            hasHost: Boolean(data.hasHost),
            reservedByProfessor: Boolean(data.reservedByProfessor),
            roomLocked: Boolean(data.roomLocked),
          };
          setRoomOccupancy(latestOccupancy);
        }
      } catch {
        // Fallback to cached occupancy if check fails
      }

      if (
        !latestOccupancy?.exists ||
        (!latestOccupancy?.hasHost && !latestOccupancy?.reservedByProfessor)
      ) {
        setFormError(
          `No active or reserved Main Hall found for "${cleanCode}". Codes are exclusive to professors. Ask your professor to share their code or open the hall first, or join an Open Main Hall below.`,
        );
        return;
      }
    }

    if (latestOccupancy && latestOccupancy.participantCount >= MAX_ROOM_CAPACITY) {
      setFormError(
        `This Main Hall is currently full (${MAX_ROOM_CAPACITY} / ${MAX_ROOM_CAPACITY} seats).`,
      );
      return;
    }
    if (role === 'student' && latestOccupancy?.roomLocked) {
      setFormError('This Main Hall is currently locked by the educator.');
      return;
    }

    // Request background lecture alerts once on explicit user join gesture unless manually disabled
    if (typeof window !== 'undefined' && 'Notification' in window) {
      try {
        const autoContinuityOff = window.localStorage.getItem('olden-era-auto-continuity') === 'false';
        const alertsOff = window.localStorage.getItem('olden-era-lecture-alerts') === 'false';
        if (!autoContinuityOff && !alertsOff && window.Notification.permission === 'default') {
          void window.Notification.requestPermission().catch(() => {});
        }
      } catch {
        // Ignore browser notification permission restrictions
      }
    }

    playMechanicalClick('on');
    handedOffStreamRef.current = true;
    onJoin({
      name: trimmedName,
      roomCode: cleanCode,
      role,
      practiceMode: false,
      hallTitle:
        role === 'professor'
          ? hallTitle.trim() || undefined
          : latestOccupancy?.title ?? selectedOpenHall?.title,
      isPublic: role === 'professor' ? isPublicHall : false,
      hostAffiliation: role === 'professor' ? affiliation.trim() || undefined : undefined,
      micOn,
      camOn,
      filter,
      avatarUrl,
      rawStream: rawStreamRef.current,
    });
  };

  const handleVelvetAction = (actionId: VelvetActionId) => {
    if (actionId === 'open-audio-check') {
      setMediaStudioTab('audio');
      setShowMediaStudio(true);
    } else if (actionId === 'open-video-quality') {
      setMediaStudioTab('video');
      setShowMediaStudio(true);
    } else if (actionId === 'open-performance') {
      setMediaStudioTab('performance');
      setShowMediaStudio(true);
    } else if (actionId === 'open-teacher-prep') {
      setShowTeacherGuide(true);
    } else if (actionId === 'launch-practice-hall') {
      launchPracticeHall();
    }
  };

  const initials =
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || 'OE';

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col transition-colors">
      {/* Clean minimal header */}
      <header className="h-14 border-b border-[var(--border-subtle)] bg-[var(--bg-header)] px-4 sm:px-5 lg:px-10 xl:px-14 2xl:px-20 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          {onOpenWelcome && (
            <button
              type="button"
              onClick={onOpenWelcome}
              className="min-h-[38px] px-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--border-hover)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Academy</span>
            </button>
          )}
          <span
            className="text-lg sm:text-xl font-semibold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Olden Era
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <div className="hidden lg:flex items-center gap-1.5 text-xs text-[var(--text-secondary)] whitespace-nowrap">
            <Lock className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
            <span>Encrypted Main Hall · Up to {MAX_STUDENT_CAPACITY} scholars</span>
          </div>
          <BookstoreButton variant="lobby" />
          <ShareLinkButton
            variant="lobby"
            roomCode={activeRoomCode}
            onBeforeShare={role === 'professor' ? reserveProfessorRoomCode : undefined}
          />
          <PWAInstallButton variant="lobby" />
          <button
            type="button"
            onClick={() => {
              playMechanicalClick('on');
              setMediaStudioTab('audio');
              setShowMediaStudio(true);
            }}
            className="min-h-[38px] px-2.5 sm:px-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Sliders className="w-3.5 h-3.5 text-[var(--accent-text)]" />
            <span className="hidden sm:inline">Media Studio</span>
          </button>
          <ThemeToggle theme={theme} onToggle={onToggleTheme} showLabel />
        </div>
      </header>

      {/* Main lobby container with immediate post-landing Profile & Photo bar */}
      <main className="flex-1 w-full mx-auto px-4 sm:px-6 lg:px-10 xl:px-14 2xl:px-20 py-5 lg:py-8 space-y-6">
        {/* Top Scholar Profile Photo & Account Bar */}
        <section
          aria-label="Scholar profile photo and account"
          className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col gap-2"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              onChange={handleAvatarFileSelected}
              className="hidden"
            />
            <button
              type="button"
              disabled={avatarBusy}
              onClick={() => {
                playMechanicalClick('on');
                avatarInputRef.current?.click();
              }}
              aria-label="Change profile picture from gallery"
              title="Choose profile picture from gallery"
              className="relative shrink-0 group cursor-pointer disabled:opacity-60"
            >
              <ScholarAvatar
                src={avatarUrl}
                initials={initials}
                alt={name.trim() || 'Your profile photo'}
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[var(--bg-elevated)] border-2 border-[var(--border-strong)] group-hover:border-[var(--accent)] transition-colors shadow-sm flex items-center justify-center text-base sm:text-lg font-semibold text-[var(--text-primary)]"
              />
              <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-[var(--accent)] text-[var(--accent-contrast)] border-2 border-[var(--bg-surface)] flex items-center justify-center shadow-sm">
                <ImagePlus className="w-3.5 h-3.5" />
              </span>
            </button>

            <div className="min-w-0">
              <h2
                className="text-base font-semibold text-[var(--text-primary)] truncate"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {name.trim() || 'Your Scholar Profile'}
              </h2>
              {affiliation.trim() && (
                <p className="text-xs text-[var(--text-secondary)] truncate mt-0.5">
                  {affiliation.trim()}
                </p>
              )}
            </div>
          </div>

          {avatarError && (
            <p className="text-xs text-[var(--danger-text)]">{avatarError}</p>
          )}
        </section>

        {/* Widened Global Scholars Quotes Area spanning full Lobby container */}
        <section
          aria-label="Global scholar reflections and quotes"
          className="w-full rounded-2xl border border-[var(--border-subtle)] border-l-4 border-l-[var(--accent)] bg-[var(--bg-surface)] px-5 py-4 sm:px-7 sm:py-5 shadow-sm flex items-center justify-between gap-4"
        >
          <div className="min-w-0 flex-1">
            <blockquote
              className="text-lg sm:text-[22px] italic font-semibold text-[var(--text-primary)] leading-snug tracking-[0.01em]"
              style={{ fontFamily: 'var(--font-quote)' }}
            >
              <span
                aria-hidden="true"
                className="text-[var(--accent-text)] mr-1 select-none font-bold"
              >
                &ldquo;
              </span>
              {quote.text}
              <span
                aria-hidden="true"
                className="text-[var(--accent-text)] ml-0.5 select-none font-bold"
              >
                &rdquo;
              </span>
            </blockquote>
            <cite className="block mt-2 not-italic text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--accent-text)]">
              {quote.author}
            </cite>
          </div>
          <button
            type="button"
            onClick={() => {
              playMechanicalClick('on');
              setQuote((prev) => pickFreshQuote(prev.text));
            }}
            aria-label="Show another quote"
            title="Another quote"
            className="w-9 h-9 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4 text-[var(--accent-text)]" />
          </button>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-stretch">
        {/* Left: Camera & Mic Check */}
        <section className="lg:col-span-7 flex flex-col justify-between bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-4 sm:p-6 shadow-sm">
          <div>

            <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h1
                  className="text-xl sm:text-2xl font-semibold text-[var(--text-primary)] tracking-tight"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Ready for the Main Hall?
                </h1>
                <p className="text-sm text-[var(--text-secondary)] mt-1">
                  Check your camera, microphone, and video quality before you step inside.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  setMediaStudioTab('audio');
                  setShowMediaStudio(true);
                }}
                className="min-h-[38px] px-3 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-semibold text-[var(--accent-text)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>Audio &amp; Quality Check</span>
              </button>
            </div>

            <div className="relative aspect-[4/3] sm:aspect-video w-full rounded-xl overflow-hidden bg-[var(--bg-tile)] border border-[var(--border-subtle)]">
              {camOn && processedStream ? (
                <video
                  ref={previewVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover -scale-x-100"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-3 px-4 text-center">
                  <ScholarAvatar
                    src={avatarUrl}
                    initials={initials}
                    alt={name.trim() || 'Your profile photo'}
                    className="w-24 h-24 rounded-full bg-[var(--bg-elevated)] border-2 border-[var(--border-strong)] shadow-md flex items-center justify-center text-2xl font-semibold text-[var(--text-primary)]"
                  />
                  <p className="text-xs text-[var(--text-secondary)]">
                    {camOn ? 'Starting camera…' : 'Camera is off'}
                  </p>
                </div>
              )}

              {camOn && processedStream && (
                <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/80 via-black/35 to-transparent pointer-events-none" />
              )}
              <div className="absolute bottom-3 left-3.5 right-3.5 flex items-center justify-between gap-3">
                <span
                  className={`text-sm font-medium truncate ${
                    camOn && processedStream ? 'text-white' : 'text-[var(--text-primary)]'
                  }`}
                >
                  {name.trim() || 'You'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleMic}
                    aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'}
                    className={`min-h-[44px] min-w-[44px] px-3 rounded-full flex items-center justify-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      micOn
                        ? 'bg-[var(--bg-surface)]/90 text-[var(--text-primary)] border border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]'
                        : 'bg-[var(--danger)] text-white hover:bg-[var(--danger-hover)]'
                    }`}
                  >
                    {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                    <span className="hidden sm:inline">{micOn ? 'Mic on' : 'Muted'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={toggleCam}
                    aria-label={camOn ? 'Turn camera off' : 'Turn camera on'}
                    className={`min-h-[44px] min-w-[44px] px-3 rounded-full flex items-center justify-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      camOn
                        ? 'bg-[var(--bg-surface)]/90 text-[var(--text-primary)] border border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]'
                        : 'bg-[var(--danger)] text-white hover:bg-[var(--danger-hover)]'
                    }`}
                  >
                    {camOn ? <Camera className="w-4 h-4" /> : <CameraOff className="w-4 h-4" />}
                    <span className="hidden sm:inline">{camOn ? 'Camera on' : 'Camera off'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Compact Pre-flight Audio / Video Readiness Readout */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
                <span>
                  {camOn && capturedDim.width && capturedDim.height
                    ? `Camera: ${capturedDim.width}×${capturedDim.height}${
                        capturedDim.fps ? ` @ ${capturedDim.fps}fps` : ''
                      }`
                    : 'Camera: off'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Mic: {micOn && audioDiagnostics.hasLiveTrack ? 'active' : micOn ? 'unavailable' : 'muted'}
                </span>
                <span aria-hidden="true">·</span>
                <span>Profile: {effectiveProfile}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  setMediaStudioTab('video');
                  setShowMediaStudio(true);
                }}
                className="text-[var(--accent-text)] hover:text-[var(--text-primary)] font-medium underline cursor-pointer"
              >
                Quality: {videoQuality === 'auto' ? `Auto (${qualityClamp.effective})` : VIDEO_QUALITY_SPECS[videoQuality].label}
              </button>
            </div>

            {mediaNotice && (
              <p className="mt-2 text-xs text-[var(--accent-text)]">{mediaNotice}</p>
            )}
          </div>

          {/* Camera & Beauty Filters */}
          <div className="mt-5 pt-4 border-t border-[var(--border-subtle)]">
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-medium text-[var(--text-secondary)] flex items-center gap-1.5">
                <Film className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                <span>Camera filters</span>
              </span>
              {effectiveProfile === 'lite' && (
                <span className="text-[11px] text-[var(--accent-text)]">
                  Lite profile bypasses filter processing for speed
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {CAMERA_FILTERS.map((item) => {
                const active = filter === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      playMechanicalClick('on');
                      setFilter(item.id);
                    }}
                    className={`min-h-[44px] px-3 py-2 rounded-xl text-left transition-colors border cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--text-primary)]'
                        : 'bg-[var(--bg-recessed)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-medium truncate">{item.label}</span>
                      {active && <Check className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />}
                    </div>
                    <span className="block text-[11px] mt-0.5 text-[var(--text-muted)]">
                      {item.year}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right: Separate Professor / Student Entry Panel */}
        <section className="lg:col-span-5 flex flex-col justify-start bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-5 sm:p-7 shadow-sm">
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Role Switcher: Student vs Professor (Both Roles supported) */}
            <div className="space-y-1.5">
              <div
                role="tablist"
                aria-label="Choose Main Hall role"
                className="grid grid-cols-2 gap-1 bg-[var(--bg-recessed)] p-1 rounded-xl border border-[var(--border-subtle)]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={role === 'student'}
                  onClick={() => {
                    playMechanicalClick('on');
                    setRole('student');
                    setFormError(null);
                  }}
                  className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    role === 'student'
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <GraduationCap className="w-3.5 h-3.5" />
                  <span>Student</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={role === 'professor'}
                  onClick={() => {
                    playMechanicalClick('on');
                    setRole('professor');
                    if (!professorCode.trim()) setProfessorCode(generateRoomCode());
                    setFormError(null);
                  }}
                  className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    role === 'professor'
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>Teacher / Host</span>
                </button>
              </div>
              {rolePreference === 'both' && (
                <p className="text-[11px] text-[var(--text-muted)]">
                  Dual-role account active. Switch freely between Student and Teacher anytime.
                </p>
              )}
            </div>

            <div>
              <h2
                className="text-xl font-semibold text-[var(--text-primary)]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {role === 'professor' ? 'Open a Main Hall' : 'Join a Main Hall'}
              </h2>
              <p className="text-sm text-[var(--text-secondary)] mt-1">
                {role === 'professor'
                  ? 'Generate your exclusive hall code, organize your lesson, and invite up to 101 scholars.'
                  : 'Select an Open Main Hall below or enter an active code issued by your professor.'}
              </p>
            </div>

            <div>
              <label
                htmlFor="scholar-name"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
              >
                {role === 'professor' ? 'Educator name' : 'Your name'}
              </label>
              <input
                id="scholar-name"
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setFormError(null);
                }}
                placeholder={role === 'professor' ? 'e.g. Prof. Vance' : 'e.g. Terry John'}
                maxLength={40}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            {role === 'professor' && (
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="hall-title"
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                  >
                    Lesson or Main Hall title (optional)
                  </label>
                  <input
                    id="hall-title"
                    type="text"
                    value={hallTitle}
                    onChange={(e) => setHallTitle(e.target.value)}
                    placeholder="e.g. Modern Ethics & Applied AI Seminar"
                    maxLength={80}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="host-affiliation"
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                  >
                    University, city, or independent discipline (optional)
                  </label>
                  <input
                    id="host-affiliation"
                    type="text"
                    value={affiliation}
                    onChange={(e) => setAffiliation(e.target.value)}
                    placeholder="e.g. Independent Mathematics Tutor · Nairobi"
                    maxLength={60}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('off');
                      setIsPublicHall(false);
                    }}
                    className={`min-h-[40px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      !isPublicHall
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--text-primary)] font-semibold'
                        : 'bg-[var(--bg-recessed)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Invite Only</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('on');
                      setIsPublicHall(true);
                    }}
                    className={`min-h-[40px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      isPublicHall
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--text-primary)] font-semibold'
                        : 'bg-[var(--bg-recessed)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <Globe2 className="w-3.5 h-3.5" />
                    <span>Open Discovery</span>
                  </button>
                </div>
              </div>
            )}

            {role === 'professor' ? (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="room-code" className="text-xs font-medium text-[var(--text-secondary)]">
                    Professor&apos;s exclusive code
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('on');
                      setProfessorCode(generateRoomCode());
                      setFormError(null);
                    }}
                    className="text-xs text-[var(--accent-text)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>New code</span>
                  </button>
                </div>
                <input
                  id="room-code"
                  type="text"
                  value={professorCode}
                  onChange={(e) => {
                    setProfessorCode(normalizeRoomCodeInput(e.target.value));
                    setFormError(null);
                  }}
                  placeholder="oak-742b"
                  maxLength={24}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-sm font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                />

                {roomOccupancy && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)] tabular-nums">
                    <Users className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                    <span>
                      {roomOccupancy.exists
                        ? `${roomOccupancy.title ? `${roomOccupancy.title} · ` : ''}${roomOccupancy.participantCount} of ${MAX_ROOM_CAPACITY} seats taken`
                        : `Ready to open · 0 of ${MAX_ROOM_CAPACITY} seats`}
                    </span>
                    {roomOccupancy.roomLocked && (
                      <span className="text-[var(--danger-text)] font-medium">· Locked</span>
                    )}
                  </div>
                )}

                {roomOccupancy?.hasHost && (
                  <div className="mt-2 flex items-center justify-between gap-2 text-xs text-[var(--accent-text)] bg-[var(--accent-soft)] border border-[var(--accent)]/30 rounded-xl px-3 py-2">
                    <span>An educator is already hosting this Main Hall.</span>
                    <button
                      type="button"
                      onClick={() => {
                        playMechanicalClick('on');
                        setRole('student');
                        setFormError(null);
                      }}
                      className="font-semibold underline whitespace-nowrap cursor-pointer"
                    >
                      Join as Student
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {selectedOpenHall ? (
                  <div className="p-3.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/40 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[11px] uppercase tracking-wider font-semibold text-[var(--accent-text)]">
                        Selected Open Main Hall · <span className="font-mono">{selectedOpenHall.roomCode}</span>
                      </div>
                      <div className="text-sm font-semibold text-[var(--text-primary)] truncate mt-0.5">
                        {selectedOpenHall.title}
                      </div>
                      <div className="text-xs text-[var(--text-secondary)] tabular-nums mt-0.5 truncate">
                        {(roomOccupancy?.hostName || selectedOpenHall.hostName) && (
                          <span>Led by {roomOccupancy?.hostName || selectedOpenHall.hostName} · </span>
                        )}
                        {roomOccupancy
                          ? `${roomOccupancy.participantCount} of ${MAX_ROOM_CAPACITY} seats taken`
                          : 'Open hall ready'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        playMechanicalClick('off');
                        setSelectedOpenHall(null);
                        setFormError(null);
                      }}
                      className="text-xs font-medium text-[var(--accent-text)] hover:text-[var(--text-primary)] underline shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      Enter code instead
                    </button>
                  </div>
                ) : (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="room-code" className="text-xs font-medium text-[var(--text-secondary)]">
                        Professor&apos;s invitation code or link
                      </label>
                      <span className="text-[11px] text-[var(--text-muted)]">Issued by professors only</span>
                    </div>
                    <input
                      id="room-code"
                      type="text"
                      value={studentCode}
                      onChange={(e) => {
                        const extracted = normalizeRoomCodeInput(e.target.value);
                        setSelectedOpenHall(null);
                        setStudentCode(extracted);
                        setFormError(null);
                      }}
                      placeholder="Paste professor's code or room link (e.g. oak-742b)"
                      maxLength={256}
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-sm font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                    />
                    {roomOccupancy && roomOccupancy.code === extractRoomCode(studentCode) && (
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs tabular-nums">
                        {roomOccupancy.exists && roomOccupancy.hasHost ? (
                          <span className="text-[var(--success-text)] inline-flex flex-wrap items-center gap-1.5">
                            <Users className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              <strong>{roomOccupancy.title ?? 'Main Hall'}</strong>
                              {roomOccupancy.hostName ? ` · Led by ${roomOccupancy.hostName}` : ''} ·{' '}
                              <span className="font-mono">{roomOccupancy.code}</span> ·{' '}
                              {roomOccupancy.participantCount} of {MAX_ROOM_CAPACITY} seats
                            </span>
                            {roomOccupancy.roomLocked && (
                              <span className="text-[var(--danger-text)] font-medium">· Locked</span>
                            )}
                          </span>
                        ) : roomOccupancy.exists && roomOccupancy.reservedByProfessor ? (
                          <span className="text-[var(--accent-text)] inline-flex flex-wrap items-center gap-1.5">
                            <Users className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Reserved by professor
                              {roomOccupancy.hostName ? ` (${roomOccupancy.hostName})` : ''} · Enter
                              now to wait in the foyer for automatic admission
                            </span>
                          </span>
                        ) : (
                          <span className="text-[var(--danger-text)]">
                            No active or reserved Main Hall for &ldquo;{roomOccupancy.code}&rdquo;. Ask your professor to share or open their code first.
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {openHalls.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Compass className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                        <span>Open Main Halls right now</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => void fetchOpenHalls()}
                        className="text-[var(--accent-text)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        Refresh
                      </button>
                    </div>
                    <div className="max-h-32 overflow-y-auto lecture-scroll space-y-1.5">
                      {openHalls.map((hall) => (
                        <button
                          key={hall.roomCode}
                          type="button"
                          onClick={() => {
                            playMechanicalClick('on');
                            setSelectedOpenHall({
                              roomCode: hall.roomCode,
                              title: hall.title,
                              hostName: hall.hostName,
                            });
                            setStudentCode('');
                            setFormError(null);
                          }}
                          className={`w-full px-3 py-2 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                            selectedOpenHall?.roomCode === hall.roomCode
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                              : 'bg-[var(--bg-recessed)] border-[var(--border-subtle)] hover:border-[var(--border-hover)]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                              {hall.title}
                            </div>
                            <div className="text-[11px] text-[var(--text-secondary)] truncate">
                              {hall.hostName}
                              {hall.hostAffiliation ? ` · ${hall.hostAffiliation}` : ''}
                            </div>
                          </div>
                          <span className="text-[11px] font-mono tabular-nums text-[var(--accent-text)] shrink-0">
                            {hall.participantCount}/{hall.maxCapacity}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {formError && (
              <p className="text-xs text-[var(--danger-text)] bg-[var(--danger-soft)] border border-[var(--danger)]/30 rounded-xl px-3.5 py-2.5">
                {formError}
              </p>
            )}

            <button
              type="submit"
              className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              {role === 'professor' ? 'Open Main Hall' : 'Enter Main Hall'}
            </button>

            {/* Teacher Onboarding & Solo Practice Environment */}
            {role === 'professor' && (
              <div className="pt-2 border-t border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    setShowTeacherGuide(true);
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Compass className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  <span>Prep Checklist</span>
                </button>
                <button
                  type="button"
                  onClick={launchPracticeHall}
                  className="min-h-[44px] px-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-semibold text-[var(--accent-text)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Solo Practice Hall</span>
                </button>
              </div>
            )}
            {savedHalls.length > 0 && (
              <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                  <Bookmark className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  <span>Your recent Main Halls</span>
                </div>
                <div className="max-h-28 overflow-y-auto lecture-scroll space-y-1.5">
                  {savedHalls.slice(0, 6).map((hall) => (
                    <div
                      key={hall.roomCode}
                      className="px-3 py-2 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          playMechanicalClick('on');
                          setRole(hall.role);
                          if (hall.role === 'professor') {
                            setProfessorCode(hall.roomCode);
                            setHallTitle(hall.title);
                          } else {
                            setSelectedOpenHall(null);
                            setStudentCode(hall.roomCode);
                          }
                          setFormError(null);
                        }}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {hall.title}
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] font-mono truncate">
                          {hall.roomCode} · {hall.role === 'professor' ? 'Host' : 'Student'}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSavedHalls(removeSavedHallLocal(hall.roomCode))}
                        aria-label={`Remove ${hall.roomCode} from saved halls`}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--danger-text)] hover:bg-[var(--danger-soft)] cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </form>
        </section>
        </div>
      </main>

      <MediaSettingsPanel
        open={showMediaStudio}
        onClose={() => setShowMediaStudio(false)}
        initialTab={mediaStudioTab}
        micOn={micOn}
        camOn={camOn}
        onToggleMic={toggleMic}
        localAudioTrack={localAudioTrack}
        audioPrefs={audioPrefs}
        onChangeAudioPrefs={onChangeAudioPrefs}
        audioDiagnostics={audioDiagnostics}
        videoQuality={videoQuality}
        onChangeVideoQuality={onChangeVideoQuality}
        videoDiagnostics={videoDiagnostics}
        performancePreference={performancePreference}
        detectedProfile={detectedProfile}
        effectiveProfile={effectiveProfile}
        onChangePerformancePreference={onChangePerformancePreference}
        networkTelemetry={networkTelemetry}
        hardwareInfo={hardwareInfo}
        audioOnlyMode={audioOnlyMode}
        onToggleAudioOnlyMode={onToggleAudioOnlyMode}
        inClassroom={false}
        avatarUrl={avatarUrl}
        avatarInitials={initials}
        onChangeAvatarUrl={handleAvatarChange}
      />

      <TeacherOnboardingModal
        open={showTeacherGuide}
        onClose={() => setShowTeacherGuide(false)}
        micVerified={micOn && audioDiagnostics.hasLiveTrack}
        camOn={camOn}
        onOpenAudioCheck={() => {
          setMediaStudioTab('audio');
          setShowMediaStudio(true);
        }}
        onOpenVideoQuality={() => {
          setMediaStudioTab('video');
          setShowMediaStudio(true);
        }}
        onLaunchPracticeHall={launchPracticeHall}
      />

      <AskVelvetWidget
        context={{
          view: 'lobby',
          activeSurface: showMediaStudio
            ? `media_${mediaStudioTab}`
            : showTeacherGuide
            ? 'teacher_prep'
            : 'default',
          role: rolePreference === 'both' ? role : rolePreference,
          isHost: false,
          isCohost: false,
          isPracticeMode: false,
          micOn,
          camOn,
          audioOnlyMode,
          performanceProfile: effectiveProfile,
          videoQuality,
          maxCapacity: MAX_ROOM_CAPACITY,
          themeMode: theme,
          hasCustomAvatar: Boolean(avatarUrl),
          savedHallsCount: savedHalls.length,
        }}
        onTriggerAction={handleVelvetAction}
      />
    </div>
  );
};
