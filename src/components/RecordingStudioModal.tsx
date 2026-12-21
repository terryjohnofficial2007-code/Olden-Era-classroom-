import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  Download,
  Film,
  HardDriveDownload,
  Loader2,
  Mic,
  MonitorUp,
  PenLine,
  Radio,
  RefreshCw,
  Server,
  ShieldCheck,
  Square,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  CloudProviderAvailability,
  LectureRecordingRecord,
  RecordingCaptureSummary,
  RecordingLifecycleStatus,
} from '../types/classroom';
import { formatDurationClock } from '../hooks/useLectureRecorder';
import {
  connectThirdPartyCloud,
  fetchCloudProviderAvailability,
  getCloudConnection,
  subscribeCloudConnections,
} from '../utils/cloudAuth';
import { playMechanicalClick } from '../utils/sound';

export type RecordingModalMode = 'closed' | 'setup' | 'confirm-stop' | 'processing' | 'ready';

interface RecordingStudioModalProps {
  mode: RecordingModalMode;
  hallTitle: string;
  apiToken: string | null;
  status: 'idle' | RecordingLifecycleStatus;
  durationSec: number;
  uploadProgressPct: number;
  errorMessage: string | null;
  captureSummary: RecordingCaptureSummary;
  completedRecording: LectureRecordingRecord | null;
  hasLocalBackup: boolean;
  onClose: () => void;
  onStartRecording: (options: { title: string; description: string }) => Promise<boolean>;
  onConfirmStopRecording: () => void;
  onRetryPendingUpload: () => void;
  onDownloadLocalBackup: () => void;
  onDownloadProcessed: (rec: LectureRecordingRecord, onProgress: (pct: number) => void) => Promise<void>;
  onRecordingUpdated: (rec: LectureRecordingRecord) => void;
  onOpenArchive: () => void;
  onOpenCloudSettings: () => void;
}

export const RecordingStudioModal: React.FC<RecordingStudioModalProps> = ({
  mode,
  hallTitle,
  apiToken,
  status,
  durationSec,
  uploadProgressPct,
  errorMessage,
  captureSummary,
  completedRecording,
  hasLocalBackup,
  onClose,
  onStartRecording,
  onConfirmStopRecording,
  onRetryPendingUpload,
  onDownloadLocalBackup,
  onDownloadProcessed,
  onRecordingUpdated,
  onOpenArchive,
  onOpenCloudSettings,
}) => {
  const defaultTitle = `${hallTitle} · ${new Date().toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })}`;
  const [title, setTitle] = useState(defaultTitle);
  const [description, setDescription] = useState('');
  const [starting, setStarting] = useState(false);

  const [availability, setAvailability] = useState<CloudProviderAvailability | null>(null);
  const [cloudBusy, setCloudBusy] = useState<'onedrive' | 'dropbox' | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [downloadPct, setDownloadPct] = useState<number | null>(null);
  const [metaSaving, setMetaSaving] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    return subscribeCloudConnections(() => setTick((t) => t + 1));
  }, []);

  useEffect(() => {
    if (mode === 'setup') {
      setTitle(
        `${hallTitle} · ${new Date().toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
        })}`,
      );
      setDescription('');
      setStarting(false);
    }
    if (mode === 'ready') {
      setCloudError(null);
      setDownloadPct(null);
      void fetchCloudProviderAvailability().then(setAvailability).catch(() => {});
    }
  }, [mode, hallTitle]);

  if (mode === 'closed') return null;

  const oneDriveConn = getCloudConnection('onedrive');
  const dropboxConn = getCloudConnection('dropbox');

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (starting) return;
    playMechanicalClick('on');
    setStarting(true);
    await onStartRecording({ title, description });
    setStarting(false);
  };

  const handleSaveToCloud = async (provider: 'onedrive' | 'dropbox') => {
    if (!completedRecording || !apiToken) return;
    playMechanicalClick('on');
    setCloudError(null);
    setCloudBusy(provider);

    try {
      let conn = getCloudConnection(provider);
      if (!conn) {
        conn = await connectThirdPartyCloud(provider);
      }

      const res = await fetch(
        `/api/recordings/${encodeURIComponent(completedRecording.id)}/cloud/${provider}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiToken}`,
            'Content-Type': 'application/json',
            'x-cloud-access-token': conn.accessToken,
          },
          body: JSON.stringify({ force: false }),
        },
      );
      const data = (await res.json()) as {
        recording?: LectureRecordingRecord;
        error?: string;
      };
      if (!res.ok || !data.recording) {
        throw new Error(data.error || 'Could not upload recording to connected cloud storage.');
      }
      onRecordingUpdated(data.recording);
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Cloud upload failed.');
    } finally {
      setCloudBusy(null);
    }
  };

  const handlePatchSettings = async (patch: {
    published?: boolean;
    allowStudentDownload?: boolean;
  }) => {
    if (!completedRecording || !apiToken || metaSaving) return;
    playMechanicalClick('on');
    setMetaSaving(true);
    setCloudError(null);
    try {
      const res = await fetch(`/api/recordings/${encodeURIComponent(completedRecording.id)}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as {
        recording?: LectureRecordingRecord;
        error?: string;
      };
      if (!res.ok || !data.recording) {
        throw new Error(data.error || 'Could not update recording sharing settings.');
      }
      onRecordingUpdated(data.recording);
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Could not update settings.');
    } finally {
      setMetaSaving(false);
    }
  };

  const handleDeviceDownload = async () => {
    if (!completedRecording) return;
    playMechanicalClick('on');
    setCloudError(null);
    setDownloadPct(0);
    try {
      await onDownloadProcessed(completedRecording, (pct) => setDownloadPct(pct));
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Download failed.');
      setDownloadPct(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Lecture Recording Studio"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
    >
      <div className="w-full max-w-lg max-h-[90dvh] flex flex-col bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[var(--bg-header)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-3 h-3 rounded-full bg-[#dc2626] shrink-0 shadow-[0_0_8px_rgba(220,38,38,0.7)]" />
            <div className="min-w-0">
              <h2
                className="text-base sm:text-lg font-semibold text-[var(--text-primary)] truncate"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {mode === 'setup'
                  ? 'Start Lecture Recording'
                  : mode === 'confirm-stop'
                  ? 'Finish Lecture Recording?'
                  : mode === 'processing'
                  ? status === 'failed'
                    ? 'Recording Upload Interrupted'
                    : 'Processing Lecture Recording'
                  : 'Lecture Recording Ready'}
              </h2>
            </div>
          </div>

          {mode !== 'processing' || status === 'failed' ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close recording modal"
              className="min-w-[38px] min-h-[38px] rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          ) : null}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto lecture-scroll p-4 sm:p-5 space-y-4">
          {mode === 'setup' && (
            <form id="recording-setup-form" onSubmit={handleStart} className="space-y-4">
              {errorMessage && (
                <div className="p-3 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/40 text-xs text-[var(--danger-text)] flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="rec-title"
                  className="block text-xs font-semibold text-[var(--text-primary)]"
                >
                  Lecture Title
                </label>
                <input
                  id="rec-title"
                  type="text"
                  required
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Week 4: Thermodynamics & Entropy"
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="rec-desc"
                  className="block text-xs font-semibold text-[var(--text-primary)]"
                >
                  Notes or Topic Summary (optional)
                </label>
                <textarea
                  id="rec-desc"
                  rows={2}
                  maxLength={400}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional topic summary for your archive..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs sm:text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)] resize-none"
                />
              </div>

              {/* Honest Capture Scope & Participant Disclosure */}
              <div className="p-3.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] space-y-2.5 text-xs">
                <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  <span>What This Recording Captures</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[11px] text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1.5">
                    <Mic className="w-3 h-3 text-[var(--accent-text)]" />
                    Teacher Voice {captureSummary.teacherAudio ? '(Active)' : '(Muted)'}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Video className="w-3 h-3 text-[var(--accent-text)]" />
                    Stage Camera {captureSummary.teacherVideo ? '(Live)' : '(Slate)'}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <MonitorUp className="w-3 h-3 text-[var(--accent-text)]" />
                    Screen / Slides {captureSummary.screenShare ? '(Active)' : '(If shared)'}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <PenLine className="w-3 h-3 text-[var(--accent-text)]" />
                    Blackboard {captureSummary.blackboardIncluded ? '(On stage)' : '(When open)'}
                  </span>
                  <span className="col-span-2 inline-flex items-center gap-1.5">
                    <Users className="w-3 h-3 text-[var(--accent-text)]" />
                    Mixed classroom voices · Live captions saved as WebVTT
                  </span>
                </div>
                <div className="pt-2 border-t border-[var(--border-subtle)] flex items-start gap-2 text-[11px] text-[var(--text-secondary)] leading-relaxed">
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0 mt-0.5" />
                  <span>
                    All participants are immediately notified when recording begins or pauses.
                    Private chats and direct messages are never captured. Recordings stay private
                    until you explicitly publish or export them.
                  </span>
                </div>
              </div>
            </form>
          )}

          {mode === 'confirm-stop' && (
            <div className="space-y-4 text-sm text-[var(--text-primary)]">
              <div className="p-4 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-strong)] flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#ef4444]">
                  <Radio className="w-4 h-4 animate-pulse" />
                  <span>{status === 'paused' ? 'Recording Paused' : 'Currently Recording'}</span>
                </span>
                <span className="font-mono text-base font-bold tabular-nums">
                  {formatDurationClock(durationSec)}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                Stopping will finalize your video and upload any remaining segments so you can save
                it to Google Drive, download it to your device, or keep it in your hall archive.
              </p>
            </div>
          )}

          {mode === 'processing' && (
            <div className="space-y-4">
              {status === 'failed' ? (
                <div className="p-4 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/45 space-y-2.5">
                  <div className="flex items-start gap-2 text-xs sm:text-sm font-semibold text-[var(--danger-text)]">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMessage || 'Upload or processing did not finish.'}</span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    Your recorded segments are safeguarded locally in your browser recovery cache so
                    no lecture content is lost.
                  </p>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] space-y-3">
                  <div className="flex items-center justify-between text-xs font-medium text-[var(--text-primary)]">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-text)]" />
                      <span>
                        {status === 'uploading'
                          ? 'Uploading recorded lecture segments…'
                          : 'Transcoding & preparing playback…'}
                      </span>
                    </span>
                    <span className="font-mono tabular-nums">{uploadProgressPct}%</span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-[var(--bg-input)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent)] transition-all duration-300"
                      style={{ width: `${Math.max(8, uploadProgressPct)}%` }}
                    />
                  </div>
                </div>
              )}

              {status === 'failed' && (
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('on');
                      onRetryPendingUpload();
                    }}
                    className="flex-1 min-h-[42px] px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Retry Upload &amp; Process</span>
                  </button>
                  {hasLocalBackup && (
                    <button
                      type="button"
                      onClick={() => {
                        playMechanicalClick('on');
                        onDownloadLocalBackup();
                      }}
                      className="flex-1 min-h-[42px] px-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <HardDriveDownload className="w-4 h-4 text-[var(--accent-text)]" />
                      <span>Save Local Recovery File</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {mode === 'ready' && completedRecording && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/40 flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-[var(--accent-text)] shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                    {completedRecording.title}
                  </div>
                  <div className="text-xs text-[var(--text-secondary)]">
                    Duration: {formatDurationClock(completedRecording.durationSec)} · Format:{' '}
                    {completedRecording.ext.toUpperCase()} ·{' '}
                    {(completedRecording.fileSizeBytes / (1024 * 1024)).toFixed(1)} MB
                  </div>
                </div>
              </div>

              {cloudError && (
                <div className="p-3 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/40 text-xs text-[var(--danger-text)]">
                  {cloudError}
                </div>
              )}

              <div className="space-y-2">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  Your lecture recording is ready. Where would you like to save it?
                </p>

                {/* Direct Device Download */}
                <button
                  type="button"
                  disabled={downloadPct !== null && downloadPct < 100}
                  onClick={() => void handleDeviceDownload()}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <Download className="w-4 h-4" />
                    <span>Download Directly to Device</span>
                  </span>
                  {downloadPct !== null && (
                    <span className="font-mono text-[11px]">
                      {downloadPct === 100 ? 'Saved' : `${downloadPct}%`}
                    </span>
                  )}
                </button>

                {/* OneDrive & Dropbox (only shown as active when configured) */}
                {availability?.onedrive.configured && (
                  <button
                    type="button"
                    disabled={cloudBusy !== null}
                    onClick={() => void handleSaveToCloud('onedrive')}
                    className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-primary)] flex items-center justify-between gap-2 cursor-pointer disabled:opacity-60"
                  >
                    <span className="inline-flex items-center gap-2">
                      {cloudBusy === 'onedrive' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Cloud className="w-4 h-4 text-[var(--accent-text)]" />
                      )}
                      <span>
                        {oneDriveConn
                          ? `Save to OneDrive (${oneDriveConn.accountLabel})`
                          : 'Connect & Save to OneDrive'}
                      </span>
                    </span>
                  </button>
                )}

                {availability?.dropbox.configured && (
                  <button
                    type="button"
                    disabled={cloudBusy !== null}
                    onClick={() => void handleSaveToCloud('dropbox')}
                    className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-primary)] flex items-center justify-between gap-2 cursor-pointer disabled:opacity-60"
                  >
                    <span className="inline-flex items-center gap-2">
                      {cloudBusy === 'dropbox' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Cloud className="w-4 h-4 text-[var(--accent-text)]" />
                      )}
                      <span>
                        {dropboxConn
                          ? `Save to Dropbox (${dropboxConn.accountLabel})`
                          : 'Connect & Save to Dropbox'}
                      </span>
                    </span>
                  </button>
                )}
              </div>

              {/* Archive Visibility & Student Access Controls (Private by default) */}
              <div className="p-3.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                    <Server className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                    <span>Hall Archive Access (30-Day Temporary)</span>
                  </span>
                  <button
                    type="button"
                    onClick={onOpenCloudSettings}
                    className="text-[11px] text-[var(--accent-text)] hover:underline cursor-pointer"
                  >
                    Cloud Settings
                  </button>
                </div>

                <label className="flex items-center justify-between gap-2 cursor-pointer py-1">
                  <span className="text-[var(--text-secondary)]">
                    Publish to students in this hall&apos;s Archive tab
                  </span>
                  <input
                    type="checkbox"
                    disabled={metaSaving}
                    checked={completedRecording.published}
                    onChange={(e) => void handlePatchSettings({ published: e.target.checked })}
                    className="accent-[var(--accent)] w-4 h-4 cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 cursor-pointer py-1">
                  <span className="text-[var(--text-secondary)]">
                    Allow students to download recording file
                  </span>
                  <input
                    type="checkbox"
                    disabled={metaSaving}
                    checked={completedRecording.allowStudentDownload}
                    onChange={(e) =>
                      void handlePatchSettings({ allowStudentDownload: e.target.checked })
                    }
                    className="accent-[var(--accent)] w-4 h-4 cursor-pointer"
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[var(--bg-header)] border-t border-[var(--border-subtle)] flex items-center justify-end gap-2 shrink-0">
          {mode === 'setup' && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="recording-setup-form"
                disabled={starting}
                className="min-h-[40px] px-4 rounded-xl bg-[#dc2626] hover:bg-[#b91c1c] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <span className="w-2.5 h-2.5 rounded-full bg-white" />
                <span>{starting ? 'Starting…' : 'Start Recording'}</span>
              </button>
            </>
          )}

          {mode === 'confirm-stop' && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
              >
                Keep Recording
              </button>
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('off');
                  onConfirmStopRecording();
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#dc2626] hover:bg-[#b91c1c] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop &amp; Save Recording</span>
              </button>
            </>
          )}

          {mode === 'ready' && (
            <>
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  onOpenArchive();
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
              >
                Open Lecture Archive
              </button>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold cursor-pointer"
              >
                Done
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
