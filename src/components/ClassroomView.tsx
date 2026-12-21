import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Bell,
  BellOff,
  Captions,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Cloud,
  Copy,
  DoorClosed,
  Eye,
  EyeOff,
  Film,
  Hand,
  Headphones,
  Image as ImageIcon,
  LayoutGrid,
  Lock,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  MoreHorizontal,
  Pause,
  PenLine,
  PhoneOff,
  PictureInPicture2,
  Play,
  RefreshCw,
  ShieldCheck,
  Sliders,
  SmilePlus,
  Sparkles,
  Square,
  UserPlus,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { VelvetActionId } from '../data/platformDocs';
import { useClassroomContinuity } from '../hooks/useClassroomContinuity';
import { useClassroomPiP } from '../hooks/useClassroomPiP';
import { useClassroomSession, WebRtcStatsSample } from '../hooks/useClassroomSession';
import { useFilteredStream } from '../hooks/useFilteredStream';
import {
  downloadRecordingWithProgress,
  formatDurationClock,
  useLectureRecorder,
} from '../hooks/useLectureRecorder';
import {
  loadInitialCaptionSettings,
  saveCaptionSettings,
  useLiveCaptions,
} from '../hooks/useLiveCaptions';
import { useMediaZoomMap } from '../hooks/useMediaZoomMap';
import { useScreenAudioMixer } from '../hooks/useScreenAudioMixer';
import {
  AssistantActiveSurface,
  AttendancePermissionSet,
  AudioProcessingPreferences,
  CAMERA_FILTERS,
  CameraFilterId,
  CaptionSettings,
  ClassroomRole,
  DrawerTab,
  EffectivePerformanceProfile,
  NetworkTelemetrySnapshot,
  PerformanceProfilePreference,
  StageViewMode,
  VideoQualityDiagnostics,
  VideoQualityPreset,
} from '../types/classroom';
import {
  applyVideoQualityConstraints,
  buildAudioConstraints,
  buildVideoConstraints,
  clampQualityToProfileAndNetwork,
  inspectAudioTrackDiagnostics,
  VIDEO_QUALITY_SPECS,
} from '../utils/media';
import {
  exitAnyFullscreen,
  getActiveFullscreenElement,
  isNativeFullscreenSupported,
  requestElementFullscreen,
} from '../utils/mediaViewport';
import { LinkClassification } from '../utils/links';
import { sanitizeAvatarDataUrl } from '../utils/avatar';
import { buildRoomShareUrl, copyTextToClipboard } from '../utils/rooms';
import {
  isSfxEnabled,
  playMechanicalClick,
  setSfxEnabled,
} from '../utils/sound';
import { AskVelvetWidget } from './AskVelvetWidget';
import { BookstoreButton, BookstoreModal } from './BookstoreButton';
import { CaptionSettingsModal, CaptionsOverlay } from './CaptionsOverlay';
import { CloudStorageSettings } from './CloudStorageSettings';
import { ExternalLinkModal } from './ExternalLinkModal';
import { FullscreenMediaControlsBar } from './FullscreenMediaControlsBar';
import { LectureDrawers } from './LectureDrawers';
import { MediaSettingsPanel } from './MediaSettingsPanel';
import { PiPWindowContent } from './PiPWindowContent';
import { RecordingModalMode, RecordingStudioModal } from './RecordingStudioModal';
import { RemoteAudioSink } from './RemoteAudioSink';
import { ScholarAvatar } from './ScholarAvatar';
import { ThemeMode, ThemeToggle } from './ThemeToggle';
import { VideoTile } from './VideoTile';

const LazyChalkboardPanel = lazy(() =>
  import('./ChalkboardPanel').then((mod) => ({ default: mod.ChalkboardPanel })),
);

interface ClassroomViewProps {
  roomCode: string;
  userName: string;
  role: ClassroomRole;
  practiceMode?: boolean;
  hallTitle?: string;
  isPublic?: boolean;
  hostAffiliation?: string;
  initialMicOn: boolean;
  initialCamOn: boolean;
  initialFilter: CameraFilterId;
  initialAvatarUrl?: string | null;
  onChangeAvatarUrl?: (next: string | null) => void;
  rawStream: MediaStream | null;
  verificationToken: string;
  theme: ThemeMode;
  onToggleTheme: () => void;
  audioPrefs: AudioProcessingPreferences;
  onChangeAudioPrefs: (next: AudioProcessingPreferences) => void;
  videoQuality: VideoQualityPreset;
  onChangeVideoQuality: (preset: VideoQualityPreset) => void;
  audioOnlyMode: boolean;
  onToggleAudioOnlyMode: (enabled: boolean) => void;
  performancePreference: PerformanceProfilePreference;
  detectedProfile: EffectivePerformanceProfile;
  effectiveProfile: EffectivePerformanceProfile;
  onChangePerformancePreference: (pref: PerformanceProfilePreference) => void;
  networkTelemetry: NetworkTelemetrySnapshot;
  hardwareInfo: { cores: number | null; memoryGb: number | null };
  perfCaps: {
    maxVideoFps: number;
    maxFilterFps: number;
    maxPeerSlots: number;
    reduceAnimations: boolean;
    galleryPageSize: number;
  };
  onNetworkTelemetryUpdate: (sample: { rttMs: number | null; packetLossPct: number | null }) => void;
  onVerificationExpired?: () => void;
  onSessionTerminated?: () => void;
  onLeave: () => void;
}

const REACTION_EMOJIS = ['👏', '💡', '❤️', '🎓', '👍', '🔥', '📝', '✨'];
const MAX_SPOTLIGHT_STRIP_TILES = 12;

export const ClassroomView: React.FC<ClassroomViewProps> = ({
  roomCode,
  userName,
  role,
  practiceMode = false,
  hallTitle,
  isPublic = false,
  hostAffiliation,
  initialMicOn,
  initialCamOn,
  initialFilter,
  initialAvatarUrl = null,
  onChangeAvatarUrl,
  rawStream,
  verificationToken,
  theme,
  onToggleTheme,
  audioPrefs,
  onChangeAudioPrefs,
  videoQuality,
  onChangeVideoQuality,
  audioOnlyMode,
  onToggleAudioOnlyMode,
  performancePreference,
  detectedProfile,
  effectiveProfile,
  onChangePerformancePreference,
  networkTelemetry,
  hardwareInfo,
  perfCaps,
  onNetworkTelemetryUpdate,
  onVerificationExpired,
  onSessionTerminated,
  onLeave,
}) => {
  const [micOn, setMicOn] = useState(initialMicOn);
  const [camOn, setCamOn] = useState(initialCamOn);
  const [filter, setFilter] = useState<CameraFilterId>(initialFilter);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(() =>
    sanitizeAvatarDataUrl(initialAvatarUrl),
  );
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [stageMode, setStageMode] = useState<StageViewMode>('spotlight');
  const [drawerTab, setDrawerTab] = useState<DrawerTab>(() => {
    if (typeof window === 'undefined') return 'none';
    try {
      const saved = window.sessionStorage.getItem(
        `olden_era_drawer_tab_${roomCode.trim().toLowerCase()}`,
      ) as DrawerTab | null;
      const validTabs: DrawerTab[] = [
        'none',
        'chat',
        'people',
        'breakouts',
        'archive',
        'attendance',
        'security',
      ];
      if (saved && validTabs.includes(saved)) {
        if (practiceMode && (saved === 'people' || saved === 'breakouts')) {
          return window.innerWidth >= 1024 ? 'chat' : 'none';
        }
        return saved;
      }
    } catch {
      // Ignore sessionStorage read errors
    }
    return window.innerWidth >= 1024 ? 'chat' : 'none';
  });
  useEffect(() => {
    try {
      window.sessionStorage.setItem(
        `olden_era_drawer_tab_${roomCode.trim().toLowerCase()}`,
        drawerTab,
      );
    } catch {
      // Ignore sessionStorage write errors
    }
  }, [drawerTab, roomCode]);
  const [showFilterPicker, setShowFilterPicker] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showMoreControls, setShowMoreControls] = useState(false);
  const [showBookstore, setShowBookstore] = useState(false);
  const [showMediaStudio, setShowMediaStudio] = useState(false);
  const [mediaStudioTab, setMediaStudioTab] = useState<'audio' | 'video' | 'performance'>('audio');
  const [captionSettings, setCaptionSettings] = useState<CaptionSettings>(loadInitialCaptionSettings);
  const [broadcastMySpeech, setBroadcastMySpeech] = useState<boolean>(
    () => loadInitialCaptionSettings().enabled,
  );
  const [showCaptionSettings, setShowCaptionSettings] = useState(false);

  const [copiedCode, setCopiedCode] = useState(false);
  const [galleryPage, setGalleryPage] = useState(0);
  const [sfxOn, setSfxOn] = useState(isSfxEnabled());
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [activeDmPeerId, setActiveDmPeerId] = useState<string | null>(null);
  const [screenShareNotice, setScreenShareNotice] = useState<string | null>(null);
  const [screenShareOrigin, setScreenShareOrigin] = useState<
    'display' | 'slide' | 'chalkboard' | null
  >(null);
  const [screenAudioMuted, setScreenAudioMuted] = useState(false);
  const [dismissedNoAudioHint, setDismissedNoAudioHint] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareStatusNote, setShareStatusNote] = useState<string | null>(null);
  const [copiedRoomLink, setCopiedRoomLink] = useState(false);
  const [activeRawStream, setActiveRawStream] = useState<MediaStream | null>(rawStream);
  const [visiblePeerIds, setVisiblePeerIds] = useState<string[]>([]);
  const [pendingExternalLink, setPendingExternalLink] = useState<LinkClassification | null>(null);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [spotlightVideoEl, setSpotlightVideoEl] = useState<HTMLVideoElement | null>(null);
  const [barVisibility, setBarVisibility] = useState<
    'all' | 'hide-upper' | 'hide-lower' | 'hide-both'
  >('all');
  const [showBarsDropdown, setShowBarsDropdown] = useState(false);
  const [isFocusFullscreen, setIsFocusFullscreen] = useState(false);
  const [recordingModalMode, setRecordingModalMode] = useState<RecordingModalMode>('closed');
  const [showCloudSettings, setShowCloudSettings] = useState(false);
  const [archiveRefreshSignal, setArchiveRefreshSignal] = useState(0);
  const [velvetOpen, setVelvetOpen] = useState(false);
  const [dismissedUnstablePeers, setDismissedUnstablePeers] = useState<Record<string, boolean>>({});
  const [restartingPeerIds, setRestartingPeerIds] = useState<Record<string, boolean>>({});
  const unstableRestartTimersRef = useRef<Record<string, number>>({});
  const nativeFullscreenRef = useRef(false);
  const classroomRootRef = useRef<HTMLDivElement | null>(null);
  const barsDropdownRef = useRef<HTMLDivElement | null>(null);
  const activeStageFrameSizeRef = useRef<{ width: number; height: number }>({
    width: 640,
    height: 360,
  });
  const mediaZoom = useMediaZoomMap();
  const handleStageFrameSizeChange = useCallback((width: number, height: number) => {
    activeStageFrameSizeRef.current = { width, height };
  }, []);

  const [capturedVideoInfo, setCapturedVideoInfo] = useState<{
    width: number | null;
    height: number | null;
    fps: number | null;
    exactMatched: boolean;
  }>({ width: null, height: null, fps: null, exactMatched: true });
  const [webrtcStats, setWebrtcStats] = useState<WebRtcStatsSample>({
    rttMs: null,
    packetLossPct: null,
    negotiatedWidth: null,
    negotiatedHeight: null,
    negotiatedFps: null,
    outboundBitrateKbps: null,
    activeCodec: null,
  });

  const rawStreamRef = useRef<MediaStream | null>(activeRawStream);
  rawStreamRef.current = activeRawStream;
  const slideInputRef = useRef<HTMLInputElement | null>(null);
  const shareCleanupRef = useRef<(() => void) | null>(null);

  const { processedStream, videoTrack: filteredVideoTrack } = useFilteredStream(
    activeRawStream,
    filter,
    camOn,
    {
      liteMode: effectiveProfile === 'lite',
      maxFps: perfCaps.maxFilterFps,
    },
  );

  const localAudioTrack = useMemo(
    () => activeRawStream?.getAudioTracks().find((t) => t.readyState === 'live') ?? null,
    [activeRawStream],
  );
  const screenVideoTrack = useMemo(
    () => screenStream?.getVideoTracks()[0] ?? null,
    [screenStream],
  );
  const { outgoingAudioTrack, hasScreenAudio } = useScreenAudioMixer({
    micAudioTrack: localAudioTrack,
    screenStream,
    screenAudioMuted,
  });

  const stateSyncRef = useRef({ camOn, micOn, screenStream, filter });
  stateSyncRef.current = { camOn, micOn, screenStream, filter };
  const sessionUpdateMediaRef = useRef<
    | ((
        mic: boolean,
        cam: boolean,
        screen: boolean,
        flt: CameraFilterId,
        nextAvatarUrl?: string | null,
      ) => void)
    | null
  >(null);

  useEffect(() => {
    setAvatarUrl(sanitizeAvatarDataUrl(initialAvatarUrl));
  }, [initialAvatarUrl]);

  const handleAvatarChange = useCallback(
    (next: string | null) => {
      const clean = sanitizeAvatarDataUrl(next);
      setAvatarUrl(clean);
      onChangeAvatarUrl?.(clean);
      const { micOn: m, camOn: c, screenStream: s, filter: f } = stateSyncRef.current;
      sessionUpdateMediaRef.current?.(m, c, Boolean(s), f, clean);
    },
    [onChangeAvatarUrl],
  );

  const ensureLiveAudioTrack = useCallback(
    async (enableTrack: boolean): Promise<boolean> => {
      const current = rawStreamRef.current;
      const liveAudioTracks = current
        ? current.getAudioTracks().filter((t) => t.readyState === 'live')
        : [];

      if (liveAudioTracks.length > 0) {
        liveAudioTracks.forEach((t, idx) => {
          // Keep only one live audio track enabled cleanly
          t.enabled = idx === 0 ? enableTrack : false;
        });
        return true;
      }

      try {
        const audioStream = await navigator.mediaDevices.getUserMedia({
          audio: buildAudioConstraints(audioPrefs),
        });
        const newTrack = audioStream.getAudioTracks()[0];
        if (!newTrack) return false;
        newTrack.enabled = enableTrack;

        if (current) {
          current.getAudioTracks().forEach((oldTrack) => {
            try {
              oldTrack.stop();
            } catch {
              // Ignore
            }
          });
        }

        const liveVideoTracks = current
          ? current.getVideoTracks().filter((t) => t.readyState === 'live')
          : [];
        const nextStream = new MediaStream([...liveVideoTracks, newTrack]);
        rawStreamRef.current = nextStream;
        setActiveRawStream(nextStream);
        return true;
      } catch {
        return false;
      }
    },
    [audioPrefs],
  );

  // Swap audio capture track cleanly when microphone input or AEC/NS/Natural Voice setting changes in-hall
  const audioPrefSignature = `${audioPrefs.inputDeviceId}|${audioPrefs.echoCancellation}|${audioPrefs.noiseSuppression}|${audioPrefs.autoGainControl}|${audioPrefs.naturalVoiceMode}`;
  const prevAudioPrefSignatureRef = useRef(audioPrefSignature);
  useEffect(() => {
    if (prevAudioPrefSignatureRef.current === audioPrefSignature) return;
    prevAudioPrefSignatureRef.current = audioPrefSignature;
    if (!navigator.mediaDevices?.getUserMedia) return;

    let cancelled = false;
    void (async () => {
      try {
        const nextAudioStream = await navigator.mediaDevices.getUserMedia({
          audio: buildAudioConstraints(audioPrefs),
        });
        const newAudioTrack = nextAudioStream.getAudioTracks()[0];
        if (!newAudioTrack || cancelled) {
          nextAudioStream.getTracks().forEach((t) => t.stop());
          return;
        }
        newAudioTrack.enabled = stateSyncRef.current.micOn;

        const current = rawStreamRef.current;
        if (current) {
          current.getAudioTracks().forEach((oldTrack) => {
            try {
              oldTrack.stop();
            } catch {
              // Ignore
            }
          });
        }
        const liveVideos = current
          ? current.getVideoTracks().filter((t) => t.readyState === 'live')
          : [];
        const nextStream = new MediaStream([...liveVideos, newAudioTrack]);
        rawStreamRef.current = nextStream;
        setActiveRawStream(nextStream);
      } catch {
        setScreenShareNotice('Could not switch microphone device in this browser.');
        window.setTimeout(() => setScreenShareNotice(null), 3500);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [audioPrefSignature, audioPrefs]);

  const handleForceMute = useCallback(() => {
    if (rawStreamRef.current) {
      rawStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = false;
      });
    }
    setMicOn(false);
    playMechanicalClick('off');
  }, []);

  const handleHostMicOverride = useCallback(
    async (nextMicOn: boolean) => {
      const { camOn: curCam, screenStream: curScreen, filter: curFilter } = stateSyncRef.current;

      if (!nextMicOn) {
        if (rawStreamRef.current) {
          rawStreamRef.current.getAudioTracks().forEach((t) => {
            t.enabled = false;
          });
        }
        setMicOn(false);
        playMechanicalClick('off');
        sessionUpdateMediaRef.current?.(false, curCam, Boolean(curScreen), curFilter);
        return;
      }

      const ready = await ensureLiveAudioTrack(true);
      if (ready) {
        setMicOn(true);
        playMechanicalClick('on');
        sessionUpdateMediaRef.current?.(true, curCam, Boolean(curScreen), curFilter);
        return;
      }

      setMicOn(false);
      sessionUpdateMediaRef.current?.(false, curCam, Boolean(curScreen), curFilter);
      setScreenShareNotice('Host unmuted you, but microphone permission is blocked in your browser.');
      window.setTimeout(() => setScreenShareNotice(null), 4000);
    },
    [ensureLiveAudioTrack],
  );

  const handleStatsSample = useCallback(
    (sample: WebRtcStatsSample) => {
      setWebrtcStats(sample);
      onNetworkTelemetryUpdate({
        rttMs: sample.rttMs,
        packetLossPct: sample.packetLossPct,
      });
    },
    [onNetworkTelemetryUpdate],
  );

  // Initial clamp uses previous scope count estimate cleanly
  const [scopeSizeEstimate, setScopeSizeEstimate] = useState(1);
  const qualityClamp = useMemo(
    () =>
      clampQualityToProfileAndNetwork(videoQuality, {
        profile: effectiveProfile,
        scopeCount: scopeSizeEstimate,
        rttMs: networkTelemetry.rttMs,
        packetLossPct: networkTelemetry.packetLossPct,
        downlinkMbps: networkTelemetry.downlinkMbps,
      }),
    [videoQuality, effectiveProfile, scopeSizeEstimate, networkTelemetry],
  );

  const effectiveVideoSpec = VIDEO_QUALITY_SPECS[qualityClamp.effective];

  const session = useClassroomSession({
    roomCode,
    userName,
    role,
    hallTitle,
    isPublic: practiceMode ? false : isPublic,
    hostAffiliation,
    initialMicOn,
    initialCamOn,
    initialFilter,
    initialAvatarUrl: avatarUrl,
    localAudioTrack: outgoingAudioTrack,
    localVideoTrack: camOn ? filteredVideoTrack : null,
    screenVideoTrack,
    hasScreenAudio,
    visiblePeerIds,
    openDmPeerId: drawerTab === 'chat' ? activeDmPeerId : null,
    isRoomChatOpen: drawerTab === 'chat' && activeDmPeerId === null,
    maxVideoBitrateBps: effectiveVideoSpec.maxBitrateBps,
    maxVideoFps: perfCaps.maxVideoFps,
    maxPeerSlots: perfCaps.maxPeerSlots,
    audioOnlyMode,
    onStatsSample: handleStatsSample,
    verificationToken,
    onVerificationExpired,
    onForceMute: handleForceMute,
    onHostMicOverride: handleHostMicOverride,
    onLeave,
  });

  sessionUpdateMediaRef.current = session.updateMediaState;

  // Apply genuine video resolution constraints whenever quality target or live video track changes
  useEffect(() => {
    const vTrack = activeRawStream?.getVideoTracks().find((t) => t.readyState === 'live');
    if (!vTrack || !camOn) {
      setCapturedVideoInfo({ width: null, height: null, fps: null, exactMatched: true });
      return;
    }
    let cancelled = false;
    void applyVideoQualityConstraints(vTrack, qualityClamp.effective, perfCaps.maxVideoFps).then(
      (res) => {
        if (!cancelled) {
          setCapturedVideoInfo({
            width: res.width,
            height: res.height,
            fps: res.frameRate,
            exactMatched: res.exactMatched,
          });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [activeRawStream, camOn, qualityClamp.effective, perfCaps.maxVideoFps]);

  const audioDiagnostics = useMemo(
    () => inspectAudioTrackDiagnostics(localAudioTrack),
    [localAudioTrack],
  );

  const videoDiagnostics: VideoQualityDiagnostics = useMemo(() => {
    const cappedByHardware =
      camOn &&
      capturedVideoInfo.height !== null &&
      capturedVideoInfo.height < Math.round(effectiveVideoSpec.height * 0.85);

    let statusNote: string | null = null;
    if (qualityClamp.cappedByProfile) {
      statusNote = `${effectiveProfile.toUpperCase()} performance profile caps video at ${effectiveVideoSpec.label} to preserve smooth audio and battery.`;
    } else if (qualityClamp.cappedByNetwork) {
      statusNote = `Current network conditions lowered target quality to ${effectiveVideoSpec.label}.`;
    } else if (cappedByHardware) {
      statusNote = `Camera hardware captured ${capturedVideoInfo.width} × ${capturedVideoInfo.height} instead of ${effectiveVideoSpec.width} × ${effectiveVideoSpec.height}.`;
    } else if (
      webrtcStats.negotiatedHeight &&
      webrtcStats.negotiatedHeight < Math.round(effectiveVideoSpec.height * 0.85)
    ) {
      statusNote = `Peer connection scaled outbound video to ${webrtcStats.negotiatedWidth} × ${webrtcStats.negotiatedHeight} based on link bandwidth.`;
    } else if (camOn && filter !== 'natural' && effectiveProfile !== 'lite') {
      statusNote =
        'Styled filters use canvas processing. Choose "Original" filter for native zero-overhead sensor clarity.';
    }

    return {
      requestedPreset: videoQuality,
      effectivePreset: qualityClamp.effective,
      capturedWidth: camOn ? capturedVideoInfo.width : null,
      capturedHeight: camOn ? capturedVideoInfo.height : null,
      capturedFps: camOn ? capturedVideoInfo.fps : null,
      negotiatedWidth: webrtcStats.negotiatedWidth,
      negotiatedHeight: webrtcStats.negotiatedHeight,
      negotiatedFps: webrtcStats.negotiatedFps,
      outboundBitrateKbps: webrtcStats.outboundBitrateKbps,
      activeCodec: webrtcStats.activeCodec,
      cappedByHardware,
      cappedByNetwork: qualityClamp.cappedByNetwork,
      cappedByProfile: qualityClamp.cappedByProfile,
      statusNote,
    };
  }, [
    videoQuality,
    qualityClamp,
    effectiveVideoSpec,
    effectiveProfile,
    camOn,
    capturedVideoInfo,
    webrtcStats,
    filter,
  ]);

  // Live speech-to-text captions
  const { speechSupported, statusNote: speechStatusNote } = useLiveCaptions({
    active: broadcastMySpeech,
    micOn,
    language: captionSettings.language,
    onEmitCaption: session.sendCaption,
  });

  const handleUpdateCaptionSettings = useCallback(
    (next: CaptionSettings) => {
      const enabledChanged = next.enabled !== captionSettings.enabled;
      setCaptionSettings(next);
      saveCaptionSettings(next);
      if (enabledChanged) {
        setBroadcastMySpeech(next.enabled && speechSupported);
      }
    },
    [captionSettings.enabled, speechSupported],
  );

  const handleToggleCaptions = useCallback(() => {
    const nextEnabled = !captionSettings.enabled;
    playMechanicalClick(nextEnabled ? 'on' : 'off');
    const next = { ...captionSettings, enabled: nextEnabled };
    handleUpdateCaptionSettings(next);
    if (nextEnabled && speechSupported) {
      setBroadcastMySpeech(true);
    } else if (!nextEnabled) {
      setBroadcastMySpeech(false);
    }
  }, [captionSettings, handleUpdateCaptionSettings, speechSupported]);

  const toggleFocusFullscreen = useCallback(() => {
    playMechanicalClick('on');
    setShowBarsDropdown(false);
    setShowMoreControls(false);
    setShowFilterPicker(false);
    setShowEmojiPicker(false);
    setShowShareModal(false);

    setIsFocusFullscreen((prev) => {
      const next = !prev;
      if (next) {
        const target = classroomRootRef.current ?? document.documentElement;
        void requestElementFullscreen(target).then((enteredNative) => {
          nativeFullscreenRef.current = enteredNative;
        });
      } else {
        nativeFullscreenRef.current = false;
        void exitAnyFullscreen();
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      if (nativeFullscreenRef.current && !getActiveFullscreenElement()) {
        nativeFullscreenRef.current = false;
        setIsFocusFullscreen(false);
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

  useEffect(() => {
    if (!showBarsDropdown) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (barsDropdownRef.current && !barsDropdownRef.current.contains(e.target as Node)) {
        setShowBarsDropdown(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    return () => window.removeEventListener('pointerdown', handlePointerDown);
  }, [showBarsDropdown]);

  // Global Escape key handler for popovers inside Main Hall
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowFilterPicker(false);
        setShowEmojiPicker(false);
        setShowShareModal(false);
        setShowMoreControls(false);
        setShowBarsDropdown(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const openDirectMessage = useCallback(
    (peerId: string) => {
      playMechanicalClick('on');
      setActiveDmPeerId(peerId);
      session.markDmRead(peerId);
      setDrawerTab('chat');
    },
    [session],
  );

  const openRoomChat = useCallback(() => {
    playMechanicalClick('on');
    setActiveDmPeerId(null);
    session.dismissChatNotice();
    setDrawerTab('chat');
  }, [session]);

  useEffect(() => {
    if (drawerTab === 'chat' && activeDmPeerId) {
      session.markDmRead(activeDmPeerId);
    } else if (drawerTab === 'chat' && activeDmPeerId === null) {
      session.dismissChatNotice();
    }
  }, [drawerTab, activeDmPeerId, session.markDmRead, session.dismissChatNotice]);

  const latestChalkRef = useRef({
    pages: session.chalkPages,
    activePageId: session.activeChalkPageId,
  });
  latestChalkRef.current = {
    pages: session.chalkPages,
    activePageId: session.activeChalkPageId,
  };

  useEffect(() => {
    return () => {
      shareCleanupRef.current?.();
      shareCleanupRef.current = null;
      for (const timerId of Object.values(unstableRestartTimersRef.current)) {
        window.clearTimeout(timerId);
      }
      unstableRestartTimersRef.current = {};
    };
  }, []);

  const seenChatIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const scopeMessages = session.chatMessages.filter(
      (m) => m.scopeId === session.currentScopeId,
    );
    if (drawerTab === 'chat' && activeDmPeerId === null) {
      for (const m of scopeMessages) {
        seenChatIdsRef.current.add(m.id);
      }
      setUnreadChatCount(0);
      return;
    }

    let newlyUnread = 0;
    for (const m of scopeMessages) {
      if (seenChatIdsRef.current.has(m.id)) continue;
      seenChatIdsRef.current.add(m.id);
      if (!m.hydratedFromSessionCache && m.senderId !== session.selfId) {
        newlyUnread += 1;
      }
    }
    if (newlyUnread > 0) {
      setUnreadChatCount((c) => c + newlyUnread);
    }
  }, [session.chatMessages, session.currentScopeId, session.selfId, drawerTab, activeDmPeerId]);

  const totalUnreadDms = useMemo(
    () => Array.from(session.unreadDmCounts.values()).reduce((sum, n) => sum + n, 0),
    [session.unreadDmCounts],
  );

  // Recover cleanly if OS/browser ends the active microphone track mid-lecture
  useEffect(() => {
    if (!localAudioTrack) return;
    let cancelled = false;
    const handleTrackEnded = () => {
      if (cancelled) return;
      if (!stateSyncRef.current.micOn) return;
      void (async () => {
        const recovered = await ensureLiveAudioTrack(true);
        if (cancelled) return;
        if (!recovered) {
          const { camOn: curCam, screenStream: curScreen, filter: curFilter } = stateSyncRef.current;
          setMicOn(false);
          sessionUpdateMediaRef.current?.(false, curCam, Boolean(curScreen), curFilter);
          setScreenShareNotice('Microphone disconnected. Tap the mic button to reconnect audio.');
          window.setTimeout(() => setScreenShareNotice(null), 4500);
        }
      })();
    };
    localAudioTrack.addEventListener('ended', handleTrackEnded);
    return () => {
      cancelled = true;
      localAudioTrack.removeEventListener('ended', handleTrackEnded);
    };
  }, [localAudioTrack, ensureLiveAudioTrack]);

  const toggleMic = useCallback(async () => {
    const next = !micOn;
    if (!next) {
      playMechanicalClick('off');
      if (rawStreamRef.current) {
        rawStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
      }
      setMicOn(false);
      session.updateMediaState(false, camOn, Boolean(screenStream), filter);
      return;
    }

    const ready = await ensureLiveAudioTrack(true);
    if (!ready) {
      setMicOn(false);
      session.updateMediaState(false, camOn, Boolean(screenStream), filter);
      setScreenShareNotice('Microphone is unavailable or blocked in this browser.');
      window.setTimeout(() => setScreenShareNotice(null), 3500);
      return;
    }

    playMechanicalClick('on');
    setMicOn(true);
    session.updateMediaState(true, camOn, Boolean(screenStream), filter);
  }, [micOn, camOn, screenStream, filter, session, ensureLiveAudioTrack]);

  const toggleCam = useCallback(async () => {
    const next = !camOn;
    playMechanicalClick(next ? 'on' : 'off');

    const hasLiveVideo = Boolean(
      rawStreamRef.current?.getVideoTracks().some((t) => t.readyState === 'live'),
    );

    if (next && !hasLiveVideo) {
      try {
        const vid = await navigator.mediaDevices.getUserMedia({
          video: buildVideoConstraints(qualityClamp.effective, perfCaps.maxVideoFps),
        });
        const newTrack = vid.getVideoTracks()[0];
        if (newTrack) {
          const liveAudioTracks = rawStreamRef.current
            ? rawStreamRef.current.getAudioTracks().filter((t) => t.readyState === 'live')
            : [];
          const nextStream = new MediaStream([...liveAudioTracks, newTrack]);
          rawStreamRef.current = nextStream;
          setActiveRawStream(nextStream);
        }
      } catch {
        setScreenShareNotice('Camera hardware unavailable in this browser.');
        window.setTimeout(() => setScreenShareNotice(null), 3500);
        return;
      }
    } else if (rawStreamRef.current) {
      rawStreamRef.current.getVideoTracks().forEach((t) => {
        t.enabled = next;
      });
    }

    setCamOn(next);
    session.updateMediaState(micOn, next, Boolean(screenStream), filter);
  }, [camOn, micOn, screenStream, filter, session, qualityClamp.effective, perfCaps.maxVideoFps]);

  const handleSelectFilter = (nextFilter: CameraFilterId) => {
    playMechanicalClick('on');
    setFilter(nextFilter);
    setShowFilterPicker(false);
    session.updateMediaState(micOn, camOn, Boolean(screenStream), nextFilter);
  };

  const stopScreenShare = useCallback(() => {
    shareCleanupRef.current?.();
    shareCleanupRef.current = null;
    if (screenStream) {
      screenStream.getTracks().forEach((t) => t.stop());
      setScreenStream(null);
      setScreenShareOrigin(null);
      setScreenAudioMuted(false);
      setDismissedNoAudioHint(false);
      session.updateMediaState(micOn, camOn, false, filter);
    }
  }, [screenStream, micOn, camOn, filter, session]);

  const attachScreenStream = useCallback(
    (
      stream: MediaStream,
      origin: 'display' | 'slide' | 'chalkboard',
      cleanup?: () => void,
    ) => {
      shareCleanupRef.current?.();
      shareCleanupRef.current = cleanup ?? null;
      if (screenStream && screenStream !== stream) {
        screenStream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // Ignore cleanup error
          }
        });
      }
      const track = stream.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          shareCleanupRef.current?.();
          shareCleanupRef.current = null;
          setScreenStream(null);
          setScreenShareOrigin(null);
          setScreenAudioMuted(false);
          setDismissedNoAudioHint(false);
          session.updateMediaState(micOn, camOn, false, filter);
        };
      }
      setScreenAudioMuted(false);
      setDismissedNoAudioHint(false);
      setScreenShareOrigin(origin);
      setScreenStream(stream);
      setStageMode('spotlight');
      setShowShareModal(false);
      setShareStatusNote(null);
      session.updateMediaState(micOn, camOn, true, filter);

      if (origin === 'display') {
        const hasAudio = stream.getAudioTracks().some((t) => t.readyState === 'live');
        if (hasAudio) {
          setScreenShareNotice('Screen & video audio sharing active. Learners can hear sound.');
          window.setTimeout(() => setScreenShareNotice(null), 4000);
        }
      }
    },
    [screenStream, micOn, camOn, filter, session],
  );

  const hasNativeDisplayCapture =
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getDisplayMedia === 'function';

  const startNativeScreenShare = async () => {
    if (!hasNativeDisplayCapture) {
      setShareStatusNote(
        'Live OS screen capture is unavailable in this mobile browser. Present a photo/slide or broadcast the blackboard below.',
      );
      setShowShareModal(true);
      return;
    }

    try {
      let display: MediaStream;
      try {
        display = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 30, max: 30 } },
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
          systemAudio: 'include',
          surfaceSwitching: 'include',
        } as DisplayMediaStreamOptions);
      } catch (firstErr) {
        const firstName = firstErr instanceof DOMException ? firstErr.name : '';
        if (firstName === 'AbortError' || firstName === 'NotAllowedError') {
          throw firstErr;
        }
        try {
          display = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: true,
          });
        } catch (secondErr) {
          const secondName = secondErr instanceof DOMException ? secondErr.name : '';
          if (secondName === 'AbortError' || secondName === 'NotAllowedError') {
            throw secondErr;
          }
          display = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: false,
          });
        }
      }
      attachScreenStream(display, 'display');
    } catch (err) {
      const errName = err instanceof DOMException ? err.name : '';
      if (errName === 'AbortError') {
        return;
      }
      const inIframe = typeof window !== 'undefined' && window.self !== window.top;
      setShareStatusNote(
        inIframe
          ? 'This embedded preview blocks live OS screen capture. Copy the room link to open in a full browser tab, or present a slide/chalkboard below.'
          : 'Screen capture permission was blocked by this browser. Grant screen recording permission to retry, or present a slide/chalkboard below.',
      );
      setShowShareModal(true);
    }
  };

  const toggleScreenShare = async () => {
    playMechanicalClick(screenStream ? 'off' : 'on');
    setShowMoreControls(false);
    if (screenStream) {
      stopScreenShare();
      return;
    }
    await startNativeScreenShare();
  };

  const handleSlideFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof canvas.captureStream !== 'function') {
      setScreenShareNotice('Canvas presentation stream is unavailable on this browser.');
      window.setTimeout(() => setScreenShareNotice(null), 3500);
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const drawSlide = () => {
        ctx.fillStyle = '#131417';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const pad = 28;
        const maxW = canvas.width - pad * 2;
        const maxH = canvas.height - pad * 2;
        const scale = Math.min(maxW / img.width, maxH / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        const dx = (canvas.width - drawW) / 2;
        const dy = (canvas.height - drawH) / 2;
        ctx.drawImage(img, dx, dy, drawW, drawH);
      };

      drawSlide();
      const stream = canvas.captureStream(15);
      const timerId = window.setInterval(drawSlide, 400);
      attachScreenStream(stream, 'slide', () => {
        window.clearInterval(timerId);
        URL.revokeObjectURL(objectUrl);
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setScreenShareNotice('Could not load that image file. Try a PNG or JPG image.');
      window.setTimeout(() => setScreenShareNotice(null), 3500);
    };
    img.src = objectUrl;
  };

  const startChalkboardBroadcast = () => {
    playMechanicalClick('on');
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof canvas.captureStream !== 'function') {
      setShowShareModal(false);
      setStageMode('chalkboard');
      return;
    }

    const drawChalkFrame = () => {
      const { pages, activePageId } = latestChalkRef.current;
      const page = pages.find((p) => p.id === activePageId) ?? pages[0];
      ctx.fillStyle = '#1D352B';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.strokeStyle = 'rgba(212, 148, 58, 0.35)';
      ctx.lineWidth = 4;
      ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

      if (page) {
        ctx.fillStyle = 'rgba(244, 239, 230, 0.65)';
        ctx.font = '600 18px sans-serif';
        ctx.fillText(`Olden era · ${page.title}`, 28, 38);

        for (const stroke of page.strokes) {
          if (stroke.points.length === 0) continue;
          ctx.strokeStyle = stroke.tool === 'eraser' ? '#1D352B' : stroke.color;
          ctx.lineWidth = Math.max(2, stroke.width * 1.4);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          const p0 = stroke.points[0];
          ctx.moveTo(p0.x * canvas.width, p0.y * canvas.height);
          for (let i = 1; i < stroke.points.length; i++) {
            const pt = stroke.points[i];
            ctx.lineTo(pt.x * canvas.width, pt.y * canvas.height);
          }
          ctx.stroke();
        }
      }
    };

    drawChalkFrame();
    const stream = canvas.captureStream(15);
    const timerId = window.setInterval(drawChalkFrame, 250);
    attachScreenStream(stream, 'chalkboard', () => {
      window.clearInterval(timerId);
    });
  };

  const handleCopyRoomLink = async () => {
    playMechanicalClick('on');
    const ok = await copyTextToClipboard(buildRoomShareUrl(roomCode));
    if (ok) {
      setCopiedRoomLink(true);
      window.setTimeout(() => setCopiedRoomLink(false), 2200);
    }
  };

  const handleCopyCode = async () => {
    playMechanicalClick('on');
    const ok = await copyTextToClipboard(roomCode);
    if (ok) {
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  const handleLeaveCall = () => {
    playMechanicalClick('off');
    nativeFullscreenRef.current = false;
    void exitAnyFullscreen();
    shareCleanupRef.current?.();
    shareCleanupRef.current = null;
    if (screenStream) {
      screenStream.getTracks().forEach((t) => t.stop());
    }
    session.leaveSession();
  };

  const handleVelvetAction = (actionId: VelvetActionId) => {
    if (actionId === 'open-audio-check') {
      setMediaStudioTab('audio');
      setShowMediaStudio(true);
    } else if (actionId === 'open-video-quality') {
      setMediaStudioTab('video');
      setShowMediaStudio(true);
    } else if (actionId === 'open-performance') {
      setMediaStudioTab('performance');
      setShowMediaStudio(true);
    } else if (actionId === 'open-captions') {
      setShowCaptionSettings(true);
    } else if (actionId === 'open-blackboard') {
      setStageMode((m) => (m === 'chalkboard' ? 'spotlight' : 'chalkboard'));
    } else if (actionId === 'open-recording-studio') {
      if (!session.selfParticipant?.isHost) return;
      if (
        recorder.status === 'uploading' ||
        recorder.status === 'processing' ||
        recorder.status === 'failed'
      ) {
        setRecordingModalMode('processing');
      } else if (recorder.status === 'ready') {
        setRecordingModalMode('ready');
      } else if (recorder.status === 'recording' || recorder.status === 'paused') {
        setRecordingModalMode('confirm-stop');
      } else {
        setRecordingModalMode('setup');
      }
    } else if (actionId === 'open-archive') {
      setDrawerTab('archive');
    } else if (actionId === 'open-attendance') {
      if (session.selfParticipant?.isHost || selfAttendancePermissions.viewAttendance) {
        setDrawerTab('attendance');
      }
    } else if (actionId === 'open-cloud-settings') {
      if (session.selfParticipant?.isHost) {
        setShowCloudSettings(true);
      }
    } else if (actionId === 'open-share-options') {
      setShowShareModal(true);
    }
  };

  // Participants in the current scope (Main Hall or Study Room X)
  const scopeParticipants = useMemo(
    () =>
      session.participants.filter(
        (p) => (p.breakoutRoomId ?? 'main') === session.currentScopeId,
      ),
    [session.participants, session.currentScopeId],
  );

  useEffect(() => {
    setScopeSizeEstimate(Math.max(1, scopeParticipants.length));
  }, [scopeParticipants.length]);

  // Determine spotlight participant: host pin -> screen sharer -> active speaker -> first other -> self
  const spotlightParticipant = useMemo(() => {
    if (session.pinnedParticipantId) {
      const pinned = scopeParticipants.find((p) => p.id === session.pinnedParticipantId);
      if (pinned) return pinned;
    }
    const sharer = scopeParticipants.find((p) => p.screenSharing);
    if (sharer) return sharer;
    if (session.activeSpeakerId) {
      const speaker = scopeParticipants.find((p) => p.id === session.activeSpeakerId);
      if (speaker) return speaker;
    }
    const firstOther = scopeParticipants.find((p) => p.id !== session.selfId);
    return firstOther ?? session.selfParticipant;
  }, [
    scopeParticipants,
    session.pinnedParticipantId,
    session.activeSpeakerId,
    session.selfId,
    session.selfParticipant,
  ]);

  const otherStripParticipants = useMemo(
    () => scopeParticipants.filter((p) => p.id !== spotlightParticipant?.id),
    [scopeParticipants, spotlightParticipant],
  );

  const visibleStripParticipants = useMemo(
    () => otherStripParticipants.slice(0, MAX_SPOTLIGHT_STRIP_TILES),
    [otherStripParticipants],
  );
  const hiddenStripCount = Math.max(
    0,
    otherStripParticipants.length - visibleStripParticipants.length,
  );

  const seatsPerPage = perfCaps.galleryPageSize || 16;
  const totalGalleryPages = Math.max(1, Math.ceil(scopeParticipants.length / seatsPerPage));
  const clampedPage = Math.min(galleryPage, totalGalleryPages - 1);
  const pagedParticipants = scopeParticipants.slice(
    clampedPage * seatsPerPage,
    clampedPage * seatsPerPage + seatsPerPage,
  );

  useEffect(() => {
    const nextIds =
      stageMode === 'gallery'
        ? pagedParticipants.map((p) => p.id)
        : stageMode === 'chalkboard'
        ? spotlightParticipant
          ? [spotlightParticipant.id]
          : []
        : [
            ...(spotlightParticipant ? [spotlightParticipant.id] : []),
            ...visibleStripParticipants.map((p) => p.id),
          ];
    const filtered = nextIds.filter((id) => id !== session.selfId);
    setVisiblePeerIds((prev) => {
      if (prev.length === filtered.length && prev.every((id, idx) => id === filtered[idx])) {
        return prev;
      }
      return filtered;
    });
  }, [stageMode, pagedParticipants, spotlightParticipant, visibleStripParticipants, session.selfId]);

  const selfHandRaised = Boolean(session.selfParticipant?.handRaisedAt !== null);
  const activeScopeName =
    session.currentScopeId === 'main'
      ? null
      : session.breakoutRooms.find((r) => r.id === session.currentScopeId)?.name ?? 'Study Room';

  const getStreamForParticipant = (participantId: string, isScreen: boolean): MediaStream | null => {
    if (participantId === session.selfId) {
      if ((isScreen || Boolean(screenStream)) && screenStream) return screenStream;
      return camOn ? processedStream : null;
    }
    if (audioOnlyMode) return null;
    return session.remoteStreams.get(participantId) ?? null;
  };

  const canDrawOnBlackboard = Boolean(
    session.selfParticipant?.isHost ||
      session.selfParticipant?.isCohost ||
      (session.selfParticipant?.canUseBlackboard ?? !session.blackboardRestricted),
  );

  const spotlightStream = spotlightParticipant
    ? getStreamForParticipant(spotlightParticipant.id, spotlightParticipant.screenSharing)
    : null;
  const isSelfSpotlight = Boolean(spotlightParticipant && spotlightParticipant.id === session.selfId);
  const hasLiveSpotlightVideo = Boolean(
    spotlightParticipant &&
      !(audioOnlyMode && !isSelfSpotlight) &&
      spotlightStream &&
      spotlightStream.getVideoTracks().length > 0 &&
      (spotlightParticipant.camOn || spotlightParticipant.screenSharing),
  );

  const hostParticipant = useMemo(
    () => session.participants.find((p) => p.isHost) ?? null,
    [session.participants],
  );
  const remoteAudioCount = useMemo(() => {
    let count = 0;
    for (const stream of session.remoteStreams.values()) {
      if (stream.getAudioTracks().some((t) => t.readyState === 'live')) {
        count += 1;
      }
    }
    return count;
  }, [session.remoteStreams]);

  const pip = useClassroomPiP({
    hallTitle: session.hallTitle,
    speakerName: spotlightParticipant?.name ?? userName,
    participantCount: session.participants.length,
    spotlightVideoEl,
    hasLiveSpotlightVideo,
  });

  const continuity = useClassroomContinuity({
    active: session.status === 'connected',
    roomCode,
    hallTitle: session.hallTitle,
    hostName: hostParticipant?.name,
    participantCount: session.participants.length,
    remoteAudioCount,
    micOn,
    camOn,
    speakerMuted,
    onToggleSpeakerMuted: setSpeakerMuted,
    onAutoEnterPiP: pip.enterPiPIfNeeded,
    onBackgroundAutoPiP: pip.tryBackgroundPiP,
  });

  useEffect(() => {
    if (session.terminalReason) {
      try {
        window.sessionStorage.removeItem(
          `olden_era_drawer_tab_${roomCode.trim().toLowerCase()}`,
        );
      } catch {
        // Ignore storage error
      }
      onSessionTerminated?.();
    }
  }, [session.terminalReason, onSessionTerminated, roomCode]);

  const recorder = useLectureRecorder({
    roomCode,
    hallTitle: session.hallTitle,
    lecturerName: userName,
    isHost: Boolean(session.selfParticipant?.isHost),
    apiToken: session.apiToken,
    stageMode,
    spotlightParticipant,
    spotlightStream,
    localAudioTrack,
    localVideoTrack: camOn ? filteredVideoTrack : null,
    screenStream,
    remoteStreams: session.remoteStreams,
    captions: session.captions,
    liteMode: effectiveProfile === 'lite',
    onBroadcastRecordingState: session.broadcastRecordingState,
    onRecordingReady: () => {
      setArchiveRefreshSignal((s) => s + 1);
      setRecordingModalMode((prev) => (prev === 'processing' ? 'ready' : prev));
    },
  });

  useEffect(() => {
    if (recorder.status === 'ready' && recordingModalMode === 'processing') {
      setRecordingModalMode('ready');
    } else if (recorder.status === 'failed' && recordingModalMode === 'confirm-stop') {
      setRecordingModalMode('processing');
    }
  }, [recorder.status, recordingModalMode]);

  const selfAttendancePermissions: AttendancePermissionSet = session.selfParticipant?.isHost
    ? { viewAttendance: true, downloadReports: true, manageAttendance: true }
    : session.selfParticipant?.attendancePermissions ?? {
        viewAttendance: false,
        downloadReports: false,
        manageAttendance: false,
      };

  const handleSelectMessageLink = useCallback(
    (cls: LinkClassification) => {
      if (cls.kind === 'blocked') {
        setScreenShareNotice(cls.reason ?? 'Blocked unsafe link.');
        window.setTimeout(() => setScreenShareNotice(null), 4000);
        return;
      }
      if (cls.kind === 'internal') {
        if (cls.internalRoomCode && cls.internalRoomCode !== roomCode) {
          setScreenShareNotice(
            `Internal Main Hall link detected (${cls.internalRoomCode}). Leave your current hall before switching rooms.`,
          );
        } else {
          setScreenShareNotice('You are already inside this Olden Era Main Hall.');
        }
        window.setTimeout(() => setScreenShareNotice(null), 4200);
        return;
      }
      setPendingExternalLink(cls);
    },
    [roomCode],
  );

  const handleCancelExternalLink = useCallback(() => {
    setPendingExternalLink(null);
  }, []);

  const unstableStudentEntries = useMemo(() => {
    if (session.status !== 'connected' || !networkTelemetry.online) return [];
    return scopeParticipants
      .filter((p) => {
        if (p.id === session.selfId || p.isHost) return false;
        const link = session.peerMediaLinks.get(p.id);
        return Boolean(
          p.presenceState === 'reconnecting' ||
            link?.isUnstable ||
            link?.status === 'failed' ||
            link?.status === 'reconnecting' ||
            link?.iceState === 'disconnected' ||
            link?.iceState === 'failed',
        );
      })
      .map((participant) => ({
        participant,
        link: session.peerMediaLinks.get(participant.id),
      }));
  }, [
    session.status,
    networkTelemetry.online,
    scopeParticipants,
    session.selfId,
    session.peerMediaLinks,
  ]);

  useEffect(() => {
    const unstableIds = new Set(unstableStudentEntries.map((entry) => entry.participant.id));
    setDismissedUnstablePeers((prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      let changed = false;
      const next: Record<string, boolean> = {};
      for (const id of keys) {
        if (unstableIds.has(id)) {
          next[id] = prev[id];
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [unstableStudentEntries]);

  const visibleUnstableStudents = useMemo(
    () => unstableStudentEntries.filter((entry) => !dismissedUnstablePeers[entry.participant.id]),
    [unstableStudentEntries, dismissedUnstablePeers],
  );
  const primaryUnstableStudent = visibleUnstableStudents[0] ?? null;

  const handleReestablishPeer = useCallback(
    (peerId: string) => {
      playMechanicalClick('on');
      setRestartingPeerIds((prev) => ({ ...prev, [peerId]: true }));
      if (unstableRestartTimersRef.current[peerId]) {
        window.clearTimeout(unstableRestartTimersRef.current[peerId]);
      }
      unstableRestartTimersRef.current[peerId] = window.setTimeout(() => {
        setRestartingPeerIds((prev) => {
          if (!prev[peerId]) return prev;
          const next = { ...prev };
          delete next[peerId];
          return next;
        });
        delete unstableRestartTimersRef.current[peerId];
      }, 2400);
      session.restartPeerIce(peerId);
    },
    [session],
  );

  if (session.status === 'connecting') {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-6 lg:px-12">
        <div className="max-w-md lg:max-w-2xl w-full bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl p-7 lg:p-10 text-center space-y-5 shadow-sm">
          <div className="w-14 h-14 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-strong)] flex items-center justify-center mx-auto">
            <RefreshCw className="w-6 h-6 text-[var(--accent-text)] animate-spin" />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-semibold text-[var(--text-primary)]">
              {practiceMode ? 'Opening Practice Hall' : 'Entering Main Hall'}
            </h2>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              Establishing your classroom seat and encrypted chat in{' '}
              <span className="font-mono text-[var(--accent-text)]">{roomCode}</span>… Audio and
              video will connect automatically once seated.
            </p>
          </div>
          <div className="text-xs text-[var(--text-secondary)] flex items-center justify-center gap-2">
            <Lock className="w-3.5 h-3.5 text-[var(--accent-text)]" />
            <span>
              Signing in as {userName} ({role === 'professor' ? 'Professor' : 'Student'})
            </span>
          </div>
          <button
            type="button"
            onClick={handleLeaveCall}
            className="min-h-[44px] px-5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--border-hover)] text-[var(--text-primary)] font-medium text-sm cursor-pointer"
          >
            Back to Lobby
          </button>
        </div>
      </div>
    );
  }

  if (session.status === 'waiting') {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-6 lg:px-12">
        <div className="max-w-md lg:max-w-2xl w-full bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl p-7 lg:p-10 text-center space-y-5 shadow-sm">
          <div className="w-14 h-14 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-strong)] flex items-center justify-center mx-auto">
            <DoorClosed className="w-6 h-6 text-[var(--accent-text)]" />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-semibold text-[var(--text-primary)]">
              {session.waitingForHost ? 'Waiting for the professor' : 'Waiting for the educator'}
            </h2>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              {session.waitingForHost ? (
                <>
                  Main Hall <span className="font-mono text-[var(--accent-text)]">{roomCode}</span> is
                  reserved by your professor. You&apos;ll enter automatically as soon as the professor
                  opens the hall.
                </>
              ) : (
                <>
                  Main Hall <span className="font-mono text-[var(--accent-text)]">{roomCode}</span>{' '}
                  has a waiting room enabled. You&apos;ll enter as soon as you&apos;re admitted.
                </>
              )}
            </p>
          </div>
          <div className="text-xs text-[var(--text-secondary)] flex items-center justify-center gap-2">
            <Lock className="w-3.5 h-3.5 text-[var(--accent-text)]" />
            <span>Joining as {userName}</span>
          </div>
          <button
            type="button"
            onClick={handleLeaveCall}
            className="min-h-[44px] px-5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--border-hover)] text-[var(--text-primary)] font-medium text-sm cursor-pointer"
          >
            Leave
          </button>
        </div>

        <AskVelvetWidget
          context={{
            view: 'classroom',
            activeSurface: 'waiting_room',
            role,
            isHost: false,
            isCohost: false,
            isPracticeMode: Boolean(practiceMode),
            hallTitle: session.hallTitle,
            waitingRoomEnabled: true,
            micOn,
            camOn,
            audioOnlyMode,
            performanceProfile: effectiveProfile,
            videoQuality,
            speakerMuted,
            pipSupported: pip.pipSupported,
            pipActive: pip.pipActive,
          }}
        />
      </div>
    );
  }

  if (session.status === 'error') {
    const errorTitle =
      session.terminalReason === 'ended'
        ? 'Main Hall Session Ended'
        : session.terminalReason === 'kicked' || session.terminalReason === 'removed'
        ? 'Removed from Main Hall'
        : session.terminalReason === 'locked'
        ? 'Main Hall is Locked'
        : session.terminalReason === 'host-exists'
        ? 'Educator Already Hosting'
        : session.terminalReason === 'room-not-found'
        ? 'Main Hall Not Active'
        : session.terminalReason === 'superseded'
        ? 'Session Resumed Elsewhere'
        : session.terminalReason === 'declined'
        ? 'Admission Declined'
        : 'Unable to Join Main Hall';

    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-6 lg:px-12">
        <div className="max-w-md lg:max-w-2xl w-full bg-[var(--bg-surface)] border border-[var(--danger)]/35 rounded-2xl p-6 lg:p-10 text-center space-y-4 shadow-sm">
          <h2 className="text-xl font-semibold text-[var(--text-primary)]">{errorTitle}</h2>
          <p className="text-sm text-[var(--text-secondary)]">
            {session.errorMessage ?? 'Connection interrupted.'}
          </p>
          <button
            type="button"
            onClick={onLeave}
            className="min-h-[44px] px-5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] font-semibold text-sm cursor-pointer"
          >
            Back to Lobby
          </button>
        </div>
      </div>
    );
  }

  const unreadTotal = unreadChatCount + totalUnreadDms;
  const hideUpperBar =
    isFocusFullscreen || barVisibility === 'hide-upper' || barVisibility === 'hide-both';
  const hideLowerBar =
    isFocusFullscreen || barVisibility === 'hide-lower' || barVisibility === 'hide-both';

  const persistentTopRightCluster = (
    <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
      {/* Unhideable Participant Count (e.g. 1 / 102) */}
      {!practiceMode && !isFocusFullscreen ? (
        <button
          type="button"
          onClick={() => {
            playMechanicalClick('on');
            setDrawerTab((t) => (t === 'people' ? 'none' : 'people'));
          }}
          aria-label="View Main Hall roster"
          className="min-h-[34px] sm:min-h-[40px] px-2 sm:px-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--border-hover)] text-[11px] sm:text-xs font-mono tabular-nums text-[var(--text-primary)] inline-flex items-center gap-1 sm:gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <Users className="w-3.5 h-3.5 text-[var(--accent-text)]" />
          <span>
            {session.participants.length} / {session.maxCapacity}
          </span>
        </button>
      ) : (
        <div
          aria-label="Classroom occupancy"
          className="min-h-[34px] sm:min-h-[40px] px-2 sm:px-2.5 rounded-lg bg-[var(--bg-elevated)]/95 border border-[var(--border-strong)] text-[11px] sm:text-xs font-mono tabular-nums text-[var(--text-primary)] inline-flex items-center gap-1 sm:gap-1.5 whitespace-nowrap"
        >
          <Users className="w-3.5 h-3.5 text-[var(--accent-text)]" />
          <span>
            {session.participants.length} / {session.maxCapacity}
          </span>
        </div>
      )}

      {/* Optional Dropdown to Hide/Show Upper & Lower Buttons */}
      {!isFocusFullscreen && (
        <div ref={barsDropdownRef} className="relative">
          <button
            type="button"
            onClick={() => {
              playMechanicalClick('on');
              setShowBarsDropdown((v) => !v);
            }}
            aria-label="Control bars visibility options"
            aria-expanded={showBarsDropdown}
            aria-haspopup="menu"
            title="Hide or show upper & lower buttons"
            className={`min-h-[34px] sm:min-h-[40px] px-1.5 sm:px-2 rounded-lg border text-xs font-medium inline-flex items-center gap-0.5 sm:gap-1 whitespace-nowrap cursor-pointer ${
              barVisibility !== 'all' || showBarsDropdown
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border-[var(--accent)]/50'
                : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-strong)] hover:text-[var(--text-primary)] hover:border-[var(--border-hover)]'
            }`}
          >
            {barVisibility === 'all' ? (
              <Eye className="w-3.5 h-3.5" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" />
            )}
            <ChevronDown className="w-3 h-3" />
          </button>

          {showBarsDropdown && (
            <div
              role="menu"
              aria-label="Classroom bar visibility and background continuity"
              className="absolute right-0 top-full mt-2 w-60 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-2xl p-1.5 z-50 space-y-1"
            >
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Control Bars
              </div>
              {(
                [
                  { id: 'all', label: 'Show Upper & Lower' },
                  { id: 'hide-upper', label: 'Hide Upper Buttons' },
                  { id: 'hide-lower', label: 'Hide Lower Buttons' },
                  { id: 'hide-both', label: 'Hide Both Bars' },
                ] as const
              ).map((opt) => {
                const selected = barVisibility === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => {
                      playMechanicalClick('on');
                      setBarVisibility(opt.id);
                      setShowBarsDropdown(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-xl text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                        : 'text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                );
              })}

              <div className="my-1 border-t border-[var(--border-subtle)]" />
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Media Continuity
              </div>

              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={continuity.autoContinuityEnabled}
                onClick={() => {
                  playMechanicalClick('on');
                  continuity.toggleAutoContinuity();
                }}
                className="w-full px-2.5 py-2 rounded-xl text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center justify-between gap-2 cursor-pointer"
              >
                <span>Auto PiP &amp; Media Tray</span>
                <span
                  className={`text-[11px] font-mono ${
                    continuity.autoContinuityEnabled
                      ? 'text-[var(--accent-text)] font-semibold'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  {continuity.autoContinuityEnabled ? 'ON' : 'OFF'}
                </span>
              </button>

              {continuity.notificationSupported && (
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={continuity.notificationsEnabled}
                  onClick={() => {
                    playMechanicalClick('on');
                    void continuity.toggleLectureNotifications();
                  }}
                  className="w-full px-2.5 py-2 rounded-xl text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span>Background Alerts</span>
                  <span
                    className={`text-[11px] font-mono ${
                      continuity.notificationsEnabled
                        ? 'text-[var(--accent-text)] font-semibold'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {continuity.notificationsEnabled ? 'ON' : 'OFF'}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Icon-only Focus Expansion Button (No text label; same button restores controls) */}
      <button
        type="button"
        onClick={toggleFocusFullscreen}
        aria-label={isFocusFullscreen ? 'Restore classroom buttons' : 'Expand lecture focus view'}
        aria-pressed={isFocusFullscreen}
        title={isFocusFullscreen ? 'Restore controls' : 'Focus on lecture'}
        className={`min-w-[34px] min-h-[34px] sm:min-w-[40px] sm:min-h-[40px] rounded-lg border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
          isFocusFullscreen
            ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
            : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border-[var(--border-strong)] hover:border-[var(--accent)]'
        }`}
      >
        {isFocusFullscreen ? (
          <Minimize2 className="w-4 h-4" />
        ) : (
          <Maximize2 className="w-4 h-4" />
        )}
      </button>
    </div>
  );

  const hasMobilePopoverOpen =
    drawerTab !== 'none' ||
    showMoreControls ||
    showShareModal ||
    showEmojiPicker ||
    showFilterPicker ||
    recordingModalMode !== 'closed';

  const isAnyRecordingActive =
    recorder.status === 'recording' ||
    recorder.status === 'paused' ||
    session.roomRecordingStatus.state === 'recording' ||
    session.roomRecordingStatus.state === 'paused';

  const activeRecorderState =
    recorder.status === 'recording' || recorder.status === 'paused'
      ? recorder.status
      : session.roomRecordingStatus.state;

  const activeRecorderLecturer =
    recorder.status === 'recording' || recorder.status === 'paused'
      ? userName
      : session.roomRecordingStatus.lecturerName ?? 'Professor';

  const spotlightMediaKey = spotlightParticipant
    ? `${spotlightParticipant.screenSharing ? 'presentation' : 'camera'}:${spotlightParticipant.id}`
    : 'camera:empty';
  const activeStageMediaKey =
    stageMode === 'chalkboard'
      ? 'blackboard'
      : stageMode === 'spotlight'
      ? spotlightMediaKey
      : 'gallery';

  const failedScopePeerCount = scopeParticipants.filter((p) => {
    if (p.id === session.selfId) return false;
    if (p.presenceState === 'reconnecting') return false;
    return session.peerMediaLinks.get(p.id)?.status === 'failed';
  }).length;

  return (
    <div
      ref={classroomRootRef}
      className={
        isFocusFullscreen
          ? 'fixed inset-0 z-50 w-screen h-dvh-fallback bg-black text-[var(--text-primary)] flex flex-col overflow-hidden overscroll-none'
          : 'h-dvh-fallback bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col overflow-hidden relative'
      }
    >
      <RemoteAudioSink
        remoteStreams={session.remoteStreams}
        outputDeviceId={audioPrefs.outputDeviceId}
        speakerMuted={speakerMuted}
      />

      {/* Persistent Top-Right Unhideable HUD whenever Upper Bar is hidden */}
      {hideUpperBar && (
        <div
          className={`fixed z-50 px-1.5 py-1 rounded-xl backdrop-blur-md shadow-lg ${
            isFocusFullscreen
              ? 'top-[max(0.625rem,env(safe-area-inset-top))] right-[max(0.625rem,env(safe-area-inset-right))] bg-black/72 border border-white/15'
              : 'top-2.5 right-2.5 sm:right-5 bg-[var(--bg-surface)]/85 border border-[var(--border-strong)]'
          }`}
        >
          {persistentTopRightCluster}
        </div>
      )}

      {/* Compact Top Main Hall Bar */}
      {!hideUpperBar && (
        <header className="min-h-[3.25rem] sm:h-14 px-2.5 sm:px-6 safe-pt border-b border-[var(--border-subtle)] bg-[var(--bg-header)] flex items-center justify-between gap-1.5 sm:gap-3 shrink-0 z-30">
          <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={handleLeaveCall}
              aria-label={practiceMode ? 'Exit Practice Hall' : 'Leave Main Hall'}
              className="min-w-[34px] min-h-[34px] sm:min-w-[40px] sm:min-h-[40px] rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            <span
              className="hidden md:inline text-base font-semibold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Olden Era
            </span>

            {practiceMode ? (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[11px] sm:text-xs font-semibold text-[var(--accent-text)] whitespace-nowrap shrink-0">
                <Sparkles className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                <span>Practice</span>
              </span>
            ) : (
              session.selfParticipant?.isHost && (
                <button
                  type="button"
                  onClick={handleCopyCode}
                  title="Copy invitation code"
                  className="min-h-[34px] sm:min-h-[38px] px-2 sm:px-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--border-hover)] text-[11px] sm:text-xs font-mono text-[var(--text-primary)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>{roomCode}</span>
                  {copiedCode ? (
                    <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  )}
                </button>
              )
            )}

            {session.roomLocked && (
              <span
                title="Main Hall Locked"
                className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-1 rounded-md bg-[var(--danger-soft)] border border-[var(--danger)]/40 text-[11px] font-medium text-[var(--danger-text)] whitespace-nowrap shrink-0"
              >
                <Lock className="w-3 h-3" />
                <span className="hidden sm:inline">Locked</span>
              </span>
            )}

            {audioOnlyMode && (
              <span className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--accent-soft)] border border-[var(--accent)]/35 text-[11px] font-medium text-[var(--accent-text)] whitespace-nowrap shrink-0">
                <Headphones className="w-3 h-3" />
                <span className="hidden md:inline">Audio-Only</span>
              </span>
            )}

            {activeScopeName ? (
              <span className="text-xs font-medium text-[var(--accent-text)] truncate hidden md:inline">
                · {activeScopeName}
              </span>
            ) : (
              !practiceMode && (
                <span className="text-xs text-[var(--text-secondary)] truncate hidden lg:inline">
                  · {session.hallTitle}
                </span>
              )
            )}
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {/* Desktop/Tablet Header Controls (housed cleanly in mobile More Tools sheet on narrow phones) */}
            <div className="hidden sm:flex items-center gap-1.5 sm:gap-2">
              <BookstoreButton variant="classroom" onOpen={() => setShowBookstore(true)} />
              <ThemeToggle theme={theme} onToggle={onToggleTheme} />

              {!practiceMode && (
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    setStageMode((prev) => (prev === 'gallery' ? 'spotlight' : 'gallery'));
                  }}
                  aria-label="Toggle gallery view"
                  className={`min-h-[40px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    stageMode === 'gallery'
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border-[var(--border-strong)] hover:border-[var(--border-hover)]'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>{stageMode === 'gallery' ? 'Spotlight' : 'Grid'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  void pip.togglePiP();
                }}
                title={
                  pip.pipSupported
                    ? pip.pipActive
                      ? 'Exit Picture-in-Picture'
                      : 'Open Picture-in-Picture mini-player'
                    : 'Picture-in-Picture availability'
                }
                aria-label={pip.pipActive ? 'Exit Picture-in-Picture' : 'Picture-in-Picture'}
                aria-pressed={pip.pipActive}
                className={`min-h-[40px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  pip.pipActive
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)] font-semibold'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border-[var(--border-strong)] hover:border-[var(--border-hover)]'
                }`}
              >
                <PictureInPicture2 className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">{pip.pipActive ? 'In PiP' : 'PiP'}</span>
              </button>

              {continuity.notificationSupported && (
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    void continuity.toggleLectureNotifications();
                  }}
                  title="Toggle background lecture alerts when switching apps"
                  aria-label={
                    continuity.notificationsEnabled
                      ? 'Disable background lecture alerts'
                      : 'Enable background lecture alerts'
                  }
                  aria-pressed={continuity.notificationsEnabled}
                  className={`hidden md:inline-flex min-h-[40px] px-2.5 rounded-lg border text-xs font-medium items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    continuity.notificationsEnabled
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border-[var(--accent)]/45'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {continuity.notificationsEnabled ? (
                    <Bell className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  ) : (
                    <BellOff className="w-3.5 h-3.5" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  setMediaStudioTab('video');
                  setShowMediaStudio(true);
                }}
                title="Audio, Video Quality & Bandwidth Studio"
                aria-label="Open Media and Quality settings"
                className="min-h-[40px] px-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Sliders className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span className="font-mono text-[11px]">
                  {videoQuality === 'auto' ? `Auto (${qualityClamp.effective})` : qualityClamp.effective}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  setDrawerTab((t) => (t === 'security' ? 'none' : 'security'));
                }}
                title="Check session privacy"
                aria-label="Check session privacy"
                className={`min-h-[40px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  drawerTab === 'security'
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
                    : 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border-[var(--border-strong)] hover:border-[var(--border-hover)]'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Privacy</span>
              </button>
            </div>

            {/* Persistent Unhideable Participant Count (X / 102) + Bars Dropdown + Icon-Only Focus Button */}
            {persistentTopRightCluster}
          </div>
        </header>
      )}

      {/* Active Breakout Room Sub-bar */}
      {!isFocusFullscreen && activeScopeName && (
        <div className="px-4 py-2 bg-[var(--bg-surface)] border-b border-[var(--border-strong)] flex items-center justify-between gap-3 text-xs shrink-0">
          <span className="text-[var(--accent-text)] font-medium">
            In Study Room · {activeScopeName}
          </span>
          <button
            type="button"
            onClick={() => {
              playMechanicalClick('on');
              session.switchBreakoutRoom(null);
            }}
            className="px-3 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] font-semibold cursor-pointer whitespace-nowrap"
          >
            Return to Main Hall
          </button>
        </div>
      )}

      {/* Main Content Area: Stage + Optional Drawer */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {/* Stage Column (no bottom padding overlap because footer controls sit cleanly outside) */}
        <main
          className={`flex-1 flex flex-col min-w-0 min-h-0 relative ${
            isFocusFullscreen ? 'p-0 bg-black' : 'p-2.5 sm:p-5'
          }`}
        >
          {/* Active Lecture Recording Disclosure Banner (Visible to all participants) */}
          {isAnyRecordingActive && (
            <div
              role="status"
              aria-live="polite"
              className="mb-2 px-3 py-2 rounded-xl bg-[#7f1d1d]/90 border border-red-400/50 text-xs text-white flex flex-wrap items-center justify-between gap-2 shadow-sm shrink-0"
            >
              <span className="inline-flex items-center gap-2 font-medium min-w-0">
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    activeRecorderState === 'paused'
                      ? 'bg-amber-300'
                      : 'bg-red-400 animate-pulse'
                  }`}
                />
                <span className="truncate">
                  {activeRecorderState === 'paused' ? 'Recording Paused' : 'Lecture Recording'} by{' '}
                  <strong>{activeRecorderLecturer}</strong>: Stage media &amp; board captured
                  (private chats &amp; DMs excluded).
                </span>
              </span>
              {recorder.status === 'recording' || recorder.status === 'paused' ? (
                <span className="font-mono font-bold tabular-nums px-2 py-0.5 rounded bg-black/30 shrink-0">
                  {formatDurationClock(recorder.durationSec)}
                </span>
              ) : null}
            </div>
          )}

          {/* Background Upload / Failure Status Bar when modal is minimized */}
          {(recorder.status === 'uploading' ||
            recorder.status === 'processing' ||
            recorder.status === 'failed') &&
            recordingModalMode === 'closed' && (
              <div
                role="status"
                className="mb-2 px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--accent)]/50 text-xs text-[var(--text-primary)] flex items-center justify-between gap-2 shadow-sm shrink-0"
              >
                <span className="truncate font-medium">
                  {recorder.status === 'failed'
                    ? recorder.errorMessage || 'Recording upload paused. Tap to retry or save backup.'
                    : `Processing lecture recording (${recorder.uploadProgressPct}%)…`}
                </span>
                <button
                  type="button"
                  onClick={() => setRecordingModalMode('processing')}
                  className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-[11px] font-semibold cursor-pointer shrink-0"
                >
                  Open Studio
                </button>
              </div>
            )}
          {/* Brief, Visible Participant Entrance Announcements */}
          {session.entranceNotices.length > 0 && (
            <div
              aria-live="polite"
              className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-2 w-full max-w-sm px-4"
            >
              {session.entranceNotices.map((notice) => (
                <div
                  key={notice.id}
                  className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-[var(--bg-surface)]/95 border border-[var(--border-strong)] shadow-xl text-[var(--text-primary)] backdrop-blur-sm transition-all duration-200"
                >
                  <ScholarAvatar
                    src={notice.avatarUrl}
                    initials={notice.initials}
                    alt={notice.name}
                    className="w-7 h-7 rounded-full bg-[var(--accent)] text-[var(--accent-contrast)] flex items-center justify-center text-xs font-bold shrink-0"
                  />
                  <div className="flex items-center gap-1.5 text-sm font-medium">
                    <UserPlus className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                    <span>{notice.name} entered the Main Hall</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Reconnecting, Offline & Low-Bandwidth Adaptation Banner */}
          {(!networkTelemetry.online ||
            session.isReconnecting ||
            (networkTelemetry.health === 'poor' && !audioOnlyMode)) && (
            <div
              role="status"
              aria-live="polite"
              className="mb-2.5 px-3.5 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--accent)]/50 text-xs text-[var(--text-primary)] flex flex-wrap items-center justify-between gap-2 shadow-sm shrink-0"
            >
              <span className="inline-flex items-center gap-2 font-medium">
                <WifiOff className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                <span>
                  {!networkTelemetry.online
                    ? 'You appear to be offline. Waiting for connection to resume…'
                    : session.isReconnecting
                    ? 'Reconnecting to Main Hall…'
                    : 'Weak network detected. Switch to Audio-Only mode to keep lecture voice steady.'}
                </span>
              </span>
              {networkTelemetry.online && !audioOnlyMode && (
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    onToggleAudioOnlyMode(true);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                >
                  Audio-Only Mode
                </button>
              )}
            </div>
          )}

          {session.status === 'connected' &&
            failedScopePeerCount > 0 &&
            networkTelemetry.online &&
            !isFocusFullscreen && (
              <div
                role="status"
                aria-live="polite"
                className="mb-2.5 px-3.5 py-2 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/40 text-xs text-[var(--text-primary)] flex flex-wrap items-center justify-between gap-2 shadow-sm shrink-0"
              >
                <span className="inline-flex items-center gap-2 font-medium">
                  <WifiOff className="w-3.5 h-3.5 text-[var(--danger-text)] shrink-0" />
                  <span>
                    Audio/video needs reconnection for {failedScopePeerCount}{' '}
                    {failedScopePeerCount === 1 ? 'participant' : 'participants'}. Chat and
                    blackboard remain active.
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    session.retryPeerMedia();
                  }}
                  className="min-h-[30px] px-3 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Retry A/V</span>
                </button>
              </div>
            )}

          {/* Active Picture-in-Picture, Speaker Mute, or Browser Capability Notices */}
          {pip.pipActive && (
            <div
              role="status"
              aria-live="polite"
              className="mb-2.5 px-3.5 py-2 rounded-xl bg-[var(--academy-burgundy-soft)] border border-[var(--academy-gold)]/45 text-xs text-[var(--text-primary)] flex flex-wrap items-center justify-between gap-2 shadow-sm shrink-0"
            >
              <span className="inline-flex items-center gap-2 font-medium">
                <PictureInPicture2 className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                <span>
                  Lecture running in Picture-in-Picture. Audio and classroom seat stay active.
                </span>
              </span>
              <button
                type="button"
                onClick={pip.returnFromPiP}
                className="min-h-[32px] px-3 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              >
                Restore View
              </button>
            </div>
          )}

          {speakerMuted && (
            <div
              role="status"
              className="mb-2.5 px-3.5 py-2 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/40 text-xs text-[var(--text-primary)] flex flex-wrap items-center justify-between gap-2 shadow-sm shrink-0"
            >
              <span className="inline-flex items-center gap-2 font-medium">
                <VolumeX className="w-4 h-4 text-[var(--danger-text)] shrink-0" />
                <span>Classroom speaker output is muted (via media controls).</span>
              </span>
              <button
                type="button"
                onClick={() => setSpeakerMuted(false)}
                className="min-h-[32px] px-3 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Unmute Speakers</span>
              </button>
            </div>
          )}

          {(pip.pipNotice || continuity.backgroundNotice) && (
            <div
              role="status"
              className="mb-2.5 px-3.5 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] text-xs text-[var(--text-secondary)] flex items-center justify-between gap-2 shadow-sm shrink-0"
            >
              <span>{pip.pipNotice ?? continuity.backgroundNotice}</span>
              <button
                type="button"
                onClick={() => {
                  pip.clearPipNotice();
                  continuity.clearBackgroundNotice();
                }}
                aria-label="Dismiss notice"
                className="min-w-[32px] min-h-[32px] rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Non-intrusive Same-Room Echo / Acoustic Feedback Warning (never auto-mutes) */}
          {session.echoWarning && (
            <div
              role="status"
              aria-live="polite"
              className="mb-2.5 px-3.5 py-2.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/45 text-xs text-[var(--text-primary)] flex flex-wrap items-center justify-between gap-2.5 shadow-sm shrink-0"
            >
              <div className="flex items-start gap-2 min-w-0">
                <Headphones className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="font-semibold text-[var(--text-primary)]">
                    {session.echoWarning.title}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    {session.echoWarning.message} {session.echoWarning.suggestion}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    setMediaStudioTab('audio');
                    setShowMediaStudio(true);
                  }}
                  className="min-h-[32px] px-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[11px] font-semibold text-[var(--accent-text)] cursor-pointer whitespace-nowrap"
                >
                  Audio Check
                </button>
                <button
                  type="button"
                  onClick={session.dismissEchoWarning}
                  className="min-h-[32px] px-2.5 rounded-lg text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {(session.recallBanner || screenShareNotice) && (
            <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold shadow-lg text-center max-w-[92%]">
              {session.recallBanner ?? screenShareNotice}
            </div>
          )}

          {/* Presenter Screen Audio Status & Quick Controls */}
          {screenStream && screenShareOrigin === 'display' && !isFocusFullscreen && (
            hasScreenAudio ? (
              <div className="mb-2 mx-auto w-fit max-w-full px-3 py-1.5 rounded-xl bg-[var(--bg-surface)]/95 border border-[var(--accent)]/45 shadow-sm flex flex-wrap items-center justify-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                  {screenAudioMuted ? (
                    <VolumeX className="w-3.5 h-3.5 text-[var(--danger-text)] shrink-0" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                  )}
                  <span>
                    {screenAudioMuted
                      ? 'Screen sound muted for learners'
                      : 'Screen & video audio live for learners'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick(screenAudioMuted ? 'on' : 'off');
                    setScreenAudioMuted((m) => !m);
                  }}
                  className="min-h-[28px] px-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-[11px] font-semibold text-[var(--accent-text)] cursor-pointer"
                >
                  {screenAudioMuted ? 'Unmute Video Sound' : 'Mute Video Sound'}
                </button>
              </div>
            ) : (
              !dismissedNoAudioHint && (
                <div className="mb-2 mx-auto max-w-xl px-3 py-2 rounded-xl bg-[var(--bg-surface)]/95 border border-[var(--academy-gold)]/50 shadow-sm flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <VolumeX className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                    <span>
                      Screen video shared without audio. Choose a{' '}
                      <strong className="text-[var(--text-primary)]">Browser Tab</strong> and check{' '}
                      <strong className="text-[var(--text-primary)]">&ldquo;Also share tab audio&rdquo;</strong> for YouTube sound.
                    </span>
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                    <button
                      type="button"
                      onClick={() => {
                        playMechanicalClick('on');
                        void startNativeScreenShare();
                      }}
                      className="min-h-[28px] px-2.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-[11px] font-semibold cursor-pointer"
                    >
                      Share with Audio
                    </button>
                    <button
                      type="button"
                      onClick={() => setDismissedNoAudioHint(true)}
                      aria-label="Dismiss audio tip"
                      className="min-w-[28px] min-h-[28px] rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )
            )
          )}

          {(session.incomingDmNotice || session.incomingChatNotice) && (
            <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 w-[calc(100%-2rem)] max-w-md">
              {session.incomingDmNotice && (
                <button
                  type="button"
                  onClick={() => openDirectMessage(session.incomingDmNotice!.partnerId)}
                  className="w-full px-4 py-2 rounded-xl bg-[var(--bg-surface)]/95 border border-[var(--accent)]/50 text-[var(--text-primary)] text-xs font-medium shadow-xl inline-flex items-center justify-between gap-2 hover:bg-[var(--bg-elevated)] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Lock className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                    <span className="truncate">
                      <strong className="text-[var(--accent-text)]">
                        {session.incomingDmNotice.senderName}
                      </strong>{' '}
                      (private): {session.incomingDmNotice.text}
                    </span>
                  </span>
                  <span className="text-[var(--accent-text)] underline shrink-0">Reply</span>
                </button>
              )}

              {session.incomingChatNotice && (
                <button
                  type="button"
                  onClick={openRoomChat}
                  className="w-full px-4 py-2 rounded-xl bg-[var(--bg-surface)]/95 border border-[var(--border-strong)] text-[var(--text-primary)] text-xs font-medium shadow-xl inline-flex items-center justify-between gap-2 hover:bg-[var(--bg-elevated)] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <MessageSquare className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                    <span className="truncate">
                      <strong className="text-[var(--accent-text)]">
                        {session.incomingChatNotice.senderName}
                      </strong>
                      : {session.incomingChatNotice.text}
                    </span>
                  </span>
                  <span className="text-[var(--accent-text)] underline shrink-0">Open</span>
                </button>
              )}
            </div>
          )}

          {/* Floating Emoji Reactions */}
          <div className="pointer-events-none absolute inset-x-0 bottom-24 top-12 z-20 overflow-hidden">
            {session.floatingReactions.map((r) => (
              <div
                key={r.id}
                style={{ left: `${r.leftPct}%` }}
                className="absolute bottom-2 flex flex-col items-center animate-reaction-float"
              >
                <span className="text-3xl sm:text-4xl drop-shadow">{r.emoji}</span>
                <span className="mt-0.5 px-2 py-0.5 rounded bg-[var(--bg-surface)]/90 border border-[var(--border-strong)] text-[10px] font-medium text-[var(--text-primary)] whitespace-nowrap shadow-sm">
                  {r.senderName}
                </span>
              </div>
            ))}
          </div>

          {/* STAGE MODE 1: BLACKBOARD (Lazy-loaded for faster entry on low-end devices) */}
          {stageMode === 'chalkboard' && session.selfId ? (
            <div
              className={`flex-1 flex flex-col min-h-0 ${
                isFocusFullscreen ? 'w-full h-full' : 'lg:flex-row gap-3'
              }`}
            >
              <div className="flex-1 min-h-0">
                <Suspense
                  fallback={
                    <div className="w-full h-full rounded-2xl bg-[var(--bg-header)] border border-[var(--border-strong)] flex items-center justify-center text-sm text-[var(--text-secondary)]">
                      Opening Blackboard…
                    </div>
                  }
                >
                  <LazyChalkboardPanel
                    selfId={session.selfId}
                    canDraw={canDrawOnBlackboard}
                    pages={session.chalkPages}
                    activePageId={session.activeChalkPageId}
                    onSelectPage={session.setActiveChalkPageId}
                    onAddPage={session.addChalkPage}
                    onAddStroke={session.addChalkStroke}
                    onUndoStroke={session.undoChalkStroke}
                    onClearPage={session.clearChalkPage}
                    isFullscreen={isFocusFullscreen}
                    aspectRatio={mediaZoom.aspectRatio}
                    zoomTransform={mediaZoom.getTransform('blackboard')}
                    onZoomTransformChange={(next) => mediaZoom.setTransform('blackboard', next)}
                    onFrameSizeChange={handleStageFrameSizeChange}
                  />
                </Suspense>
              </div>
              {spotlightParticipant && !isFocusFullscreen && (
                <div className="hidden lg:flex flex-col w-64 gap-3 shrink-0">
                  <div className="h-44">
                    <VideoTile
                      participant={spotlightParticipant}
                      stream={getStreamForParticipant(
                        spotlightParticipant.id,
                        spotlightParticipant.screenSharing,
                      )}
                      isSelf={spotlightParticipant.id === session.selfId}
                      isSpeaking={session.activeSpeakerId === spotlightParticipant.id}
                      isPinned={session.pinnedParticipantId === spotlightParticipant.id}
                      audioOnlyPaused={
                        audioOnlyMode && spotlightParticipant.id !== session.selfId
                      }
                      canPin={Boolean(session.selfParticipant?.isHost)}
                      canManageMic={Boolean(session.selfParticipant?.isHost)}
                      mediaKey={`camera:${spotlightParticipant.id}`}
                      zoomTransform={mediaZoom.getTransform(`camera:${spotlightParticipant.id}`)}
                      onZoomTransformChange={(next) =>
                        mediaZoom.setTransform(`camera:${spotlightParticipant.id}`, next)
                      }
                      enableViewportZoom
                      onTogglePin={() => {
                        playMechanicalClick('on');
                        session.pinParticipant(
                          session.pinnedParticipantId === spotlightParticipant.id
                            ? null
                            : spotlightParticipant.id,
                        );
                      }}
                      onToggleMic={() => {
                        playMechanicalClick(spotlightParticipant.micOn ? 'off' : 'on');
                        session.setParticipantMic(
                          spotlightParticipant.id,
                          !spotlightParticipant.micOn,
                        );
                      }}
                      compact
                      onOpenFilterPicker={
                        spotlightParticipant.id === session.selfId
                          ? () => setShowFilterPicker((v) => !v)
                          : undefined
                      }
                      onOpenDirectMessage={
                        spotlightParticipant.id !== session.selfId
                          ? () => openDirectMessage(spotlightParticipant.id)
                          : undefined
                      }
                      onVideoElement={setSpotlightVideoEl}
                      presenceState={spotlightParticipant.presenceState}
                      mediaLinkStatus={session.peerMediaLinks.get(spotlightParticipant.id)?.status}
                      onRetryMedia={
                        spotlightParticipant.id !== session.selfId
                          ? () => session.retryPeerMedia(spotlightParticipant.id)
                          : undefined
                      }
                    />
                  </div>
                  <div className="flex-1 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-3.5 text-xs text-[var(--text-secondary)] space-y-2">
                    <div className="font-semibold text-[var(--text-primary)]">Class Blackboard</div>
                    <p>Write formulas, sketch diagrams, or export any page as an image.</p>
                  </div>
                </div>
              )}
            </div>
          ) : stageMode === 'gallery' ? (
            /* STAGE MODE 2: PAGINATED GALLERY */
            <div
              className={`flex-1 flex flex-col min-h-0 ${
                isFocusFullscreen ? 'p-1.5 sm:p-2 gap-1.5 bg-black' : 'gap-3'
              }`}
            >
              <div
                className={`flex items-center justify-between text-xs ${
                  isFocusFullscreen
                    ? 'text-white/85 px-1.5 pr-32 sm:pr-40'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                <span className="tabular-nums">
                  Showing {clampedPage * seatsPerPage + 1}–
                  {Math.min((clampedPage + 1) * seatsPerPage, scopeParticipants.length)} of{' '}
                  {scopeParticipants.length} (Max {session.maxCapacity})
                </span>
                {totalGalleryPages > 1 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={clampedPage === 0}
                      onClick={() => {
                        playMechanicalClick('on');
                        setGalleryPage((p) => Math.max(0, p - 1));
                      }}
                      aria-label="Previous gallery page"
                      className="min-w-[38px] min-h-[38px] rounded-lg border border-[var(--border-strong)] flex items-center justify-center disabled:opacity-35 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="font-mono tabular-nums px-1">
                      {clampedPage + 1} / {totalGalleryPages}
                    </span>
                    <button
                      type="button"
                      disabled={clampedPage >= totalGalleryPages - 1}
                      onClick={() => {
                        playMechanicalClick('on');
                        setGalleryPage((p) => Math.min(totalGalleryPages - 1, p + 1));
                      }}
                      aria-label="Next gallery page"
                      className="min-w-[38px] min-h-[38px] rounded-lg border border-[var(--border-strong)] flex items-center justify-center disabled:opacity-35 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              <div
                className={`flex-1 min-h-0 overflow-y-auto lecture-scroll grid gap-2.5 auto-rows-[minmax(140px,1fr)] ${
                  pagedParticipants.length <= 1
                    ? isFocusFullscreen
                      ? 'grid-cols-1 w-full h-full'
                      : 'grid-cols-1 max-w-3xl lg:max-w-none w-full mx-auto'
                    : pagedParticipants.length <= 4
                    ? 'grid-cols-1 sm:grid-cols-2'
                    : pagedParticipants.length <= 9
                    ? 'grid-cols-2 md:grid-cols-3'
                    : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'
                }`}
              >
                {pagedParticipants.map((person) => {
                  const personMediaKey = `${person.screenSharing ? 'presentation' : 'camera'}:${person.id}`;
                  return (
                    <VideoTile
                      key={person.id}
                      participant={person}
                      stream={getStreamForParticipant(person.id, person.screenSharing)}
                      isSelf={person.id === session.selfId}
                      isSpeaking={session.activeSpeakerId === person.id}
                      isPinned={session.pinnedParticipantId === person.id}
                      audioOnlyPaused={audioOnlyMode && person.id !== session.selfId}
                      canPin={Boolean(session.selfParticipant?.isHost)}
                      canManageMic={Boolean(session.selfParticipant?.isHost)}
                      mediaKey={personMediaKey}
                      zoomTransform={mediaZoom.getTransform(personMediaKey)}
                      onZoomTransformChange={(next) => mediaZoom.setTransform(personMediaKey, next)}
                      aspectRatio={mediaZoom.aspectRatio}
                      displayMode={mediaZoom.displayMode}
                      enableViewportZoom
                      showInlineZoomControls={!isFocusFullscreen && pagedParticipants.length <= 2}
                      isFullscreenFrame={isFocusFullscreen && pagedParticipants.length === 1}
                      onTogglePin={() => {
                        playMechanicalClick('on');
                        session.pinParticipant(
                          session.pinnedParticipantId === person.id ? null : person.id,
                        );
                      }}
                      onToggleMic={() => {
                        playMechanicalClick(person.micOn ? 'off' : 'on');
                        session.setParticipantMic(person.id, !person.micOn);
                      }}
                      compact={pagedParticipants.length > 4}
                      onOpenFilterPicker={
                        person.id === session.selfId
                          ? () => setShowFilterPicker((v) => !v)
                          : undefined
                      }
                      onOpenDirectMessage={
                        person.id !== session.selfId
                          ? () => openDirectMessage(person.id)
                          : undefined
                      }
                      presenceState={person.presenceState}
                      mediaLinkStatus={session.peerMediaLinks.get(person.id)?.status}
                      onRetryMedia={
                        person.id !== session.selfId
                          ? () => session.retryPeerMedia(person.id)
                          : undefined
                      }
                    />
                  );
                })}
              </div>
            </div>
          ) : (
            /* STAGE MODE 3: SPOTLIGHT */
            <div
              className={
                isFocusFullscreen
                  ? 'flex-1 flex flex-col min-h-0 w-full h-full'
                  : 'flex-1 flex flex-col min-h-0 gap-3 max-w-5xl lg:max-w-none w-full mx-auto'
              }
            >
              <div className="flex-1 min-h-0 relative">
                {spotlightParticipant ? (
                  <VideoTile
                    participant={spotlightParticipant}
                    stream={getStreamForParticipant(
                      spotlightParticipant.id,
                      spotlightParticipant.screenSharing,
                    )}
                    isSelf={spotlightParticipant.id === session.selfId}
                    isSpeaking={session.activeSpeakerId === spotlightParticipant.id}
                    isPinned={session.pinnedParticipantId === spotlightParticipant.id}
                    audioOnlyPaused={
                      audioOnlyMode && spotlightParticipant.id !== session.selfId
                    }
                    canPin={Boolean(session.selfParticipant?.isHost)}
                    canManageMic={Boolean(session.selfParticipant?.isHost)}
                    mediaKey={spotlightMediaKey}
                    zoomTransform={mediaZoom.getTransform(spotlightMediaKey)}
                    onZoomTransformChange={(next) => mediaZoom.setTransform(spotlightMediaKey, next)}
                    aspectRatio={mediaZoom.aspectRatio}
                    displayMode={mediaZoom.displayMode}
                    enableViewportZoom
                    showInlineZoomControls={!isFocusFullscreen}
                    isFullscreenFrame={isFocusFullscreen}
                    onFrameSizeChange={handleStageFrameSizeChange}
                    onTogglePin={() => {
                      playMechanicalClick('on');
                      session.pinParticipant(
                        session.pinnedParticipantId === spotlightParticipant.id
                          ? null
                          : spotlightParticipant.id,
                      );
                    }}
                    onToggleMic={() => {
                      playMechanicalClick(spotlightParticipant.micOn ? 'off' : 'on');
                      session.setParticipantMic(
                        spotlightParticipant.id,
                        !spotlightParticipant.micOn,
                      );
                    }}
                    onOpenFilterPicker={
                      spotlightParticipant.id === session.selfId
                        ? () => setShowFilterPicker((v) => !v)
                        : undefined
                    }
                    onOpenDirectMessage={
                      spotlightParticipant.id !== session.selfId
                        ? () => openDirectMessage(spotlightParticipant.id)
                        : undefined
                    }
                    onVideoElement={setSpotlightVideoEl}
                    presenceState={spotlightParticipant.presenceState}
                    mediaLinkStatus={session.peerMediaLinks.get(spotlightParticipant.id)?.status}
                    onRetryMedia={
                      spotlightParticipant.id !== session.selfId
                        ? () => session.retryPeerMedia(spotlightParticipant.id)
                        : undefined
                    }
                  />
                ) : (
                  <div
                    className={`w-full h-full flex items-center justify-center ${
                      isFocusFullscreen
                        ? 'bg-black'
                        : 'rounded-2xl bg-[var(--bg-header)] border border-[var(--border-strong)]'
                    }`}
                  >
                    <span className="text-sm text-[var(--text-secondary)]">
                      Waiting for spotlight seat…
                    </span>
                  </div>
                )}
              </div>

              {!isFocusFullscreen &&
                (scopeParticipants.length === 1 ? (
                  practiceMode ? (
                    <div className="flex flex-wrap items-center justify-center gap-3 text-center text-xs sm:text-sm text-[var(--text-secondary)] py-1">
                      <span>
                        Private Solo Practice Main Hall: test Blackboard, Slides, Audio Check, Quality,
                        Live CC Captions, and Ask Velvet safely.
                      </span>
                      <button
                        type="button"
                        onClick={handleLeaveCall}
                        className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-semibold text-[var(--accent-text)] cursor-pointer whitespace-nowrap"
                      >
                        Exit Practice to Lobby
                      </button>
                    </div>
                  ) : (
                    <p className="text-center text-xs sm:text-sm text-[var(--text-secondary)] py-1">
                      {session.selfParticipant?.isHost ? (
                        <>
                          You&apos;re the only one here. Share your exclusive invitation code{' '}
                          <span className="font-mono text-[var(--accent-text)]">{roomCode}</span> so
                          scholars can enter.
                        </>
                      ) : (
                        <>You&apos;re the only one in this Main Hall right now.</>
                      )}
                    </p>
                  )
                ) : (
                  <div className="h-24 sm:h-28 flex items-center gap-2.5 overflow-x-auto lecture-scroll shrink-0 pb-1">
                    {visibleStripParticipants.map((person) => (
                      <div key={person.id} className="w-32 sm:w-40 h-full shrink-0">
                        <VideoTile
                          participant={person}
                          stream={getStreamForParticipant(person.id, person.screenSharing)}
                          isSelf={person.id === session.selfId}
                          isSpeaking={session.activeSpeakerId === person.id}
                          isPinned={session.pinnedParticipantId === person.id}
                          audioOnlyPaused={audioOnlyMode && person.id !== session.selfId}
                          canPin={Boolean(session.selfParticipant?.isHost)}
                          canManageMic={Boolean(session.selfParticipant?.isHost)}
                          mediaKey={`camera:${person.id}`}
                          zoomTransform={mediaZoom.getTransform(`camera:${person.id}`)}
                          onZoomTransformChange={(next) =>
                            mediaZoom.setTransform(`camera:${person.id}`, next)
                          }
                          enableViewportZoom
                          onTogglePin={() => {
                            playMechanicalClick('on');
                            session.pinParticipant(
                              session.pinnedParticipantId === person.id ? null : person.id,
                            );
                          }}
                          onToggleMic={() => {
                            playMechanicalClick(person.micOn ? 'off' : 'on');
                            session.setParticipantMic(person.id, !person.micOn);
                          }}
                          compact
                          onOpenFilterPicker={
                            person.id === session.selfId
                              ? () => setShowFilterPicker((v) => !v)
                              : undefined
                          }
                          onOpenDirectMessage={
                            person.id !== session.selfId
                              ? () => openDirectMessage(person.id)
                              : undefined
                          }
                          presenceState={person.presenceState}
                          mediaLinkStatus={session.peerMediaLinks.get(person.id)?.status}
                          onRetryMedia={
                            person.id !== session.selfId
                              ? () => session.retryPeerMedia(person.id)
                              : undefined
                          }
                        />
                      </div>
                    ))}
                    {hiddenStripCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          playMechanicalClick('on');
                          setStageMode('gallery');
                        }}
                        className="w-36 sm:w-44 h-full shrink-0 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] hover:border-[var(--accent)] px-3 flex flex-col items-center justify-center gap-1 text-center cursor-pointer transition-colors"
                      >
                        <span className="text-xs font-semibold text-[var(--accent-text)] tabular-nums">
                          +{hiddenStripCount} more
                        </span>
                        <span className="text-[11px] text-[var(--text-secondary)]">
                          View all seats in Grid
                        </span>
                      </button>
                    )}
                  </div>
                ))}
            </div>
          )}

          {/* Fullscreen Aspect Ratio, Display Mode & Zoom Control HUD */}
          {isFocusFullscreen && (stageMode === 'spotlight' || stageMode === 'chalkboard') && (
            <FullscreenMediaControlsBar
              aspectRatio={mediaZoom.aspectRatio}
              onChangeAspectRatio={mediaZoom.setAspectRatio}
              displayMode={mediaZoom.displayMode}
              onChangeDisplayMode={mediaZoom.setDisplayMode}
              zoomScale={mediaZoom.getTransform(activeStageMediaKey).scale}
              onZoomIn={() =>
                mediaZoom.zoomIn(
                  activeStageMediaKey,
                  activeStageFrameSizeRef.current.width,
                  activeStageFrameSizeRef.current.height,
                )
              }
              onZoomOut={() =>
                mediaZoom.zoomOut(
                  activeStageMediaKey,
                  activeStageFrameSizeRef.current.width,
                  activeStageFrameSizeRef.current.height,
                )
              }
              onResetZoom={() => mediaZoom.resetZoom(activeStageMediaKey)}
              targetLabel={
                stageMode === 'chalkboard'
                  ? 'Blackboard'
                  : spotlightParticipant?.screenSharing
                  ? `${spotlightParticipant.name} Screen`
                  : spotlightParticipant?.name
              }
            />
          )}

          {/* Live Captions Overlay (CC) */}
          <CaptionsOverlay
            enabled={captionSettings.enabled}
            settings={captionSettings}
            captions={session.captions}
            currentScopeId={session.currentScopeId}
            micOn={micOn}
            broadcastMySpeech={broadcastMySpeech}
            speechSupported={speechSupported}
            speechStatusNote={speechStatusNote}
            hideLowerControls={barVisibility === 'hide-lower' || barVisibility === 'hide-both'}
            onOpenSettings={() => setShowCaptionSettings(true)}
            isFullscreen={isFocusFullscreen}
          />

          {/* Camera & Beauty Filter Popover */}
          {showFilterPicker && (
            <div className="absolute top-16 right-4 sm:right-8 z-30 w-72 max-h-[65vh] overflow-y-auto lecture-scroll bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl p-3 shadow-2xl space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)] px-1">
                <span className="inline-flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  <span>Camera filters</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowFilterPicker(false)}
                  className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Close
                </button>
              </div>
              <div className="space-y-1">
                {CAMERA_FILTERS.map((item) => {
                  const active = filter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectFilter(item.id)}
                      className={`w-full px-3 py-2 rounded-xl text-left text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                        active
                          ? 'bg-[var(--accent)] text-[var(--accent-contrast)] font-semibold'
                          : 'text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div>{item.label}</div>
                        <div
                          className={`text-[10px] truncate ${
                            active
                              ? 'text-[var(--accent-contrast)]/80'
                              : 'text-[var(--text-secondary)]'
                          }`}
                        >
                          {item.description}
                        </div>
                      </div>
                      <span
                        className={`text-[10px] shrink-0 ${
                          !active && item.category === 'beauty' ? 'text-[var(--accent-text)]' : ''
                        }`}
                      >
                        {item.year}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Hidden Slide/Image Picker Input for Cross-Device Presentation */}
          <input
            ref={slideInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleSlideFileSelected}
          />

          {/* Share Screen / Present Visual Fallback Modal */}
          {showShareModal && (
            <div className="fixed inset-x-3 bottom-[72px] sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:bottom-20 z-40 mx-auto max-w-md max-h-[62dvh] overflow-y-auto lecture-scroll bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl p-4 shadow-2xl space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-[var(--text-primary)]">
                    Share with Main Hall
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {shareStatusNote ??
                      'Share a photo or slide, present the blackboard, or open in a standalone browser tab.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowShareModal(false)}
                  aria-label="Close share options"
                  className="min-w-[38px] min-h-[38px] rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    slideInputRef.current?.click();
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] font-semibold text-sm flex items-center justify-between cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <ImageIcon className="w-4 h-4" />
                    <span>Share Photo or Slide</span>
                  </span>
                  <span className="text-[11px] font-medium opacity-80">Works on all devices</span>
                </button>

                <button
                  type="button"
                  onClick={startChalkboardBroadcast}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--border-hover)] text-[var(--text-primary)] font-medium text-sm flex items-center justify-between cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <PenLine className="w-4 h-4 text-[var(--accent-text)]" />
                    <span>Share Blackboard</span>
                  </span>
                  <span className="text-[11px] text-[var(--text-secondary)]">Live stream</span>
                </button>

                {hasNativeDisplayCapture && (
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('on');
                      void startNativeScreenShare();
                    }}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--border-hover)] text-[var(--text-primary)] font-medium text-sm flex items-center justify-between cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <MonitorUp className="w-4 h-4 text-[var(--accent-text)]" />
                      <span>Share Screen or Tab (with Audio)</span>
                    </span>
                    <span className="text-[11px] text-[var(--text-secondary)]">YouTube &amp; video sound</span>
                  </button>
                )}

                {session.selfParticipant?.isHost && !practiceMode && (
                  <button
                    type="button"
                    onClick={handleCopyRoomLink}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-strong)] hover:border-[var(--border-hover)] text-[var(--text-primary)] font-medium text-xs flex items-center justify-between cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      {copiedRoomLink ? (
                        <Check className="w-4 h-4 text-[var(--accent-text)]" />
                      ) : (
                        <Copy className="w-4 h-4 text-[var(--text-secondary)]" />
                      )}
                      <span>{copiedRoomLink ? 'Room Link Copied!' : 'Copy Room Link'}</span>
                    </span>
                    <span className="text-[11px] text-[var(--text-secondary)]">Open in new tab</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Emoji Picker Popover */}
          {showEmojiPicker && (
            <div className="fixed inset-x-3 bottom-[72px] sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:bottom-20 z-40 mx-auto max-w-fit bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl px-2.5 py-2 shadow-2xl flex flex-wrap justify-center items-center gap-1">
              {REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    session.sendReaction(emoji);
                    setShowEmojiPicker(false);
                  }}
                  className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-[var(--bg-elevated)] text-xl flex items-center justify-center transition-transform active:scale-90 cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

          {/* Mobile Overflow Tools Sheet (Houses non-critical & desktop header buttons cleanly on Android) */}
          {!hideLowerBar && showMoreControls && (
            <div className="sm:hidden fixed inset-x-3 bottom-[72px] z-40 mx-auto max-w-sm max-h-[64dvh] overflow-y-auto lecture-scroll bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl p-3 shadow-2xl space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Classroom Tools
                </span>
                <button
                  type="button"
                  onClick={() => setShowMoreControls(false)}
                  aria-label="Close tools menu"
                  className="min-w-[30px] min-h-[30px] rounded-lg text-[var(--text-secondary)] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={toggleScreenShare}
                  className="min-h-[42px] px-2.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
                >
                  <MonitorUp className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                  <span className="truncate">{screenStream ? 'Stop Share' : 'Share Screen'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    setStageMode((m) => (m === 'chalkboard' ? 'spotlight' : 'chalkboard'));
                    setShowMoreControls(false);
                  }}
                  className="min-h-[42px] px-2.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
                >
                  <PenLine className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                  <span>Blackboard</span>
                </button>
                <BookstoreButton
                  variant="mobile-tool"
                  onOpen={() => {
                    setShowMoreControls(false);
                    setShowBookstore(true);
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    const next = !selfHandRaised;
                    if (!next) playMechanicalClick('off');
                    session.toggleHand(next);
                    setShowMoreControls(false);
                  }}
                  className="min-h-[42px] px-2.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
                >
                  <Hand className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                  <span>{selfHandRaised ? 'Lower Hand' : 'Raise Hand'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    setShowMoreControls(false);
                    setShowEmojiPicker(true);
                  }}
                  className="min-h-[42px] px-2.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
                >
                  <SmilePlus className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                  <span>Reactions</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    setShowMoreControls(false);
                    setDrawerTab('archive');
                  }}
                  className="min-h-[42px] px-2.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
                >
                  <Film className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                  <span>Recordings</span>
                </button>
                {(session.selfParticipant?.isHost ||
                  (session.selfParticipant?.isCohost &&
                    selfAttendancePermissions.viewAttendance)) && (
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('on');
                      setShowMoreControls(false);
                      setDrawerTab('attendance');
                    }}
                    className="min-h-[42px] px-2.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
                  >
                    <ClipboardCheck className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                    <span>Attendance</span>
                  </button>
                )}
                {!practiceMode && (
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('on');
                      setStageMode((prev) => (prev === 'gallery' ? 'spotlight' : 'gallery'));
                      setShowMoreControls(false);
                    }}
                    className="min-h-[42px] px-2.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
                  >
                    <LayoutGrid className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                    <span>{stageMode === 'gallery' ? 'Spotlight' : 'Grid View'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    setShowMoreControls(false);
                    setShowFilterPicker((v) => !v);
                  }}
                  className="min-h-[42px] px-2.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
                >
                  <Film className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                  <span>Filters</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    setShowMoreControls(false);
                    setShowCaptionSettings(true);
                  }}
                  className="min-h-[42px] px-2.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
                >
                  <Captions className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                  <span>CC Options</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    setShowMoreControls(false);
                    void pip.togglePiP();
                  }}
                  className="min-h-[42px] px-2.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
                >
                  <PictureInPicture2 className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                  <span>{pip.pipActive ? 'Exit PiP' : 'Picture-in-Pic'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    setShowMoreControls(false);
                    setDrawerTab('security');
                  }}
                  className="min-h-[42px] px-2.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                  <span>Privacy</span>
                </button>
                {session.selfParticipant?.isHost && (
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('on');
                      setShowMoreControls(false);
                      setShowCloudSettings(true);
                    }}
                    className="min-h-[42px] px-2.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Cloud className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                    <span>Cloud Storage</span>
                  </button>
                )}
                {continuity.notificationSupported && (
                  <button
                    type="button"
                    onClick={() => {
                      playMechanicalClick('on');
                      setShowMoreControls(false);
                      void continuity.toggleLectureNotifications();
                    }}
                    className="min-h-[42px] px-2.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
                  >
                    {continuity.notificationsEnabled ? (
                      <Bell className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                    ) : (
                      <BellOff className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                    )}
                    <span>{continuity.notificationsEnabled ? 'Alerts On' : 'Alerts Off'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onToggleTheme();
                    setShowMoreControls(false);
                  }}
                  className="min-h-[42px] px-2.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                  <span>{theme === 'dark' ? 'Light Theme' : 'Dark Theme'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    setShowMoreControls(false);
                    setVelvetOpen(true);
                  }}
                  className="min-h-[42px] px-2.5 rounded-xl bg-[var(--academy-burgundy-soft)] border border-[var(--academy-gold)]/45 text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-[var(--academy-gold)] shrink-0" />
                  <span>Ask Velvet</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    setShowMoreControls(false);
                    setMediaStudioTab('audio');
                    setShowMediaStudio(true);
                  }}
                  className="col-span-2 min-h-[42px] px-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-xs font-semibold text-[var(--accent-text)] inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Sliders className="w-4 h-4 shrink-0" />
                  <span>Audio, Quality &amp; Data Saver</span>
                </button>
              </div>
            </div>
          )}
        </main>

        {/* Responsive Side / Bottom Drawer */}
        {!isFocusFullscreen && session.selfId && (
          <LectureDrawers
            openTab={drawerTab}
            onSelectTab={setDrawerTab}
            onClose={() => setDrawerTab('none')}
            selfId={session.selfId}
            isHost={Boolean(session.selfParticipant?.isHost)}
            isCohost={Boolean(session.selfParticipant?.isCohost)}
            wsStatus={session.status}
            isReconnecting={session.isReconnecting}
            networkOnline={networkTelemetry.online}
            audioOnlyMode={audioOnlyMode}
            peerConnectionStates={session.peerConnectionStates}
            peerMediaLinks={session.peerMediaLinks}
            onRetryPeerMedia={session.retryPeerMedia}
            participants={session.participants}
            scopeParticipants={scopeParticipants}
            breakoutRooms={session.breakoutRooms}
            pinnedParticipantId={session.pinnedParticipantId}
            waitingRoomEnabled={session.waitingRoomEnabled}
            waitingGuests={session.waitingGuests}
            roomLocked={session.roomLocked}
            studentChatEnabled={session.studentChatEnabled}
            blackboardRestricted={session.blackboardRestricted}
            currentScopeId={session.currentScopeId}
            chatMessages={session.chatMessages}
            directMessages={session.directMessages}
            unreadDmCounts={session.unreadDmCounts}
            activeDmPeerId={activeDmPeerId}
            onSelectDmPeer={(peerId) => {
              setActiveDmPeerId(peerId);
              if (peerId) session.markDmRead(peerId);
            }}
            safetyFingerprint={session.safetyFingerprint}
            sfxEnabled={sfxOn}
            onToggleSfx={() => {
              const next = !sfxOn;
              setSfxEnabled(next);
              setSfxOn(next);
              if (next) playMechanicalClick('on');
            }}
            onSendChat={session.sendChatMessage}
            onSendDirectMessage={session.sendDirectMessage}
            onLowerAllHands={session.lowerAllHands}
            onMuteAll={session.muteAllParticipants}
            onSetParticipantMic={session.setParticipantMic}
            onSetParticipantCohost={session.setParticipantCohost}
            onPinParticipant={session.pinParticipant}
            onToggleWaitingRoom={session.toggleWaitingRoom}
            onAdmitWaiting={session.admitWaitingGuest}
            onDeclineWaiting={session.declineWaitingGuest}
            onRemoveParticipant={session.removeParticipant}
            onToggleRoomLock={session.toggleRoomLock}
            onToggleStudentChat={session.toggleStudentChat}
            onToggleBlackboardRestricted={session.toggleBlackboardRestricted}
            onSetParticipantBlackboard={session.setParticipantBlackboard}
            onEndSessionForEveryone={session.endSessionForEveryone}
            onCreateBreakouts={session.createBreakoutRooms}
            onSwitchBreakout={session.switchBreakoutRoom}
            onAssignBreakout={session.assignBreakoutRoom}
            onRecallAllBreakouts={session.recallAllBreakouts}
            onCloseAllBreakouts={session.closeAllBreakouts}
            onSelectLink={handleSelectMessageLink}
            roomCode={roomCode}
            hallTitle={session.hallTitle}
            apiToken={session.apiToken}
            attendancePermissions={selfAttendancePermissions}
            attendanceUpdatedTick={session.attendanceUpdatedTick}
            archiveRefreshSignal={archiveRefreshSignal}
            onOpenCloudSettings={() => setShowCloudSettings(true)}
            onSetParticipantAttendancePermissions={session.setParticipantAttendancePermissions}
          />
        )}
      </div>

      {/* Dedicated Flex Footer Control Dock (Zero Stage Overlap across Mobile/Desktop) */}
      {!hideLowerBar && (
        <footer className="shrink-0 z-30 safe-pb px-2 py-2 bg-[var(--bg-header)]/95 backdrop-blur-md border-t border-[var(--border-subtle)] flex items-center justify-center">
          <nav
            aria-label="Classroom controls"
            className="max-w-full overflow-x-auto lecture-scroll px-1.5 sm:px-2.5 py-1 sm:py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl flex items-center gap-1 sm:gap-1.5"
          >
            {/* Mic */}
            <button
              type="button"
              onClick={toggleMic}
              aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'}
              className={`min-w-[36px] min-h-[36px] sm:min-w-[44px] sm:min-h-[44px] rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                micOn
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated-hover)]'
                  : 'bg-[var(--danger)] text-white hover:bg-[var(--danger-hover)]'
              }`}
            >
              {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            </button>

            {/* Camera */}
            <button
              type="button"
              onClick={toggleCam}
              aria-label={camOn ? 'Turn camera off' : 'Turn camera on'}
              className={`min-w-[36px] min-h-[36px] sm:min-w-[44px] sm:min-h-[44px] rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                camOn
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated-hover)]'
                  : 'bg-[var(--danger)] text-white hover:bg-[var(--danger-hover)]'
              }`}
            >
              {camOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
            </button>

            {/* Recording Button (Host Only: neutral when idle, red only while recording) */}
            {session.selfParticipant?.isHost && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    setShowMoreControls(false);
                    setShowShareModal(false);
                    setShowEmojiPicker(false);
                    if (recorder.status === 'recording' || recorder.status === 'paused') {
                      setRecordingModalMode('confirm-stop');
                    } else if (
                      recorder.status === 'uploading' ||
                      recorder.status === 'processing' ||
                      recorder.status === 'failed'
                    ) {
                      setRecordingModalMode('processing');
                    } else if (recorder.status === 'ready') {
                      setRecordingModalMode('setup');
                    } else {
                      setRecordingModalMode('setup');
                    }
                  }}
                  aria-label={
                    recorder.status === 'recording' || recorder.status === 'paused'
                      ? 'Stop lecture recording'
                      : 'Record lecture'
                  }
                  title={
                    recorder.status === 'recording' || recorder.status === 'paused'
                      ? 'Stop lecture recording'
                      : 'Record lecture'
                  }
                  className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full border shadow-md flex items-center justify-center shrink-0 cursor-pointer transition-colors transition-transform active:scale-95 ${
                    recorder.status === 'recording'
                      ? 'bg-[#dc2626] hover:bg-[#b91c1c] text-white border-red-200/45 ring-2 ring-red-400/70 animate-pulse'
                      : recorder.status === 'paused'
                      ? 'bg-[#dc2626] hover:bg-[#b91c1c] text-white border-red-200/45'
                      : 'bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] text-[var(--text-primary)] border-[var(--border-strong)]'
                  }`}
                >
                  {recorder.status === 'recording' || recorder.status === 'paused' ? (
                    <Square className="w-3.5 h-3.5 fill-white" />
                  ) : (
                    <span className="w-3 h-3 rounded-full bg-current opacity-85" />
                  )}
                </button>

                {(recorder.status === 'recording' || recorder.status === 'paused') && (
                  <div className="flex items-center gap-1 px-1.5 py-1 rounded-full bg-red-950/85 border border-red-400/40 text-white text-[10px] font-mono tabular-nums shrink-0">
                    {recorder.pauseSupported && (
                      <button
                        type="button"
                        onClick={() => {
                          playMechanicalClick('on');
                          if (recorder.status === 'recording') {
                            recorder.pauseRecording();
                          } else {
                            recorder.resumeRecording();
                          }
                        }}
                        aria-label={
                          recorder.status === 'recording' ? 'Pause recording' : 'Resume recording'
                        }
                        className="w-6 h-6 rounded-full hover:bg-white/15 flex items-center justify-center cursor-pointer"
                      >
                        {recorder.status === 'recording' ? (
                          <Pause className="w-3 h-3" />
                        ) : (
                          <Play className="w-3 h-3" />
                        )}
                      </button>
                    )}
                    <span className="pr-1">{formatDurationClock(recorder.durationSec)}</span>
                  </div>
                )}
              </div>
            )}

            {/* Screen Share (Desktop & Tablet) */}
            <button
              type="button"
              onClick={toggleScreenShare}
              aria-label={screenStream ? 'Stop screen sharing' : 'Share screen'}
              className={`hidden sm:flex min-w-[44px] min-h-[44px] rounded-full items-center justify-center transition-colors shrink-0 cursor-pointer ${
                screenStream
                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated-hover)]'
              }`}
            >
              <MonitorUp className="w-4 h-4" />
            </button>

            {/* Chalkboard (Desktop & Tablet) */}
            <button
              type="button"
              onClick={() => {
                playMechanicalClick('on');
                setStageMode((m) => (m === 'chalkboard' ? 'spotlight' : 'chalkboard'));
              }}
              aria-label="Toggle blackboard"
              className={`hidden sm:flex min-w-[44px] min-h-[44px] rounded-full items-center justify-center transition-colors shrink-0 cursor-pointer ${
                stageMode === 'chalkboard'
                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated-hover)]'
              }`}
            >
              <PenLine className="w-4 h-4" />
            </button>

            {/* Live Captions Toggle (CC) */}
            <button
              type="button"
              onClick={handleToggleCaptions}
              onContextMenu={(e) => {
                e.preventDefault();
                setShowCaptionSettings(true);
              }}
              aria-label={captionSettings.enabled ? 'Turn captions off' : 'Turn captions on'}
              aria-pressed={captionSettings.enabled}
              title="Closed Captions (right-click or use studio for options)"
              className={`min-w-[36px] min-h-[36px] sm:min-w-[44px] sm:min-h-[44px] sm:px-2.5 rounded-full flex items-center justify-center gap-1 transition-colors shrink-0 cursor-pointer ${
                captionSettings.enabled
                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)] font-semibold'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated-hover)]'
              }`}
            >
              <Captions className="w-4 h-4" />
              <span className="hidden md:inline text-[11px] font-semibold">CC</span>
            </button>

            {/* Raise Hand (Desktop & Tablet) */}
            <button
              type="button"
              onClick={() => {
                const next = !selfHandRaised;
                if (!next) playMechanicalClick('off');
                session.toggleHand(next);
              }}
              aria-label={selfHandRaised ? 'Lower hand' : 'Raise hand'}
              className={`hidden sm:flex min-w-[44px] min-h-[44px] rounded-full items-center justify-center transition-colors shrink-0 cursor-pointer ${
                selfHandRaised
                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated-hover)]'
              }`}
            >
              <Hand className="w-4 h-4" />
            </button>

            {/* Emoji Reactions (Desktop & Tablet) */}
            <button
              type="button"
              onClick={() => {
                playMechanicalClick('on');
                setShowShareModal(false);
                setShowFilterPicker(false);
                setShowEmojiPicker((v) => !v);
              }}
              aria-label="Send reaction"
              className={`hidden sm:flex min-w-[44px] min-h-[44px] rounded-full items-center justify-center transition-colors shrink-0 cursor-pointer ${
                showEmojiPicker
                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated-hover)]'
              }`}
            >
              <SmilePlus className="w-4 h-4" />
            </button>

            {/* Chat */}
            <button
              type="button"
              onClick={() => {
                playMechanicalClick('on');
                setShowMoreControls(false);
                setDrawerTab((t) => (t === 'chat' ? 'none' : 'chat'));
              }}
              aria-label="Open chat"
              className={`relative min-w-[36px] min-h-[36px] sm:min-w-[44px] sm:min-h-[44px] rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                drawerTab === 'chat'
                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated-hover)]'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              {unreadTotal > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadTotal}
                </span>
              )}
            </button>

            {/* People & Breakouts */}
            {!practiceMode && (
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  setShowMoreControls(false);
                  setDrawerTab((t) => (t === 'people' ? 'none' : 'people'));
                }}
                aria-label="Toggle roster sidebar"
                className={`relative min-w-[36px] min-h-[36px] sm:min-w-[44px] sm:min-h-[44px] rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  drawerTab === 'people' || drawerTab === 'breakouts'
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated-hover)]'
                }`}
              >
                <Users className="w-4 h-4" />
                {(session.selfParticipant?.isHost || session.selfParticipant?.isCohost) &&
                  session.waitingGuests.length > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {session.waitingGuests.length}
                    </span>
                  )}
              </button>
            )}

            {/* Lecture Archive (Desktop & Tablet) */}
            <button
              type="button"
              onClick={() => {
                playMechanicalClick('on');
                setDrawerTab((t) => (t === 'archive' ? 'none' : 'archive'));
              }}
              aria-label="Open Lecture Archive"
              title="Lecture Recordings Archive"
              className={`hidden sm:flex min-w-[44px] min-h-[44px] rounded-full items-center justify-center transition-colors shrink-0 cursor-pointer ${
                drawerTab === 'archive'
                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated-hover)]'
              }`}
            >
              <Film className="w-4 h-4" />
            </button>

            {/* Attendance Register (Desktop & Tablet for Host or Authorized TAs) */}
            {(session.selfParticipant?.isHost ||
              (session.selfParticipant?.isCohost && selfAttendancePermissions.viewAttendance)) && (
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  setDrawerTab((t) => (t === 'attendance' ? 'none' : 'attendance'));
                }}
                aria-label="Open Attendance Register"
                title="Attendance Register & Exports"
                className={`hidden sm:flex min-w-[44px] min-h-[44px] rounded-full items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  drawerTab === 'attendance'
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated-hover)]'
                }`}
              >
                <ClipboardCheck className="w-4 h-4" />
              </button>
            )}

            {/* Mobile More Tools Menu */}
            <button
              type="button"
              onClick={() => {
                playMechanicalClick('on');
                setShowShareModal(false);
                setShowEmojiPicker(false);
                setShowFilterPicker(false);
                setShowMoreControls((v) => !v);
              }}
              aria-label="More classroom tools"
              aria-expanded={showMoreControls}
              className={`sm:hidden min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                showMoreControls
                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
              }`}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {/* Media Studio (Desktop) */}
            <button
              type="button"
              onClick={() => {
                playMechanicalClick('on');
                setMediaStudioTab('audio');
                setShowMediaStudio(true);
              }}
              aria-label="Open audio, video, and network studio"
              title="Audio Check, Video Quality & Bandwidth Studio"
              className="hidden sm:flex min-w-[44px] min-h-[44px] rounded-full bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated-hover)] items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <Sliders className="w-4 h-4" />
            </button>

            {/* Leave Call */}
            <button
              type="button"
              onClick={handleLeaveCall}
              aria-label={practiceMode ? 'Exit Practice Hall' : 'Leave Main Hall'}
              className="min-w-[36px] min-h-[36px] sm:min-w-[44px] sm:min-h-[44px] rounded-full bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" />
            </button>
          </nav>
        </footer>
      )}

      {/* Lecture Recording Studio Modal */}
      <RecordingStudioModal
        mode={recordingModalMode}
        hallTitle={session.hallTitle}
        apiToken={session.apiToken}
        status={recorder.status}
        durationSec={recorder.durationSec}
        uploadProgressPct={recorder.uploadProgressPct}
        errorMessage={recorder.errorMessage}
        captureSummary={recorder.captureSummary}
        completedRecording={recorder.completedRecording}
        hasLocalBackup={recorder.hasLocalBackup}
        onClose={() => {
          if (recordingModalMode === 'ready' && recorder.status === 'ready') {
            recorder.dismissRecordingResult();
          }
          setRecordingModalMode('closed');
        }}
        onStartRecording={async (opts) => {
          const ok = await recorder.startRecording(opts);
          if (ok) {
            setRecordingModalMode('closed');
          }
          return ok;
        }}
        onConfirmStopRecording={() => {
          setRecordingModalMode('processing');
          recorder.stopRecording();
        }}
        onRetryPendingUpload={() => void recorder.retryPendingUpload()}
        onDownloadLocalBackup={recorder.downloadLocalBackup}
        onDownloadProcessed={async (rec, onProg) => {
          if (!session.apiToken) return;
          await downloadRecordingWithProgress(rec, session.apiToken, onProg);
        }}
        onRecordingUpdated={(updated) => {
          recorder.setCompletedRecording(updated);
          setArchiveRefreshSignal((s) => s + 1);
        }}
        onOpenArchive={() => {
          recorder.dismissRecordingResult();
          setRecordingModalMode('closed');
          setDrawerTab('archive');
        }}
        onOpenCloudSettings={() => setShowCloudSettings(true)}
      />

      {/* Professor Cloud Storage Destinations Modal */}
      <CloudStorageSettings
        open={showCloudSettings}
        onClose={() => setShowCloudSettings(false)}
      />

      {/* Audio, Video Quality & Bandwidth Studio */}
      <MediaSettingsPanel
        open={showMediaStudio}
        onClose={() => setShowMediaStudio(false)}
        initialTab={mediaStudioTab}
        micOn={micOn}
        camOn={camOn}
        onToggleMic={toggleMic}
        localAudioTrack={localAudioTrack}
        audioPrefs={audioPrefs}
        onChangeAudioPrefs={onChangeAudioPrefs}
        audioDiagnostics={audioDiagnostics}
        videoQuality={videoQuality}
        onChangeVideoQuality={onChangeVideoQuality}
        videoDiagnostics={videoDiagnostics}
        performancePreference={performancePreference}
        detectedProfile={detectedProfile}
        effectiveProfile={effectiveProfile}
        onChangePerformancePreference={onChangePerformancePreference}
        networkTelemetry={networkTelemetry}
        hardwareInfo={hardwareInfo}
        audioOnlyMode={audioOnlyMode}
        onToggleAudioOnlyMode={onToggleAudioOnlyMode}
        inClassroom
        avatarUrl={avatarUrl}
        avatarInitials={
          session.selfParticipant?.initials ??
          (userName
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map((p) => p[0]?.toUpperCase() ?? '')
            .join('') ||
            'OE')
        }
        onChangeAvatarUrl={handleAvatarChange}
      />

      {/* Closed Captions & Accessibility Options */}
      <CaptionSettingsModal
        open={showCaptionSettings}
        onClose={() => setShowCaptionSettings(false)}
        settings={captionSettings}
        onChange={handleUpdateCaptionSettings}
        speechSupported={speechSupported}
        speechStatusNote={speechStatusNote}
        broadcastMySpeech={broadcastMySpeech}
        onToggleBroadcastMySpeech={(enabled) => {
          setBroadcastMySpeech(enabled);
          if (enabled && !captionSettings.enabled) {
            handleUpdateCaptionSettings({ ...captionSettings, enabled: true });
          }
        }}
      />

      {/* Bookstore Modal (external online libraries with exit confirmation) */}
      <BookstoreModal
        open={showBookstore}
        onClose={() => setShowBookstore(false)}
      />

      {/* Vintage External Link Confirmation Dialog */}
      <ExternalLinkModal
        link={pendingExternalLink}
        onCancel={handleCancelExternalLink}
      />

      {/* Document Picture-in-Picture Mini-Player Portal */}
      {pip.docPipContainer &&
        createPortal(
          <PiPWindowContent
            hallTitle={session.hallTitle}
            speaker={spotlightParticipant}
            stream={spotlightStream}
            isSelfSpeaker={isSelfSpotlight}
            participantCount={session.participants.length}
            micOn={micOn}
            audioOnlyMode={audioOnlyMode}
            onToggleMic={toggleMic}
            onReturnToHall={pip.returnFromPiP}
            onClosePiP={() => void pip.exitPiP()}
          />,
          pip.docPipContainer,
        )}

      {/* Contextual Ask Velvet AI Guide */}
      {!hideLowerBar && (
        <AskVelvetWidget
          dockSafe
          hideTriggerOnMobile={hasMobilePopoverOpen}
          externalOpen={velvetOpen}
          onExternalOpenChange={setVelvetOpen}
          context={{
            view: 'classroom',
            activeSurface:
              recordingModalMode === 'setup'
                ? 'recording_setup'
                : recordingModalMode === 'confirm-stop'
                ? 'recording_stop'
                : recordingModalMode === 'processing'
                ? 'recording_processing'
                : recordingModalMode === 'ready'
                ? 'recording_ready'
                : showCloudSettings
                ? 'cloud_storage'
                : showMediaStudio
                ? (`media_${mediaStudioTab}` as AssistantActiveSurface)
                : showCaptionSettings
                ? 'captions'
                : showShareModal
                ? 'share'
                : showFilterPicker
                ? 'filters'
                : drawerTab !== 'none'
                ? drawerTab
                : stageMode === 'chalkboard'
                ? 'blackboard'
                : 'default',
            role,
            isHost: Boolean(session.selfParticipant?.isHost),
            isCohost: Boolean(session.selfParticipant?.isCohost),
            isPracticeMode: Boolean(practiceMode),
            hallTitle: session.hallTitle,
            stageMode,
            micOn,
            camOn,
            screenSharing: Boolean(screenStream),
            hasScreenAudio,
            screenAudioMuted,
            recordingStatus:
              recorder.status !== 'idle' ? recorder.status : session.roomRecordingStatus.state,
            recordingSupported: typeof MediaRecorder !== 'undefined',
            waitingRoomEnabled: session.waitingRoomEnabled,
            roomLocked: session.roomLocked,
            studentChatEnabled: session.studentChatEnabled,
            blackboardRestricted: session.blackboardRestricted,
            canUseBlackboard: canDrawOnBlackboard,
            canViewAttendance: selfAttendancePermissions.viewAttendance,
            canDownloadAttendance: selfAttendancePermissions.downloadReports,
            canManageAttendance: selfAttendancePermissions.manageAttendance,
            captionsEnabled: captionSettings.enabled,
            speechSupported,
            pipSupported: pip.pipSupported,
            pipActive: pip.pipActive,
            browserFullscreenSupported: isNativeFullscreenSupported(),
            isFocusFullscreen,
            barsVisibility: barVisibility,
            audioOnlyMode,
            performanceProfile: effectiveProfile,
            videoQuality,
            participantCount: session.participants.length,
            maxCapacity: session.maxCapacity,
            echoWarningActive: Boolean(session.echoWarning),
            speakerMuted,
            spotlightIsScreenShare: Boolean(spotlightParticipant?.screenSharing),
          }}
          onTriggerAction={handleVelvetAction}
        />
      )}

      {/* Subtle, Non-Blocking Unstable Student Connection Toast */}
      {primaryUnstableStudent && !(hasMobilePopoverOpen && !isFocusFullscreen) && (
        <div
          role="status"
          aria-live="polite"
          className={`pointer-events-none fixed z-30 left-3 right-16 sm:right-auto sm:left-5 sm:max-w-md ${
            isFocusFullscreen
              ? 'top-[max(4rem,calc(env(safe-area-inset-top)+3.5rem))]'
              : hideLowerBar
              ? 'bottom-3'
              : 'bottom-[4.75rem]'
          }`}
        >
          <div className="pointer-events-auto rounded-xl bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-strong)] shadow-lg px-3 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5">
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <WifiOff className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                  {primaryUnstableStudent.participant.name}&rsquo;s connection is unstable
                </p>
                <p className="text-[11px] text-[var(--text-secondary)] truncate">
                  {primaryUnstableStudent.participant.presenceState === 'reconnecting'
                    ? 'Seat reconnecting'
                    : primaryUnstableStudent.link?.instabilityReason === 'ice-failed'
                    ? 'Media route dropped'
                    : primaryUnstableStudent.link?.instabilityReason === 'network-degraded'
                    ? 'High latency or packet loss'
                    : 'Media ICE link interrupted'}
                  {visibleUnstableStudents.length > 1
                    ? ` · +${visibleUnstableStudents.length - 1} more`
                    : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0 ml-auto">
              <button
                type="button"
                onClick={() => handleReestablishPeer(primaryUnstableStudent.participant.id)}
                disabled={Boolean(restartingPeerIds[primaryUnstableStudent.participant.id])}
                className="min-h-[34px] px-2.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-70 text-[var(--accent-contrast)] text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <RefreshCw
                  className={`w-3 h-3 shrink-0 ${
                    restartingPeerIds[primaryUnstableStudent.participant.id] ? 'animate-spin' : ''
                  }`}
                />
                <span>
                  {restartingPeerIds[primaryUnstableStudent.participant.id]
                    ? 'Restarting ICE…'
                    : 'Re-establish Connection'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('off');
                  setDismissedUnstablePeers((prev) => ({
                    ...prev,
                    [primaryUnstableStudent.participant.id]: true,
                  }));
                }}
                aria-label={`Dismiss connection alert for ${primaryUnstableStudent.participant.name}`}
                title="Dismiss"
                className="min-w-[30px] min-h-[30px] rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
