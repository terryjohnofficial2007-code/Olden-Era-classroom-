import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Check,
  Film,
  Lock,
  Mic,
  MicOff,
  RefreshCw,
  Users,
} from 'lucide-react';
import { useFilteredStream } from '../hooks/useFilteredStream';
import { CAMERA_FILTERS, CameraFilterId, MAX_ROOM_CAPACITY } from '../types/classroom';
import { AUDIO_CAPTURE_CONSTRAINTS, VIDEO_CAPTURE_CONSTRAINTS } from '../utils/media';
import { pickFreshQuote } from '../utils/quotes';
import { playMechanicalClick } from '../utils/sound';

interface LobbyProps {
  initialName: string;
  initialRoomCode: string;
  onJoin: (config: {
    name: string;
    roomCode: string;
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
  initialRoomCode,
  onJoin,
}) => {
  const [name, setName] = useState(initialName);
  const [roomCode, setRoomCode] = useState(initialRoomCode || generateRoomCode());
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [filter, setFilter] = useState<CameraFilterId>('super8');
  const [rawStream, setRawStream] = useState<MediaStream | null>(null);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [roomOccupancy, setRoomOccupancy] = useState<{
    exists: boolean;
    participantCount: number;
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [quote] = useState(() => pickFreshQuote());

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

  useEffect(() => {
    const clean = roomCode.trim().toLowerCase();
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
            participantCount: Number(data.participantCount) || 0,
          });
        }
      } catch {
        setRoomOccupancy(null);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [roomCode]);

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const cleanCode = roomCode.trim().toLowerCase();

    if (!trimmedName) {
      setFormError('Please enter your name so the class knows who joined.');
      return;
    }
    if (!/^[a-z0-9-]{3,24}$/.test(cleanCode)) {
      setFormError('Room code must be 3–24 letters, numbers, or hyphens.');
      return;
    }
    if (roomOccupancy && roomOccupancy.participantCount >= MAX_ROOM_CAPACITY) {
      setFormError('This lecture hall is currently full (56 / 56 seats).');
      return;
    }

    playMechanicalClick('on');
    onJoin({
      name: trimmedName,
      roomCode: cleanCode,
      micOn,
      camOn,
      filter,
      rawStream: rawStreamRef.current,
    });
  };

  const initials = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'OE';

  return (
    <div className="min-h-screen bg-[#141715] vintage-grain text-[#F4EFE6] flex flex-col">
      {/* Compact 3-zone top bar */}
      <header className="h-14 border-b border-[#D4943A]/15 px-5 lg:px-10 flex items-center justify-between gap-8 shrink-0">
        <span
          className="text-xl font-semibold tracking-tight text-[#F4EFE6] whitespace-nowrap shrink-0"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Olden era
        </span>
        <div className="hidden md:flex items-center gap-3 text-xs text-[#B7B0A2]">
          <span>1970s Lecture Hall</span>
          <span aria-hidden="true">·</span>
          <span>56-Seat Capacity</span>
          <span aria-hidden="true">·</span>
          <span>End-to-End Encrypted</span>
        </div>
        <div className="flex items-center gap-2 text-xs text-[#D4943A] whitespace-nowrap shrink-0">
          <Lock className="w-3.5 h-3.5" />
          <span>ECDH P-256 · Zero Server Keys</span>
        </div>
      </header>

      {/* Balanced 2-column desktop split / single-column mobile */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-10 py-6 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-stretch">
        {/* Left: Live Optics & Vintage Film Preview */}
        <section className="lg:col-span-7 flex flex-col justify-between bg-[#1C211E] border border-[#D4943A]/20 rounded-2xl p-4 sm:p-6">
          <div>
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <h1
                  className="text-2xl sm:text-3xl font-semibold text-[#F4EFE6] tracking-tight"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Step into the Lecture Hall
                </h1>
                <p className="text-sm text-[#B7B0A2] mt-1">
                  Check your framing, microphone, and 1970s lens stock before entering.
                </p>
              </div>
            </div>

            <div className="relative aspect-[4/3] sm:aspect-video w-full rounded-xl overflow-hidden bg-[#121513] border border-[#D4943A]/20">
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
                  <div className="w-20 h-20 rounded-full bg-[#242A26] border border-[#D4943A]/35 flex items-center justify-center text-2xl font-semibold text-[#F4EFE6]">
                    {initials}
                  </div>
                  <p className="text-xs text-[#B7B0A2]">
                    {camOn ? 'Initializing camera optics...' : 'Camera turned off'}
                  </p>
                </div>
              )}

              <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/80 via-black/35 to-transparent pointer-events-none" />
              <div className="absolute bottom-3 left-3.5 right-3.5 flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-[#F4EFE6] truncate">
                  {name.trim() || 'Guest Scholar'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleMic}
                    aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'}
                    className={`min-h-[44px] min-w-[44px] px-3 rounded-full flex items-center justify-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      micOn
                        ? 'bg-[#23201B]/90 text-[#F4EFE6] border border-[#D4943A]/30 hover:bg-[#2E2A23]'
                        : 'bg-[#C84B31] text-white hover:bg-[#B24028]'
                    }`}
                  >
                    {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                    <span className="hidden sm:inline">{micOn ? 'Mic On' : 'Muted'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={toggleCam}
                    aria-label={camOn ? 'Turn camera off' : 'Turn camera on'}
                    className={`min-h-[44px] min-w-[44px] px-3 rounded-full flex items-center justify-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      camOn
                        ? 'bg-[#23201B]/90 text-[#F4EFE6] border border-[#D4943A]/30 hover:bg-[#2E2A23]'
                        : 'bg-[#C84B31] text-white hover:bg-[#B24028]'
                    }`}
                  >
                    {camOn ? <Camera className="w-4 h-4" /> : <CameraOff className="w-4 h-4" />}
                    <span className="hidden sm:inline">{camOn ? 'Cam On' : 'Cam Off'}</span>
                  </button>
                </div>
              </div>
            </div>

            {mediaNotice && (
              <p className="mt-3 text-xs text-[#E8AE58]">{mediaNotice}</p>
            )}
          </div>

          {/* Filter stock strip (Classic & Beauty Lenses) */}
          <div className="mt-5 pt-4 border-t border-[#D4943A]/15">
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-medium text-[#B7B0A2] flex items-center gap-1.5">
                <Film className="w-3.5 h-3.5 text-[#D4943A]" />
                <span>Camera &amp; Beauty Filters</span>
              </span>
              <span className="text-xs text-[#B7B0A2] tabular-nums">
                Streamed live to peers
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
                    className={`min-h-[44px] px-3 py-2 rounded-xl text-left transition-colors border cursor-pointer ${
                      active
                        ? 'bg-[#D4943A]/15 border-[#D4943A] text-[#F4EFE6]'
                        : 'bg-[#141715] border-[#D4943A]/15 text-[#B7B0A2] hover:border-[#D4943A]/40 hover:text-[#F4EFE6]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold truncate">{item.label}</span>
                      {active && <Check className="w-3.5 h-3.5 text-[#E8AE58] shrink-0" />}
                    </div>
                    <span
                      className={`block text-[11px] mt-0.5 font-mono ${
                        item.category === 'beauty'
                          ? 'text-[#E8AE58]/90'
                          : 'text-[#B7B0A2]/80'
                      }`}
                    >
                      {item.year}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right: Enter Room Form */}
        <section className="lg:col-span-5 flex flex-col justify-between bg-[#1C211E] border border-[#D4943A]/20 rounded-2xl p-5 sm:p-7">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <h2
                className="text-xl font-semibold text-[#F4EFE6]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Join or Host a Session
              </h2>
              <p className="text-sm text-[#B7B0A2] mt-1">
                Share the room code below so up to 56 classmates can join together.
              </p>
            </div>

            <div>
              <label htmlFor="scholar-name" className="block text-xs font-medium text-[#B7B0A2] mb-1.5">
                Your Name
              </label>
              <input
                id="scholar-name"
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setFormError(null);
                }}
                placeholder="e.g. Terry John"
                maxLength={40}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#141715] border border-[#D4943A]/25 text-sm text-[#F4EFE6] placeholder:text-[#7E786D] focus:outline-none focus:border-[#E8AE58]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="room-code" className="text-xs font-medium text-[#B7B0A2]">
                  Lecture Room Code
                </label>
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    setRoomCode(generateRoomCode());
                    setFormError(null);
                  }}
                  className="text-xs text-[#E8AE58] hover:text-[#F4EFE6] inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>New Code</span>
                </button>
              </div>
              <input
                id="room-code"
                type="text"
                value={roomCode}
                onChange={(e) => {
                  setRoomCode(e.target.value);
                  setFormError(null);
                }}
                placeholder="oak-742b"
                maxLength={24}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#141715] border border-[#D4943A]/25 text-sm font-mono text-[#F4EFE6] placeholder:text-[#7E786D] focus:outline-none focus:border-[#E8AE58]"
              />

              {roomOccupancy && (
                <div className="mt-2 flex items-center gap-2 text-xs text-[#B7B0A2] tabular-nums">
                  <Users className="w-3.5 h-3.5 text-[#D4943A]" />
                  <span>
                    {roomOccupancy.exists
                      ? `Active session · ${roomOccupancy.participantCount} / ${MAX_ROOM_CAPACITY} seats occupied`
                      : `Fresh lecture hall · 0 / ${MAX_ROOM_CAPACITY} seats occupied`}
                  </span>
                </div>
              )}
            </div>

            {formError && (
              <p className="text-xs text-[#F28B76] bg-[#C84B31]/15 border border-[#C84B31]/35 rounded-xl px-3.5 py-2.5">
                {formError}
              </p>
            )}

            <button
              type="submit"
              className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#D4943A] hover:bg-[#E8AE58] text-[#141715] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              Enter Lecture Hall
            </button>
          </form>

          <div className="mt-6 pt-6 border-t border-[#D4943A]/15 flex-1 flex flex-col items-center justify-center text-center px-2 py-2">
            <blockquote
              className="text-base sm:text-[17px] font-medium text-[#F4EFE6] leading-relaxed max-w-sm"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {quote.text}
            </blockquote>
            <cite className="mt-3 not-italic text-xs text-[#B7B0A2] tracking-wide">
              {quote.author}
            </cite>
          </div>
        </section>
      </main>
    </div>
  );
};
