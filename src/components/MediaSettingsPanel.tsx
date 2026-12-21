import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Gauge,
  Headphones,
  ImagePlus,
  Mic,
  MicOff,
  Play,
  Sliders,
  Square,
  Trash2,
  Video,
  Volume2,
  Wifi,
  X,
} from 'lucide-react';
import {
  AudioProcessingPreferences,
  AudioTrackDiagnostics,
  EffectivePerformanceProfile,
  NetworkTelemetrySnapshot,
  PerformanceProfilePreference,
  VideoQualityDiagnostics,
  VideoQualityPreset,
} from '../types/classroom';
import { processGalleryAvatarFile } from '../utils/avatar';
import {
  createAudioLevelMonitor,
  EnumeratedDevicesResult,
  listMediaDevices,
  playSpeakerTestTone,
  VIDEO_QUALITY_SPECS,
} from '../utils/media';
import { playMechanicalClick } from '../utils/sound';
import { ScholarAvatar } from './ScholarAvatar';

interface MediaSettingsPanelProps {
  open: boolean;
  onClose: () => void;
  initialTab?: 'audio' | 'video' | 'performance';
  micOn: boolean;
  camOn: boolean;
  onToggleMic: () => void;
  localAudioTrack: MediaStreamTrack | null;
  audioPrefs: AudioProcessingPreferences;
  onChangeAudioPrefs: (next: AudioProcessingPreferences) => void;
  audioDiagnostics: AudioTrackDiagnostics;
  videoQuality: VideoQualityPreset;
  onChangeVideoQuality: (preset: VideoQualityPreset) => void;
  videoDiagnostics: VideoQualityDiagnostics;
  performancePreference: PerformanceProfilePreference;
  detectedProfile: EffectivePerformanceProfile;
  effectiveProfile: EffectivePerformanceProfile;
  onChangePerformancePreference: (pref: PerformanceProfilePreference) => void;
  networkTelemetry: NetworkTelemetrySnapshot;
  hardwareInfo: { cores: number | null; memoryGb: number | null };
  audioOnlyMode: boolean;
  onToggleAudioOnlyMode: (enabled: boolean) => void;
  inClassroom?: boolean;
  avatarUrl?: string | null;
  avatarInitials?: string;
  onChangeAvatarUrl?: (next: string | null) => void;
}

export const MediaSettingsPanel: React.FC<MediaSettingsPanelProps> = ({
  open,
  onClose,
  initialTab = 'audio',
  micOn,
  onToggleMic,
  localAudioTrack,
  audioPrefs,
  onChangeAudioPrefs,
  audioDiagnostics,
  videoQuality,
  onChangeVideoQuality,
  videoDiagnostics,
  performancePreference,
  detectedProfile,
  effectiveProfile,
  onChangePerformancePreference,
  networkTelemetry,
  hardwareInfo,
  audioOnlyMode,
  onToggleAudioOnlyMode,
  inClassroom = false,
  avatarUrl = null,
  avatarInitials = 'OE',
  onChangeAvatarUrl,
}) => {
  const [activeTab, setActiveTab] = useState<'audio' | 'video' | 'performance'>(initialTab);
  const [devices, setDevices] = useState<EnumeratedDevicesResult>({
    microphones: [],
    cameras: [],
    speakers: [],
    supportsOutputSelection: false,
  });
  const [micLevel, setMicLevel] = useState(0);
  const [speakerTestStatus, setSpeakerTestStatus] = useState<'idle' | 'playing' | 'done' | 'error'>(
    'idle',
  );
  const [micTestState, setMicTestState] = useState<'idle' | 'recording' | 'ready' | 'playing' | 'unsupported'>(
    'idle',
  );
  const [recordedClipUrl, setRecordedClipUrl] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const playbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      void listMediaDevices().then(setDevices);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open || !micOn) {
      setMicLevel(0);
      return;
    }
    return createAudioLevelMonitor(localAudioTrack, setMicLevel);
  }, [open, micOn, localAudioTrack]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      if (recordedClipUrl) {
        URL.revokeObjectURL(recordedClipUrl);
      }
      if (recorderRef.current && recorderRef.current.state === 'recording') {
        try {
          recorderRef.current.stop();
        } catch {
          // Ignore
        }
      }
    };
  }, [recordedClipUrl]);

  if (!open) return null;

  const handleRunSpeakerTest = async () => {
    playMechanicalClick('on');
    setSpeakerTestStatus('playing');
    const ok = await playSpeakerTestTone(audioPrefs.outputDeviceId);
    setSpeakerTestStatus(ok ? 'done' : 'error');
    window.setTimeout(() => setSpeakerTestStatus('idle'), 2200);
  };

  const handleStartMicTest = () => {
    if (!localAudioTrack || localAudioTrack.readyState !== 'live' || !micOn) {
      setMicTestState('unsupported');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      setMicTestState('unsupported');
      return;
    }

    playMechanicalClick('on');
    if (recordedClipUrl) {
      URL.revokeObjectURL(recordedClipUrl);
      setRecordedClipUrl(null);
    }

    const chunks: BlobPart[] = [];
    try {
      const testStream = new MediaStream([localAudioTrack]);
      const recorder = new MediaRecorder(testStream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        if (chunks.length > 0) {
          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          const url = URL.createObjectURL(blob);
          setRecordedClipUrl(url);
          setMicTestState('ready');
        } else {
          setMicTestState('idle');
        }
      };

      setMicTestState('recording');
      recorder.start();
      window.setTimeout(() => {
        if (recorder.state === 'recording') {
          recorder.stop();
        }
      }, 3200);
    } catch {
      setMicTestState('unsupported');
    }
  };

  const handlePlayMicTest = () => {
    if (!recordedClipUrl || !playbackAudioRef.current) return;
    playMechanicalClick('on');
    const el = playbackAudioRef.current;
    el.src = recordedClipUrl;
    const sinkEl = el as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
    if (
      audioPrefs.outputDeviceId &&
      audioPrefs.outputDeviceId !== 'default' &&
      typeof sinkEl.setSinkId === 'function'
    ) {
      sinkEl.setSinkId(audioPrefs.outputDeviceId).catch(() => {});
    }
    setMicTestState('playing');
    el.onended = () => setMicTestState('ready');
    el.play().catch(() => setMicTestState('ready'));
  };

  const renderBooleanStatus = (label: string, val: boolean | null) => {
    const text = val === true ? 'Active' : val === false ? 'Off' : 'Browser unmanaged';
    const toneClass =
      val === true
        ? 'text-[var(--success-text)]'
        : val === false
        ? 'text-[var(--text-secondary)]'
        : 'text-[var(--accent-text)]';
    return (
      <div className="flex items-center justify-between text-xs py-1.5 border-b border-[var(--border-subtle)] last:border-b-0">
        <span className="text-[var(--text-secondary)]">{label}</span>
        <span className={`font-medium ${toneClass}`}>{text}</span>
      </div>
    );
  };

  const preCheckReady = audioDiagnostics.hasLiveTrack && micOn;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Audio, Video, and Performance Settings"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-xl max-h-[90vh] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-header)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[var(--accent-text)]" />
            <h2
              className="text-base sm:text-lg font-semibold text-[var(--text-primary)]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Media &amp; Performance Studio
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close media settings"
            className="min-w-[40px] min-h-[40px] rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div
          role="tablist"
          aria-label="Media studio sections"
          className="px-4 sm:px-6 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-recessed)] grid grid-cols-3 gap-1.5 shrink-0"
        >
          {(
            [
              { id: 'audio', label: 'Audio Check', icon: Mic },
              { id: 'video', label: 'Video Quality', icon: Video },
              { id: 'performance', label: 'Speed & Network', icon: Gauge },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  playMechanicalClick('on');
                  setActiveTab(tab.id);
                }}
                className={`min-h-[40px] px-2.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto lecture-scroll p-4 sm:p-6 space-y-4">
          {activeTab === 'audio' && (
            <>
              {/* Pre-class Readiness Summary */}
              <div
                className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                  preCheckReady
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40'
                    : 'bg-[var(--bg-recessed)] border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {preCheckReady ? (
                    <CheckCircle2 className="w-5 h-5 text-[var(--success-text)] shrink-0" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-[var(--accent-text)] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
                      {preCheckReady
                        ? 'Microphone active & ready for Main Hall'
                        : !micOn
                        ? 'Microphone is muted'
                        : 'No live microphone detected'}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)] truncate">
                      {audioDiagnostics.deviceLabel}
                      {audioDiagnostics.sampleRate
                        ? ` · ${(audioDiagnostics.sampleRate / 1000).toFixed(1)} kHz mono`
                        : ''}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onToggleMic}
                  className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
                    micOn
                      ? 'bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[var(--text-primary)]'
                      : 'bg-[var(--danger)] text-white'
                  }`}
                >
                  {micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                  <span>{micOn ? 'Mute' : 'Unmute'}</span>
                </button>
              </div>

              {/* Microphone Input & Live Level Meter */}
              <div className="p-4 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] space-y-3">
                <div>
                  <label
                    htmlFor="audio-input-select"
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                  >
                    Microphone input
                  </label>
                  <select
                    id="audio-input-select"
                    value={audioPrefs.inputDeviceId}
                    onChange={(e) =>
                      onChangeAudioPrefs({
                        ...audioPrefs,
                        inputDeviceId: e.target.value,
                      })
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs sm:text-sm text-[var(--text-primary)]"
                  >
                    <option value="">System Default Microphone</option>
                    {devices.microphones.map((dev, idx) => (
                      <option key={dev.deviceId || idx} value={dev.deviceId}>
                        {dev.label || `Microphone ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Live Voice Level Indicator */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Live microphone level</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      {micOn && audioDiagnostics.hasLiveTrack ? `${micLevel}%` : 'Muted'}
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-valuenow={micLevel}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Live microphone input level"
                    className="h-3 w-full rounded-full bg-[var(--bg-input)] border border-[var(--border-subtle)] overflow-hidden"
                  >
                    <div
                      className={`h-full transition-all duration-75 rounded-full ${
                        micLevel > 85
                          ? 'bg-[var(--danger)]'
                          : micLevel > 12
                          ? 'bg-[var(--accent)]'
                          : 'bg-[var(--text-muted)]'
                      }`}
                      style={{ width: `${micOn ? micLevel : 0}%` }}
                    />
                  </div>
                </div>

                {/* Mic Record & Playback Self-Test */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={!micOn || !audioDiagnostics.hasLiveTrack || micTestState === 'recording'}
                    onClick={handleStartMicTest}
                    className="min-h-[40px] px-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] hover:border-[var(--border-hover)] disabled:opacity-45 text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {micTestState === 'recording' ? (
                      <>
                        <Square className="w-3.5 h-3.5 text-[var(--danger)] animate-pulse" />
                        <span>Recording 3s sample…</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                        <span>Record 3s Mic Test</span>
                      </>
                    )}
                  </button>

                  {recordedClipUrl && (
                    <button
                      type="button"
                      onClick={handlePlayMicTest}
                      className="min-h-[40px] px-3.5 rounded-xl bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{micTestState === 'playing' ? 'Playing…' : 'Play Back Recording'}</span>
                    </button>
                  )}

                  {micTestState === 'unsupported' && (
                    <span className="text-[11px] text-[var(--accent-text)]">
                      Unmute microphone to run sample playback test.
                    </span>
                  )}
                </div>
                <audio ref={playbackAudioRef} className="hidden" />
              </div>

              {/* Speaker Output & Test Chime */}
              <div className="p-4 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="audio-output-select"
                    className="text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Speaker / Headphones output
                  </label>
                  <button
                    type="button"
                    onClick={handleRunSpeakerTest}
                    className="min-h-[38px] px-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                    <span>
                      {speakerTestStatus === 'playing'
                        ? 'Playing chime…'
                        : speakerTestStatus === 'done'
                        ? 'Chime played'
                        : 'Test Speakers'}
                    </span>
                  </button>
                </div>

                {devices.supportsOutputSelection && devices.speakers.length > 0 ? (
                  <select
                    id="audio-output-select"
                    value={audioPrefs.outputDeviceId}
                    onChange={(e) =>
                      onChangeAudioPrefs({
                        ...audioPrefs,
                        outputDeviceId: e.target.value,
                      })
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs sm:text-sm text-[var(--text-primary)]"
                  >
                    <option value="">System Default Output</option>
                    {devices.speakers.map((dev, idx) => (
                      <option key={dev.deviceId || idx} value={dev.deviceId}>
                        {dev.label || `Speaker ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Speaker routing uses your system default device in this browser.
                  </p>
                )}

                <div className="flex items-start gap-2 text-[11px] text-[var(--text-secondary)] pt-1">
                  <Headphones className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" />
                  <span>
                    If two learners join from the same physical room, wear headphones or keep only one
                    microphone unmuted to prevent acoustic feedback.
                  </span>
                </div>
              </div>

              {/* Echo & Voice Clarity Controls + Real Capabilities Status */}
              <div className="p-4 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] space-y-3">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Audio Processing &amp; Verified Status
                </div>
                <div className="space-y-2">
                  <label className="flex items-center justify-between gap-3 text-xs cursor-pointer">
                    <span className="text-[var(--text-primary)]">
                      Acoustic Echo Cancellation (AEC)
                    </span>
                    <input
                      type="checkbox"
                      checked={audioPrefs.echoCancellation}
                      onChange={(e) =>
                        onChangeAudioPrefs({
                          ...audioPrefs,
                          echoCancellation: e.target.checked,
                        })
                      }
                      className="w-4 h-4 accent-[var(--accent)]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3 text-xs cursor-pointer">
                    <span>
                      <span className="text-[var(--text-primary)] block">
                        Natural Voice Mode (gentle filtering)
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        Relaxes aggressive noise suppression if speech sounds clipped or metallic
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      checked={audioPrefs.naturalVoiceMode}
                      onChange={(e) =>
                        onChangeAudioPrefs({
                          ...audioPrefs,
                          naturalVoiceMode: e.target.checked,
                        })
                      }
                      className="w-4 h-4 accent-[var(--accent)]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3 text-xs cursor-pointer">
                    <span className="text-[var(--text-primary)]">
                      Automatic Gain Control (steady voice volume)
                    </span>
                    <input
                      type="checkbox"
                      checked={audioPrefs.autoGainControl}
                      onChange={(e) =>
                        onChangeAudioPrefs({
                          ...audioPrefs,
                          autoGainControl: e.target.checked,
                        })
                      }
                      className="w-4 h-4 accent-[var(--accent)]"
                    />
                  </label>
                </div>

                <div className="pt-2 border-t border-[var(--border-subtle)]">
                  {renderBooleanStatus('Detected Echo Cancellation', audioDiagnostics.echoCancellation)}
                  {renderBooleanStatus('Detected Noise Suppression', audioDiagnostics.noiseSuppression)}
                  {renderBooleanStatus('Detected Auto Gain Control', audioDiagnostics.autoGainControl)}
                </div>
              </div>
            </>
          )}

          {activeTab === 'video' && (
            <>
              {onChangeAvatarUrl && (
                <div className="p-4 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <ScholarAvatar
                        src={avatarUrl}
                        initials={avatarInitials}
                        alt="Profile photo"
                        className="w-12 h-12 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-strong)] flex items-center justify-center text-sm font-semibold text-[var(--text-primary)] shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
                          Profile Photo
                        </div>
                        <p className="text-[11px] text-[var(--text-secondary)]">
                          Shown in hall tiles, attendee lists, and when your camera is off.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        ref={avatarInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          setAvatarError(null);
                          setAvatarBusy(true);
                          try {
                            const dataUrl = await processGalleryAvatarFile(file);
                            playMechanicalClick('on');
                            onChangeAvatarUrl(dataUrl);
                          } catch (err) {
                            setAvatarError(
                              err instanceof Error
                                ? err.message
                                : 'Could not use the selected photo.',
                            );
                          } finally {
                            setAvatarBusy(false);
                          }
                        }}
                      />
                      <button
                        type="button"
                        disabled={avatarBusy}
                        onClick={() => {
                          playMechanicalClick('on');
                          avatarInputRef.current?.click();
                        }}
                        className="min-h-[38px] px-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] disabled:opacity-50 text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <ImagePlus className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                        <span>
                          {avatarBusy
                            ? 'Saving…'
                            : avatarUrl
                            ? 'Change Photo'
                            : 'Choose from Gallery'}
                        </span>
                      </button>
                      {avatarUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            playMechanicalClick('off');
                            setAvatarError(null);
                            onChangeAvatarUrl(null);
                          }}
                          aria-label="Remove profile photo"
                          className="min-h-[38px] px-2.5 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/35 hover:bg-[var(--danger)] hover:text-white text-xs font-medium text-[var(--danger-text)] inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  </div>
                  {avatarError && (
                    <p className="text-[11px] text-[var(--danger-text)]">{avatarError}</p>
                  )}
                </div>
              )}

              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Camera Broadcast Quality
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'auto', label: 'Auto', sub: 'Adapts live' },
                      { id: '480p', label: '480p', sub: '854 × 480' },
                      { id: '720p', label: '720p HD', sub: '1280 × 720' },
                      { id: '1080p', label: '1080p Full HD', sub: '1920 × 1080' },
                    ] as const
                  ).map((opt) => {
                    const selected = videoQuality === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          playMechanicalClick('on');
                          onChangeVideoQuality(opt.id);
                        }}
                        className={`min-h-[54px] px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--text-primary)]'
                            : 'bg-[var(--bg-recessed)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]'
                        }`}
                      >
                        <div className="text-xs font-semibold text-[var(--text-primary)]">
                          {opt.label}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                          {opt.sub}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Honest Verified Stream Dimensions Card */}
              <div className="p-4 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                    <span>Verified Video Metrics</span>
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-[var(--accent-text)]">
                    Target: {VIDEO_QUALITY_SPECS[videoDiagnostics.effectivePreset].label}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="p-2.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-subtle)]">
                    <div className="text-[11px] text-[var(--text-muted)]">Actual Captured</div>
                    <div className="font-mono tabular-nums font-semibold text-[var(--text-primary)] mt-0.5">
                      {videoDiagnostics.capturedWidth && videoDiagnostics.capturedHeight
                        ? `${videoDiagnostics.capturedWidth} × ${videoDiagnostics.capturedHeight}`
                        : 'Camera off'}
                      {videoDiagnostics.capturedFps ? ` @ ${videoDiagnostics.capturedFps}fps` : ''}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-subtle)]">
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {inClassroom ? 'WebRTC Outbound' : 'Ready Bitrate Ceiling'}
                    </div>
                    <div className="font-mono tabular-nums font-semibold text-[var(--text-primary)] mt-0.5">
                      {inClassroom && videoDiagnostics.negotiatedWidth && videoDiagnostics.negotiatedHeight
                        ? `${videoDiagnostics.negotiatedWidth} × ${videoDiagnostics.negotiatedHeight}`
                        : `${Math.round(VIDEO_QUALITY_SPECS[videoDiagnostics.effectivePreset].maxBitrateBps / 1000)} kbps`}
                      {inClassroom && videoDiagnostics.outboundBitrateKbps
                        ? ` · ${videoDiagnostics.outboundBitrateKbps} kbps`
                        : ''}
                    </div>
                  </div>
                </div>

                {videoDiagnostics.statusNote && (
                  <div className="p-3 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/35 text-xs text-[var(--text-primary)] flex items-start justify-between gap-3">
                    <span>{videoDiagnostics.statusNote}</span>
                    {videoQuality !== '480p' && (
                      <button
                        type="button"
                        onClick={() => {
                          playMechanicalClick('on');
                          onChangeVideoQuality(videoDiagnostics.effectivePreset === '1080p' ? '720p' : '480p');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-[11px] font-semibold shrink-0 cursor-pointer"
                      >
                        Switch lower
                      </button>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          {activeTab === 'performance' && (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--text-primary)]">
                    Device &amp; Network Performance Profile
                  </span>
                  <span className="text-[var(--accent-text)] font-medium">
                    Detected: {detectedProfile.toUpperCase()} · Active: {effectiveProfile.toUpperCase()}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'auto', label: 'Auto', desc: 'Hardware + link aware' },
                      { id: 'full', label: 'Full', desc: 'Up to 1080p & filters' },
                      { id: 'balanced', label: 'Balanced', desc: '720p · 24fps ceiling' },
                      { id: 'lite', label: 'Lite', desc: '480p · zero canvas filters' },
                    ] as const
                  ).map((item) => {
                    const selected = performancePreference === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          playMechanicalClick('on');
                          onChangePerformancePreference(item.id);
                        }}
                        className={`min-h-[54px] px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--text-primary)]'
                            : 'bg-[var(--bg-recessed)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]'
                        }`}
                      >
                        <div className="text-xs font-semibold text-[var(--text-primary)]">
                          {item.label}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">{item.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Audio-Only Bandwidth Saver */}
              <div className="p-4 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
                    Audio-Only Lecture Mode (Pause Incoming Video)
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                    Stops rendering remote participant cameras to save battery and mobile data while
                    keeping teacher audio, live captions, chat, and blackboard active.
                  </div>
                </div>
                <input
                  type="checkbox"
                  aria-label="Toggle audio-only mode"
                  checked={audioOnlyMode}
                  onChange={(e) => {
                    playMechanicalClick(e.target.checked ? 'on' : 'off');
                    onToggleAudioOnlyMode(e.target.checked);
                  }}
                  className="w-5 h-5 accent-[var(--accent)] shrink-0 cursor-pointer"
                />
              </div>

              {/* Honest Hardware & Network Readout */}
              <div className="p-4 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] grid grid-cols-2 gap-3 text-xs">
                <div className="flex items-start gap-2">
                  <Cpu className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[var(--text-muted)]">Device Hardware</div>
                    <div className="font-mono text-[var(--text-primary)] mt-0.5">
                      {hardwareInfo.cores ? `${hardwareInfo.cores} CPU cores` : 'CPU unknown'}
                      {hardwareInfo.memoryGb ? ` · ${hardwareInfo.memoryGb} GB RAM` : ''}
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <Wifi className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[var(--text-muted)]">Network Condition</div>
                    <div className="font-mono text-[var(--text-primary)] mt-0.5">
                      {networkTelemetry.online ? networkTelemetry.health.toUpperCase() : 'OFFLINE'}
                      {networkTelemetry.rttMs !== null ? ` · ${networkTelemetry.rttMs}ms RTT` : ''}
                      {networkTelemetry.downlinkMbps !== null
                        ? ` · ${networkTelemetry.downlinkMbps} Mbps`
                        : ''}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-header)] flex justify-end shrink-0">
          <button
            type="button"
            onClick={() => {
              playMechanicalClick('on');
              onClose();
            }}
            className="min-h-[42px] px-5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs sm:text-sm font-semibold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
