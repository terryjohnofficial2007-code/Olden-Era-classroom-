import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Compass,
  Globe2,
  GraduationCap,
  RefreshCw,
  Shield,
  Sparkles,
  Users,
} from 'lucide-react';
import vintageAiHallImg from '../assets/images/olden_era_vintage_ai_hall_1796196908579.jpg';
import folioAstrolabeImg from '../assets/images/olden_era_folio_astrolabe_1796196910049.jpg';
import seminarChalkboardImg from '../assets/images/olden_era_seminar_chalkboard_1796405143680.jpg';
import cipherVaultImg from '../assets/images/olden_era_cipher_vault_1796405143877.jpg';
import globalScholarsImg from '../assets/images/olden_era_global_scholars_1796405144476.jpg';
import {
  ClassroomRole,
  MAX_ROOM_CAPACITY,
  MAX_STUDENT_CAPACITY,
  PublicHallListing,
} from '../types/classroom';
import { extractRoomCode, isValidRoomCode, normalizeRoomCodeInput } from '../utils/rooms';
import { playMechanicalClick } from '../utils/sound';
import { AskVelvetWidget } from './AskVelvetWidget';
import { BookstoreButton } from './BookstoreButton';
import { BuyMeACoffeeButton } from './BuyMeACoffeeButton';
import { OldenEraEmblem } from './OldenEraEmblem';
import { PWAInstallButton } from './PWAInstallButton';
import { ShareLinkButton } from './ShareLinkButton';
import { ThemeMode, ThemeToggle } from './ThemeToggle';

export type ScholarRolePreference = 'student' | 'professor' | 'both';

interface WelcomePageProps {
  initialName: string;
  initialAffiliation: string;
  initialRolePreference: ScholarRolePreference;
  initialRoomCode: string;
  resumeHall?: {
    name: string;
    roomCode: string;
    role: ClassroomRole;
    hallTitle?: string;
  } | null;
  onDismissResume?: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onEnterAcademy: (config: {
    name: string;
    affiliation: string;
    rolePreference: ScholarRolePreference;
    entryRole: ClassroomRole;
    roomCode?: string;
    selectedHallTitle?: string;
  }) => void;
}

const COMMUNITY_ROLES = [
  {
    title: 'University Professors & Lecturers',
    detail: 'Lead 102-seat lectures with co-hosts, breakout rooms, and live chalkboards.',
  },
  {
    title: 'Independent Teachers & Tutors',
    detail: 'Share encrypted invitation codes with learners across any continent.',
  },
  {
    title: 'School & University Students',
    detail: 'Step into live Open Main Halls or focused seminar discussions worldwide.',
  },
  {
    title: 'Practitioners & Study Groups',
    detail: 'Present slides, record lectures with captions, and track signed attendance.',
  },
  {
    title: 'Lifelong Learners & Mentors',
    detail: 'Teach one session and study the next inside a single unified workspace.',
  },
];

const ACADEMY_GALLERY_PLATES = [
  {
    id: 'seminar',
    src: seminarChalkboardImg,
    alt: 'Historic sunlit lecture chamber with slate chalkboard diagrams and warm brass study lamps',
    title: 'Interactive Blackboard Halls',
    caption: 'Real-time vector chalkboards, screen sharing, and breakout study rooms.',
  },
  {
    id: 'cipher',
    src: cipherVaultImg,
    alt: 'Antique brass cipher mechanism beside a wax-sealed parchment passkey and leather attendance ledger',
    title: 'Protected Seats & Ledgers',
    caption: 'Signed admission proofs, private encrypted messaging, and attendance registers.',
  },
  {
    id: 'library',
    src: globalScholarsImg,
    alt: 'Classical tiered oak library illuminated by brass sconces with terrestrial armillary globes along a long table',
    title: 'Global Commons Without Borders',
    caption: 'Recorded lectures, cloud archive exports, and desktop-to-mobile adaptability.',
  },
] as const;

export const WelcomePage: React.FC<WelcomePageProps> = ({
  initialName,
  initialAffiliation,
  initialRolePreference,
  initialRoomCode,
  resumeHall,
  onDismissResume,
  theme,
  onToggleTheme,
  onEnterAcademy,
}) => {
  const [name, setName] = useState(initialName);
  const [affiliation, setAffiliation] = useState(initialAffiliation);
  const [rolePreference, setRolePreference] =
    useState<ScholarRolePreference>(initialRolePreference);
  const [inviteCode, setInviteCode] = useState(() => extractRoomCode(initialRoomCode));
  const [invitePreview, setInvitePreview] = useState<{
    code: string;
    exists: boolean;
    hasHost: boolean;
    reservedByProfessor: boolean;
    title?: string;
    hostName?: string;
    participantCount: number;
  } | null>(null);
  const [publicHalls, setPublicHalls] = useState<PublicHallListing[]>([]);
  const [hallsLoading, setHallsLoading] = useState(true);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [folioImgFailed, setFolioImgFailed] = useState(false);
  const [failedGalleryIds, setFailedGalleryIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setInviteCode(extractRoomCode(initialRoomCode));
  }, [initialRoomCode]);

  useEffect(() => {
    const clean = extractRoomCode(inviteCode);
    if (!isValidRoomCode(clean)) {
      setInvitePreview(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(clean)}`);
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled) return;
        setInvitePreview({
          code: clean,
          exists: Boolean(data.exists),
          hasHost: Boolean(data.hasHost),
          reservedByProfessor: Boolean(data.reservedByProfessor),
          title: typeof data.title === 'string' ? data.title : undefined,
          hostName: typeof data.hostName === 'string' ? data.hostName : undefined,
          participantCount: Number(data.participantCount) || 0,
        });
      } catch {
        if (!cancelled) setInvitePreview(null);
      }
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [inviteCode]);

  const loadOpenHalls = useCallback(async () => {
    setHallsLoading(true);
    try {
      const res = await fetch('/api/halls');
      if (res.ok) {
        const data = (await res.json()) as { halls?: PublicHallListing[] };
        setPublicHalls(Array.isArray(data.halls) ? data.halls : []);
      }
    } catch {
      // Keep previous state cleanly if offline
    } finally {
      setHallsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOpenHalls();
  }, [loadOpenHalls]);

  const resolvedEntryRole: ClassroomRole =
    rolePreference === 'professor' ? 'professor' : 'student';

  const handleEnter = (
    overrideRole?: ClassroomRole,
    overrideRoomCode?: string,
    selectedHallTitle?: string,
  ) => {
    playMechanicalClick('on');
    const chosenRole = overrideRole ?? resolvedEntryRole;
    const rawInvite = extractRoomCode(
      overrideRoomCode ?? (chosenRole === 'student' ? inviteCode : ''),
    );
    onEnterAcademy({
      name: name.trim(),
      affiliation: affiliation.trim(),
      rolePreference,
      entryRole: chosenRole,
      roomCode: rawInvite || undefined,
      selectedHallTitle: overrideRoomCode ? selectedHallTitle : undefined,
    });
  };

  const handleInviteJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleEnter('student', inviteCode);
  };

  return (
    <div className="min-h-screen bg-[var(--academy-bg)] text-[var(--academy-ink)] relative overflow-x-hidden transition-colors">
      {/* Subtle archival lighting & film grain */}
      <div className="pointer-events-none fixed inset-0 academy-film-grain opacity-75" />
      <div
        className="pointer-events-none fixed inset-0 opacity-60"
        style={{
          background:
            'radial-gradient(circle at 20% 12%, rgba(217,167,74,0.12), transparent 48%), radial-gradient(circle at 82% 18%, rgba(111,31,42,0.18), transparent 46%)',
        }}
      />

      {/* Sticky 3-Zone Academy Header */}
      <header className="sticky top-0 z-40 h-16 border-b border-[var(--academy-border-subtle)] bg-[var(--academy-header)] backdrop-blur-md">
        <div className="w-full h-full px-5 sm:px-8 lg:px-12 xl:px-16 2xl:px-20 flex items-center justify-between gap-6 lg:gap-8">
          <div className="flex items-center gap-2.5 shrink-0">
            <OldenEraEmblem size={34} className="shrink-0" />
            <span
              className="text-xl font-semibold tracking-tight text-[var(--academy-ink)] whitespace-nowrap"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Olden Era
            </span>
          </div>

          <nav
            aria-label="Academy sections"
            className="hidden md:flex items-center gap-6 lg:gap-8 xl:gap-10 text-xs font-medium text-[var(--academy-ink-muted)]"
          >
            <a
              href="#philosophy"
              className="hover:text-[var(--academy-gold)] transition-colors whitespace-nowrap shrink-0"
            >
              Philosophy
            </a>
            <a
              href="#gallery"
              className="hover:text-[var(--academy-gold)] transition-colors whitespace-nowrap shrink-0"
            >
              Gallery
            </a>
            <a
              href="#global-community"
              className="hover:text-[var(--academy-gold)] transition-colors whitespace-nowrap shrink-0"
            >
              Community
            </a>
            <a
              href="#open-halls"
              className="hover:text-[var(--academy-gold)] transition-colors whitespace-nowrap shrink-0"
            >
              Open Halls
            </a>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <BookstoreButton variant="academy" />
            <ShareLinkButton variant="academy" roomCode={inviteCode} />
            <PWAInstallButton variant="academy" />
            <ThemeToggle theme={theme} onToggle={onToggleTheme} showLabel />
            <button
              type="button"
              onClick={() => handleEnter()}
              className="min-h-[42px] px-3 sm:px-4 rounded-xl bg-[var(--academy-gold)] hover:bg-[var(--academy-gold-hover)] text-[var(--academy-gold-contrast)] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
            >
              <span>Enter the Academy</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10">
        {isValidRoomCode(initialRoomCode) && (
          <div className="w-full px-5 sm:px-8 lg:px-12 xl:px-16 2xl:px-20 pt-5">
            <div className="rounded-2xl bg-[var(--academy-surface)] border border-[var(--academy-gold)]/50 p-3.5 sm:px-6 flex flex-wrap items-center justify-between gap-3 shadow-sm">
              <div className="min-w-0">
                <div className="text-[11px] uppercase tracking-[0.16em] text-[var(--academy-gold)] font-semibold">
                  Invitation Link Ready · <span className="font-mono">{extractRoomCode(initialRoomCode)}</span>
                </div>
                <p className="text-xs sm:text-sm text-[var(--academy-ink)] truncate">
                  {invitePreview?.exists && invitePreview.hasHost ? (
                    <>
                      Join <strong>{invitePreview.title ?? 'Main Hall'}</strong>
                      {invitePreview.hostName ? ` led by ${invitePreview.hostName}` : ''} right now.
                    </>
                  ) : invitePreview?.exists && invitePreview.reservedByProfessor ? (
                    <>
                      Reserved hall{' '}
                      <strong>{invitePreview.title ?? extractRoomCode(initialRoomCode)}</strong> is
                      ready. Enter the waiting foyer to join automatically when the professor opens.
                    </>
                  ) : (
                    <>
                      Step directly into Main Hall{' '}
                      <strong className="font-mono">{extractRoomCode(initialRoomCode)}</strong> as a
                      student.
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  handleEnter('student', extractRoomCode(initialRoomCode), invitePreview?.title)
                }
                className="min-h-[40px] px-4 rounded-xl bg-[var(--academy-gold)] hover:bg-[var(--academy-gold-hover)] text-[var(--academy-gold-contrast)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
              >
                <span>Join Hall as Student</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
        {resumeHall && (
          <div className="w-full px-5 sm:px-8 lg:px-12 xl:px-16 2xl:px-20 pt-5">
            <div className="rounded-2xl bg-[var(--academy-burgundy-soft)] border border-[var(--academy-gold)]/45 p-3.5 sm:px-6 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] uppercase tracking-[0.16em] text-[var(--academy-gold)] font-semibold">
                  Ongoing Lecture Found
                </div>
                <p className="text-xs sm:text-sm text-[var(--academy-ink)] truncate">
                  Return to <strong>{resumeHall.hallTitle || resumeHall.roomCode}</strong> as{' '}
                  {resumeHall.name} ({resumeHall.role === 'professor' ? 'Professor' : 'Student'}).
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    handleEnter(
                      resumeHall.role,
                      resumeHall.roomCode,
                      resumeHall.hallTitle,
                    )
                  }
                  className="min-h-[40px] px-4 rounded-xl bg-[var(--academy-gold)] hover:bg-[var(--academy-gold-hover)] text-[var(--academy-gold-contrast)] text-xs font-semibold cursor-pointer"
                >
                  Resume Main Hall
                </button>
                {onDismissResume && (
                  <button
                    type="button"
                    onClick={onDismissResume}
                    className="min-h-[40px] px-3 rounded-xl border border-[var(--academy-border)] text-xs text-[var(--academy-ink-muted)] hover:text-[var(--academy-ink)] cursor-pointer"
                  >
                    Dismiss
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
        {/* HERO SECTION */}
        <section className="w-full px-5 sm:px-8 lg:px-12 xl:px-16 2xl:px-20 pt-10 pb-14 lg:pt-14 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 xl:gap-16 items-stretch">
            {/* Left Editorial Column */}
            <div className="lg:col-span-5 xl:col-span-5 flex flex-col justify-between space-y-6 animate-academy-rise">
              <div className="space-y-5">
                <div className="flex items-center gap-4">
                  <OldenEraEmblem size={68} className="shrink-0" />
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold tracking-[0.18em] uppercase text-[var(--academy-gold)]">
                      Global Learning Commons · Est. Digital &amp; Classical
                    </div>
                    <div className="text-xs text-[var(--academy-ink-muted)]">
                      Up to {MAX_STUDENT_CAPACITY} scholars per Main Hall · Worldwide Access
                    </div>
                  </div>
                </div>

                <h1
                  className="text-4xl sm:text-5xl xl:text-6xl font-semibold tracking-tight leading-[1.06] text-[var(--academy-ink)] text-balance"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Welcome to Olden Era.
                </h1>

                <p
                  className="text-xl sm:text-2xl xl:text-[28px] font-medium text-[var(--academy-gold)] leading-snug text-balance"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Where AI Meets the Art of Learning.
                </p>

                <p className="text-base sm:text-[17px] xl:text-lg text-[var(--academy-ink)]/90 leading-relaxed max-w-2xl">
                  Vaulted lecture halls, tactile chalkboards, and encrypted seminars crafted for
                  anyone who teaches or learns, anywhere in the world.
                </p>
              </div>

              <div className="pt-2 space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleEnter()}
                    className="min-h-[48px] px-6 py-3 rounded-xl bg-[var(--academy-gold)] hover:bg-[var(--academy-gold-hover)] text-[var(--academy-gold-contrast)] text-sm font-semibold inline-flex items-center gap-2 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>Enter the Academy</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <a
                    href="#open-halls"
                    onClick={() => playMechanicalClick('on')}
                    className="min-h-[48px] px-5 py-3 rounded-xl bg-[var(--academy-burgundy-soft)] border border-[var(--academy-border)] hover:border-[var(--academy-gold)] text-[var(--academy-ink)] text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <Compass className="w-4 h-4 text-[var(--academy-gold)]" />
                    <span>Discover Open Main Halls</span>
                  </a>

                  <BuyMeACoffeeButton />
                </div>

                <div className="text-xs text-[var(--academy-ink-muted)] flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>1. AI-powered learning</span>
                  <span aria-hidden="true">·</span>
                  <span>2. Open beyond borders</span>
                  <span aria-hidden="true">·</span>
                  <span>3. Teach &amp; learn in one place</span>
                </div>
              </div>
            </div>

            {/* Right Architectural Artwork: AI Meeting Vintage Halfway */}
            <div className="lg:col-span-7 xl:col-span-7 flex flex-col animate-academy-rise">
              <figure className="flex-1 flex flex-col rounded-2xl overflow-hidden border border-[var(--academy-border)] bg-[var(--academy-surface)] shadow-xl">
                <div className="relative flex-1 min-h-[300px] sm:min-h-[400px] lg:min-h-[480px] xl:min-h-[540px] bg-[var(--academy-recessed)] overflow-hidden">
                  {!heroImgFailed ? (
                    <img
                      src={vintageAiHallImg}
                      alt="A vaulted stone university Main Hall lit by warm lanterns with subtle golden AI geometric constellations suspended beneath the archways"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center gap-4">
                      <OldenEraEmblem size={88} />
                      <p
                        className="text-base text-[var(--academy-ink-muted)] max-w-xs"
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        The Vaulted Main Hall: Classical Architecture &amp; Intelligent Inquiry
                      </p>
                    </div>
                  )}
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/55 to-transparent" />
                </div>
                <figcaption className="px-6 py-3.5 border-t border-[var(--academy-border-subtle)] bg-[var(--academy-surface)] flex items-center justify-between gap-4 text-xs text-[var(--academy-ink-muted)]">
                  <span>The Main Hall · Where historic university architecture meets modern AI</span>
                  <span className="font-mono tabular-nums text-[var(--academy-gold)] shrink-0">
                    {MAX_ROOM_CAPACITY} seats
                  </span>
                </figcaption>
              </figure>
            </div>
          </div>
        </section>

        {/* SECTION 2: THREE PILLARS & SCHOLAR DESK ARTWORK */}
        <section
          id="philosophy"
          className="border-t border-[var(--academy-border-subtle)] bg-[var(--academy-recessed)]/70 py-14 lg:py-20"
        >
          <div className="w-full px-5 sm:px-8 lg:px-12 xl:px-16 2xl:px-20 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 xl:gap-16 items-center">
            <div className="lg:col-span-5">
              <figure className="rounded-2xl overflow-hidden border border-[var(--academy-border)] bg-[var(--academy-surface)] shadow-lg">
                <div className="aspect-[4/3] bg-[var(--academy-recessed)] overflow-hidden">
                  {!folioImgFailed ? (
                    <img
                      src={folioAstrolabeImg}
                      alt="Antique walnut desk holding an open parchment folio, brass armillary sphere, chalkboard, and warm golden neural filaments"
                      referrerPolicy="no-referrer"
                      onError={() => setFolioImgFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center p-6">
                      <OldenEraEmblem size={72} />
                    </div>
                  )}
                </div>
                <figcaption className="px-5 py-3 text-xs text-[var(--academy-ink-muted)] border-t border-[var(--academy-border-subtle)]">
                  Classical folio and brass optics bridged with luminous inquiry.
                </figcaption>
              </figure>
            </div>

            <div className="lg:col-span-7 space-y-6">
              <div className="space-y-2">
                <div className="text-[11px] font-semibold tracking-[0.18em] uppercase text-[var(--academy-gold)]">
                  Design Philosophy
                </div>
                <h2
                  className="text-2xl sm:text-3xl xl:text-4xl font-semibold text-[var(--academy-ink)] text-balance"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Heritage craftsmanship paired with intelligent reach.
                </h2>
              </div>

              <div className="divide-y divide-[var(--academy-border-subtle)] border-y border-[var(--academy-border-subtle)]">
                <div className="py-4 flex items-start gap-4">
                  <Sparkles className="w-5 h-5 text-[var(--academy-gold)] mt-0.5 shrink-0" />
                  <div>
                    <h3 className="text-base font-semibold text-[var(--academy-ink)]">
                      01 · AI-Powered Clarity
                    </h3>
                    <p className="text-sm text-[var(--academy-ink-muted)] mt-1 leading-relaxed">
                      Ask Velvet adapts to your role and screen without intruding on human teaching.
                    </p>
                  </div>
                </div>

                <div className="py-4 flex items-start gap-4">
                  <Globe2 className="w-5 h-5 text-[var(--academy-gold)] mt-0.5 shrink-0" />
                  <div>
                    <h3 className="text-base font-semibold text-[var(--academy-ink)]">
                      02 · Classrooms Beyond Borders
                    </h3>
                    <p className="text-sm text-[var(--academy-ink-muted)] mt-1 leading-relaxed">
                      Up to {MAX_STUDENT_CAPACITY} scholars per Main Hall with resilient peer links.
                    </p>
                  </div>
                </div>

                <div className="py-4 flex items-start gap-4">
                  <BookOpen className="w-5 h-5 text-[var(--academy-gold)] mt-0.5 shrink-0" />
                  <div>
                    <h3 className="text-base font-semibold text-[var(--academy-ink)]">
                      03 · Teach &amp; Learn in One Place
                    </h3>
                    <p className="text-sm text-[var(--academy-ink-muted)] mt-1 leading-relaxed">
                      Switch effortlessly between Host and Scholar across open or invited sessions.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2B: DETAILED ACADEMY PLATES GALLERY */}
        <section
          id="gallery"
          className="border-t border-[var(--academy-border-subtle)] w-full px-5 sm:px-8 lg:px-12 xl:px-16 2xl:px-20 py-14 lg:py-16 space-y-6"
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold tracking-[0.18em] uppercase text-[var(--academy-gold)]">
                Inside the Halls
              </div>
              <h2
                className="text-2xl sm:text-3xl xl:text-4xl font-semibold text-[var(--academy-ink)]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Built for calm, focused study
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-[var(--academy-ink-muted)] max-w-md">
              Every chamber pairs classical warmth with practical tools.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 xl:gap-8">
            {ACADEMY_GALLERY_PLATES.map((item) => {
              const failed = Boolean(failedGalleryIds[item.id]);
              return (
                <figure
                  key={item.id}
                  className="rounded-2xl overflow-hidden border border-[var(--academy-border)] bg-[var(--academy-surface)] shadow-md flex flex-col"
                >
                  <div className="relative aspect-[4/3] bg-[var(--academy-recessed)] overflow-hidden">
                    {!failed ? (
                      <img
                        src={item.src}
                        alt={item.alt}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedGalleryIds((prev) => ({ ...prev, [item.id]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center p-6">
                        <OldenEraEmblem size={64} />
                      </div>
                    )}
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/45 to-transparent" />
                  </div>
                  <figcaption className="p-5 border-t border-[var(--academy-border-subtle)] space-y-1.5 flex-1 flex flex-col justify-between">
                    <h3
                      className="text-base font-semibold text-[var(--academy-ink)]"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {item.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-[var(--academy-ink-muted)] leading-relaxed">
                      {item.caption}
                    </p>
                  </figcaption>
                </figure>
              );
            })}
          </div>
        </section>

        {/* SECTION 3: GLOBAL COMMUNITY & DUAL-ROLE REGISTRATION */}
        <section
          id="global-community"
          className="w-full px-5 sm:px-8 lg:px-12 xl:px-16 2xl:px-20 py-14 lg:py-20"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 xl:gap-16 items-start">
            {/* Who Olden Era Serves */}
            <div className="lg:col-span-6 space-y-6">
              <div className="space-y-2">
                <div className="text-[11px] font-semibold tracking-[0.18em] uppercase text-[var(--academy-gold)]">
                  For Every Scholar Worldwide
                </div>
                <h2
                  className="text-2xl sm:text-3xl xl:text-4xl font-semibold text-[var(--academy-ink)] text-balance"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Built for institutions, independent educators, and curious minds alike.
                </h2>
              </div>

              <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-x-8 divide-y sm:divide-y-0 border-t border-[var(--academy-border-subtle)] pt-2">
                {COMMUNITY_ROLES.map((item) => (
                  <li
                    key={item.title}
                    className="py-3.5 border-b border-[var(--academy-border-subtle)]"
                  >
                    <h3 className="text-sm font-semibold text-[var(--academy-ink)]">
                      {item.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-[var(--academy-ink-muted)] mt-1 leading-relaxed">
                      {item.detail}
                    </p>
                  </li>
                ))}
              </ul>
            </div>

            {/* Dual-Role Registration Card */}
            <div className="lg:col-span-6 rounded-2xl border border-[var(--academy-border)] bg-[var(--academy-surface)] p-6 sm:p-7 shadow-lg space-y-5">
              <div className="space-y-1">
                <div className="text-[11px] font-semibold tracking-[0.16em] uppercase text-[var(--academy-gold)]">
                  Scholar &amp; Educator Profile
                </div>
                <h2
                  className="text-xl sm:text-2xl font-semibold text-[var(--academy-ink)]"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Choose how you participate
                </h2>
                <p className="text-xs sm:text-sm text-[var(--academy-ink-muted)]">
                  Select a primary role or participate as both Teacher and Student. You can always
                  switch inside the lobby.
                </p>
              </div>

              <div className="space-y-3.5">
                <div>
                  <label
                    htmlFor="welcome-scholar-name"
                    className="block text-xs font-medium text-[var(--academy-ink-muted)] mb-1.5"
                  >
                    Full name or academic title
                  </label>
                  <input
                    id="welcome-scholar-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Dr. Elena Vance or Daniel Okafor"
                    maxLength={40}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--academy-recessed)] border border-[var(--academy-border-subtle)] text-sm text-[var(--academy-ink)] placeholder:text-[var(--academy-ink-muted)]/60 focus:outline-none focus:border-[var(--academy-gold)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="welcome-affiliation"
                    className="block text-xs font-medium text-[var(--academy-ink-muted)] mb-1.5"
                  >
                    City, institution, or field of study (optional)
                  </label>
                  <input
                    id="welcome-affiliation"
                    type="text"
                    value={affiliation}
                    onChange={(e) => setAffiliation(e.target.value)}
                    placeholder="e.g. Lagos · Independent Physics Tutor"
                    maxLength={60}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--academy-recessed)] border border-[var(--academy-border-subtle)] text-sm text-[var(--academy-ink)] placeholder:text-[var(--academy-ink-muted)]/60 focus:outline-none focus:border-[var(--academy-gold)]"
                  />
                </div>

                <div>
                  <span className="block text-xs font-medium text-[var(--academy-ink-muted)] mb-1.5">
                    Participation role
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        {
                          id: 'student',
                          label: 'Student',
                          sub: 'Discover halls · no code issued',
                          icon: GraduationCap,
                        },
                        {
                          id: 'professor',
                          label: 'Teacher / Host',
                          sub: 'Issue codes & open halls',
                          icon: Shield,
                        },
                        {
                          id: 'both',
                          label: 'Both Roles',
                          sub: 'Teach & study',
                          icon: Users,
                        },
                      ] as const
                    ).map((option) => {
                      const Icon = option.icon;
                      const active = rolePreference === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => {
                            playMechanicalClick('on');
                            setRolePreference(option.id);
                          }}
                          className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--academy-burgundy-soft)] border-[var(--academy-gold)] text-[var(--academy-ink)]'
                              : 'bg-[var(--academy-recessed)] border-[var(--academy-border-subtle)] text-[var(--academy-ink-muted)] hover:border-[var(--academy-border)]'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--academy-ink)]">
                            <Icon className="w-3.5 h-3.5 text-[var(--academy-gold)] shrink-0" />
                            <span>{option.label}</span>
                          </div>
                          <div className="text-[11px] text-[var(--academy-ink-muted)] mt-0.5">
                            {option.sub}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="pt-1 flex flex-wrap gap-2.5">
                {rolePreference === 'both' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleEnter('professor')}
                      className="flex-1 min-h-[46px] px-4 rounded-xl bg-[var(--academy-gold)] hover:bg-[var(--academy-gold-hover)] text-[var(--academy-gold-contrast)] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <span>Enter the Academy as Teacher</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleEnter('student')}
                      className="flex-1 min-h-[46px] px-4 rounded-xl bg-[var(--academy-burgundy)] hover:opacity-95 text-[#f6efe0] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <span>Enter as Student</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleEnter()}
                    className="w-full min-h-[48px] px-5 rounded-xl bg-[var(--academy-gold)] hover:bg-[var(--academy-gold-hover)] text-[var(--academy-gold-contrast)] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <span>Enter the Academy</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 4: OPEN MAIN HALLS DISCOVERY & INVITATION ENTRY */}
        <section
          id="open-halls"
          className="border-t border-[var(--academy-border-subtle)] bg-[var(--academy-recessed)]/70 py-14 lg:py-16"
        >
          <div className="w-full px-5 sm:px-8 lg:px-12 xl:px-16 2xl:px-20 space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold tracking-[0.18em] uppercase text-[var(--academy-gold)]">
                  Live Learning Opportunities
                </div>
                <h2
                  className="text-2xl sm:text-3xl xl:text-4xl font-semibold text-[var(--academy-ink)]"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Open Main Halls
                </h2>
                <p className="text-sm text-[var(--academy-ink-muted)]">
                  Students can step straight into any Open Main Hall below without needing a code,
                  or enter an active invitation code issued by a professor.
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  void loadOpenHalls();
                }}
                className="min-h-[38px] px-3.5 rounded-xl bg-[var(--academy-surface)] border border-[var(--academy-border)] hover:border-[var(--academy-gold)] text-xs font-medium text-[var(--academy-ink)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${hallsLoading ? 'animate-spin' : ''}`} />
                <span>Refresh Halls</span>
              </button>
            </div>

            {publicHalls.length === 0 ? (
              <div className="rounded-2xl border border-[var(--academy-border-subtle)] bg-[var(--academy-surface)] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-sm font-medium text-[var(--academy-ink)]">
                    No open public Main Halls are currently in session.
                  </p>
                  <p className="text-xs text-[var(--academy-ink-muted)]">
                    Only professors can generate codes and open new Main Halls. Ask your professor
                    for an active code or launch a hall as a Teacher.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleEnter('professor')}
                  className="min-h-[42px] px-4 rounded-xl bg-[var(--academy-gold)] hover:bg-[var(--academy-gold-hover)] text-[var(--academy-gold-contrast)] text-xs font-semibold whitespace-nowrap cursor-pointer shrink-0"
                >
                  Open the First Main Hall
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-5">
                {publicHalls.map((hall) => (
                  <div
                    key={hall.roomCode}
                    className="rounded-2xl border border-[var(--academy-border)] bg-[var(--academy-surface)] p-5 flex flex-col justify-between gap-4 shadow-sm"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs text-[var(--academy-gold)]">
                        <span className="uppercase tracking-[0.12em] font-semibold text-[10px]">
                          Open Main Hall
                        </span>
                        <span className="font-mono tabular-nums">
                          {hall.participantCount} / {hall.maxCapacity} seats
                        </span>
                      </div>
                      <h3
                        className="text-lg font-semibold text-[var(--academy-ink)] leading-snug"
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        {hall.title}
                      </h3>
                      <p className="text-xs text-[var(--academy-ink-muted)]">
                        Led by <strong className="text-[var(--academy-ink)]">{hall.hostName}</strong>
                        {hall.hostAffiliation ? ` · ${hall.hostAffiliation}` : ''}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleEnter('student', hall.roomCode, hall.title)}
                      className="w-full min-h-[42px] px-4 rounded-xl bg-[var(--academy-gold)] hover:bg-[var(--academy-gold-hover)] text-[var(--academy-gold-contrast)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <span>Join Main Hall</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Quick Invitation Code Form (For codes shared by professors) */}
            <form
              onSubmit={handleInviteJoinSubmit}
              className="rounded-2xl border border-[var(--academy-border-subtle)] bg-[var(--academy-surface)] p-5 sm:p-6 space-y-2.5"
            >
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <div className="flex-1 relative">
                  <label htmlFor="welcome-invite-code" className="sr-only">
                    Professor invitation code or link
                  </label>
                  <input
                    id="welcome-invite-code"
                    type="text"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(normalizeRoomCodeInput(e.target.value))}
                    placeholder="Paste professor's code or room link (e.g. oak-742b)"
                    maxLength={256}
                    className="w-full min-h-[44px] px-3.5 pr-16 rounded-xl bg-[var(--academy-recessed)] border border-[var(--academy-border-subtle)] text-sm font-mono text-[var(--academy-ink)] placeholder:text-[var(--academy-ink-muted)]/65 focus:outline-none focus:border-[var(--academy-gold)]"
                  />
                  {inviteCode && (
                    <button
                      type="button"
                      onClick={() => setInviteCode('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-medium text-[var(--academy-ink-muted)] hover:text-[var(--academy-ink)] cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  className="min-h-[44px] px-5 rounded-xl bg-[var(--academy-burgundy)] hover:opacity-95 text-[#f6efe0] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <span>Enter Professor&apos;s Hall</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
              {invitePreview && (
                <div className="text-xs flex flex-wrap items-center gap-2 text-[var(--academy-ink-muted)]">
                  {invitePreview.exists && invitePreview.hasHost ? (
                    <span>
                      Verified Hall: <strong className="text-[var(--academy-ink)]">{invitePreview.title ?? 'Main Hall'}</strong>
                      {invitePreview.hostName ? ` · Led by ${invitePreview.hostName}` : ''} ·{' '}
                      <span className="font-mono text-[var(--academy-gold)]">{invitePreview.code}</span> ·{' '}
                      {invitePreview.participantCount} / {MAX_ROOM_CAPACITY} seats
                    </span>
                  ) : invitePreview.exists && invitePreview.reservedByProfessor ? (
                    <span className="text-[var(--academy-gold)]">
                      Reserved by Professor{invitePreview.hostName ? ` (${invitePreview.hostName})` : ''} ·{' '}
                      <span className="font-mono">{invitePreview.code}</span>. You can step into the waiting foyer now and join automatically when opened.
                    </span>
                  ) : (
                    <span className="text-[var(--danger-text)]">
                      No active professor found for code <span className="font-mono">{invitePreview.code}</span>. Ask your professor to copy or open the hall code first.
                    </span>
                  )}
                </div>
              )}
            </form>
          </div>
        </section>
        {/* SECTION 5: GRATITUDE & ONGOING EVOLUTION */}
        <section
          id="gratitude"
          className="border-t border-[var(--academy-border-subtle)] w-full px-5 sm:px-8 lg:px-12 xl:px-16 2xl:px-20 py-12 lg:py-14"
        >
          <div className="rounded-2xl border border-[var(--academy-border)] bg-[var(--academy-surface)] p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6 shadow-sm">
            <div className="space-y-2.5 flex-1">
              <div className="text-[11px] font-semibold tracking-[0.18em] uppercase text-[var(--academy-gold)]">
                With Gratitude · An Ongoing Project
              </div>
              <h2
                className="text-xl sm:text-2xl font-semibold text-[var(--academy-ink)]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Built together with friends and a fleet of AI agents.
              </h2>
              <p className="text-sm text-[var(--academy-ink-muted)] leading-relaxed">
                Deepest thanks to all of my friends and to the fleet of AI agents whose support,
                ideas, testing, and tireless engineering made Olden Era work. Olden Era is an
                ongoing project crafted in the open, and it can be adjusted, expanded, and improved
                at any time as our community grows.
              </p>
            </div>
            <div className="shrink-0">
              <OldenEraEmblem size={64} className="opacity-90" />
            </div>
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t border-[var(--academy-border-subtle)] py-6 px-5 sm:px-8 lg:px-12 xl:px-16 2xl:px-20">
        <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[var(--academy-ink-muted)] text-center sm:text-left">
          <span>Olden Era · Where AI Meets the Art of Learning</span>
          <span>
            Find me on WhatsApp on{' '}
            <a
              href="https://wa.me/254729229867"
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono font-semibold text-[var(--academy-gold)] hover:underline"
            >
              0729229867
            </a>
          </span>
          <span>Encrypted Main Halls · Up to {MAX_STUDENT_CAPACITY} scholars worldwide</span>
        </div>
      </footer>

      <AskVelvetWidget
        context={{
          view: 'welcome',
          activeSurface: 'default',
          role: rolePreference,
          isHost: false,
          isCohost: false,
          isPracticeMode: false,
          maxCapacity: MAX_ROOM_CAPACITY,
          themeMode: theme,
        }}
      />
    </div>
  );
};
