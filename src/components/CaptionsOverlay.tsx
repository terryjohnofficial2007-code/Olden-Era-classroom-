import React, { useEffect, useState } from 'react';
import { Captions, Globe2, Info, X } from 'lucide-react';
import { CAPTION_LANGUAGES } from '../hooks/useLiveCaptions';
import { CaptionEntry, CaptionSettings } from '../types/classroom';
import { playMechanicalClick } from '../utils/sound';

interface CaptionsOverlayProps {
  enabled: boolean;
  settings: CaptionSettings;
  captions: CaptionEntry[];
  currentScopeId: string;
  micOn: boolean;
  broadcastMySpeech: boolean;
  speechSupported: boolean;
  speechStatusNote: string | null;
  hideLowerControls?: boolean;
  onOpenSettings: () => void;
  isFullscreen?: boolean;
}

export const CaptionsOverlay: React.FC<CaptionsOverlayProps> = ({
  enabled,
  settings,
  captions,
  currentScopeId,
  micOn,
  broadcastMySpeech,
  speechSupported,
  speechStatusNote,
  hideLowerControls = false,
  onOpenSettings,
  isFullscreen = false,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [idleDismissed, setIdleDismissed] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setIdleDismissed(false);
    }
  }, [enabled]);

  useEffect(() => {
    setIdleDismissed(false);
  }, [speechStatusNote, micOn, broadcastMySpeech]);

  useEffect(() => {
    if (!enabled || captions.length === 0) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [enabled, captions.length]);

  if (!enabled) return null;

  const visible = captions
    .filter((c) => c.scopeId === currentScopeId && nowMs - c.timestamp < 14_000)
    .slice(-2);

  const fontSizeClass =
    settings.fontSize === 'sm'
      ? 'text-xs sm:text-sm'
      : settings.fontSize === 'lg'
      ? 'text-base sm:text-lg'
      : settings.fontSize === 'xl'
      ? 'text-lg sm:text-xl'
      : 'text-sm sm:text-base';

  const bgClass =
    settings.background === 'contrast'
      ? 'bg-black text-white border-white/40'
      : settings.background === 'parchment'
      ? 'bg-[#faf4e6] text-[#1c130f] border-[#6d1d29]/45'
      : 'bg-[#101114]/90 text-[#f6efe0] border-white/15 backdrop-blur-md';

  const positionClass =
    settings.position === 'top'
      ? isFullscreen
        ? 'top-[max(4.25rem,calc(env(safe-area-inset-top)+3.5rem))]'
        : 'top-16 sm:top-20'
      : isFullscreen
      ? 'bottom-[max(4.75rem,calc(env(safe-area-inset-bottom)+4rem))]'
      : hideLowerControls
      ? 'bottom-5 sm:bottom-6'
      : 'bottom-20 sm:bottom-24';

  const idleMessage = speechStatusNote
    ? speechStatusNote
    : !micOn
    ? 'Live captions on: your mic is muted (unmute to caption your voice, or wait for others to speak).'
    : !broadcastMySpeech && speechSupported
    ? 'Showing peer captions only. Enable "Transcribe My Spoken Mic" in Options to caption your voice.'
    : `Live captions listening (${settings.language}): speak clearly into your microphone…`;

  if (visible.length === 0 && idleDismissed) {
    return null;
  }

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className={`pointer-events-none absolute left-1/2 -translate-x-1/2 ${positionClass} z-40 w-[calc(100%-1.5rem)] max-w-2xl flex flex-col items-center`}
    >
      <div
        className={`pointer-events-auto w-full rounded-2xl border px-4 py-2.5 shadow-xl transition-all ${bgClass}`}
      >
        {visible.length === 0 ? (
          <div className="flex items-center justify-between gap-2.5 text-xs opacity-90">
            <span className="inline-flex items-start gap-1.5 min-w-0 flex-1">
              <Captions className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span className="leading-snug">{idleMessage}</span>
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenSettings}
                className="underline font-medium shrink-0 cursor-pointer"
              >
                Options
              </button>
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('off');
                  setIdleDismissed(true);
                }}
                aria-label="Dismiss caption notice"
                title="Dismiss"
                className="w-6 h-6 rounded-full hover:bg-white/15 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1 flex-1 min-w-0">
              {visible.map((cap) => (
                <p key={cap.id} className={`${fontSizeClass} leading-snug font-medium`}>
                  <span className="font-semibold opacity-80 mr-1.5">{cap.senderName}:</span>
                  <span className={cap.isFinal ? 'opacity-100' : 'opacity-85 italic'}>
                    {cap.text}
                  </span>
                </p>
              ))}
            </div>
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open caption options"
              className="text-[11px] underline opacity-80 hover:opacity-100 shrink-0 cursor-pointer pt-0.5"
            >
              Options
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

interface CaptionSettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: CaptionSettings;
  onChange: (next: CaptionSettings) => void;
  speechSupported: boolean;
  speechStatusNote: string | null;
  broadcastMySpeech: boolean;
  onToggleBroadcastMySpeech: (enabled: boolean) => void;
}

export const CaptionSettingsModal: React.FC<CaptionSettingsModalProps> = ({
  open,
  onClose,
  settings,
  onChange,
  speechSupported,
  speechStatusNote,
  broadcastMySpeech,
  onToggleBroadcastMySpeech,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Closed Captions & Accessibility Settings"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-md max-h-[88vh] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-header)] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Captions className="w-4 h-4 text-[var(--accent-text)]" />
            <h2
              className="text-base font-semibold text-[var(--text-primary)]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Captions &amp; Subtitles (CC)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close caption settings"
            className="min-w-[40px] min-h-[40px] rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto lecture-scroll p-5 space-y-4">
          {/* Enable / Disable CC */}
          <label className="p-3.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                Show Live Captions on Screen
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                Personal toggle. Other participants control their own caption display
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(e) => {
                playMechanicalClick(e.target.checked ? 'on' : 'off');
                onChange({ ...settings, enabled: e.target.checked });
              }}
              className="w-5 h-5 accent-[var(--accent)] shrink-0"
            />
          </label>

          {/* Broadcast spoken audio toggle */}
          <label className="p-3.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
                Transcribe My Spoken Mic for Class
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                {speechSupported
                  ? 'Generates live captions from your microphone while unmuted, encrypted for this Main Hall.'
                  : 'Your browser does not support speech-to-text capture, but you can still read captions from speakers using Chrome, Edge, or Safari.'}
              </div>
            </div>
            <input
              type="checkbox"
              disabled={!speechSupported}
              checked={broadcastMySpeech && speechSupported}
              onChange={(e) => {
                playMechanicalClick(e.target.checked ? 'on' : 'off');
                onToggleBroadcastMySpeech(e.target.checked);
              }}
              className="w-5 h-5 accent-[var(--accent)] shrink-0 disabled:opacity-40"
            />
          </label>

          {speechStatusNote && (
            <div className="p-3 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/35 text-xs text-[var(--text-primary)] flex items-start gap-2">
              <Info className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" />
              <span>{speechStatusNote}</span>
            </div>
          )}

          {/* Language Selector */}
          <div>
            <label
              htmlFor="caption-language-select"
              className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] mb-1.5"
            >
              <Globe2 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              <span>Spoken caption language</span>
            </label>
            <select
              id="caption-language-select"
              value={settings.language}
              onChange={(e) => onChange({ ...settings, language: e.target.value })}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)]"
            >
              {CAPTION_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>
          </div>

          {/* Font Size */}
          <div>
            <div className="text-xs font-medium text-[var(--text-secondary)] mb-1.5">Text size</div>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'sm', label: 'Small' },
                  { id: 'md', label: 'Medium' },
                  { id: 'lg', label: 'Large' },
                  { id: 'xl', label: 'XL' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    onChange({ ...settings, fontSize: opt.id });
                  }}
                  className={`min-h-[38px] rounded-xl border text-xs font-semibold cursor-pointer ${
                    settings.fontSize === opt.id
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
                      : 'bg-[var(--bg-recessed)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Background Contrast & Position */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Contrast style
              </div>
              <select
                aria-label="Caption contrast style"
                value={settings.background}
                onChange={(e) =>
                  onChange({
                    ...settings,
                    background: e.target.value as CaptionSettings['background'],
                  })
                }
                className="w-full min-h-[42px] px-2.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
              >
                <option value="dark">Translucent Dark</option>
                <option value="contrast">High Contrast Solid</option>
                <option value="parchment">Warm Parchment</option>
              </select>
            </div>
            <div>
              <div className="text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Screen position
              </div>
              <select
                aria-label="Caption screen position"
                value={settings.position}
                onChange={(e) =>
                  onChange({
                    ...settings,
                    position: e.target.value as CaptionSettings['position'],
                  })
                }
                className="w-full min-h-[42px] px-2.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
              >
                <option value="bottom">Bottom</option>
                <option value="top">Top</option>
              </select>
            </div>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-header)] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-sm font-semibold cursor-pointer"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
};
