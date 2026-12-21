import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ExternalLink,
  Globe,
  ShieldAlert,
  X,
} from 'lucide-react';
import { LinkClassification } from '../utils/links';
import { playMechanicalClick } from '../utils/sound';

interface ExternalLinkModalProps {
  link: LinkClassification | null;
  onCancel: () => void;
  onContinueSuccess?: () => void;
}

export const ExternalLinkModal: React.FC<ExternalLinkModalProps> = ({
  link,
  onCancel,
  onContinueSuccess,
}) => {
  const [popupBlocked, setPopupBlocked] = useState(false);
  const goBackRef = useRef<HTMLButtonElement | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  const linkKey = link ? `${link.kind}:${link.safeHref}` : '';

  useEffect(() => {
    setPopupBlocked(false);
    if (!linkKey) return;

    const timer = window.setTimeout(() => {
      goBackRef.current?.focus();
    }, 30);

    return () => {
      window.clearTimeout(timer);
    };
  }, [linkKey]);

  if (!link) return null;

  const handleGoBack = () => {
    playMechanicalClick('off');
    onCancelRef.current();
  };

  const handleContinue = () => {
    playMechanicalClick('on');
    if (!link.safeHref) return;

    // Open in a separate browser tab/OS handler with noopener,noreferrer so the ongoing lecture remains alive
    const opened = window.open(link.safeHref, '_blank', 'noopener,noreferrer');
    if (opened) {
      try {
        opened.opener = null;
      } catch {
        // Ignore cross-origin opener protections
      }
      onContinueSuccess?.();
      onCancelRef.current();
    } else {
      // Popup blocker prevented window.open; present direct rel="noopener noreferrer" fallback link
      setPopupBlocked(true);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="external-link-title"
      aria-describedby="external-link-desc"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-5"
    >
      <div className="w-full sm:max-w-lg bg-[var(--academy-surface)] text-[var(--academy-ink)] border border-[var(--academy-border)] rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden animate-academy-rise">
        {/* Classical Burgundy & Antique Gold Crest Header */}
        <div className="px-5 py-4 bg-[var(--academy-burgundy)] text-[#f6efe0] border-b border-[var(--academy-gold)]/35 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full border border-[var(--academy-gold)]/55 bg-black/20 flex items-center justify-center shrink-0">
              <Globe className="w-5 h-5 text-[#e5b75f]" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] uppercase tracking-[0.18em] text-[#e5b75f] font-semibold">
                Olden Era · External Dispatch
              </div>
              <h2
                id="external-link-title"
                className="text-xl sm:text-2xl font-semibold leading-snug text-[#fffbf2]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                You are leaving Olden Era.
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={handleGoBack}
            aria-label="Close and return to classroom"
            className="min-w-[44px] min-h-[44px] -mr-2 -mt-1 rounded-xl text-[#f6efe0]/80 hover:text-white hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          <div
            id="external-link-desc"
            className="space-y-2 text-sm text-[var(--academy-ink)] leading-relaxed"
          >
            <p>
              The link you selected will take you to an external website or application.
            </p>
            <p className="text-xs sm:text-sm text-[var(--academy-ink-muted)]">
              Olden Era cannot guarantee the content, security or availability of external destinations.
            </p>
          </div>

          {/* Prominent Destination Hostname Plaque */}
          <div className="rounded-xl bg-[var(--academy-recessed)] border border-[var(--academy-border)] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px] uppercase tracking-[0.14em] text-[var(--academy-ink-muted)] font-semibold">
              <span>Destination Hostname</span>
              <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[var(--academy-burgundy-soft)] text-[var(--academy-burgundy-text)] border border-[var(--academy-border)]">
                {link.isExternalApp
                  ? 'External App'
                  : link.isInsecureHttp
                  ? 'Unencrypted HTTP'
                  : 'HTTPS'}
              </span>
            </div>

            <div className="text-base sm:text-lg font-mono font-semibold text-[var(--academy-gold)] break-all">
              {link.hostname}
            </div>

            <div className="text-[11px] font-mono text-[var(--academy-ink-muted)] break-all line-clamp-3 border-t border-[var(--academy-border-subtle)] pt-2">
              {link.safeHref}
            </div>
          </div>

          {/* Shortened URL / Redirect / Unencrypted Advisories */}
          {(link.isShortenedOrRedirect || link.isInsecureHttp) && (
            <div className="rounded-xl bg-[var(--academy-burgundy-soft)] border border-[var(--academy-gold)]/40 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-[var(--academy-ink)]">
              <AlertTriangle className="w-4 h-4 text-[var(--academy-gold)] shrink-0 mt-0.5" />
              <div className="space-y-1">
                {link.isShortenedOrRedirect && (
                  <p>
                    This uses a shortened link or redirect parameter. Its final destination may differ from the preview above.
                  </p>
                )}
                {link.isInsecureHttp && (
                  <p>
                    This destination uses plain <span className="font-mono">http://</span> rather than HTTPS encryption.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Classroom Session Continuity Reassurance */}
          <div className="rounded-xl bg-[var(--academy-bg)]/60 border border-[var(--academy-border-subtle)] px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-[var(--academy-ink-muted)]">
            <ShieldAlert className="w-4 h-4 text-[var(--academy-gold)] shrink-0 mt-0.5" />
            <span>
              Your Main Hall seat, microphone, camera, and lecture audio stay connected while this destination opens separately.
            </span>
          </div>

          {popupBlocked && (
            <div className="rounded-xl bg-[var(--academy-burgundy-soft)] border border-[var(--academy-gold)]/50 p-3 text-xs space-y-2">
              <p className="text-[var(--academy-ink)]">
                Your browser blocked opening a new tab automatically. Tap the direct link below to open without leaving the classroom:
              </p>
              <a
                href={link.safeHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  onContinueSuccess?.();
                  window.setTimeout(() => onCancelRef.current(), 120);
                }}
                className="min-h-[44px] w-full px-4 rounded-xl bg-[var(--academy-gold)] hover:bg-[var(--academy-gold-hover)] text-[var(--academy-gold-contrast)] font-semibold text-sm inline-flex items-center justify-center gap-2"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Open {link.hostname} in New Tab</span>
              </a>
            </div>
          )}

          {/* Prominent Actions */}
          <div className="pt-1 flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5">
            <button
              ref={goBackRef}
              type="button"
              onClick={handleGoBack}
              className="flex-1 min-h-[46px] px-4 rounded-xl border border-[var(--academy-border)] bg-[var(--academy-recessed)] hover:bg-[var(--academy-bg)] text-[var(--academy-ink)] font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-4 h-4 text-[var(--academy-gold)] shrink-0" />
              <span>Go Back: Return to Classroom</span>
            </button>

            <button
              type="button"
              onClick={handleContinue}
              className="flex-1 min-h-[46px] px-4 rounded-xl bg-[var(--academy-burgundy)] hover:brightness-110 border border-[var(--academy-gold)]/55 text-[#fffbf2] font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer transition-all"
            >
              <span>Continue: Leave Olden Era</span>
              <ExternalLink className="w-4 h-4 text-[#e5b75f] shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
