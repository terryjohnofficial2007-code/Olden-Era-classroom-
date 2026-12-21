import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Captions,
  Check,
  CheckCircle2,
  Cloud,
  Download,
  Edit3,
  ExternalLink,
  Film,
  Globe,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { LectureRecordingRecord } from '../types/classroom';
import { LinkClassification } from '../utils/links';
import {
  downloadRecordingWithProgress,
  formatDurationClock,
} from '../hooks/useLectureRecorder';
import { useMediaZoomMap } from '../hooks/useMediaZoomMap';
import {
  getCloudConnection,
  subscribeCloudConnections,
} from '../utils/cloudAuth';
import { classifyLink } from '../utils/links';
import {
  ASPECT_RATIO_OPTIONS,
  AspectRatioOption,
  DISPLAY_MODE_OPTIONS,
  DisplayFitMode,
  exitAnyFullscreen,
  getActiveFullscreenElement,
  requestElementFullscreen,
} from '../utils/mediaViewport';
import { playMechanicalClick } from '../utils/sound';
import { FullscreenMediaControlsBar } from './FullscreenMediaControlsBar';
import { ZoomableMediaStage } from './ZoomableMediaStage';

interface LectureArchivePanelProps {
  roomCode: string;
  isHost: boolean;
  apiToken: string | null;
  refreshSignal?: number;
  onOpenCloudSettings: () => void;
  onSelectExternalLink?: (link: LinkClassification) => void;
}

export const LectureArchivePanel: React.FC<LectureArchivePanelProps> = ({
  roomCode,
  isHost,
  apiToken,
  refreshSignal = 0,
  onOpenCloudSettings,
  onSelectExternalLink,
}) => {
  const [recordings, setRecordings] = useState<LectureRecordingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [watchingRec, setWatchingRec] = useState<LectureRecordingRecord | null>(null);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [downloadProgress, setDownloadProgress] = useState<Map<string, number>>(new Map());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LectureRecordingRecord | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [, setTick] = useState(0);

  // Archive player viewport, aspect ratio, zoom, and custom playback state
  const archivePlayerShellRef = useRef<HTMLDivElement | null>(null);
  const archiveVideoRef = useRef<HTMLVideoElement | null>(null);
  const archiveNativeFsRef = useRef(false);
  const archiveFrameSizeRef = useRef({ width: 640, height: 360 });
  const archiveZoom = useMediaZoomMap();
  const [archiveFullscreen, setArchiveFullscreen] = useState(false);
  const [archiveNaturalDims, setArchiveNaturalDims] = useState<{
    width: number | null;
    height: number | null;
  }>({ width: null, height: null });
  const [playerPlaying, setPlayerPlaying] = useState(true);
  const [playerMuted, setPlayerMuted] = useState(false);
  const [playerTimeSec, setPlayerTimeSec] = useState(0);
  const [playerDurationSec, setPlayerDurationSec] = useState(0);
  const [playerCaptionsOn, setPlayerCaptionsOn] = useState(true);
  const [activeCueLines, setActiveCueLines] = useState<string[]>([]);
  const lastCueKeyRef = useRef('');
  const [mediaToken, setMediaToken] = useState<string | null>(null);
  const [mediaTokenError, setMediaTokenError] = useState<string | null>(null);

  const syncArchiveTextTracks = useCallback(
    (captionsEnabled = playerCaptionsOn) => {
      const v = archiveVideoRef.current;
      if (!v || !v.textTracks || v.textTracks.length === 0) {
        if (lastCueKeyRef.current !== '') {
          lastCueKeyRef.current = '';
          setActiveCueLines([]);
        }
        return;
      }
      const nextMode: TextTrackMode = captionsEnabled ? 'hidden' : 'disabled';
      const lines: string[] = [];
      for (let i = 0; i < v.textTracks.length; i += 1) {
        const track = v.textTracks[i];
        if (track.mode !== nextMode) {
          track.mode = nextMode;
        }
        if (captionsEnabled && track.activeCues) {
          for (let j = 0; j < track.activeCues.length; j += 1) {
            const cueText = (track.activeCues[j] as unknown as { text?: string })?.text?.trim();
            if (cueText) lines.push(cueText);
          }
        }
      }
      const cueKey = lines.join('\n');
      if (cueKey !== lastCueKeyRef.current) {
        lastCueKeyRef.current = cueKey;
        setActiveCueLines(lines);
      }
    },
    [playerCaptionsOn],
  );

  useEffect(() => {
    return subscribeCloudConnections(() => setTick((t) => t + 1));
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      if (archiveNativeFsRef.current && !getActiveFullscreenElement()) {
        archiveNativeFsRef.current = false;
        setArchiveFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    document.addEventListener('mozfullscreenchange', onFsChange);
    document.addEventListener('MSFullscreenChange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
      document.removeEventListener('mozfullscreenchange', onFsChange);
      document.removeEventListener('MSFullscreenChange', onFsChange);
    };
  }, []);

  const toggleArchiveFullscreen = useCallback(() => {
    playMechanicalClick('on');
    setArchiveFullscreen((prev) => {
      const next = !prev;
      if (next) {
        const target = archivePlayerShellRef.current ?? document.documentElement;
        void requestElementFullscreen(target).then((entered) => {
          archiveNativeFsRef.current = entered;
        });
      } else {
        archiveNativeFsRef.current = false;
        void exitAnyFullscreen();
      }
      return next;
    });
  }, []);

  const closeArchivePlayer = useCallback(() => {
    archiveNativeFsRef.current = false;
    void exitAnyFullscreen();
    setArchiveFullscreen(false);
    setWatchingRec(null);
  }, []);

  useEffect(() => {
    if (!watchingRec) {
      setMediaToken(null);
      setMediaTokenError(null);
      return;
    }
    setPlayerTimeSec(0);
    setPlayerDurationSec(watchingRec.durationSec || 0);
    setPlayerPlaying(true);
    setPlayerCaptionsOn(true);
    lastCueKeyRef.current = '';
    setActiveCueLines([]);
    setArchiveNaturalDims({ width: null, height: null });
    setMediaToken(null);
    setMediaTokenError(null);

    if (!apiToken) {
      setMediaTokenError('Missing classroom authorization.');
      return;
    }

    let cancelled = false;
    void fetch(`/api/recordings/${encodeURIComponent(watchingRec.id)}/media-token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiToken}` },
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          mediaToken?: string;
          error?: string;
        };
        if (!res.ok || !data.mediaToken) {
          throw new Error(data.error || 'Could not authorize recording playback.');
        }
        if (!cancelled) {
          setMediaToken(data.mediaToken);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setMediaTokenError(
            err instanceof Error ? err.message : 'Unable to unlock lecture playback.',
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [watchingRec, apiToken]);

  useEffect(() => {
    const v = archiveVideoRef.current;
    if (!v || !watchingRec?.hasCaptions || !mediaToken) return;

    syncArchiveTextTracks(playerCaptionsOn);

    const onCueChange = () => syncArchiveTextTracks(playerCaptionsOn);
    const tracks = v.textTracks;
    for (let i = 0; i < tracks.length; i += 1) {
      tracks[i].addEventListener('cuechange', onCueChange);
    }
    return () => {
      for (let i = 0; i < tracks.length; i += 1) {
        tracks[i].removeEventListener('cuechange', onCueChange);
      }
    };
  }, [watchingRec?.id, watchingRec?.hasCaptions, mediaToken, playerCaptionsOn, syncArchiveTextTracks]);

  const loadArchive = useCallback(async () => {
    if (!apiToken) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomCode)}/recordings`, {
        headers: { Authorization: `Bearer ${apiToken}` },
      });
      const data = (await res.json()) as {
        recordings?: LectureRecordingRecord[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Could not load lecture archive.');
      }
      setRecordings(data.recordings || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load lecture recordings.');
    } finally {
      setLoading(false);
    }
  }, [roomCode, apiToken]);

  useEffect(() => {
    void loadArchive();
  }, [loadArchive, refreshSignal]);

  const patchRecording = async (
    id: string,
    payload: {
      title?: string;
      description?: string;
      published?: boolean;
      allowStudentDownload?: boolean;
    },
  ) => {
    if (!apiToken) return;
    setSavingId(id);
    setError(null);
    try {
      const res = await fetch(`/api/recordings/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        recording?: LectureRecordingRecord;
        error?: string;
      };
      if (!res.ok || !data.recording) {
        throw new Error(data.error || 'Failed to update recording.');
      }
      setRecordings((prev) => prev.map((r) => (r.id === id ? data.recording! : r)));
      setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSavingId(null);
    }
  };

  const handleDownload = async (rec: LectureRecordingRecord) => {
    if (!apiToken) return;
    playMechanicalClick('on');
    setError(null);
    setDownloadProgress((prev) => new Map(prev).set(rec.id, 1));
    try {
      await downloadRecordingWithProgress(rec, apiToken, (pct) => {
        setDownloadProgress((prev) => new Map(prev).set(rec.id, pct));
      });
      window.setTimeout(() => {
        setDownloadProgress((prev) => {
          const next = new Map(prev);
          next.delete(rec.id);
          return next;
        });
      }, 2200);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
      setDownloadProgress((prev) => {
        const next = new Map(prev);
        next.delete(rec.id);
        return next;
      });
    }
  };

  const handleConfirmDelete = async (deleteCloud: boolean) => {
    if (!deleteTarget || !apiToken || deleteBusy) return;
    playMechanicalClick('off');
    setDeleteBusy(true);
    setError(null);
    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${apiToken}`,
      };
      if (deleteCloud && deleteTarget.cloudFile) {
        if (deleteTarget.cloudFile.provider === 'google_drive') {
          throw new Error(
            'Google Drive sync is disabled. Choose "Remove from Olden Era Archive Only".',
          );
        }
        const conn = getCloudConnection(deleteTarget.cloudFile.provider);
        if (!conn) {
          throw new Error(
            'Reconnect your cloud storage account to remove the remote file, or choose "Remove from Olden Era Archive Only".',
          );
        }
        headers['x-cloud-access-token'] = conn.accessToken;
      }

      const res = await fetch(
        `/api/recordings/${encodeURIComponent(deleteTarget.id)}?deleteCloud=${deleteCloud ? 'true' : 'false'}`,
        {
          method: 'DELETE',
          headers,
        },
      );
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Could not delete recording.');
      }
      setRecordings((prev) => prev.filter((r) => r.id !== deleteTarget.id));
      if (watchingRec?.id === deleteTarget.id) setWatchingRec(null);
      setDeleteTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const openCloudUrl = (rawUrl: string) => {
    const cls = classifyLink(rawUrl);
    if (cls.kind === 'external' && onSelectExternalLink) {
      onSelectExternalLink(cls);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Top Bar */}
      <div className="p-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-recessed)] flex items-center justify-between gap-2 shrink-0">
        <div>
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">Lecture Archive</h3>
          <p className="text-[11px] text-[var(--text-secondary)]">
            {isHost
              ? 'Manage, publish, download, or back up recordings.'
              : 'Published lectures shared by your lecturer.'}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {isHost && (
            <button
              type="button"
              onClick={() => {
                playMechanicalClick('on');
                onOpenCloudSettings();
              }}
              className="min-h-[32px] px-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-[11px] font-medium text-[var(--accent-text)] inline-flex items-center gap-1 cursor-pointer"
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>Cloud</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadArchive()}
            aria-label="Refresh archive"
            className="min-w-[32px] min-h-[32px] rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto lecture-scroll p-3.5 space-y-3">
        {error && (
          <div className="p-3 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/40 text-xs text-[var(--danger-text)] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {loading && recordings.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--text-secondary)] flex flex-col items-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-[var(--accent-text)]" />
            <span>Loading recordings…</span>
          </div>
        ) : recordings.length === 0 ? (
          <div className="py-10 px-4 text-center space-y-2">
            <Film className="w-7 h-7 text-[var(--text-muted)] mx-auto" />
            <p className="text-sm font-medium text-[var(--text-primary)]">No recordings yet</p>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {isHost
                ? 'Press the small red record button in the classroom bar whenever you are ready to record a lecture.'
                : 'No published lecture recordings are available in this hall yet.'}
            </p>
          </div>
        ) : (
          recordings.map((rec) => {
            const isReady = rec.status === 'ready';
            const dlPct = downloadProgress.get(rec.id);
            const isEditing = editingId === rec.id;

            return (
              <div
                key={rec.id}
                className="p-3 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] space-y-2.5"
              >
                {isEditing ? (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      maxLength={120}
                      className="w-full min-h-[36px] px-2.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
                    />
                    <textarea
                      rows={2}
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      maxLength={400}
                      placeholder="Description..."
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)] resize-none"
                    />
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-2.5 py-1 rounded-lg bg-[var(--bg-elevated)] text-[11px] text-[var(--text-secondary)] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingId === rec.id}
                        onClick={() =>
                          void patchRecording(rec.id, { title: editTitle, description: editDesc })
                        }
                        className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-[11px] font-semibold cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] truncate">
                        {rec.title}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
                        <span>{new Date(rec.createdAt).toLocaleDateString()}</span>
                        <span>·</span>
                        <span className="font-mono">{formatDurationClock(rec.durationSec)}</span>
                        <span>·</span>
                        <span>{(rec.fileSizeBytes / (1024 * 1024)).toFixed(1)} MB</span>
                      </div>
                    </div>

                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wide shrink-0 ${
                        rec.status === 'ready'
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                          : rec.status === 'failed'
                          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {rec.status}
                    </span>
                  </div>
                )}

                {rec.description && !isEditing && (
                  <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                    {rec.description}
                  </p>
                )}

                {rec.status === 'failed' && rec.errorMessage && (
                  <p className="text-[11px] text-[var(--danger-text)]">{rec.errorMessage}</p>
                )}

                {rec.cloudFile && (
                  <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px]">
                    <span className="inline-flex items-center gap-1.5 text-[var(--text-primary)] truncate">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                      <span className="truncate">
                        {rec.cloudFile.provider === 'google_drive'
                          ? 'Google Drive'
                          : rec.cloudFile.provider === 'onedrive'
                          ? 'OneDrive'
                          : 'Dropbox'}{' '}
                        · {rec.cloudFile.folderName}
                      </span>
                    </span>
                    {rec.cloudFile.webUrl && (
                      <button
                        type="button"
                        onClick={() => openCloudUrl(rec.cloudFile!.webUrl)}
                        className="text-[var(--accent-text)] inline-flex items-center gap-1 hover:underline shrink-0 cursor-pointer"
                      >
                        <span>Open</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {isReady && (
                    <button
                      type="button"
                      onClick={() => {
                        playMechanicalClick('on');
                        setPlaybackRate(1);
                        setWatchingRec(rec);
                      }}
                      className="min-h-[30px] px-2.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                      <span>Watch</span>
                    </button>
                  )}

                  {isReady && (isHost || rec.allowStudentDownload) && (
                    <button
                      type="button"
                      onClick={() => void handleDownload(rec)}
                      className="min-h-[30px] px-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-[11px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3 h-3 text-[var(--accent-text)]" />
                      <span>
                        {dlPct !== undefined ? (dlPct === 100 ? 'Saved' : `${dlPct}%`) : 'Download'}
                      </span>
                    </button>
                  )}

                  {isHost && (
                    <>
                      {isReady && (
                        <button
                          type="button"
                          disabled={savingId === rec.id}
                          onClick={() => void patchRecording(rec.id, { published: !rec.published })}
                          className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                            rec.published
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)]/50 text-[var(--accent-text)]'
                              : 'bg-[var(--bg-input)] border-[var(--border-strong)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {rec.published ? (
                            <>
                              <Globe className="w-3 h-3" />
                              <span>Published</span>
                            </>
                          ) : (
                            <>
                              <Lock className="w-3 h-3" />
                              <span>Private</span>
                            </>
                          )}
                        </button>
                      )}

                      {isReady && (
                        <button
                          type="button"
                          disabled={savingId === rec.id}
                          onClick={() =>
                            void patchRecording(rec.id, {
                              allowStudentDownload: !rec.allowStudentDownload,
                            })
                          }
                          title="Toggle whether students can download the file"
                          className={`min-h-[30px] px-2 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                            rec.allowStudentDownload
                              ? 'bg-[var(--bg-elevated)] border-[var(--accent)]/40 text-[var(--accent-text)]'
                              : 'bg-[var(--bg-input)] border-[var(--border-subtle)] text-[var(--text-muted)]'
                          }`}
                        >
                          <Check className="w-3 h-3" />
                          <span>Student DL</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(rec.id);
                          setEditTitle(rec.title);
                          setEditDesc(rec.description);
                        }}
                        aria-label={`Edit ${rec.title}`}
                        className="min-h-[30px] px-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          playMechanicalClick('off');
                          setDeleteTarget(rec);
                        }}
                        aria-label={`Delete ${rec.title}`}
                        className="ml-auto min-h-[30px] px-2 rounded-lg bg-[var(--danger-soft)] border border-[var(--danger)]/35 text-[var(--danger-text)] hover:bg-[var(--danger)] hover:text-white inline-flex items-center cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Watch Playback Modal with True Fullscreen, Aspect Ratio, Pinch Zoom & WebVTT Captions */}
      {watchingRec && apiToken && (() => {
        const archiveMediaKey = `archive:${watchingRec.id}`;
        const archiveTransform = archiveZoom.getTransform(archiveMediaKey);
        const togglePlayPause = () => {
          const v = archiveVideoRef.current;
          if (!v) return;
          if (v.paused) {
            void v.play();
          } else {
            v.pause();
          }
        };
        const toggleMute = () => {
          const v = archiveVideoRef.current;
          if (!v) return;
          v.muted = !v.muted;
          setPlayerMuted(v.muted);
        };
        const toggleTrackCaptions = () => {
          const next = !playerCaptionsOn;
          setPlayerCaptionsOn(next);
          syncArchiveTextTracks(next);
        };

        return (
          <div
            ref={archivePlayerShellRef}
            role="dialog"
            aria-modal="true"
            aria-label={`Watch ${watchingRec.title}`}
            className={
              archiveFullscreen
                ? 'fixed inset-0 z-50 w-screen h-dvh-fallback bg-black flex flex-col overflow-hidden overscroll-none'
                : 'fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-5'
            }
          >
            <div
              className={
                archiveFullscreen
                  ? 'w-full h-full flex flex-col bg-black overflow-hidden relative'
                  : 'w-full max-w-4xl max-h-[92dvh] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl overflow-hidden shadow-2xl flex flex-col'
              }
            >
              {/* Top Header */}
              {archiveFullscreen ? (
                <div className="pointer-events-none fixed top-[max(0.625rem,env(safe-area-inset-top))] left-[max(0.625rem,env(safe-area-inset-left))] right-[max(0.625rem,env(safe-area-inset-right))] z-50 flex items-center justify-between gap-2">
                  <div className="pointer-events-auto min-w-0 max-w-[65%] px-3 py-1.5 rounded-xl bg-black/72 border border-white/15 backdrop-blur-md text-white">
                    <h4 className="text-xs sm:text-sm font-semibold truncate">{watchingRec.title}</h4>
                  </div>
                  <div className="pointer-events-auto flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={toggleArchiveFullscreen}
                      aria-label="Exit fullscreen player"
                      title="Exit fullscreen"
                      className="min-w-[40px] min-h-[40px] rounded-xl bg-[var(--accent)] text-[var(--accent-contrast)] border border-[var(--accent)] flex items-center justify-center cursor-pointer shadow-lg"
                    >
                      <Minimize2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={closeArchivePlayer}
                      aria-label="Close video player"
                      className="min-w-[40px] min-h-[40px] rounded-xl bg-black/75 border border-white/20 text-white hover:bg-black flex items-center justify-center cursor-pointer shadow-lg"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="px-3.5 sm:px-4 py-2.5 sm:py-3 bg-[var(--bg-header)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {watchingRec.title}
                    </h4>
                    <p className="text-[11px] text-[var(--text-secondary)] truncate">
                      {watchingRec.lecturerName} · {watchingRec.hallTitle}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={toggleArchiveFullscreen}
                      aria-label="Expand playback fullscreen"
                      title="Expand fullscreen"
                      className="min-w-[36px] min-h-[36px] rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer"
                    >
                      <Maximize2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={closeArchivePlayer}
                      aria-label="Close video player"
                      className="min-w-[36px] min-h-[36px] rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* Zoomable Video Stage */}
              <div
                className={
                  archiveFullscreen
                    ? 'flex-1 min-h-0 bg-black relative'
                    : 'w-full h-[min(56dvh,460px)] bg-black relative'
                }
              >
                {mediaToken ? (
                  <ZoomableMediaStage
                    mediaKey={archiveMediaKey}
                    transform={archiveTransform}
                    onTransformChange={(next) => archiveZoom.setTransform(archiveMediaKey, next)}
                    aspectRatio={archiveZoom.aspectRatio}
                    displayMode={archiveZoom.displayMode}
                    naturalWidth={archiveNaturalDims.width}
                    naturalHeight={archiveNaturalDims.height}
                    isPresentation
                    enableGestures
                    showInlineZoomControls={!archiveFullscreen}
                    inlineControlsClassName="bottom-3 right-3"
                    isFullscreen={archiveFullscreen}
                    onFrameSizeChange={(w, h) => {
                      archiveFrameSizeRef.current = { width: w, height: h };
                    }}
                  >
                    {({ objectFit }) => (
                      <video
                        ref={archiveVideoRef}
                        id="olden-era-archive-player"
                        controls={false}
                        playsInline
                        autoPlay
                        onClick={togglePlayPause}
                        className={`w-full h-full ${
                          objectFit === 'cover' ? 'object-cover' : 'object-contain'
                        } select-none cursor-pointer`}
                        src={`/api/recordings/${encodeURIComponent(watchingRec.id)}/stream?mt=${encodeURIComponent(mediaToken)}`}
                        onLoadedMetadata={(e) => {
                          const v = e.currentTarget;
                          v.playbackRate = playbackRate;
                          setPlayerDurationSec(
                            Number.isFinite(v.duration) && v.duration > 0
                              ? v.duration
                              : watchingRec.durationSec || 0,
                          );
                          if (v.videoWidth > 0 && v.videoHeight > 0) {
                            setArchiveNaturalDims({ width: v.videoWidth, height: v.videoHeight });
                          }
                          syncArchiveTextTracks(playerCaptionsOn);
                        }}
                        onResize={(e) => {
                          const v = e.currentTarget;
                          if (v.videoWidth > 0 && v.videoHeight > 0) {
                            setArchiveNaturalDims({ width: v.videoWidth, height: v.videoHeight });
                          }
                        }}
                        onPlay={() => setPlayerPlaying(true)}
                        onPause={() => setPlayerPlaying(false)}
                        onTimeUpdate={(e) => {
                          setPlayerTimeSec(e.currentTarget.currentTime);
                          if (watchingRec.hasCaptions && playerCaptionsOn) {
                            syncArchiveTextTracks(true);
                          }
                        }}
                        onVolumeChange={(e) => setPlayerMuted(e.currentTarget.muted)}
                      >
                        {watchingRec.hasCaptions && (
                          <track
                            kind="captions"
                            label="Captions"
                            srcLang="en"
                            default
                            onLoad={() => syncArchiveTextTracks(playerCaptionsOn)}
                            src={`/api/recordings/${encodeURIComponent(watchingRec.id)}/captions.vtt?mt=${encodeURIComponent(mediaToken)}`}
                          />
                        )}
                      </video>
                    )}
                  </ZoomableMediaStage>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-white/80 gap-2">
                    {mediaTokenError ? (
                      <>
                        <AlertCircle className="w-6 h-6 text-amber-400" />
                        <p className="text-xs max-w-xs">{mediaTokenError}</p>
                      </>
                    ) : (
                      <>
                        <Loader2 className="w-6 h-6 animate-spin text-[#e5a94e]" />
                        <p className="text-xs">Authorizing secure lecture stream…</p>
                      </>
                    )}
                  </div>
                )}

                {watchingRec.hasCaptions && playerCaptionsOn && activeCueLines.length > 0 && (
                  <div
                    aria-live="polite"
                    className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-40 w-[min(92%,38rem)] flex flex-col items-center ${
                      archiveFullscreen
                        ? 'bottom-[max(9.5rem,calc(env(safe-area-inset-bottom)+8.75rem))]'
                        : 'bottom-3'
                    }`}
                  >
                    <div className="rounded-xl bg-black/82 border border-white/15 backdrop-blur-sm px-3.5 py-1.5 text-center text-xs sm:text-sm font-medium text-[#f6efe0] shadow-lg whitespace-pre-line">
                      {activeCueLines.join('\n')}
                    </div>
                  </div>
                )}
              </div>

              {/* Playback Timeline & Controls (kept outside zoom layer so scrubber never scales or clips) */}
              <div
                className={
                  archiveFullscreen
                    ? 'pointer-events-auto fixed left-1/2 -translate-x-1/2 bottom-[max(4.5rem,calc(env(safe-area-inset-bottom)+4rem))] z-50 w-[min(94vw,40rem)] px-3 py-2 rounded-2xl bg-black/78 border border-white/15 backdrop-blur-md text-white space-y-1.5 shadow-xl'
                    : 'px-3.5 py-2.5 bg-[var(--bg-header)] border-t border-[var(--border-subtle)] space-y-2'
                }
              >
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={togglePlayPause}
                    aria-label={playerPlaying ? 'Pause recording' : 'Play recording'}
                    className={`min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center shrink-0 cursor-pointer ${
                      archiveFullscreen
                        ? 'bg-white/15 hover:bg-white/25 text-white'
                        : 'bg-[var(--accent)] text-[var(--accent-contrast)] hover:bg-[var(--accent-hover)]'
                    }`}
                  >
                    {playerPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  </button>

                  <input
                    type="range"
                    aria-label="Seek recording timeline"
                    min={0}
                    max={Math.max(1, Math.floor(playerDurationSec || watchingRec.durationSec || 1))}
                    value={Math.min(
                      Math.floor(playerTimeSec),
                      Math.max(1, Math.floor(playerDurationSec || watchingRec.durationSec || 1)),
                    )}
                    onChange={(e) => {
                      const nextTime = Number(e.target.value);
                      if (archiveVideoRef.current) {
                        archiveVideoRef.current.currentTime = nextTime;
                      }
                      setPlayerTimeSec(nextTime);
                    }}
                    className="flex-1 min-w-0 accent-[var(--accent)] cursor-pointer"
                  />

                  <span
                    className={`text-[11px] font-mono tabular-nums shrink-0 ${
                      archiveFullscreen ? 'text-white/90' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {formatDurationClock(Math.floor(playerTimeSec))} /{' '}
                    {formatDurationClock(Math.floor(playerDurationSec || watchingRec.durationSec || 0))}
                  </span>

                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={playerMuted ? 'Unmute recording audio' : 'Mute recording audio'}
                    className={`min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center shrink-0 cursor-pointer ${
                      archiveFullscreen
                        ? 'text-white/90 hover:bg-white/15'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                    }`}
                  >
                    {playerMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>

                  {watchingRec.hasCaptions && (
                    <button
                      type="button"
                      onClick={toggleTrackCaptions}
                      aria-label="Toggle lecture captions"
                      aria-pressed={playerCaptionsOn}
                      className={`min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center shrink-0 cursor-pointer ${
                        playerCaptionsOn
                          ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                          : archiveFullscreen
                          ? 'text-white/80 hover:bg-white/15'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
                      }`}
                    >
                      <Captions className="w-4 h-4" />
                    </button>
                  )}

                  <select
                    aria-label="Playback speed"
                    value={playbackRate}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setPlaybackRate(next);
                      if (archiveVideoRef.current) archiveVideoRef.current.playbackRate = next;
                    }}
                    className={`px-1.5 py-1 rounded-lg border text-xs cursor-pointer ${
                      archiveFullscreen
                        ? 'bg-black/75 border-white/25 text-white'
                        : 'bg-[var(--bg-input)] border-[var(--border-strong)] text-[var(--text-primary)]'
                    }`}
                  >
                    {[0.75, 1, 1.25, 1.5, 2].map((spd) => (
                      <option key={spd} value={spd}>
                        {spd}x
                      </option>
                    ))}
                  </select>
                </div>

                {!archiveFullscreen && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <label className="text-[var(--text-secondary)] inline-flex items-center gap-1">
                        <span>Ratio</span>
                        <select
                          aria-label="Archive video aspect ratio"
                          value={archiveZoom.aspectRatio}
                          onChange={(e) =>
                            archiveZoom.setAspectRatio(e.target.value as AspectRatioOption)
                          }
                          className="px-2 py-1 rounded-lg bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
                        >
                          {ASPECT_RATIO_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-[var(--text-secondary)] inline-flex items-center gap-1">
                        <span>Mode</span>
                        <select
                          aria-label="Archive video display mode"
                          value={archiveZoom.displayMode}
                          onChange={(e) =>
                            archiveZoom.setDisplayMode(e.target.value as DisplayFitMode)
                          }
                          className="px-2 py-1 rounded-lg bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
                        >
                          {DISPLAY_MODE_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <span className="text-[var(--text-muted)]">
                      Pinch or double-tap video to inspect details
                    </span>
                  </div>
                )}
              </div>

              {archiveFullscreen && (
                <FullscreenMediaControlsBar
                  compact
                  aspectRatio={archiveZoom.aspectRatio}
                  onChangeAspectRatio={archiveZoom.setAspectRatio}
                  displayMode={archiveZoom.displayMode}
                  onChangeDisplayMode={archiveZoom.setDisplayMode}
                  zoomScale={archiveTransform.scale}
                  onZoomIn={() =>
                    archiveZoom.zoomIn(
                      archiveMediaKey,
                      archiveFrameSizeRef.current.width,
                      archiveFrameSizeRef.current.height,
                    )
                  }
                  onZoomOut={() =>
                    archiveZoom.zoomOut(
                      archiveMediaKey,
                      archiveFrameSizeRef.current.width,
                      archiveFrameSizeRef.current.height,
                    )
                  }
                  onResetZoom={() => archiveZoom.resetZoom(archiveMediaKey)}
                  targetLabel={watchingRec.title}
                />
              )}
            </div>
          </div>
        );
      })()}

      {/* Explicit Archive vs Cloud Deletion Confirmation Modal */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm recording deletion"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl p-5 shadow-2xl space-y-4">
            <div className="space-y-1.5">
              <h4
                className="text-base font-semibold text-[var(--text-primary)]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Delete Lecture Recording?
              </h4>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                You are about to remove <strong className="text-[var(--text-primary)]">{deleteTarget.title}</strong>.
                {deleteTarget.cloudFile
                  ? ' This recording also has a backup in your connected cloud storage. Choose carefully:'
                  : ' This will permanently remove the recording from the Olden Era archive.'}
              </p>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => void handleConfirmDelete(false)}
                className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--danger)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer disabled:opacity-60"
              >
                {deleteTarget.cloudFile
                  ? 'Remove from Olden Era Archive Only (Keep Cloud Copy)'
                  : 'Confirm Delete Recording'}
              </button>

              {deleteTarget.cloudFile && (
                <button
                  type="button"
                  disabled={deleteBusy}
                  onClick={() => void handleConfirmDelete(true)}
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  Delete from Olden Era AND Connected Cloud Storage
                </button>
              )}

              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setDeleteTarget(null)}
                className="w-full min-h-[38px] px-3.5 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
