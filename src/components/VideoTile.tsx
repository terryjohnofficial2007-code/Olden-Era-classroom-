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
      className={`relative w-full h-full rounded-2xl overflow-hidden bg-[#181D1A] border transition-colors ${
        isSpeaking
          ? 'border-[#E8AE58] ring-2 ring-[#E8AE58]/40'
          : isPinned
          ? 'border-[#D4943A]/70'
          : 'border-[#D4943A]/20'
      }`}
    >
      {/* VideoTile handles visual stream only; persistent RemoteAudioSink in ClassroomView plays remote audio */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={`w-full h-full ${
          participant.screenSharing ? 'object-contain bg-[#111412]' : 'object-cover'
        } ${isSelf && !participant.screenSharing ? '-scale-x-100' : ''} ${
          hasLiveVideo ? 'block' : 'hidden'
        }`}
      />

      {!hasLiveVideo && (
        <div className="w-full h-full flex items-center justify-center bg-[radial-gradient(circle_at_50%_35%,rgba(212,148,58,0.08),transparent_65%)]">
          <div
            className={`${
              compact ? 'w-12 h-12 text-base' : 'w-20 h-20 text-2xl'
            } rounded-full bg-[#2A2F2C] border border-[#D4943A]/35 flex items-center justify-center font-semibold text-[#F4EFE6]`}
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
            className="h-9 px-2.5 rounded-full bg-[#D4943A] text-[#141715] flex items-center gap-1 text-xs font-semibold shadow-sm"
          >
            <Hand className="w-3.5 h-3.5" />
            {!compact && <span>Raised</span>}
          </div>
        )}

        {isSelf && onOpenFilterPicker && (
          <button
            type="button"
            onClick={onOpenFilterPicker}
            title="Change vintage camera filter"
            aria-label="Change vintage camera filter"
            className="min-w-[40px] min-h-[40px] px-2.5 rounded-full bg-[#F4EFE6]/95 text-[#141715] hover:bg-white shadow-md flex items-center justify-center gap-1.5 text-xs font-semibold transition-transform active:scale-95 cursor-pointer"
          >
            <Film className="w-4 h-4 text-[#9B6217]" />
            {!compact && participant.filter !== 'natural' && (
              <span className="hidden sm:inline">{activeFilterMeta?.year}</span>
            )}
          </button>
        )}
      </div>

      {/* Top-left screen share & pin controls */}
      <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 z-10">
        {participant.screenSharing && (
          <div className="px-2.5 py-1 rounded-lg bg-[#141715]/85 border border-[#D4943A]/35 text-[#E8AE58] text-xs font-medium flex items-center gap-1.5">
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
                ? 'bg-[#D4943A] text-[#141715] border-[#D4943A]'
                : 'bg-[#141715]/80 text-[#F4EFE6] border-[#D4943A]/25 hover:border-[#E8AE58]'
            }`}
          >
            {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
            {!compact && <span>{isPinned ? 'Unpin' : 'Pin'}</span>}
          </button>
        ) : (
          isPinned && (
            <div className="px-2.5 py-1 rounded-lg bg-[#141715]/85 border border-[#D4943A]/40 text-[#E8AE58] text-xs font-medium flex items-center gap-1">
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
            className="min-h-[34px] px-2.5 rounded-lg bg-[#141715]/80 text-[#F4EFE6] border border-[#D4943A]/25 hover:border-[#E8AE58] text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
          >
            <MessageSquare className="w-3.5 h-3.5 text-[#E8AE58]" />
            {!compact && <span>Private</span>}
          </button>
        )}
      </div>

      {/* Bottom measured scrim for >= 4.5:1 text contrast */}
      <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/85 via-black/45 to-transparent pointer-events-none" />

      <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 z-10">
        <div className="flex items-center gap-1.5 min-w-0">
          {participant.isHost ? (
            <Crown className="w-3.5 h-3.5 text-[#E8AE58] shrink-0" aria-label="Host" />
          ) : participant.isCohost ? (
            <Shield className="w-3.5 h-3.5 text-[#E8AE58] shrink-0" aria-label="Co-Host" />
          ) : null}
          <span
            className={`${
              compact ? 'text-xs' : 'text-sm'
            } font-medium text-[#F4EFE6] truncate`}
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
                ? 'bg-[#23201B]/90 text-[#F4EFE6] border border-[#D4943A]/35 hover:border-[#E8AE58]'
                : 'bg-[#C84B31] text-white hover:bg-[#B24028]'
            }`}
          >
            {participant.micOn ? (
              <Mic className="w-3.5 h-3.5 text-[#E8AE58]" />
            ) : (
              <MicOff className="w-3.5 h-3.5" />
            )}
            {!compact && <span>{participant.micOn ? 'Mute' : 'Unmute'}</span>}
          </button>
        ) : (
          !participant.micOn && (
            <div
              aria-label="Microphone muted"
              className="w-7 h-7 rounded-full bg-[#C84B31] text-white flex items-center justify-center shrink-0"
            >
              <MicOff className="w-3.5 h-3.5" />
            </div>
          )
        )}
      </div>
    </div>
  );
};
