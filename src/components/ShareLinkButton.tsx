import React, { useMemo, useState } from 'react';
import { Check, Copy, Share2, X } from 'lucide-react';
import { buildRoomShareUrl, copyTextToClipboard, isValidRoomCode } from '../utils/rooms';
import { playMechanicalClick } from '../utils/sound';

interface ShareLinkButtonProps {
  roomCode?: string;
  variant?: 'academy' | 'lobby';
  onBeforeShare?: () => void | Promise<void>;
}

export const ShareLinkButton: React.FC<ShareLinkButtonProps> = ({
  roomCode,
  variant = 'academy',
  onBeforeShare,
}) => {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const shareUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    if (roomCode && isValidRoomCode(roomCode)) {
      return buildRoomShareUrl(roomCode);
    }
    return `${window.location.origin}/`;
  }, [roomCode]);

  const copyShareUrl = async () => {
    if (!shareUrl) return;
    const ok = await copyTextToClipboard(shareUrl);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    }
  };

  const handleTrigger = async () => {
    playMechanicalClick('on');
    await Promise.all([onBeforeShare?.(), copyShareUrl()]);
    setOpen(true);
  };

  const handleNativeShare = async () => {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return;
    try {
      await navigator.share({
        title: 'Olden Era · Study & Focus Together',
        text: 'Join me on Olden Era to learn, share ideas, and focus together:',
        url: shareUrl,
      });
    } catch {
      // Ignore cancelled share sheets
    }
  };

  const buttonClass =
    variant === 'academy'
      ? 'min-h-[38px] px-2.5 sm:px-3 rounded-xl bg-[var(--academy-surface)] border border-[var(--academy-border)] hover:border-[var(--academy-gold)] text-xs font-medium text-[var(--academy-ink)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors'
      : 'min-h-[38px] px-2.5 sm:px-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors';

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => void handleTrigger()}
        title="Generate a link to invite friends to focus and learn together"
        className={buttonClass}
      >
        {copied ? (
          <Check className="w-3.5 h-3.5 text-[#3fb950] shrink-0" />
        ) : (
          <Share2 className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
        )}
        <span className="hidden sm:inline">{copied ? 'Link Copied' : 'Share'}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Share invitation link"
          className="absolute right-0 mt-2 w-72 sm:w-80 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] p-4 shadow-2xl z-50 space-y-3 text-[var(--text-primary)]"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Invite Friends to Focus
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                {roomCode && isValidRoomCode(roomCode)
                  ? `Direct invitation link to Main Hall ${roomCode}`
                  : 'Share this link so friends can join the site and study together.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close share popover"
              className="p-1 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              readOnly
              value={shareUrl}
              onFocus={(e) => e.currentTarget.select()}
              aria-label="Generated shareable link"
              className="flex-1 min-w-0 min-h-[36px] px-2.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-primary)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void copyShareUrl()}
              className="min-h-[36px] px-2.5 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>

          {canNativeShare && (
            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="w-full min-h-[36px] px-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              <span>Open Device Share Sheet</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
