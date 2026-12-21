import React, { useEffect, useRef, useState } from 'react';
import {
  Crown,
  Film,
  Hand,
  MessageSquare,
  Mic,
  MicOff,
  Monitor,
  Pin,
  PinOff,
  RefreshCw,
  Shield,
  WifiOff,
} from 'lucide-react';
import { CAMERA_FILTERS, MediaLinkStatus, Participant, PresenceState } from '../types/classroom';
import {
  AspectRatioOption,
  DEFAULT_MEDIA_TRANSFORM,
  DisplayFitMode,
  MediaTransformState,
} from '../utils/mediaViewport';
import { ScholarAvatar } from './ScholarAvatar';
import { ZoomableMediaStage } from './ZoomableMediaStage';

interface VideoTileProps {
  participant: Participant;
  stream: MediaStream | null;
  isSelf: boolean;
  isSpeaking: boolean;
  isPinned?: boolean;
  canPin?: boolean;
  canManageMic?: boolean;
  compact?: boolean;
  audioOnlyPaused?: boolean;
  mediaKey?: string;
  zoomTransform?: MediaTransformState;
  onZoomTransformChange?: (next: MediaTransformState) => void;
  aspectRatio?: AspectRatioOption;
  displayMode?: DisplayFitMode;
  enableViewportZoom?: boolean;
  showInlineZoomControls?: boolean;
  isFullscreenFrame?: boolean;
  onFrameSizeChange?: (width: number, height: number) => void;
  onTogglePin?: () => void;
  onToggleMic?: () => void;
  onOpenFilterPicker?: () => void;
  onOpenDirectMessage?: () => void;
  onVideoElement?: (el: HTMLVideoElement | null) => void;
  presenceState?: PresenceState;
  mediaLinkStatus?: MediaLinkStatus;
  onRetryMedia?: () => void;
}

export const VideoTile: React.FC<VideoTileProps> = ({
  participant,
  stream,
  isSelf,
  isSpeaking,
  isPinned = false,
  canPin = false,
  canManageMic = false,
  compact = false,
  audioOnlyPaused = false,
  mediaKey,
  zoomTransform = DEFAULT_MEDIA_TRANSFORM,
  onZoomTransformChange,
  aspectRatio = 'auto',
  displayMode = 'auto',
  enableViewportZoom = false,
  showInlineZoomControls = false,
  isFullscreenFrame = false,
  onFrameSizeChange,
  onTogglePin,
  onToggleMic,
  onOpenFilterPicker,
  onOpenDirectMessage,
  onVideoElement,
  presenceState,
  mediaLinkStatus,
  onRetryMedia,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [naturalDims, setNaturalDims] = useState<{ width: number | null; height: number | null }>({
    width: null,
    height: null,
  });

  useEffect(() => {
    onVideoElement?.(videoRef.current);
    return () => {
      onVideoElement?.(null);
    };
  }, [onVideoElement]);

  const hasLiveVideo = Boolean(
    !(audioOnlyPaused && !isSelf) &&
      stream &&
      stream.getVideoTracks().some((t) => t.readyState === 'live') &&
      (participant.camOn || participant.screenSharing),
  );

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = true;
    el.volume = 0;
    if (stream && hasLiveVideo) {
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      el.play().catch(() => {});
    } else {
      el.srcObject = null;
      setNaturalDims({ width: null, height: null });
    }
  }, [stream, hasLiveVideo]);

  const syncNaturalVideoDims = (el: HTMLVideoElement) => {
    if (el.videoWidth > 0 && el.videoHeight > 0) {
      setNaturalDims((prev) =>
        prev.width === el.videoWidth && prev.height === el.videoHeight
          ? prev
          : { width: el.videoWidth, height: el.videoHeight },
      );
    }
  };

  const activeFilterMeta = CAMERA_FILTERS.find((f) => f.id === participant.filter);
  const effectiveMediaKey =
    mediaKey ?? `${participant.screenSharing ? 'presentation' : 'camera'}:${participant.id}`;
  const effectivePresence = presenceState ?? participant.presenceState ?? 'connected';
  const tileStatusNotice = (() => {
    if (isSelf) return null;
    if (effectivePresence === 'reconnecting') {
      return {
        label: compact ? 'Reconnecting' : 'Reconnecting Hall…',
        tone: 'warn' as const,
        canRetry: false,
      };
    }
    if (audioOnlyPaused) return null;
    if (mediaLinkStatus === 'failed') {
      return {
        label: compact ? 'A/V Failed' : 'Audio/Video Failed',
        tone: 'down' as const,
        canRetry: Boolean(onRetryMedia),
      };
    }
    if (mediaLinkStatus === 'reconnecting') {
      return {
        label: compact ? 'A/V Retry…' : 'Reconnecting A/V…',
        tone: 'warn' as const,
        canRetry: false,
      };
    }
    if (mediaLinkStatus === 'connecting' || mediaLinkStatus === 'negotiating') {
      return {
        label: compact ? 'A/V Sync…' : 'Connecting A/V…',
        tone: 'pending' as const,
        canRetry: false,
      };
    }
    if (mediaLinkStatus === 'standby') {
      return {
        label: 'A/V Standby',
        tone: 'muted' as const,
        canRetry: false,
      };
    }
    return null;
  })();

  return (
    <div
      className={`relative w-full h-full overflow-hidden transition-colors ${
        isFullscreenFrame
          ? 'rounded-none border-0 bg-black'
          : `rounded-2xl bg-[var(--bg-tile)] border ${
              isSpeaking
                ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/35'
                : isPinned
                ? 'border-[var(--accent)]/70'
                : 'border-[var(--border-strong)]'
            }`
      }`}
    >
      {/* VideoTile handles visual stream only; persistent RemoteAudioSink in ClassroomView plays remote audio */}
      {hasLiveVideo && (enableViewportZoom || onZoomTransformChange) && onZoomTransformChange ? (
        <ZoomableMediaStage
          mediaKey={effectiveMediaKey}
          transform={zoomTransform}
          onTransformChange={onZoomTransformChange}
          aspectRatio={aspectRatio}
          displayMode={displayMode}
          naturalWidth={naturalDims.width}
          naturalHeight={naturalDims.height}
          isPresentation={participant.screenSharing}
          enableGestures={enableViewportZoom}
          showInlineZoomControls={showInlineZoomControls && !isFullscreenFrame}
          inlineControlsClassName="bottom-12 right-2.5"
          isFullscreen={isFullscreenFrame}
          onFrameSizeChange={onFrameSizeChange}
        >
          {({ objectFit }) => (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              onLoadedMetadata={(e) => syncNaturalVideoDims(e.currentTarget)}
              onResize={(e) => syncNaturalVideoDims(e.currentTarget)}
              className={`w-full h-full ${
                objectFit === 'contain' ? 'object-contain bg-black' : 'object-cover'
              } ${isSelf && !participant.screenSharing ? '-scale-x-100' : ''}`}
            />
          )}
        </ZoomableMediaStage>
      ) : (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          onLoadedMetadata={(e) => syncNaturalVideoDims(e.currentTarget)}
          onResize={(e) => syncNaturalVideoDims(e.currentTarget)}
          className={`w-full h-full ${
            participant.screenSharing ? 'object-contain bg-[var(--bg-media)]' : 'object-cover'
          } ${isSelf && !participant.screenSharing ? '-scale-x-100' : ''} ${
            hasLiveVideo ? 'block' : 'hidden'
          }`}
        />
      )}

      {!hasLiveVideo && (
        <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-[var(--bg-tile)]">
          <ScholarAvatar
            src={participant.avatarUrl}
            initials={participant.initials}
            alt={participant.name}
            className={`${
              compact ? 'w-12 h-12 text-base' : 'w-20 h-20 text-2xl'
            } rounded-full bg-[var(--bg-elevated)] border border-[var(--border-strong)] flex items-center justify-center font-semibold text-[var(--text-primary)]`}
          />
          {audioOnlyPaused && !isSelf && !compact && (
            <span className="text-[11px] text-[var(--text-secondary)]">Audio-only mode</span>
          )}
          {tileStatusNotice && !compact && (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-surface)]/90 border border-[var(--border-strong)] text-[11px] font-medium">
              {tileStatusNotice.tone === 'down' ? (
                <WifiOff className="w-3 h-3 text-[var(--danger-text)] shrink-0" />
              ) : (
                <RefreshCw
                  className={`w-3 h-3 shrink-0 ${
                    tileStatusNotice.tone === 'muted'
                      ? 'text-[var(--text-muted)]'
                      : 'text-[var(--accent-text)]'
                  }`}
                />
              )}
              <span
                className={
                  tileStatusNotice.tone === 'down'
                    ? 'text-[var(--danger-text)]'
                    : 'text-[var(--text-secondary)]'
                }
              >
                {tileStatusNotice.label}
              </span>
              {tileStatusNotice.canRetry && onRetryMedia && (
                <button
                  type="button"
                  onClick={onRetryMedia}
                  className="ml-1 px-2 py-0.5 rounded bg-[var(--accent)] text-[var(--accent-contrast)] font-semibold cursor-pointer"
                >
                  Retry
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {tileStatusNotice && (hasLiveVideo || compact) && !isFullscreenFrame && (
        <div className="absolute bottom-11 left-2.5 z-10 flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/75 border border-white/15 text-[10px] font-medium text-white backdrop-blur-xs">
          <span>{tileStatusNotice.label}</span>
          {tileStatusNotice.canRetry && onRetryMedia && (
            <button
              type="button"
              onClick={onRetryMedia}
              className="ml-0.5 px-1.5 py-0.5 rounded bg-[var(--accent)] text-[var(--accent-contrast)] font-semibold cursor-pointer"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Top-right self filter dial or hand-raised badge (tucked safely left of fullscreen top-right HUD when fullscreen) */}
      <div
        className={`absolute flex items-center gap-1.5 z-10 ${
          isFullscreenFrame
            ? 'top-[max(0.625rem,env(safe-area-inset-top))] left-3'
            : 'top-2.5 right-2.5'
        }`}
      >
        {participant.handRaisedAt !== null && (
          <div
            title="Hand raised"
            className="h-9 px-2.5 rounded-full bg-[var(--accent)] text-[var(--accent-contrast)] flex items-center gap-1 text-xs font-semibold shadow-sm"
          >
            <Hand className="w-3.5 h-3.5" />
            {!compact && <span>Raised</span>}
          </div>
        )}

        {isSelf && onOpenFilterPicker && !isFullscreenFrame && (
          <button
            type="button"
            onClick={onOpenFilterPicker}
            title="Change camera filter"
            aria-label="Change camera filter"
            className="min-w-[40px] min-h-[40px] px-2.5 rounded-full bg-[var(--bg-surface)]/95 text-[var(--text-primary)] border border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] shadow-md flex items-center justify-center gap-1.5 text-xs font-semibold transition-transform active:scale-95 cursor-pointer"
          >
            <Film className="w-4 h-4 text-[var(--accent-text)]" />
            {!compact && participant.filter !== 'natural' && (
              <span className="hidden sm:inline">{activeFilterMeta?.label}</span>
            )}
          </button>
        )}
      </div>

      {/* Top-left screen share & pin controls (hidden or compacted neatly in fullscreen to avoid edge clutter) */}
      {!isFullscreenFrame && (
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 z-10">
          {participant.screenSharing && (
            <div className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)]/90 border border-[var(--border-strong)] text-[var(--accent-text)] text-xs font-medium flex items-center gap-1.5">
              <Monitor className="w-3.5 h-3.5" />
              <span>Screen</span>
            </div>
          )}

          {canPin && onTogglePin ? (
            <button
              type="button"
              onClick={onTogglePin}
              title={isPinned ? 'Unpin from spotlight' : 'Pin to spotlight for everyone'}
              aria-label={isPinned ? 'Unpin from spotlight' : 'Pin to spotlight for everyone'}
              className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                isPinned
                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
                  : 'bg-[var(--bg-surface)]/90 text-[var(--text-primary)] border-[var(--border-strong)] hover:border-[var(--border-hover)]'
              }`}
            >
              {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
              {!compact && <span>{isPinned ? 'Unpin' : 'Pin'}</span>}
            </button>
          ) : (
            isPinned && (
              <div className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)]/90 border border-[var(--border-strong)] text-[var(--accent-text)] text-xs font-medium flex items-center gap-1">
                <Pin className="w-3 h-3" />
                {!compact && <span>Pinned</span>}
              </div>
            )
          )}
          {!isSelf && onOpenDirectMessage && (
            <button
              type="button"
              onClick={onOpenDirectMessage}
              title={`Message ${participant.name} privately`}
              aria-label={`Message ${participant.name} privately`}
              className="min-h-[34px] px-2.5 rounded-lg bg-[var(--bg-surface)]/90 text-[var(--text-primary)] border border-[var(--border-strong)] hover:border-[var(--border-hover)] text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <MessageSquare className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              {!compact && <span>Private</span>}
            </button>
          )}
        </div>
      )}

      {/* Bottom measured scrim when live video is active */}
      {hasLiveVideo && !isFullscreenFrame && (
        <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/85 via-black/45 to-transparent pointer-events-none" />
      )}

      {/* Participant nameplate & mic indicator, lifted above FullscreenMediaControlsBar when fullscreen */}
      <div
        className={`absolute left-3 right-3 flex items-center justify-between gap-2 z-10 pointer-events-none ${
          isFullscreenFrame
            ? 'bottom-[max(4.5rem,calc(env(safe-area-inset-bottom)+3.75rem))]'
            : 'bottom-2.5'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0 px-2 py-0.5 rounded-lg bg-black/45 backdrop-blur-xs">
          {participant.isHost ? (
            <Crown
              className={`w-3.5 h-3.5 shrink-0 ${
                hasLiveVideo ? 'text-[#E5A94E]' : 'text-[var(--accent-text)]'
              }`}
              aria-label="Host"
            />
          ) : participant.isCohost ? (
            <Shield
              className={`w-3.5 h-3.5 shrink-0 ${
                hasLiveVideo ? 'text-[#E5A94E]' : 'text-[var(--accent-text)]'
              }`}
              aria-label="Co-Host"
            />
          ) : null}
          <span
            className={`${compact ? 'text-xs' : 'text-sm'} font-medium truncate ${
              hasLiveVideo ? 'text-white' : 'text-[var(--text-primary)]'
            }`}
          >
            {participant.name}
            {isSelf ? ' (you)' : ''}
          </span>
        </div>

        <div className="pointer-events-auto">
          {canManageMic && !isSelf && onToggleMic ? (
            <button
              type="button"
              onClick={onToggleMic}
              title={participant.micOn ? `Mute ${participant.name}` : `Unmute ${participant.name}`}
              aria-label={
                participant.micOn ? `Mute ${participant.name}` : `Unmute ${participant.name}`
              }
              className={`h-7 px-2 rounded-full flex items-center justify-center gap-1 text-[11px] font-medium shrink-0 cursor-pointer transition-colors ${
                participant.micOn
                  ? 'bg-[var(--bg-surface)]/90 text-[var(--text-primary)] border border-[var(--border-strong)] hover:border-[var(--border-hover)]'
                  : 'bg-[var(--danger)] text-white hover:bg-[var(--danger-hover)]'
              }`}
            >
              {participant.micOn ? (
                <Mic className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              ) : (
                <MicOff className="w-3.5 h-3.5" />
              )}
              {!compact && <span>{participant.micOn ? 'Mute' : 'Unmute'}</span>}
            </button>
          ) : (
            !participant.micOn && (
              <div
                aria-label="Microphone muted"
                className="w-7 h-7 rounded-full bg-[var(--danger)] text-white flex items-center justify-center shrink-0"
              >
                <MicOff className="w-3.5 h-3.5" />
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
};
