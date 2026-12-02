import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  CameraOff,
  Check,
  Compass,
  Film,
  Globe2,
  GraduationCap,
  Lock,
  Mic,
  MicOff,
  RefreshCw,
  Shield,
  Users,
} from 'lucide-react';
import { useFilteredStream } from '../hooks/useFilteredStream';
import {
  CAMERA_FILTERS,
  CameraFilterId,
  ClassroomRole,
  MAX_ROOM_CAPACITY,
  MAX_STUDENT_CAPACITY,
  PublicHallListing,
} from '../types/classroom';
import { AUDIO_CAPTURE_CONSTRAINTS, VIDEO_CAPTURE_CONSTRAINTS } from '../utils/media';
import { pickFreshQuote } from '../utils/quotes';
import { playMechanicalClick } from '../utils/sound';
import { ThemeMode, ThemeToggle } from './ThemeToggle';
import { ScholarRolePreference } from './WelcomePage';

interface LobbyProps {
  initialName: string;
  initialAffiliation?: string;
  initialRoomCode: string;
  initialSelectedHallTitle?: string;
  initialRole?: ClassroomRole;
  rolePreference?: ScholarRolePreference;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenWelcome?: () => void;
  onJoin: (config: {
    name: string;
    roomCode: string;
    role: ClassroomRole;
    hallTitle?: string;
    isPublic?: boolean;
    hostAffiliation?: string;
    micOn: boolean;
    camOn: boolean;
    filter: CameraFilterId;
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
  initialName,
  initialAffiliation = '',
  initialRoomCode,
  initialSelectedHallTitle,
  initialRole,
  rolePreference = 'both',
  theme,
  onToggleTheme,
  onOpenWelcome,
  onJoin,
}) => {
  const [role, setRole] = useState<ClassroomRole>(
    () => initialRole ?? (initialRoomCode ? 'student' : 'professor'),
  );
  const [name, setName] = useState(initialName);
  const [affiliation, setAffiliation] = useState(initialAffiliation);
  const [hallTitle, setHallTitle] = useState('');
  const [isPublicHall, setIsPublicHall] = useState(false);
  const [professorCode, setProfessorCode] = useState(() =>
    initialRole === 'professor' && initialRoomCode ? initialRoomCode : generateRoomCode(),
  );
  const [studentCode, setStudentCode] = useState(() =>
    initialRole !== 'professor' && !initialSelectedHallTitle ? initialRoomCode : '',
  );
  const [selectedOpenHall, setSelectedOpenHall] = useState<{
    roomCode: string;
    title: string;
    hostName?: string;
  } | null>(() =>
    initialSelectedHallTitle && initialRoomCode
      ? { roomCode: initialRoomCode, title: initialSelectedHallTitle }
      : null,
  );
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [filter, setFilter] = useState<CameraFilterId>('super8');
  const [rawStream, setRawStream] = useState<MediaStream | null>(null);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [roomOccupancy, setRoomOccupancy] = useState<{
    exists: boolean;
    title?: string;
    participantCount: number;
    hasHost: boolean;
    roomLocked: boolean;
  } | null>(null);
  const [openHalls, setOpenHalls] = useState<PublicHallListing[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [quote] = useState(() => pickFreshQuote());

  const activeRoomCode =
    role === 'professor' ? professorCode : selectedOpenHall?.roomCode ?? studentCode;

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const rawStreamRef = useRef<MediaStream | null>(null);

  const { processedStream } = useFilteredStream(rawStream, filter, camOn);

  useEffect(() => {
    let mounted = true;
    async function initDevices() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaNotice('Camera & microphone unavailable in this browser. You can still join in listen mode.');
        setCamOn(false);
        setMicOn(false);
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: VIDEO_CAPTURE_CONSTRAINTS,
          audio: AUDIO_CAPTURE_CONSTRAINTS,
        });
        if (!mounted) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        rawStreamRef.current = stream;
        setRawStream(stream);
        setMediaNotice(null);
      } catch {
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({
            audio: AUDIO_CAPTURE_CONSTRAINTS,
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
      // Do not stop tracks if handed off on join; App stops tracks on unmount or leave
    };
  }, []);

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

  useEffect(() => {
    const clean = activeRoomCode.trim().toLowerCase();
    if (!/^[a-z0-9-]{3,24}$/.test(clean)) {
      setRoomOccupancy(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(clean)}`);
        if (res.ok) {
          const data = await res.json();
          setRoomOccupancy({
            exists: Boolean(data.exists),
            title: typeof data.title === 'string' ? data.title : undefined,
            participantCount: Number(data.participantCount) || 0,
            hasHost: Boolean(data.hasHost),
            roomLocked: Boolean(data.roomLocked),
          });
        }
      } catch {
        setRoomOccupancy(null);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [activeRoomCode]);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const cleanCode = activeRoomCode.trim().toLowerCase();

    if (!trimmedName) {
      setFormError('Please enter your name so the Main Hall knows who joined.');
      return;
    }
    if (!/^[a-z0-9-]{3,24}$/.test(cleanCode)) {
      setFormError(
        role === 'professor'
          ? 'Main Hall code must be 3–24 letters, numbers, or hyphens.'
          : 'Enter an active code from your professor or choose an Open Main Hall below.',
      );
      return;
    }

    let latestOccupancy = roomOccupancy;
    if (role === 'student') {
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(cleanCode)}`);
        if (res.ok) {
          const data = await res.json();
          latestOccupancy = {
            exists: Boolean(data.exists),
            title: typeof data.title === 'string' ? data.title : undefined,
            participantCount: Number(data.participantCount) || 0,
            hasHost: Boolean(data.hasHost),
            roomLocked: Boolean(data.roomLocked),
          };
          setRoomOccupancy(latestOccupancy);
        }
      } catch {
        // Fallback to cached occupancy if check fails
      }

      if (!latestOccupancy?.exists || !latestOccupancy?.hasHost) {
        setFormError(
          'Codes are exclusive to professors. Enter an active code opened by your professor or join an Open Main Hall.',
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

    playMechanicalClick('on');
    onJoin({
      name: trimmedName,
      roomCode: cleanCode,
      role,
      hallTitle: role === 'professor' ? hallTitle.trim() || undefined : undefined,
      isPublic: role === 'professor' ? isPublicHall : false,
      hostAffiliation: role === 'professor' ? affiliation.trim() || undefined : undefined,
      micOn,
      camOn,
      filter,
      rawStream: rawStreamRef.current,
    });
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
      <header className="h-14 border-b border-[var(--border-subtle)] bg-[var(--bg-header)] px-5 lg:px-10 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {onOpenWelcome && (
            <button
              type="button"
              onClick={onOpenWelcome}
              className="min-h-[34px] px-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--border-hover)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Academy</span>
            </button>
          )}
          <span
            className="text-xl font-semibold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Olden Era
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="hidden sm:flex items-center gap-1.5 text-xs text-[var(--text-secondary)] whitespace-nowrap">
            <Lock className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
            <span>Encrypted Main Hall · Up to {MAX_STUDENT_CAPACITY} scholars</span>
          </div>
          <ThemeToggle theme={theme} onToggle={onToggleTheme} showLabel />
        </div>
      </header>

      {/* Main 2-column lobby */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-10 py-6 lg:py-10 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-stretch">
        {/* Left: Camera & Mic Check */}
        <section className="lg:col-span-7 flex flex-col justify-between bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-4 sm:p-6 shadow-sm">
          <div>
            <div className="mb-4">
              <h1
                className="text-xl sm:text-2xl font-semibold text-[var(--text-primary)] tracking-tight"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Ready for the Main Hall?
              </h1>
              <p className="text-sm text-[var(--text-secondary)] mt-1">
                Check your camera and microphone before you step inside.
              </p>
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
                <div className="w-full h-full flex flex-col items-center justify-center gap-3">
                  <div className="w-20 h-20 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-strong)] flex items-center justify-center text-2xl font-semibold text-[var(--text-primary)]">
                    {initials}
                  </div>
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
                    className={`min-h-[42px] min-w-[42px] px-3 rounded-full flex items-center justify-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
                    className={`min-h-[42px] min-w-[42px] px-3 rounded-full flex items-center justify-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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

            {mediaNotice && (
              <p className="mt-3 text-xs text-[var(--accent-text)]">{mediaNotice}</p>
            )}
          </div>

          {/* Camera & Beauty Filters */}
          <div className="mt-5 pt-4 border-t border-[var(--border-subtle)]">
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-medium text-[var(--text-secondary)] flex items-center gap-1.5">
                <Film className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                <span>Camera filters</span>
              </span>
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
                    className={`min-h-[42px] px-3 py-2 rounded-xl text-left transition-colors border cursor-pointer ${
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
        <section className="lg:col-span-5 flex flex-col justify-between bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-5 sm:p-7 shadow-sm">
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
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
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
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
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
                  Dual-role account active — switch freely between Student and Teacher anytime.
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
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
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
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('off');
                      setIsPublicHall(false);
                    }}
                    className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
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
                    className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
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
                    setProfessorCode(e.target.value);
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
                        Selected Open Main Hall
                      </div>
                      <div className="text-sm font-semibold text-[var(--text-primary)] truncate mt-0.5">
                        {selectedOpenHall.title}
                      </div>
                      {roomOccupancy && (
                        <div className="text-xs text-[var(--text-secondary)] tabular-nums mt-0.5">
                          {roomOccupancy.participantCount} of {MAX_ROOM_CAPACITY} seats taken
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        playMechanicalClick('off');
                        setSelectedOpenHall(null);
                        setFormError(null);
                      }}
                      className="text-xs font-medium text-[var(--accent-text)] hover:text-[var(--text-primary)] underline shrink-0 cursor-pointer"
                    >
                      Change
                    </button>
                  </div>
                ) : (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="room-code" className="text-xs font-medium text-[var(--text-secondary)]">
                        Professor&apos;s invitation code
                      </label>
                      <span className="text-[11px] text-[var(--text-muted)]">Issued by professors only</span>
                    </div>
                    <input
                      id="room-code"
                      type="text"
                      value={studentCode}
                      onChange={(e) => {
                        setStudentCode(e.target.value);
                        setFormError(null);
                      }}
                      placeholder="Paste code shared by your professor"
                      maxLength={24}
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-sm font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                    />
                    {roomOccupancy && (
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs tabular-nums">
                        {roomOccupancy.exists && roomOccupancy.hasHost ? (
                          <span className="text-[var(--success-text)] inline-flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5" />
                            <span>
                              {roomOccupancy.title ?? 'Main Hall'} · {roomOccupancy.participantCount} of{' '}
                              {MAX_ROOM_CAPACITY} seats
                            </span>
                            {roomOccupancy.roomLocked && (
                              <span className="text-[var(--danger-text)] font-medium">· Locked</span>
                            )}
                          </span>
                        ) : (
                          <span className="text-[var(--danger-text)]">
                            No active professor for this code — codes are exclusive to professors.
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
          </form>

          <div className="mt-6 pt-6 border-t border-[var(--border-subtle)] flex-1 flex flex-col items-center justify-center text-center px-2 py-2">
            <blockquote
              className="text-base sm:text-[17px] font-medium text-[var(--text-primary)] leading-relaxed max-w-sm"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {quote.text}
            </blockquote>
            <cite className="mt-3 not-italic text-xs text-[var(--text-secondary)] tracking-wide">
              {quote.author}
            </cite>
          </div>
        </section>
      </main>
    </div>
  );
};
