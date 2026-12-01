import { useState } from 'react';
import { ClassroomView } from './components/ClassroomView';
import { Lobby } from './components/Lobby';
import { SecurityGate } from './components/SecurityGate';
import { CameraFilterId } from './types/classroom';

interface ActiveSessionConfig {
  name: string;
  roomCode: string;
  micOn: boolean;
  camOn: boolean;
  filter: CameraFilterId;
  rawStream: MediaStream | null;
}

function getInitialRoomFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return params.get('room')?.trim().toLowerCase() ?? '';
}

export default function App() {
  const [verificationToken, setVerificationToken] = useState<string | null>(null);
  const [sessionConfig, setSessionConfig] = useState<ActiveSessionConfig | null>(null);
  const [lastName, setLastName] = useState('');
  const [lastRoomCode, setLastRoomCode] = useState(getInitialRoomFromUrl);

  const handleJoin = (config: ActiveSessionConfig) => {
    setLastName(config.name);
    setLastRoomCode(config.roomCode);
    if (typeof window !== 'undefined') {
      const nextUrl = `${window.location.pathname}?room=${encodeURIComponent(config.roomCode)}`;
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
    return <SecurityGate onVerified={setVerificationToken} />;
  }

  if (!sessionConfig) {
    return (
      <Lobby
        initialName={lastName}
        initialRoomCode={lastRoomCode}
        onJoin={handleJoin}
      />
    );
  }

  return (
    <ClassroomView
      roomCode={sessionConfig.roomCode}
      userName={sessionConfig.name}
      initialMicOn={sessionConfig.micOn}
      initialCamOn={sessionConfig.camOn}
      initialFilter={sessionConfig.filter}
      rawStream={sessionConfig.rawStream}
      verificationToken={verificationToken}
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
