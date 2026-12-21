import React, { useEffect, useRef } from 'react';

interface RemotePeerAudioProps {
  stream: MediaStream;
  outputDeviceId?: string;
  speakerMuted?: boolean;
}

const RemotePeerAudio: React.FC<RemotePeerAudioProps> = ({
  stream,
  outputDeviceId,
  speakerMuted = false,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const speakerMutedRef = useRef(speakerMuted);
  speakerMutedRef.current = speakerMuted;

  const trackSignature = stream
    .getAudioTracks()
    .map((t) => `${t.id}:${t.readyState}:${t.enabled}`)
    .join(',');

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.muted = speakerMuted;
    if (!speakerMuted && el.paused && el.srcObject) {
      el.play().catch(() => {});
    }
  }, [speakerMuted]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;

    const liveAudioTracks = stream.getAudioTracks().filter((t) => t.readyState === 'live');
    if (liveAudioTracks.length === 0) {
      el.srcObject = null;
      return;
    }

    // Deduplicate to a single live audio track stream so audio never doubles up
    const dedupedStream =
      stream.getAudioTracks().length === 1 && stream.getVideoTracks().length === 0
        ? stream
        : new MediaStream([liveAudioTracks[0]]);

    el.srcObject = dedupedStream;
    el.muted = speakerMutedRef.current;

    const sinkEl = el as HTMLAudioElement & {
      setSinkId?: (sinkId: string) => Promise<void>;
    };
    if (
      outputDeviceId &&
      outputDeviceId !== 'default' &&
      typeof sinkEl.setSinkId === 'function'
    ) {
      sinkEl.setSinkId(outputDeviceId).catch(() => {
        // Fallback to default browser speaker cleanly if device vanished
      });
    }

    let cleanupRetry: (() => void) | null = null;
    const tryPlay = () => {
      if (!el.srcObject) return;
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

    const resumeAfterInterruption = () => {
      if (document.visibilityState === 'visible' && el.paused && el.srcObject && !speakerMutedRef.current) {
        tryPlay();
      }
    };

    const handleUnexpectedPause = () => {
      // If OS audio focus / app switch briefly paused playback, retry cleanly when permitted
      if (el.srcObject && !speakerMutedRef.current) {
        window.setTimeout(() => {
          if (el.paused && el.srcObject && !speakerMutedRef.current) {
            tryPlay();
          }
        }, 250);
      }
    };

    const primaryAudioTrack = liveAudioTracks[0];
    const handleTrackUnmute = () => {
      if (el.paused && el.srcObject && !speakerMutedRef.current) {
        tryPlay();
      }
    };

    tryPlay();
    primaryAudioTrack?.addEventListener('unmute', handleTrackUnmute);
    document.addEventListener('visibilitychange', resumeAfterInterruption);
    window.addEventListener('focus', resumeAfterInterruption);
    window.addEventListener('pageshow', resumeAfterInterruption);
    el.addEventListener('pause', handleUnexpectedPause);

    return () => {
      primaryAudioTrack?.removeEventListener('unmute', handleTrackUnmute);
      document.removeEventListener('visibilitychange', resumeAfterInterruption);
      window.removeEventListener('focus', resumeAfterInterruption);
      window.removeEventListener('pageshow', resumeAfterInterruption);
      el.removeEventListener('pause', handleUnexpectedPause);
      cleanupRetry?.();
      cleanupRetry = null;
    };
  }, [stream, trackSignature, outputDeviceId]);

  return <audio ref={audioRef} autoPlay playsInline />;
};

interface RemoteAudioSinkProps {
  remoteStreams: Map<string, MediaStream>;
  outputDeviceId?: string;
  speakerMuted?: boolean;
}

export const RemoteAudioSink: React.FC<RemoteAudioSinkProps> = ({
  remoteStreams,
  outputDeviceId,
  speakerMuted = false,
}) => {
  return (
    <div aria-hidden="true" className="hidden">
      {Array.from(remoteStreams.entries()).map(([peerId, stream]) => (
        <RemotePeerAudio
          key={peerId}
          stream={stream}
          outputDeviceId={outputDeviceId}
          speakerMuted={speakerMuted}
        />
      ))}
    </div>
  );
};
