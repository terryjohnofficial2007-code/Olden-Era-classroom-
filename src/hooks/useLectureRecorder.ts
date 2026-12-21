import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CaptionEntry,
  LectureRecordingRecord,
  Participant,
  RecordingCaptureSummary,
  RecordingLifecycleStatus,
  StageViewMode,
} from '../types/classroom';

const IDB_NAME = 'olden_era_recording_recovery_v1';
const IDB_STORE = 'chunks';

interface RecoveryChunkItem {
  id: string; // `${recordingId}:${index}`
  recordingId: string;
  index: number;
  blob: Blob;
  createdAt: number;
}

function openRecoveryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        const store = db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        store.createIndex('byRecording', 'recordingId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function putRecoveryChunk(recordingId: string, index: number, blob: Blob): Promise<void> {
  try {
    const db = await openRecoveryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const item: RecoveryChunkItem = {
        id: `${recordingId}:${index}`,
        recordingId,
        index,
        blob,
        createdAt: Date.now(),
      };
      store.put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Fallback gracefully if IndexedDB is restricted in private browsing
  }
}

async function listRecoveryChunks(recordingId: string): Promise<RecoveryChunkItem[]> {
  try {
    const db = await openRecoveryDb();
    const items = await new Promise<RecoveryChunkItem[]>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const idx = tx.objectStore(IDB_STORE).index('byRecording');
      const req = idx.getAll(IDBKeyRange.only(recordingId));
      req.onsuccess = () => resolve((req.result as RecoveryChunkItem[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => a.index - b.index);
  } catch {
    return [];
  }
}

export async function clearRecoveryChunks(recordingId: string): Promise<void> {
  try {
    const db = await openRecoveryDb();
    const items = await listRecoveryChunks(recordingId);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      for (const item of items) {
        store.delete(item.id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore cleanup errors
  }
}

export function formatDurationClock(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatVttTimestamp(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const hrs = Math.floor(safe / 3600000);
  const mins = Math.floor((safe % 3600000) / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const millis = safe % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

export function buildCaptionsVtt(
  cues: { startMs: number; endMs: number; speaker: string; text: string }[],
): string {
  if (cues.length === 0) return '';
  const lines = ['WEBVTT', ''];
  cues.forEach((cue, i) => {
    lines.push(String(i + 1));
    lines.push(`${formatVttTimestamp(cue.startMs)} --> ${formatVttTimestamp(cue.endMs)}`);
    lines.push(`${cue.speaker}: ${cue.text}`);
    lines.push('');
  });
  return lines.join('\n');
}

function pickSupportedRecorderMime(): { mimeType: string; ext: 'mp4' | 'webm' } {
  const candidates: { mimeType: string; ext: 'mp4' | 'webm' }[] = [
    { mimeType: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'video/webm', ext: 'webm' };
  }
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: 'video/webm', ext: 'webm' };
}

interface UseLectureRecorderOptions {
  roomCode: string;
  hallTitle: string;
  lecturerName: string;
  isHost: boolean;
  apiToken: string | null;
  stageMode: StageViewMode;
  spotlightParticipant: Participant | null;
  spotlightStream: MediaStream | null;
  localAudioTrack: MediaStreamTrack | null;
  localVideoTrack: MediaStreamTrack | null;
  screenStream: MediaStream | null;
  remoteStreams: Map<string, MediaStream>;
  captions: CaptionEntry[];
  liteMode: boolean;
  onBroadcastRecordingState: (
    state: 'recording' | 'paused' | 'stopped',
    startedAt?: number,
    durationSec?: number,
  ) => void;
  onRecordingReady?: (recording: LectureRecordingRecord) => void;
}

export function useLectureRecorder({
  roomCode,
  hallTitle,
  lecturerName,
  isHost,
  apiToken,
  stageMode,
  spotlightParticipant,
  spotlightStream,
  localAudioTrack,
  localVideoTrack,
  screenStream,
  remoteStreams,
  captions,
  liteMode,
  onBroadcastRecordingState,
  onRecordingReady,
}: UseLectureRecorderOptions) {
  const [status, setStatus] = useState<'idle' | RecordingLifecycleStatus>('idle');
  const [durationSec, setDurationSec] = useState(0);
  const [uploadProgressPct, setUploadProgressPct] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeRecordingId, setActiveRecordingId] = useState<string | null>(null);
  const [activeTitle, setActiveTitle] = useState<string>('');
  const [pauseSupported, setPauseSupported] = useState(true);
  const [completedRecording, setCompletedRecording] = useState<LectureRecordingRecord | null>(null);
  const [localFallbackBlob, setLocalFallbackBlob] = useState<{
    recordingId: string;
    blob: Blob;
    filename: string;
  } | null>(null);

  const stageModeRef = useRef(stageMode);
  stageModeRef.current = stageMode;
  const spotlightParticipantRef = useRef(spotlightParticipant);
  spotlightParticipantRef.current = spotlightParticipant;
  const spotlightStreamRef = useRef(spotlightStream);
  spotlightStreamRef.current = spotlightStream;
  const screenStreamRef = useRef(screenStream);
  screenStreamRef.current = screenStream;
  const localVideoTrackRef = useRef(localVideoTrack);
  localVideoTrackRef.current = localVideoTrack;

  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mixDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const connectedAudioTrackIdsRef = useRef<Set<string>>(new Set());
  const canvasLoopRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const recordingStartMsRef = useRef<number>(0);
  const pausedAccumulatedMsRef = useRef<number>(0);
  const pauseStartedMsRef = useRef<number | null>(null);
  const statusRef = useRef(status);
  statusRef.current = status;

  const recordingIdRef = useRef<string | null>(null);
  const chunkCounterRef = useRef(0);
  const inMemoryChunksRef = useRef<Blob[]>([]);
  const chunkUploadChainRef = useRef<Promise<void>>(Promise.resolve());
  const rawExtRef = useRef<'mp4' | 'webm'>('webm');
  const captionCuesRef = useRef<{ startMs: number; endMs: number; speaker: string; text: string }[]>([]);
  const seenCaptionIdsRef = useRef<Set<string>>(new Set());
  const hiddenVideosRef = useRef<{ main: HTMLVideoElement; pip: HTMLVideoElement } | null>(null);

  // Capture final live captions into timed VTT cues while recording is active
  useEffect(() => {
    if (status !== 'recording' && status !== 'paused') return;
    const recStart = recordingStartMsRef.current;
    for (const c of captions) {
      if (!c.isFinal || seenCaptionIdsRef.current.has(c.id)) continue;
      seenCaptionIdsRef.current.add(c.id);
      const startMs = Math.max(0, c.timestamp - recStart - pausedAccumulatedMsRef.current);
      captionCuesRef.current.push({
        startMs,
        endMs: startMs + Math.max(2500, Math.min(7000, c.text.length * 65)),
        speaker: c.senderName,
        text: c.text,
      });
    }
  }, [captions, status]);

  const computeCaptureSummary = useCallback((): RecordingCaptureSummary => {
    const hasTeacherAudio = Boolean(localAudioTrack && localAudioTrack.readyState === 'live');
    const hasTeacherVideo = Boolean(localVideoTrack && localVideoTrack.readyState === 'live');
    const hasScreen = Boolean(screenStream && screenStream.getVideoTracks().length > 0);
    let hasClassroomAudio = false;
    for (const s of remoteStreams.values()) {
      if (s.getAudioTracks().some((t) => t.readyState === 'live')) {
        hasClassroomAudio = true;
        break;
      }
    }
    const blackboardIncluded = stageMode === 'chalkboard';
    return {
      teacherAudio: hasTeacherAudio,
      teacherVideo: hasTeacherVideo,
      screenShare: hasScreen,
      classroomAudio: hasClassroomAudio,
      blackboardIncluded,
      note: 'Records active lecture stage (teacher camera, screen share, or blackboard) plus mixed lecturer/classroom voices. Private chats and direct messages are never captured.',
    };
  }, [localAudioTrack, localVideoTrack, screenStream, remoteStreams, stageMode]);

  const cleanupMediaGraph = useCallback(() => {
    if (canvasLoopRef.current !== null) {
      window.clearInterval(canvasLoopRef.current);
      canvasLoopRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    mixDestRef.current = null;
    connectedAudioTrackIdsRef.current.clear();
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (hiddenVideosRef.current) {
      hiddenVideosRef.current.main.srcObject = null;
      hiddenVideosRef.current.pip.srcObject = null;
      hiddenVideosRef.current = null;
    }
  }, []);

  // Connect newly arriving mic, screen-share audio, or remote classroom audio mid-recording
  useEffect(() => {
    if (status !== 'recording' && status !== 'paused') return;
    const audioCtx = audioCtxRef.current;
    const mixDest = mixDestRef.current;
    if (!audioCtx || !mixDest) return;

    const attachTrack = (track: MediaStreamTrack | null | undefined) => {
      if (!track || track.readyState !== 'live') return;
      if (connectedAudioTrackIdsRef.current.has(track.id)) return;
      try {
        const src = audioCtx.createMediaStreamSource(new MediaStream([track]));
        src.connect(mixDest);
        connectedAudioTrackIdsRef.current.add(track.id);
      } catch {
        // Ignore incompatible track attachment
      }
    };

    attachTrack(localAudioTrack);
    if (screenStream) {
      for (const sAudio of screenStream.getAudioTracks()) {
        attachTrack(sAudio);
      }
    }
    for (const rStream of remoteStreams.values()) {
      for (const rAudio of rStream.getAudioTracks()) {
        attachTrack(rAudio);
      }
    }
  }, [status, localAudioTrack, screenStream, remoteStreams]);

  useEffect(() => {
    return () => {
      try {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') {
          recorderRef.current.stop();
        }
      } catch {
        // Ignore unmount stop error
      }
      cleanupMediaGraph();
    };
  }, [cleanupMediaGraph]);

  const uploadSingleChunk = useCallback(
    async (recId: string, index: number, blob: Blob, token: string): Promise<void> => {
      const arrayBuf = await blob.arrayBuffer();
      const res = await fetch(`/api/recordings/${encodeURIComponent(recId)}/chunk`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/octet-stream',
          'x-chunk-index': String(index),
        },
        body: arrayBuf,
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `Failed uploading chunk #${index + 1}.`);
      }
    },
    [],
  );

  const finalizeAndProcess = useCallback(
    async (recId: string, totalChunks: number, totalDurationSec: number) => {
      if (!apiToken) {
        setStatus('failed');
        setErrorMessage('Missing classroom session authorization.');
        return;
      }

      setStatus('uploading');
      setErrorMessage(null);

      try {
        // Check what chunks the server already received for clean resumable recovery
        const statusRes = await fetch(`/api/recordings/${encodeURIComponent(recId)}/status`, {
          headers: { Authorization: `Bearer ${apiToken}` },
        });
        const alreadyOnServer = new Set<number>();
        if (statusRes.ok) {
          const statusJson = (await statusRes.json()) as {
            recording?: LectureRecordingRecord;
          };
          for (const idx of statusJson.recording?.receivedChunks ?? []) {
            alreadyOnServer.add(idx);
          }
        }

        // Load chunks from IndexedDB first, falling back to in-memory buffer
        const storedChunks = await listRecoveryChunks(recId);
        const chunkSourceMap = new Map<number, Blob>();
        if (storedChunks.length >= totalChunks) {
          for (const c of storedChunks) chunkSourceMap.set(c.index, c.blob);
        } else {
          inMemoryChunksRef.current.forEach((b, idx) => chunkSourceMap.set(idx, b));
          for (const c of storedChunks) chunkSourceMap.set(c.index, c.blob);
        }

        let uploadedCount = alreadyOnServer.size;
        setUploadProgressPct(Math.round((uploadedCount / Math.max(1, totalChunks)) * 80));

        for (let i = 0; i < totalChunks; i += 1) {
          if (alreadyOnServer.has(i)) continue;
          const blob = chunkSourceMap.get(i);
          if (!blob) {
            throw new Error(`Recording segment ${i + 1} is missing locally.`);
          }
          await uploadSingleChunk(recId, i, blob, apiToken);
          uploadedCount += 1;
          setUploadProgressPct(Math.round((uploadedCount / Math.max(1, totalChunks)) * 80));
        }

        setStatus('processing');
        setUploadProgressPct(88);

        const captionsVtt = buildCaptionsVtt(captionCuesRef.current);
        const finRes = await fetch(`/api/recordings/${encodeURIComponent(recId)}/finalize`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            totalChunks,
            durationSec: Math.max(1, totalDurationSec),
            rawExt: rawExtRef.current,
            captionsVtt,
          }),
        });

        const finData = (await finRes.json()) as {
          recording?: LectureRecordingRecord;
          error?: string;
        };

        if (!finRes.ok || !finData.recording || finData.recording.status !== 'ready') {
          throw new Error(finData.error || 'Server could not verify and finalize the recording.');
        }

        setUploadProgressPct(100);
        setStatus('ready');
        setCompletedRecording(finData.recording);
        onRecordingReady?.(finData.recording);
      } catch (err) {
        setStatus('failed');
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Recording upload was interrupted. You can retry upload or download your local recovery copy.',
        );
      }
    },
    [apiToken, onRecordingReady, uploadSingleChunk],
  );

  const startRecording = useCallback(
    async (options: { title: string; description: string }) => {
      if (!isHost || !apiToken) {
        setErrorMessage('Only the professor/host can start lecture recording.');
        return false;
      }
      if (typeof MediaRecorder === 'undefined') {
        setErrorMessage('This browser does not support MediaRecorder lecture capture.');
        return false;
      }

      setErrorMessage(null);
      setCompletedRecording(null);
      setLocalFallbackBlob(null);
      setUploadProgressPct(0);
      captionCuesRef.current = [];
      seenCaptionIdsRef.current.clear();

      const { mimeType, ext } = pickSupportedRecorderMime();
      rawExtRef.current = ext;
      const summary = computeCaptureSummary();

      try {
        const initRes = await fetch('/api/recordings/init', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            title: options.title.trim() || 'Lecture Recording',
            hallTitle,
            description: options.description.trim(),
            mimeType,
            captureSummary: summary,
          }),
        });
        const initData = (await initRes.json()) as {
          recording?: LectureRecordingRecord;
          error?: string;
        };
        if (!initRes.ok || !initData.recording) {
          throw new Error(initData.error || 'Could not initialize lecture recording on server.');
        }

        const recId = initData.recording.id;
        recordingIdRef.current = recId;
        setActiveRecordingId(recId);
        setActiveTitle(initData.recording.title);

        // Prepare canvas video compositor
        const canvas = document.createElement('canvas');
        canvas.width = liteMode ? 854 : 1280;
        canvas.height = liteMode ? 480 : 720;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D context unavailable for lecture compositor.');

        const mainVideo = document.createElement('video');
        mainVideo.muted = true;
        mainVideo.playsInline = true;
        mainVideo.autoplay = true;

        const pipVideo = document.createElement('video');
        pipVideo.muted = true;
        pipVideo.playsInline = true;
        pipVideo.autoplay = true;
        hiddenVideosRef.current = { main: mainVideo, pip: pipVideo };

        const fps = liteMode ? 15 : 24;
        const drawFrame = () => {
          const w = canvas.width;
          const h = canvas.height;
          ctx.fillStyle = '#12100e';
          ctx.fillRect(0, 0, w, h);

          const curStage = stageModeRef.current;
          const activeScreen = screenStreamRef.current;
          const activeSpotStream = spotlightStreamRef.current;
          const activeSpeaker = spotlightParticipantRef.current;
          const localVTrack = localVideoTrackRef.current;

          const drawContainVideo = (vid: HTMLVideoElement, dx: number, dy: number, dw: number, dh: number) => {
            if (vid.readyState < 2 || vid.videoWidth === 0 || vid.videoHeight === 0) return false;
            const scale = Math.min(dw / vid.videoWidth, dh / vid.videoHeight);
            const rw = vid.videoWidth * scale;
            const rh = vid.videoHeight * scale;
            ctx.drawImage(vid, dx + (dw - rw) / 2, dy + (dh - rh) / 2, rw, rh);
            return true;
          };

          let mainDrawn = false;
          if (curStage === 'chalkboard') {
            const boardCanvas = document.querySelector<HTMLCanvasElement>('canvas[data-blackboard-canvas="true"]');
            if (boardCanvas && boardCanvas.width > 0 && boardCanvas.height > 0) {
              ctx.fillStyle = '#18241e';
              ctx.fillRect(0, 0, w, h);
              const scale = Math.min(w / boardCanvas.width, h / boardCanvas.height);
              const rw = boardCanvas.width * scale;
              const rh = boardCanvas.height * scale;
              ctx.drawImage(boardCanvas, (w - rw) / 2, (h - rh) / 2, rw, rh);
              mainDrawn = true;
            }
          }

          if (!mainDrawn && activeScreen && activeScreen.getVideoTracks().length > 0) {
            if (mainVideo.srcObject !== activeScreen) {
              mainVideo.srcObject = activeScreen;
              void mainVideo.play().catch(() => {});
            }
            mainDrawn = drawContainVideo(mainVideo, 0, 0, w, h);
          }

          if (!mainDrawn && activeSpotStream && activeSpotStream.getVideoTracks().some((t) => t.readyState === 'live')) {
            if (mainVideo.srcObject !== activeSpotStream) {
              mainVideo.srcObject = activeSpotStream;
              void mainVideo.play().catch(() => {});
            }
            mainDrawn = drawContainVideo(mainVideo, 0, 0, w, h);
          }

          if (!mainDrawn) {
            // Clean Olden Era scholar monogram slate when camera is off
            ctx.fillStyle = '#1a1410';
            ctx.fillRect(0, 0, w, h);
            ctx.strokeStyle = 'rgba(217, 167, 74, 0.35)';
            ctx.lineWidth = 2;
            ctx.strokeRect(24, 24, w - 48, h - 48);
            ctx.fillStyle = '#d9a74a';
            ctx.font = '600 44px Georgia, serif';
            ctx.textAlign = 'center';
            ctx.fillText(activeSpeaker?.name || lecturerName, w / 2, h / 2 - 8);
            ctx.fillStyle = '#cbbba3';
            ctx.font = '400 20px sans-serif';
            ctx.fillText(`${hallTitle} · Audio & Lecture Stage`, w / 2, h / 2 + 34);
            ctx.textAlign = 'left';
          }

          // Optional Presenter PiP box when sharing blackboard or screen
          if (
            (curStage === 'chalkboard' || (activeScreen && activeScreen.getVideoTracks().length > 0)) &&
            localVTrack &&
            localVTrack.readyState === 'live' &&
            localVTrack.enabled
          ) {
            const pipW = Math.round(w * 0.22);
            const pipH = Math.round(pipW * 0.5625);
            const px = w - pipW - 20;
            const py = h - pipH - 20;
            if (!(pipVideo.srcObject instanceof MediaStream) || pipVideo.srcObject.getVideoTracks()[0]?.id !== localVTrack.id) {
              pipVideo.srcObject = new MediaStream([localVTrack]);
              void pipVideo.play().catch(() => {});
            }
            ctx.fillStyle = '#101114';
            ctx.fillRect(px - 2, py - 2, pipW + 4, pipH + 4);
            drawContainVideo(pipVideo, px, py, pipW, pipH);
            ctx.strokeStyle = '#d9a74a';
            ctx.lineWidth = 2;
            ctx.strokeRect(px, py, pipW, pipH);
          }

          // Subtle unobtrusive Olden Era title stamp
          ctx.fillStyle = 'rgba(18, 16, 14, 0.65)';
          ctx.fillRect(20, 18, Math.min(460, w - 40), 34);
          ctx.fillStyle = '#f6efe0';
          ctx.font = '500 15px Georgia, serif';
          ctx.fillText(`Olden Era · ${hallTitle}`, 32, 40);
        };

        drawFrame();
        canvasLoopRef.current = window.setInterval(drawFrame, Math.round(1000 / fps));

        const compositeStream = canvas.captureStream(fps);

        // Mix live teacher audio + remote classroom voices via Web Audio
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const audioCtx = new AudioCtx();
        audioCtxRef.current = audioCtx;
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => {});
        }
        const mixDest = audioCtx.createMediaStreamDestination();
        mixDestRef.current = mixDest;
        connectedAudioTrackIdsRef.current.clear();
        let hasAudioInputs = false;

        const connectAudioInput = (track: MediaStreamTrack | null | undefined) => {
          if (!track || track.readyState !== 'live') return;
          if (connectedAudioTrackIdsRef.current.has(track.id)) return;
          const src = audioCtx.createMediaStreamSource(new MediaStream([track]));
          src.connect(mixDest);
          connectedAudioTrackIdsRef.current.add(track.id);
          hasAudioInputs = true;
        };

        connectAudioInput(localAudioTrack);
        const activeScreenAtStart = screenStreamRef.current;
        if (activeScreenAtStart) {
          for (const sAudio of activeScreenAtStart.getAudioTracks()) {
            connectAudioInput(sAudio);
          }
        }
        for (const rStream of remoteStreams.values()) {
          for (const rAudio of rStream.getAudioTracks()) {
            connectAudioInput(rAudio);
          }
        }
        if (!hasAudioInputs) {
          // Silent oscillator keeps audio track timeline aligned cleanly for MP4 muxing
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          gain.gain.value = 0;
          osc.connect(gain);
          gain.connect(mixDest);
          osc.start();
        }
        for (const track of mixDest.stream.getAudioTracks()) {
          compositeStream.addTrack(track);
        }

        const recorder = new MediaRecorder(compositeStream, {
          mimeType,
          videoBitsPerSecond: liteMode ? 800_000 : 1_800_000,
          audioBitsPerSecond: 128_000,
        });

        recorderRef.current = recorder;
        setPauseSupported(typeof recorder.pause === 'function');
        chunkCounterRef.current = 0;
        inMemoryChunksRef.current = [];
        chunkUploadChainRef.current = Promise.resolve();
        recordingStartMsRef.current = Date.now();
        pausedAccumulatedMsRef.current = 0;
        pauseStartedMsRef.current = null;
        setDurationSec(0);

        recorder.ondataavailable = (ev) => {
          if (!ev.data || ev.data.size === 0) return;
          const idx = chunkCounterRef.current;
          chunkCounterRef.current += 1;
          inMemoryChunksRef.current.push(ev.data);
          void putRecoveryChunk(recId, idx, ev.data);

          if (navigator.onLine && apiToken) {
            chunkUploadChainRef.current = chunkUploadChainRef.current
              .then(() => uploadSingleChunk(recId, idx, ev.data, apiToken))
              .catch(() => {
                // Keep recording seamlessly; finalizeAndProcess will automatically upload missing chunks!
              });
          }
        };

        recorder.onstop = () => {
          const finalTotalChunks = chunkCounterRef.current;
          const elapsedMs =
            Date.now() - recordingStartMsRef.current - pausedAccumulatedMsRef.current;
          const finalDur = Math.max(1, Math.round(elapsedMs / 1000));
          cleanupMediaGraph();
          onBroadcastRecordingState('stopped', undefined, finalDur);

          // Save backup Blob ref cleanly in case user wants direct device export on failure
          const combinedBlob = new Blob(inMemoryChunksRef.current, { type: mimeType });
          setLocalFallbackBlob({
            recordingId: recId,
            blob: combinedBlob,
            filename: initData.recording!.downloadFilename,
          });

          void chunkUploadChainRef.current.finally(() => {
            void finalizeAndProcess(recId, finalTotalChunks, finalDur);
          });
        };

        recorder.start(2500);
        setStatus('recording');
        onBroadcastRecordingState('recording', recordingStartMsRef.current, 0);

        timerRef.current = window.setInterval(() => {
          if (statusRef.current === 'recording') {
            const elapsed =
              Date.now() - recordingStartMsRef.current - pausedAccumulatedMsRef.current;
            setDurationSec(Math.max(0, Math.floor(elapsed / 1000)));
          }
        }, 500);

        return true;
      } catch (err) {
        cleanupMediaGraph();
        setStatus('failed');
        setErrorMessage(err instanceof Error ? err.message : 'Could not start lecture recording.');
        return false;
      }
    },
    [
      apiToken,
      cleanupMediaGraph,
      computeCaptureSummary,
      finalizeAndProcess,
      hallTitle,
      isHost,
      lecturerName,
      liteMode,
      localAudioTrack,
      onBroadcastRecordingState,
      remoteStreams,
      uploadSingleChunk,
    ],
  );

  const pauseRecording = useCallback(() => {
    const rec = recorderRef.current;
    if (!rec || rec.state !== 'recording' || typeof rec.pause !== 'function') return;
    rec.pause();
    pauseStartedMsRef.current = Date.now();
    setStatus('paused');
    const elapsed = Date.now() - recordingStartMsRef.current - pausedAccumulatedMsRef.current;
    onBroadcastRecordingState('paused', recordingStartMsRef.current, Math.floor(elapsed / 1000));
  }, [onBroadcastRecordingState]);

  const resumeRecording = useCallback(() => {
    const rec = recorderRef.current;
    if (!rec || rec.state !== 'paused' || typeof rec.resume !== 'function') return;
    if (pauseStartedMsRef.current) {
      pausedAccumulatedMsRef.current += Date.now() - pauseStartedMsRef.current;
      pauseStartedMsRef.current = null;
    }
    rec.resume();
    setStatus('recording');
    const elapsed = Date.now() - recordingStartMsRef.current - pausedAccumulatedMsRef.current;
    onBroadcastRecordingState('recording', recordingStartMsRef.current, Math.floor(elapsed / 1000));
  }, [onBroadcastRecordingState]);

  const stopRecording = useCallback(() => {
    const rec = recorderRef.current;
    if (!rec || rec.state === 'inactive') return;
    if (pauseStartedMsRef.current) {
      pausedAccumulatedMsRef.current += Date.now() - pauseStartedMsRef.current;
      pauseStartedMsRef.current = null;
    }
    setStatus('uploading');
    rec.stop();
  }, []);

  const retryPendingUpload = useCallback(() => {
    if (!recordingIdRef.current) return;
    const total = chunkCounterRef.current || inMemoryChunksRef.current.length;
    void finalizeAndProcess(recordingIdRef.current, total, Math.max(1, durationSec));
  }, [durationSec, finalizeAndProcess]);

  const downloadLocalBackup = useCallback(() => {
    if (!localFallbackBlob) return;
    const url = URL.createObjectURL(localFallbackBlob.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = localFallbackBlob.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    void clearRecoveryChunks(localFallbackBlob.recordingId);
  }, [localFallbackBlob]);

  const dismissRecordingResult = useCallback(() => {
    if (completedRecording) {
      void clearRecoveryChunks(completedRecording.id);
    }
    setCompletedRecording(null);
    setStatus('idle');
    setErrorMessage(null);
    setUploadProgressPct(0);
  }, [completedRecording]);

  return {
    status,
    durationSec,
    uploadProgressPct,
    errorMessage,
    activeRecordingId,
    activeTitle,
    pauseSupported,
    completedRecording,
    hasLocalBackup: Boolean(localFallbackBlob),
    captureSummary: computeCaptureSummary(),
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    retryPendingUpload,
    downloadLocalBackup,
    dismissRecordingResult,
    setCompletedRecording,
  };
}

export async function downloadRecordingWithProgress(
  recording: LectureRecordingRecord,
  apiToken: string,
  onProgress: (pct: number) => void,
): Promise<void> {
  const url = `/api/recordings/${encodeURIComponent(recording.id)}/stream?download=1`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${apiToken}` },
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Download failed (${res.status}).`);
  }

  const totalBytes = Number(res.headers.get('Content-Length')) || recording.fileSizeBytes || 0;
  const reader = res.body?.getReader();
  if (!reader) {
    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = recording.downloadFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    onProgress(100);
    return;
  }

  const parts: BlobPart[] = [];
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      parts.push(new Uint8Array(value));
      loaded += value.byteLength;
      if (totalBytes > 0) {
        onProgress(Math.min(99, Math.round((loaded / totalBytes) * 100)));
      }
    }
  }

  const blob = new Blob(parts, { type: recording.mimeType || 'video/mp4' });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = recording.downloadFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 8000);
  onProgress(100);
}
