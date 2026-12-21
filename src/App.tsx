import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Lobby } from './components/Lobby';
import { SecurityGate } from './components/SecurityGate';
import { StudentAttendanceForm } from './components/StudentAttendanceForm';
import { ThemeMode } from './components/ThemeToggle';
import { ScholarRolePreference, WelcomePage } from './components/WelcomePage';
import { usePerformanceProfile } from './hooks/usePerformanceProfile';
import {
  AudioProcessingPreferences,
  CameraFilterId,
  ClassroomRole,
  VideoQualityPreset,
} from './types/classroom';
import { DEFAULT_AUDIO_PREFERENCES } from './utils/media';
import { sanitizeAvatarDataUrl } from './utils/avatar';
import { extractRoomCode } from './utils/rooms';
import { saveVisitedHallLocal } from './utils/savedHalls';
import { playMechanicalClick } from './utils/sound';

const LazyClassroomView = lazy(() =>
  import('./components/ClassroomView').then((mod) => ({ default: mod.ClassroomView })),
);

interface ActiveSessionConfig {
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
}

interface StoredScholarProfile {
  name: string;
  affiliation: string;
  rolePreference: ScholarRolePreference;
  avatarUrl?: string | null;
}

const THEME_STORAGE_KEY = 'olden-era-theme';
const PROFILE_STORAGE_KEY = 'olden-era-scholar-profile';
const VIDEO_QUALITY_STORAGE_KEY = 'olden-era-video-quality';
const AUDIO_PREFS_STORAGE_KEY = 'olden-era-audio-prefs';
const ACTIVE_HALL_RESUME_KEY = 'olden-era-active-hall';

export interface ActiveHallResumeInfo {
  name: string;
  roomCode: string;
  role: ClassroomRole;
  hallTitle?: string;
  hostAffiliation?: string;
  savedAt: number;
}

function getStoredActiveHall(): ActiveHallResumeInfo | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(ACTIVE_HALL_RESUME_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveHallResumeInfo>;
    if (
      typeof parsed.roomCode === 'string' &&
      typeof parsed.name === 'string' &&
      (parsed.role === 'professor' || parsed.role === 'student') &&
      typeof parsed.savedAt === 'number' &&
      Date.now() - parsed.savedAt < 4 * 60 * 60 * 1000
    ) {
      return {
        name: parsed.name,
        roomCode: parsed.roomCode,
        role: parsed.role,
        hallTitle: typeof parsed.hallTitle === 'string' ? parsed.hallTitle : undefined,
        hostAffiliation:
          typeof parsed.hostAffiliation === 'string' ? parsed.hostAffiliation : undefined,
        savedAt: parsed.savedAt,
      };
    }
  } catch {
    // Ignore storage issues
  }
  return null;
}

function clearStoredActiveHall(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(ACTIVE_HALL_RESUME_KEY);
  } catch {
    // Ignore
  }
}

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'dark';
}

function getInitialRoomFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return extractRoomCode(params.get('room') ?? '');
}

function getInitialAttendanceIdFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('attendance')?.trim() ?? '';
  return /^[a-zA-Z0-9_-]{4,64}$/.test(raw) ? raw : null;
}

function getInitialVideoQuality(): VideoQualityPreset {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(VIDEO_QUALITY_STORAGE_KEY);
    if (raw === 'auto' || raw === '480p' || raw === '720p' || raw === '1080p') {
      return raw;
    }
  } catch {
    // Ignore storage issues
  }
  return 'auto';
}

function getInitialAudioPrefs(): AudioProcessingPreferences {
  if (typeof window === 'undefined') return DEFAULT_AUDIO_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(AUDIO_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_AUDIO_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<AudioProcessingPreferences>;
    return {
      inputDeviceId: typeof parsed.inputDeviceId === 'string' ? parsed.inputDeviceId : '',
      outputDeviceId: typeof parsed.outputDeviceId === 'string' ? parsed.outputDeviceId : '',
      echoCancellation:
        typeof parsed.echoCancellation === 'boolean' ? parsed.echoCancellation : true,
      noiseSuppression:
        typeof parsed.noiseSuppression === 'boolean' ? parsed.noiseSuppression : true,
      autoGainControl:
        typeof parsed.autoGainControl === 'boolean' ? parsed.autoGainControl : true,
      naturalVoiceMode: Boolean(parsed.naturalVoiceMode),
    };
  } catch {
    return DEFAULT_AUDIO_PREFERENCES;
  }
}

function getStoredProfile(): StoredScholarProfile {
  const fallback: StoredScholarProfile = {
    name: '',
    affiliation: '',
    rolePreference: getInitialRoomFromUrl() ? 'student' : 'both',
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredScholarProfile>;
    const rolePref: ScholarRolePreference =
      parsed.rolePreference === 'student' ||
      parsed.rolePreference === 'professor' ||
      parsed.rolePreference === 'both'
        ? parsed.rolePreference
        : fallback.rolePreference;
    return {
      name: typeof parsed.name === 'string' ? parsed.name : '',
      affiliation: typeof parsed.affiliation === 'string' ? parsed.affiliation : '',
      rolePreference: rolePref,
      avatarUrl: sanitizeAvatarDataUrl(parsed.avatarUrl),
    };
  } catch {
    return fallback;
  }
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [attendanceSessionId, setAttendanceSessionId] = useState<string | null>(
    getInitialAttendanceIdFromUrl,
  );
  const [verificationToken, setVerificationToken] = useState<string | null>(null);
  const [hasEnteredAcademy, setHasEnteredAcademy] = useState(false);
  const [sessionConfig, setSessionConfig] = useState<ActiveSessionConfig | null>(null);

  const [storedResumeHall, setStoredResumeHall] = useState<ActiveHallResumeInfo | null>(
    getStoredActiveHall,
  );
  const [storedProfile] = useState<StoredScholarProfile>(getStoredProfile);
  const [lastName, setLastName] = useState(() => storedResumeHall?.name || storedProfile.name);
  const [lastAffiliation, setLastAffiliation] = useState(
    () => storedResumeHall?.hostAffiliation ?? storedProfile.affiliation,
  );
  const [lastAvatarUrl, setLastAvatarUrl] = useState<string | null>(
    () => storedProfile.avatarUrl ?? null,
  );
  const [rolePreference, setRolePreference] = useState<ScholarRolePreference>(
    storedProfile.rolePreference,
  );
  const [lastRoomCode, setLastRoomCode] = useState(
    () => getInitialRoomFromUrl() || storedResumeHall?.roomCode || '',
  );
  const [selectedHallTitle, setSelectedHallTitle] = useState<string | undefined>(
    () => storedResumeHall?.hallTitle,
  );
  const [lastRole, setLastRole] = useState<ClassroomRole>(() =>
    getInitialRoomFromUrl()
      ? 'student'
      : storedResumeHall?.role
      ? storedResumeHall.role
      : storedProfile.rolePreference === 'professor'
      ? 'professor'
      : 'student',
  );

  const [audioPrefs, setAudioPrefs] = useState<AudioProcessingPreferences>(getInitialAudioPrefs);
  const [videoQuality, setVideoQuality] = useState<VideoQualityPreset>(getInitialVideoQuality);
  const [audioOnlyMode, setAudioOnlyMode] = useState(false);
  const [liveTelemetry, setLiveTelemetry] = useState<{
    rttMs: number | null;
    packetLossPct: number | null;
  }>({ rttMs: null, packetLossPct: null });

  const perf = usePerformanceProfile(liveTelemetry);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.theme = theme;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'light' ? '#f5f5f3' : '#131417');
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.performance = perf.effectiveProfile;
  }, [perf.effectiveProfile]);

  useEffect(() => {
    try {
      window.localStorage.setItem(VIDEO_QUALITY_STORAGE_KEY, videoQuality);
    } catch {
      // Ignore storage errors
    }
  }, [videoQuality]);

  useEffect(() => {
    try {
      window.localStorage.setItem(AUDIO_PREFS_STORAGE_KEY, JSON.stringify(audioPrefs));
    } catch {
      // Ignore storage errors
    }
  }, [audioPrefs]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        PROFILE_STORAGE_KEY,
        JSON.stringify({
          name: lastName,
          affiliation: lastAffiliation,
          rolePreference,
          avatarUrl: lastAvatarUrl ?? undefined,
        }),
      );
    } catch {
      // Ignore storage errors
    }
  }, [lastName, lastAffiliation, rolePreference, lastAvatarUrl]);

  const handleChangeAvatarUrl = useCallback((nextAvatar: string | null) => {
    const clean = sanitizeAvatarDataUrl(nextAvatar);
    setLastAvatarUrl(clean);
    setSessionConfig((prev) => (prev ? { ...prev, avatarUrl: clean } : prev));
  }, []);

  const toggleTheme = useCallback(() => {
    playMechanicalClick('on');
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleEnterAcademy = (config: {
    name: string;
    affiliation: string;
    rolePreference: ScholarRolePreference;
    entryRole: ClassroomRole;
    roomCode?: string;
    selectedHallTitle?: string;
  }) => {
    if (config.name) setLastName(config.name);
    setLastAffiliation(config.affiliation);
    setRolePreference(config.rolePreference);
    setLastRole(config.entryRole);
    setSelectedHallTitle(config.selectedHallTitle);
    if (config.entryRole === 'student') {
      setLastRoomCode(config.roomCode ? extractRoomCode(config.roomCode) : '');
    } else if (!getInitialRoomFromUrl()) {
      setLastRoomCode('');
    }
    setHasEnteredAcademy(true);
  };

  const handleJoin = (config: ActiveSessionConfig) => {
    setLastName(config.name);
    if (!config.practiceMode) {
      setLastRoomCode(config.roomCode);
      try {
        const resumeInfo: ActiveHallResumeInfo = {
          name: config.name,
          roomCode: config.roomCode,
          role: config.role,
          hallTitle: config.hallTitle,
          hostAffiliation: config.hostAffiliation,
          savedAt: Date.now(),
        };
        window.sessionStorage.setItem(ACTIVE_HALL_RESUME_KEY, JSON.stringify(resumeInfo));
        setStoredResumeHall(resumeInfo);
      } catch {
        // Ignore storage errors
      }
      saveVisitedHallLocal({
        roomCode: config.roomCode,
        title: config.hallTitle || `Main Hall ${config.roomCode}`,
        hostName: config.role === 'professor' ? config.name : '',
        role: config.role,
      });
    }
    setLastRole(config.role);
    if (config.hostAffiliation !== undefined) {
      setLastAffiliation(config.hostAffiliation);
    }
    if (config.avatarUrl !== undefined) {
      setLastAvatarUrl(sanitizeAvatarDataUrl(config.avatarUrl));
    }
    if (typeof window !== 'undefined') {
      const nextUrl =
        config.role === 'professor' && !config.practiceMode
          ? `${window.location.pathname}?room=${encodeURIComponent(config.roomCode)}`
          : window.location.pathname;
      window.history.replaceState(null, '', nextUrl);
    }
    setLiveTelemetry({ rttMs: null, packetLossPct: null });
    setSessionConfig(config);
  };

  const handleLeave = () => {
    if (sessionConfig?.rawStream) {
      sessionConfig.rawStream.getTracks().forEach((t) => t.stop());
    }
    clearStoredActiveHall();
    setStoredResumeHall(null);
    setSelectedHallTitle(undefined);
    setLastRoomCode('');
    if (typeof window !== 'undefined' && window.location.search) {
      window.history.replaceState(null, '', window.location.pathname);
    }
    setLiveTelemetry({ rttMs: null, packetLossPct: null });
    setSessionConfig(null);
  };

  if (attendanceSessionId && !sessionConfig) {
    return (
      <StudentAttendanceForm
        sessionId={attendanceSessionId}
        onEnterClassroom={(targetRoom) => {
          const cleanRoom = extractRoomCode(targetRoom || '');
          if (cleanRoom) {
            setLastRoomCode(cleanRoom);
            setLastRole('student');
          }
          if (typeof window !== 'undefined') {
            const nextUrl = cleanRoom
              ? `${window.location.pathname}?room=${encodeURIComponent(cleanRoom)}`
              : window.location.pathname;
            window.history.replaceState(null, '', nextUrl);
          }
          setAttendanceSessionId(null);
        }}
      />
    );
  }

  if (!verificationToken) {
    return (
      <SecurityGate
        onVerified={setVerificationToken}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  if (!hasEnteredAcademy && !sessionConfig) {
    return (
      <WelcomePage
        initialName={lastName}
        initialAffiliation={lastAffiliation}
        initialRolePreference={rolePreference}
        initialRoomCode={lastRoomCode}
        resumeHall={storedResumeHall}
        onDismissResume={() => {
          clearStoredActiveHall();
          setStoredResumeHall(null);
        }}
        theme={theme}
        onToggleTheme={toggleTheme}
        onEnterAcademy={handleEnterAcademy}
      />
    );
  }

  if (!sessionConfig) {
    return (
      <Lobby
        verificationToken={verificationToken}
        initialName={lastName}
        initialAffiliation={lastAffiliation}
        initialAvatarUrl={lastAvatarUrl}
        onChangeAvatarUrl={handleChangeAvatarUrl}
        initialRoomCode={lastRoomCode}
        initialSelectedHallTitle={selectedHallTitle}
        initialRole={lastRole}
        rolePreference={rolePreference}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenWelcome={() => {
          playMechanicalClick('off');
          setHasEnteredAcademy(false);
        }}
        audioPrefs={audioPrefs}
        onChangeAudioPrefs={setAudioPrefs}
        videoQuality={videoQuality}
        onChangeVideoQuality={setVideoQuality}
        audioOnlyMode={audioOnlyMode}
        onToggleAudioOnlyMode={setAudioOnlyMode}
        performancePreference={perf.preference}
        detectedProfile={perf.detectedProfile}
        effectiveProfile={perf.effectiveProfile}
        onChangePerformancePreference={perf.setPreference}
        networkTelemetry={perf.networkTelemetry}
        hardwareInfo={perf.hardware}
        maxVideoFps={perf.caps.maxVideoFps}
        maxFilterFps={perf.caps.maxFilterFps}
        onJoin={handleJoin}
      />
    );
  }

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-6">
          <div className="text-center space-y-2">
            <p
              className="text-xl font-semibold text-[var(--text-primary)]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Opening Main Hall…
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              Preparing encrypted audio, video, captions, and blackboard.
            </p>
          </div>
        </div>
      }
    >
      <LazyClassroomView
        roomCode={sessionConfig.roomCode}
        userName={sessionConfig.name}
        role={sessionConfig.role}
        practiceMode={Boolean(sessionConfig.practiceMode)}
        hallTitle={sessionConfig.hallTitle}
        isPublic={sessionConfig.isPublic}
        hostAffiliation={sessionConfig.hostAffiliation}
        initialMicOn={sessionConfig.micOn}
        initialCamOn={sessionConfig.camOn}
        initialFilter={sessionConfig.filter}
        initialAvatarUrl={sessionConfig.avatarUrl ?? lastAvatarUrl}
        onChangeAvatarUrl={handleChangeAvatarUrl}
        rawStream={sessionConfig.rawStream}
        verificationToken={verificationToken}
        theme={theme}
        onToggleTheme={toggleTheme}
        audioPrefs={audioPrefs}
        onChangeAudioPrefs={setAudioPrefs}
        videoQuality={videoQuality}
        onChangeVideoQuality={setVideoQuality}
        audioOnlyMode={audioOnlyMode}
        onToggleAudioOnlyMode={setAudioOnlyMode}
        performancePreference={perf.preference}
        detectedProfile={perf.detectedProfile}
        effectiveProfile={perf.effectiveProfile}
        onChangePerformancePreference={perf.setPreference}
        networkTelemetry={perf.networkTelemetry}
        hardwareInfo={perf.hardware}
        perfCaps={perf.caps}
        onNetworkTelemetryUpdate={setLiveTelemetry}
        onVerificationExpired={() => {
          if (sessionConfig?.rawStream) {
            sessionConfig.rawStream.getTracks().forEach((t) => t.stop());
          }
          setSessionConfig(null);
          setVerificationToken(null);
        }}
        onSessionTerminated={() => {
          clearStoredActiveHall();
          setStoredResumeHall(null);
          setSelectedHallTitle(undefined);
          setLastRoomCode('');
        }}
        onLeave={handleLeave}
      />
    </Suspense>
  );
}
