import React, { useEffect, useRef } from 'react';

interface RemotePeerAudioProps {
  stream: MediaStream;
}

const RemotePeerAudio: React.FC<RemotePeerAudioProps> = ({ stream }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const trackSignature = stream
    .getAudioTracks()
    .map((t) => `${t.id}:${t.readyState}`)
    .join(',');

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;

    const hasAudio = stream.getAudioTracks().some((t) => t.readyState === 'live');
    if (!hasAudio) {
      el.srcObject = null;
      return;
    }

    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }

    let cleanupRetry: (() => void) | null = null;
    const tryPlay = () => {
      el.play().catch(() => {
        if (cleanupRetry) return;
        const retry = () => {
          el.play()
            .then(() => {
              cleanupRetry?.();
              cleanupRetry = null;
            })
            .catch(() => {});
        };
        window.addEventListener('pointerdown', retry, { passive: true });
        window.addEventListener('keydown', retry, { passive: true });
        cleanupRetry = () => {
          window.removeEventListener('pointerdown', retry);
          window.removeEventListener('keydown', retry);
        };
      });
    };

    tryPlay();

    return () => {
      cleanupRetry?.();
      cleanupRetry = null;
    };
  }, [stream, trackSignature]);

  return <audio ref={audioRef} autoPlay playsInline />;
};

interface RemoteAudioSinkProps {
  remoteStreams: Map<string, MediaStream>;
}

export const RemoteAudioSink: React.FC<RemoteAudioSinkProps> = ({ remoteStreams }) => {
  return (
    <div aria-hidden="true" className="hidden">
      {Array.from(remoteStreams.entries()).map(([peerId, stream]) => (
        <RemotePeerAudio key={peerId} stream={stream} />
      ))}
    </div>
  );
};
