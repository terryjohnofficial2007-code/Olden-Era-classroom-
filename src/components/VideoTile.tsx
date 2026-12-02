import React, { useEffect, useRef } from 'react';
import { Crown, Film, Hand, MessageSquare, Mic, MicOff, Monitor, Pin, PinOff, Shield } from 'lucide-react';
import { CAMERA_FILTERS, Participant } from '../types/classroom';

interface VideoTileProps {
  participant: Participant;
  stream: MediaStream | null;
  isSelf: boolean;
  isSpeaking: boolean;
  isPinned?: boolean;
  canPin?: boolean;
  canManageMic?: boolean;
  compact?: boolean;
  onTogglePin?: () => void;
  onToggleMic?: () => void;
  onOpenFilterPicker?: () => void;
  onOpenDirectMessage?: () => void;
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
  onTogglePin,
  onToggleMic,
  onOpenFilterPicker,
  onOpenDirectMessage,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const hasLiveVideo = Boolean(
    stream &&
      stream.getVideoTracks().length > 0 &&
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
    }
  }, [stream, hasLiveVideo]);

  const activeFilterMeta = CAMERA_FILTERS.find((f) => f.id === participant.filter);

  return (
    <div
      className={`relative w-full h-full rounded-2xl overflow-hidden bg-[var(--bg-tile)] border transition-colors ${
        isSpeaking
          ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/35'
          : isPinned
          ? 'border-[var(--accent)]/70'
          : 'border-[var(--border-strong)]'
      }`}
    >
      {/* VideoTile handles visual stream only; persistent RemoteAudioSink in ClassroomView plays remote audio */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={`w-full h-full ${
          participant.screenSharing ? 'object-contain bg-[var(--bg-media)]' : 'object-cover'
        } ${isSelf && !participant.screenSharing ? '-scale-x-100' : ''} ${
          hasLiveVideo ? 'block' : 'hidden'
        }`}
      />

      {!hasLiveVideo && (
        <div className="w-full h-full flex items-center justify-center bg-[var(--bg-tile)]">
          <div
            className={`${
              compact ? 'w-12 h-12 text-base' : 'w-20 h-20 text-2xl'
            } rounded-full bg-[var(--bg-elevated)] border border-[var(--border-strong)] flex items-center justify-center font-semibold text-[var(--text-primary)]`}
          >
            {participant.initials}
          </div>
        </div>
      )}

      {/* Top-right self filter dial or hand-raised badge */}
      <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 z-10">
        {participant.handRaisedAt !== null && (
          <div
            title="Hand raised"
            className="h-9 px-2.5 rounded-full bg-[var(--accent)] text-[var(--accent-contrast)] flex items-center gap-1 text-xs font-semibold shadow-sm"
          >
            <Hand className="w-3.5 h-3.5" />
            {!compact && <span>Raised</span>}
          </div>
        )}

        {isSelf && onOpenFilterPicker && (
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

      {/* Top-left screen share & pin controls */}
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

      {/* Bottom measured scrim when live video is active */}
      {hasLiveVideo && (
        <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/85 via-black/45 to-transparent pointer-events-none" />
      )}

      <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 z-10">
        <div className="flex items-center gap-1.5 min-w-0">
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
  );
};
