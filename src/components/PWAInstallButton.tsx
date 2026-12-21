import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { playMechanicalClick } from '../utils/sound';

interface PWAInstallButtonProps {
  variant?: 'academy' | 'lobby';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'academy' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    playMechanicalClick('on');
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setShowGuide(true);
  };

  const handleCopyAppUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const buttonClass =
    variant === 'academy'
      ? 'min-h-[38px] px-2.5 sm:px-3 rounded-xl bg-[var(--academy-surface)] border border-[var(--academy-border)] hover:border-[var(--academy-gold)] text-xs font-medium text-[var(--academy-ink)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors'
      : 'min-h-[38px] px-2.5 sm:px-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors';

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title="Install Olden Era onto your phone home screen"
        className={buttonClass}
      >
        {isInstallable ? (
          <Download className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
        ) : (
          <Smartphone className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
        )}
        <span className="hidden sm:inline">{isIOS ? 'Add to Home' : 'Install App'}</span>
      </button>

      {showGuide &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-install-title"
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            onClick={() => setShowGuide(false)}
          >
          <div
            className="w-full max-w-sm rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] p-5 shadow-2xl space-y-4 text-[var(--text-primary)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/40 flex items-center justify-center shrink-0">
                  <Smartphone className="w-4 h-4 text-[var(--accent-text)]" />
                </div>
                <div>
                  <h3
                    id="pwa-install-title"
                    className="text-base font-semibold text-[var(--text-primary)]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    Install Olden Era
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Launch full-screen from your phone&apos;s home screen
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2 text-xs text-[var(--text-secondary)] bg-[var(--bg-recessed)] border border-[var(--border-subtle)] rounded-xl p-3.5 leading-relaxed">
                <li>
                  1. Open this page in <strong className="text-[var(--text-primary)]">Safari</strong> on your iPhone or iPad.
                </li>
                <li>
                  2. Tap the <strong className="text-[var(--text-primary)]">Share</strong> icon in Safari&apos;s toolbar.
                </li>
                <li>
                  3. Scroll down and tap <strong className="text-[var(--text-primary)]">Add to Home Screen</strong>.
                </li>
              </ol>
            ) : (
              <div className="space-y-2.5 text-xs text-[var(--text-secondary)] bg-[var(--bg-recessed)] border border-[var(--border-subtle)] rounded-xl p-3.5 leading-relaxed">
                <p>
                  <strong className="text-[var(--text-primary)]">Android (Chrome / Edge):</strong>{' '}
                  Tap the browser <strong className="text-[var(--text-primary)]">⋮</strong> menu and choose{' '}
                  <strong className="text-[var(--text-primary)]">Install app</strong> or{' '}
                  <strong className="text-[var(--text-primary)]">Add to Home screen</strong>.
                </p>
                <p>
                  <strong className="text-[var(--text-primary)]">iPhone / iPad (Safari):</strong>{' '}
                  Tap <strong className="text-[var(--text-primary)]">Share</strong>, then{' '}
                  <strong className="text-[var(--text-primary)]">Add to Home Screen</strong>.
                </p>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleCopyAppUrl()}
                className="min-h-[38px] px-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedUrl ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[var(--success-text)]" />
                    <span>Link copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                    <span>Copy app link</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="min-h-[38px] px-4 rounded-xl bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>,
          document.body,
        )}
    </>
  );
};
