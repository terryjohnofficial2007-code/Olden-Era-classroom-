import { useCallback, useEffect, useState } from 'react';
import { ClassroomView } from './components/ClassroomView';
import { Lobby } from './components/Lobby';
import { SecurityGate } from './components/SecurityGate';
import { ThemeMode } from './components/ThemeToggle';
import { ScholarRolePreference, WelcomePage } from './components/WelcomePage';
import { CameraFilterId, ClassroomRole } from './types/classroom';
import { playMechanicalClick } from './utils/sound';

interface ActiveSessionConfig {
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
}

interface StoredScholarProfile {
  name: string;
  affiliation: string;
  rolePreference: ScholarRolePreference;
}

const THEME_STORAGE_KEY = 'olden-era-theme';
const PROFILE_STORAGE_KEY = 'olden-era-scholar-profile';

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
  return params.get('room')?.trim().toLowerCase() ?? '';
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
    };
  } catch {
    return fallback;
  }
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [verificationToken, setVerificationToken] = useState<string | null>(null);
  const [hasEnteredAcademy, setHasEnteredAcademy] = useState(false);
  const [sessionConfig, setSessionConfig] = useState<ActiveSessionConfig | null>(null);

  const [storedProfile] = useState<StoredScholarProfile>(getStoredProfile);
  const [lastName, setLastName] = useState(storedProfile.name);
  const [lastAffiliation, setLastAffiliation] = useState(storedProfile.affiliation);
  const [rolePreference, setRolePreference] = useState<ScholarRolePreference>(
    storedProfile.rolePreference,
  );
  const [lastRoomCode, setLastRoomCode] = useState(getInitialRoomFromUrl);
  const [selectedHallTitle, setSelectedHallTitle] = useState<string | undefined>(undefined);
  const [lastRole, setLastRole] = useState<ClassroomRole>(() =>
    getInitialRoomFromUrl()
      ? 'student'
      : storedProfile.rolePreference === 'professor'
      ? 'professor'
      : 'student',
  );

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
    try {
      window.localStorage.setItem(
        PROFILE_STORAGE_KEY,
        JSON.stringify({
          name: lastName,
          affiliation: lastAffiliation,
          rolePreference,
        }),
      );
    } catch {
      // Ignore storage errors
    }
  }, [lastName, lastAffiliation, rolePreference]);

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
    if (config.entryRole === 'student' && config.roomCode) {
      setLastRoomCode(config.roomCode);
    } else if (config.entryRole === 'professor' && !getInitialRoomFromUrl()) {
      setLastRoomCode('');
    }
    setHasEnteredAcademy(true);
  };

  const handleJoin = (config: ActiveSessionConfig) => {
    setLastName(config.name);
    setLastRoomCode(config.roomCode);
    setLastRole(config.role);
    if (config.hostAffiliation !== undefined) {
      setLastAffiliation(config.hostAffiliation);
    }
    if (typeof window !== 'undefined') {
      const nextUrl =
        config.role === 'professor'
          ? `${window.location.pathname}?room=${encodeURIComponent(config.roomCode)}`
          : window.location.pathname;
      window.history.replaceState(null, '', nextUrl);
    }
    setSessionConfig(config);
  };

  const handleLeave = () => {
    if (sessionConfig?.rawStream) {
      sessionConfig.rawStream.getTracks().forEach((t) => t.stop());
    }
    setSessionConfig(null);
  };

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
        theme={theme}
        onToggleTheme={toggleTheme}
        onEnterAcademy={handleEnterAcademy}
      />
    );
  }

  if (!sessionConfig) {
    return (
      <Lobby
        initialName={lastName}
        initialAffiliation={lastAffiliation}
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
        onJoin={handleJoin}
      />
    );
  }

  return (
    <ClassroomView
      roomCode={sessionConfig.roomCode}
      userName={sessionConfig.name}
      role={sessionConfig.role}
      hallTitle={sessionConfig.hallTitle}
      isPublic={sessionConfig.isPublic}
      hostAffiliation={sessionConfig.hostAffiliation}
      initialMicOn={sessionConfig.micOn}
      initialCamOn={sessionConfig.camOn}
      initialFilter={sessionConfig.filter}
      rawStream={sessionConfig.rawStream}
      verificationToken={verificationToken}
      theme={theme}
      onToggleTheme={toggleTheme}
      onVerificationExpired={() => {
        if (sessionConfig?.rawStream) {
          sessionConfig.rawStream.getTracks().forEach((t) => t.stop());
        }
        setSessionConfig(null);
        setVerificationToken(null);
      }}
      onLeave={handleLeave}
    />
  );
}
