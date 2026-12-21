import {
  AudioProcessingPreferences,
  AudioTrackDiagnostics,
  EffectivePerformanceProfile,
  ResolvedVideoQuality,
  VideoQualityPreset,
} from '../types/classroom';

export const DEFAULT_AUDIO_PREFERENCES: AudioProcessingPreferences = {
  inputDeviceId: '',
  outputDeviceId: '',
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  naturalVoiceMode: false,
};

export interface VideoQualitySpec {
  id: ResolvedVideoQuality;
  label: string;
  width: number;
  height: number;
  idealFps: number;
  maxBitrateBps: number;
}

export const VIDEO_QUALITY_SPECS: Record<ResolvedVideoQuality, VideoQualitySpec> = {
  '480p': {
    id: '480p',
    label: '480p',
    width: 854,
    height: 480,
    idealFps: 24,
    maxBitrateBps: 750_000,
  },
  '720p': {
    id: '720p',
    label: '720p HD',
    width: 1280,
    height: 720,
    idealFps: 30,
    maxBitrateBps: 1_800_000,
  },
  '1080p': {
    id: '1080p',
    label: '1080p Full HD',
    width: 1920,
    height: 1080,
    idealFps: 30,
    maxBitrateBps: 3_500_000,
  },
};

export const AUDIO_CAPTURE_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: { ideal: true },
  noiseSuppression: { ideal: true },
  autoGainControl: { ideal: true },
  channelCount: { ideal: 1 },
  sampleRate: { ideal: 48000 },
};

export const VIDEO_CAPTURE_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 1280, min: 480 },
  height: { ideal: 720, min: 320 },
  aspectRatio: { ideal: 16 / 9 },
  frameRate: { ideal: 30, max: 30 },
  facingMode: 'user',
};

export function buildAudioConstraints(
  prefs: Partial<AudioProcessingPreferences> = {},
): MediaTrackConstraints {
  const merged = { ...DEFAULT_AUDIO_PREFERENCES, ...prefs };
  // Natural voice mode eases aggressive suppression that can clip quiet speech
  const suppressionValue = merged.naturalVoiceMode ? false : merged.noiseSuppression;

  const constraints: MediaTrackConstraints = {
    echoCancellation: { ideal: merged.echoCancellation },
    noiseSuppression: { ideal: suppressionValue },
    autoGainControl: { ideal: merged.autoGainControl },
    channelCount: { ideal: 1 },
    sampleRate: { ideal: 48000 },
    sampleSize: { ideal: 16 },
  };

  if (merged.inputDeviceId && merged.inputDeviceId !== 'default') {
    constraints.deviceId = { ideal: merged.inputDeviceId };
  }

  return constraints;
}

export function buildVideoConstraints(
  preset: ResolvedVideoQuality,
  maxFps = 30,
  deviceId?: string,
): MediaTrackConstraints {
  const spec = VIDEO_QUALITY_SPECS[preset];
  const minW = preset === '1080p' ? 1280 : preset === '720p' ? 854 : 480;
  const minH = preset === '1080p' ? 720 : preset === '720p' ? 480 : 320;
  const cappedFps = Math.max(15, Math.min(spec.idealFps, maxFps));

  const constraints: MediaTrackConstraints = {
    width: { ideal: spec.width, min: minW },
    height: { ideal: spec.height, min: minH },
    aspectRatio: { ideal: 16 / 9 },
    frameRate: { ideal: cappedFps, max: cappedFps },
  };

  if (deviceId && deviceId !== 'default') {
    constraints.deviceId = { ideal: deviceId };
  } else {
    constraints.facingMode = 'user';
  }

  return constraints;
}

export function resolveAutoVideoQuality(options: {
  profile: EffectivePerformanceProfile;
  scopeCount: number;
  rttMs?: number | null;
  packetLossPct?: number | null;
  downlinkMbps?: number | null;
}): ResolvedVideoQuality {
  const { profile, scopeCount, rttMs, packetLossPct, downlinkMbps } = options;

  if (
    profile === 'lite' ||
    scopeCount > 36 ||
    (typeof rttMs === 'number' && rttMs > 280) ||
    (typeof packetLossPct === 'number' && packetLossPct > 4) ||
    (typeof downlinkMbps === 'number' && downlinkMbps < 1.3)
  ) {
    return '480p';
  }

  if (
    profile === 'full' &&
    scopeCount <= 6 &&
    (downlinkMbps === null || downlinkMbps === undefined || downlinkMbps >= 5.5) &&
    (rttMs === null || rttMs === undefined || rttMs < 110)
  ) {
    return '1080p';
  }

  return '720p';
}

export function clampQualityToProfileAndNetwork(
  requested: VideoQualityPreset,
  autoOptions: {
    profile: EffectivePerformanceProfile;
    scopeCount: number;
    rttMs?: number | null;
    packetLossPct?: number | null;
    downlinkMbps?: number | null;
  },
): {
  effective: ResolvedVideoQuality;
  cappedByProfile: boolean;
  cappedByNetwork: boolean;
} {
  if (requested === 'auto') {
    return {
      effective: resolveAutoVideoQuality(autoOptions),
      cappedByProfile: false,
      cappedByNetwork: false,
    };
  }

  let effective: ResolvedVideoQuality = requested;
  let cappedByProfile = false;
  let cappedByNetwork = false;

  if (autoOptions.profile === 'lite' && effective !== '480p') {
    effective = '480p';
    cappedByProfile = true;
  } else if (autoOptions.profile === 'balanced' && effective === '1080p') {
    effective = '720p';
    cappedByProfile = true;
  }

  const weakNetwork =
    (typeof autoOptions.rttMs === 'number' && autoOptions.rttMs > 300) ||
    (typeof autoOptions.packetLossPct === 'number' && autoOptions.packetLossPct > 4.5) ||
    (typeof autoOptions.downlinkMbps === 'number' && autoOptions.downlinkMbps < 1.2);

  if (weakNetwork && effective !== '480p') {
    effective = '480p';
    cappedByNetwork = true;
  } else if (
    effective === '1080p' &&
    typeof autoOptions.downlinkMbps === 'number' &&
    autoOptions.downlinkMbps < 3.0
  ) {
    effective = '720p';
    cappedByNetwork = true;
  }

  return { effective, cappedByProfile, cappedByNetwork };
}

export async function applyVideoQualityConstraints(
  track: MediaStreamTrack,
  preset: ResolvedVideoQuality,
  maxFps = 30,
): Promise<{
  width: number | null;
  height: number | null;
  frameRate: number | null;
  exactMatched: boolean;
}> {
  const spec = VIDEO_QUALITY_SPECS[preset];
  try {
    await track.applyConstraints(buildVideoConstraints(preset, maxFps));
  } catch {
    try {
      await track.applyConstraints({
        width: { ideal: spec.width },
        height: { ideal: spec.height },
        frameRate: { ideal: Math.min(spec.idealFps, maxFps) },
      });
    } catch {
      // Device/browser caps resolution cleanly; read actual settings below
    }
  }

  const settings = track.getSettings();
  const w = typeof settings.width === 'number' ? settings.width : null;
  const h = typeof settings.height === 'number' ? settings.height : null;
  const fps = typeof settings.frameRate === 'number' ? Math.round(settings.frameRate) : null;
  const exactMatched = h !== null ? h >= spec.height * 0.9 : false;

  return { width: w, height: h, frameRate: fps, exactMatched };
}

export function inspectAudioTrackDiagnostics(track: MediaStreamTrack | null): AudioTrackDiagnostics {
  if (!track || track.readyState !== 'live') {
    return {
      hasLiveTrack: false,
      deviceLabel: 'No active microphone',
      echoCancellation: null,
      noiseSuppression: null,
      autoGainControl: null,
      sampleRate: null,
      channelCount: null,
    };
  }
  const settings = track.getSettings();
  return {
    hasLiveTrack: true,
    deviceLabel: track.label || 'System microphone',
    echoCancellation:
      typeof settings.echoCancellation === 'boolean' ? settings.echoCancellation : null,
    noiseSuppression:
      typeof settings.noiseSuppression === 'boolean' ? settings.noiseSuppression : null,
    autoGainControl:
      typeof settings.autoGainControl === 'boolean' ? settings.autoGainControl : null,
    sampleRate: typeof settings.sampleRate === 'number' ? settings.sampleRate : null,
    channelCount: typeof settings.channelCount === 'number' ? settings.channelCount : null,
  };
}

export interface EnumeratedDevicesResult {
  microphones: MediaDeviceInfo[];
  cameras: MediaDeviceInfo[];
  speakers: MediaDeviceInfo[];
  supportsOutputSelection: boolean;
}

export async function listMediaDevices(): Promise<EnumeratedDevicesResult> {
  const supportsOutputSelection =
    typeof HTMLMediaElement !== 'undefined' &&
    'setSinkId' in HTMLMediaElement.prototype;

  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return {
      microphones: [],
      cameras: [],
      speakers: [],
      supportsOutputSelection,
    };
  }

  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return {
      microphones: devices.filter((d) => d.kind === 'audioinput'),
      cameras: devices.filter((d) => d.kind === 'videoinput'),
      speakers: devices.filter((d) => d.kind === 'audiooutput'),
      supportsOutputSelection,
    };
  } catch {
    return {
      microphones: [],
      cameras: [],
      speakers: [],
      supportsOutputSelection,
    };
  }
}

export async function playSpeakerTestTone(outputDeviceId?: string): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return false;

  const ctx = new AudioCtx();
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const dest = ctx.createMediaStreamDestination();
    const audioEl = new Audio();

    const sinkCapable = audioEl as HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
    };

    const routeViaAudioElement =
      Boolean(outputDeviceId && outputDeviceId !== 'default') &&
      typeof sinkCapable.setSinkId === 'function';

    if (routeViaAudioElement) {
      try {
        await sinkCapable.setSinkId!(outputDeviceId!);
      } catch {
        // Fall back to default destination
      }
      audioEl.srcObject = dest.stream;
    }

    const now = ctx.currentTime;
    const notes = [
      { freq: 440, start: 0, dur: 0.25 },
      { freq: 554.37, start: 0.14, dur: 0.28 },
      { freq: 659.25, start: 0.28, dur: 0.45 },
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);
      gain.gain.setValueAtTime(0.001, now + note.start);
      gain.gain.linearRampToValueAtTime(0.14, now + note.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + note.start + note.dur);
      osc.connect(gain);
      if (routeViaAudioElement) {
        gain.connect(dest);
      } else {
        gain.connect(ctx.destination);
      }
      osc.start(now + note.start);
      osc.stop(now + note.start + note.dur + 0.03);
    }

    if (routeViaAudioElement) {
      await audioEl.play().catch(() => {});
    }

    window.setTimeout(() => {
      audioEl.srcObject = null;
      ctx.close().catch(() => {});
    }, 950);
    return true;
  } catch {
    ctx.close().catch(() => {});
    return false;
  }
}

export function createAudioLevelMonitor(
  track: MediaStreamTrack | null,
  onLevel: (levelPct: number) => void,
): () => void {
  if (typeof window === 'undefined' || !track || track.readyState !== 'live') {
    onLevel(0);
    return () => {};
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    onLevel(0);
    return () => {};
  }

  let stopped = false;
  let ctx: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let timer = 0;

  try {
    ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const stream = new MediaStream([track]);
    source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);

    const data = new Float32Array(analyser.fftSize);
    timer = window.setInterval(() => {
      if (stopped || track.readyState !== 'live' || !track.enabled) {
        onLevel(0);
        return;
      }
      analyser.getFloatTimeDomainData(data);
      let sumSquares = 0;
      for (let i = 0; i < data.length; i++) {
        sumSquares += data[i] * data[i];
      }
      const rms = Math.sqrt(sumSquares / data.length);
      // Convert RMS to calibrated 0..100 voice meter scale
      const scaled = Math.min(100, Math.max(0, Math.round(rms * 380)));
      onLevel(scaled);
    }, 70);
  } catch {
    onLevel(0);
  }

  return () => {
    stopped = true;
    if (timer) window.clearInterval(timer);
    try {
      source?.disconnect();
    } catch {
      // Ignore
    }
    ctx?.close().catch(() => {});
  };
}
