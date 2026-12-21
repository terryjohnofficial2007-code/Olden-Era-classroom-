import React, { useEffect, useRef } from 'react';
import { Maximize2, Mic, MicOff, Users, X } from 'lucide-react';
import { Participant } from '../types/classroom';
import { ScholarAvatar } from './ScholarAvatar';

interface PiPWindowContentProps {
  hallTitle: string;
  speaker: Participant | null;
  stream: MediaStream | null;
  isSelfSpeaker: boolean;
  participantCount: number;
  micOn: boolean;
  audioOnlyMode: boolean;
  onToggleMic: () => void;
  onReturnToHall: () => void;
  onClosePiP: () => void;
}

export const PiPWindowContent: React.FC<PiPWindowContentProps> = ({
  hallTitle,
  speaker,
  stream,
  isSelfSpeaker,
  participantCount,
  micOn,
  audioOnlyMode,
  onToggleMic,
  onReturnToHall,
  onClosePiP,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hasLiveVideo = Boolean(
    !(audioOnlyMode && !isSelfSpeaker) &&
      stream &&
      stream.getVideoTracks().length > 0 &&
      speaker &&
      (speaker.camOn || speaker.screenSharing),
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

  return (
    <div className="h-screen w-screen flex flex-col bg-[var(--academy-bg)] text-[var(--academy-ink)] overflow-hidden select-none">
      {/* Compact Header */}
      <div className="px-3 py-2 bg-[var(--academy-burgundy)] text-[#f6efe0] border-b border-[var(--academy-gold)]/35 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-[0.15em] text-[#e5b75f] font-semibold">
            Olden Era · Lecture Active
          </div>
          <div className="text-xs font-semibold truncate">{hallTitle}</div>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[#f6efe0]/90 shrink-0">
          <Users className="w-3 h-3 text-[#e5b75f]" />
          <span>{participantCount}</span>
        </div>
      </div>

      {/* Live Video / Academic Audio Card */}
      <div className="flex-1 min-h-0 relative bg-[var(--bg-tile)] flex items-center justify-center">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`w-full h-full ${
            speaker?.screenSharing ? 'object-contain' : 'object-cover'
          } ${isSelfSpeaker && !speaker?.screenSharing ? '-scale-x-100' : ''} ${
            hasLiveVideo ? 'block' : 'hidden'
          }`}
        />

        {!hasLiveVideo && (
          <div className="flex flex-col items-center justify-center gap-2 p-4 text-center">
            <ScholarAvatar
              src={speaker?.avatarUrl}
              initials={speaker?.initials ?? 'OE'}
              alt={speaker?.name ?? 'Main Hall'}
              className="w-14 h-14 rounded-full bg-[var(--academy-burgundy-soft)] border border-[var(--academy-gold)]/45 flex items-center justify-center text-lg font-semibold text-[var(--academy-ink)]"
            />
            <div className="text-xs font-medium text-[var(--academy-ink)]">
              {speaker?.name ?? 'Main Hall'}
            </div>
            <div className="text-[11px] text-[var(--academy-ink-muted)]">
              {audioOnlyMode ? 'Audio-only mode active' : 'Camera paused · Voice connected'}
            </div>
          </div>
        )}

        {speaker && hasLiveVideo && (
          <div className="absolute bottom-2 left-2.5 px-2 py-0.5 rounded bg-black/70 text-white text-[11px] font-medium">
            {speaker.name}
          </div>
        )}
      </div>

      {/* Mini Controls */}
      <div className="px-3 py-2 bg-[var(--academy-surface)] border-t border-[var(--academy-border)] flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={onToggleMic}
          className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            micOn
              ? 'bg-[var(--academy-recessed)] border border-[var(--academy-border)] text-[var(--academy-ink)]'
              : 'bg-[var(--danger)] text-white'
          }`}
        >
          {micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
          <span>{micOn ? 'Mic On' : 'Muted'}</span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onReturnToHall}
            className="min-h-[36px] px-3 rounded-lg bg-[var(--academy-gold)] hover:bg-[var(--academy-gold-hover)] text-[var(--academy-gold-contrast)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Return to Hall</span>
          </button>

          <button
            type="button"
            onClick={onClosePiP}
            aria-label="Close Picture-in-Picture"
            className="min-w-[36px] min-h-[36px] rounded-lg border border-[var(--academy-border)] text-[var(--academy-ink-muted)] hover:text-[var(--academy-ink)] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
