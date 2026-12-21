import { useEffect, useMemo, useState } from 'react';

interface UseScreenAudioMixerOptions {
  micAudioTrack: MediaStreamTrack | null;
  screenStream: MediaStream | null;
  screenAudioMuted: boolean;
}

interface UseScreenAudioMixerResult {
  outgoingAudioTrack: MediaStreamTrack | null;
  hasScreenAudio: boolean;
  screenAudioTrack: MediaStreamTrack | null;
}

/**
 * Combines the presenter's live microphone track and any screen/tab audio track
 * into a single crystal-clear outgoing WebRTC audio track when screen audio is active.
 *
 * When no live screen audio is present (or screen audio is muted), passes through
 * the raw microphone track with zero Web Audio overhead.
 */
export function useScreenAudioMixer({
  micAudioTrack,
  screenStream,
  screenAudioMuted,
}: UseScreenAudioMixerOptions): UseScreenAudioMixerResult {
  const [endedEpoch, setEndedEpoch] = useState(0);
  const [mixedTrack, setMixedTrack] = useState<MediaStreamTrack | null>(null);

  const screenAudioTrack = useMemo(() => {
    void endedEpoch;
    if (!screenStream) return null;
    return screenStream.getAudioTracks().find((t) => t.readyState === 'live') ?? null;
  }, [screenStream, endedEpoch]);

  useEffect(() => {
    if (!screenAudioTrack) return;
    const handleEnded = () => setEndedEpoch((n) => n + 1);
    screenAudioTrack.addEventListener('ended', handleEnded);
    return () => {
      screenAudioTrack.removeEventListener('ended', handleEnded);
    };
  }, [screenAudioTrack]);

  useEffect(() => {
    if (!screenAudioTrack) return;
    screenAudioTrack.enabled = !screenAudioMuted;
  }, [screenAudioTrack, screenAudioMuted]);

  const hasLiveScreenAudio = Boolean(
    screenAudioTrack && screenAudioTrack.readyState === 'live',
  );
  const shouldMix = hasLiveScreenAudio && !screenAudioMuted;

  const micTrackId = micAudioTrack && micAudioTrack.readyState === 'live' ? micAudioTrack.id : '';
  const screenTrackId = screenAudioTrack ? screenAudioTrack.id : '';

  useEffect(() => {
    if (!shouldMix || !screenAudioTrack) {
      setMixedTrack(null);
      return;
    }

    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;

    if (!AudioCtx) {
      // Fallback: if Web Audio is unavailable, still send screen audio when mic is off
      setMixedTrack(micAudioTrack ?? screenAudioTrack);
      return;
    }

    let cancelled = false;
    let audioCtx: AudioContext | null = null;
    let dest: MediaStreamAudioDestinationNode | null = null;
    const sourceNodes: MediaStreamAudioSourceNode[] = [];
    const gainNodes: GainNode[] = [];

    try {
      audioCtx = new AudioCtx();
      dest = audioCtx.createMediaStreamDestination();

      const screenSource = audioCtx.createMediaStreamSource(new MediaStream([screenAudioTrack]));
      const screenGain = audioCtx.createGain();
      screenGain.gain.value = 1.0;
      screenSource.connect(screenGain);
      screenGain.connect(dest);
      sourceNodes.push(screenSource);
      gainNodes.push(screenGain);

      if (micAudioTrack && micAudioTrack.readyState === 'live') {
        const micSource = audioCtx.createMediaStreamSource(new MediaStream([micAudioTrack]));
        const micGain = audioCtx.createGain();
        micGain.gain.value = 1.0;
        micSource.connect(micGain);
        micGain.connect(dest);
        sourceNodes.push(micSource);
        gainNodes.push(micGain);
      }

      if (audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => {});
      }

      const outTrack = dest.stream.getAudioTracks()[0] ?? null;
      if (!cancelled) {
        setMixedTrack(outTrack);
      }
    } catch {
      if (!cancelled) {
        setMixedTrack(micAudioTrack ?? screenAudioTrack);
      }
    }

    const resumeOnGesture = () => {
      if (audioCtx && audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', resumeOnGesture, { passive: true });
    window.addEventListener('keydown', resumeOnGesture, { passive: true });

    return () => {
      cancelled = true;
      window.removeEventListener('pointerdown', resumeOnGesture);
      window.removeEventListener('keydown', resumeOnGesture);
      for (const s of sourceNodes) {
        try {
          s.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      }
      for (const g of gainNodes) {
        try {
          g.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      }
      if (dest) {
        for (const t of dest.stream.getTracks()) {
          try {
            t.stop();
          } catch {
            // Ignore stop errors
          }
        }
      }
      if (audioCtx) {
        void audioCtx.close().catch(() => {});
      }
      setMixedTrack(null);
    };
  }, [shouldMix, micTrackId, screenTrackId, micAudioTrack, screenAudioTrack]);

  const outgoingAudioTrack = shouldMix ? mixedTrack ?? screenAudioTrack : micAudioTrack;

  return {
    outgoingAudioTrack,
    hasScreenAudio: hasLiveScreenAudio,
    screenAudioTrack,
  };
}
