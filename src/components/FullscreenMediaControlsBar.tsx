import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronUp, Maximize, Minus, Plus, RotateCcw } from 'lucide-react';
import {
  ASPECT_RATIO_OPTIONS,
  AspectRatioOption,
  DISPLAY_MODE_OPTIONS,
  DisplayFitMode,
  MAX_MEDIA_ZOOM,
  MIN_MEDIA_ZOOM,
} from '../utils/mediaViewport';
import { playMechanicalClick } from '../utils/sound';

interface FullscreenMediaControlsBarProps {
  aspectRatio: AspectRatioOption;
  onChangeAspectRatio: (ratio: AspectRatioOption) => void;
  displayMode: DisplayFitMode;
  onChangeDisplayMode: (mode: DisplayFitMode) => void;
  zoomScale: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  targetLabel?: string;
  compact?: boolean;
}

export const FullscreenMediaControlsBar: React.FC<FullscreenMediaControlsBarProps> = ({
  aspectRatio,
  onChangeAspectRatio,
  displayMode,
  onChangeDisplayMode,
  zoomScale,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  targetLabel,
  compact = false,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const activeRatioMeta =
    ASPECT_RATIO_OPTIONS.find((r) => r.id === aspectRatio) ?? ASPECT_RATIO_OPTIONS[0];
  const activeModeMeta =
    DISPLAY_MODE_OPTIONS.find((m) => m.id === displayMode) ?? DISPLAY_MODE_OPTIONS[0];

  const zoomPct = Math.round(zoomScale * 100);
  const isZoomed = zoomScale > MIN_MEDIA_ZOOM + 0.02;

  return (
    <div
      ref={containerRef}
      data-no-pan="true"
      className={`pointer-events-none fixed z-50 flex justify-center ${
        compact
          ? 'bottom-[max(0.5rem,env(safe-area-inset-bottom))] inset-x-[max(0.5rem,env(safe-area-inset-left))]'
          : 'bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-[max(0.75rem,env(safe-area-inset-left))] right-[max(0.75rem,env(safe-area-inset-right))]'
      }`}
    >
      <div className="pointer-events-auto relative max-w-full">
        {/* In-DOM Upward Aspect Ratio & Display Mode Popover (renders inside native Fullscreen safely) */}
        {menuOpen && (
          <div
            role="dialog"
            aria-label="Aspect ratio and display mode"
            className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2.5 w-[min(360px,calc(100vw-1.5rem))] max-h-[min(62dvh,420px)] overflow-y-auto lecture-scroll rounded-2xl bg-[#131417]/95 backdrop-blur-lg border border-white/15 shadow-2xl p-3.5 text-[#f3f4f6] space-y-3.5"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#e5a94e]">
                <span>Aspect Ratio</span>
                {targetLabel && (
                  <span className="text-[#9ca3af] font-normal truncate max-w-[150px]">
                    {targetLabel}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {ASPECT_RATIO_OPTIONS.map((opt) => {
                  const selected = aspectRatio === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        playMechanicalClick('on');
                        onChangeAspectRatio(opt.id);
                      }}
                      className={`min-h-[38px] px-2 rounded-xl border text-xs font-medium flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                        selected
                          ? 'bg-[#e09f3e] text-[#131417] border-[#e09f3e] font-semibold'
                          : 'bg-[#1b1d22] text-[#f3f4f6] border-white/12 hover:border-white/30'
                      }`}
                    >
                      <span>{opt.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-white/10 pt-3 space-y-2">
              <div className="text-[11px] font-semibold text-[#e5a94e]">
                Display Mode
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {DISPLAY_MODE_OPTIONS.map((mode) => {
                  const selected = displayMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => {
                        playMechanicalClick('on');
                        onChangeDisplayMode(mode.id);
                      }}
                      className={`min-h-[38px] px-2 rounded-xl border text-xs font-medium flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                        selected
                          ? 'bg-[#e09f3e] text-[#131417] border-[#e09f3e] font-semibold'
                          : 'bg-[#1b1d22] text-[#f3f4f6] border-white/12 hover:border-white/30'
                      }`}
                    >
                      {selected && <Check className="w-3 h-3 shrink-0" />}
                      <span>{mode.label}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-[#9ca3af] leading-snug">
                {activeModeMeta.description}
              </p>
            </div>
          </div>
        )}

        {/* Single-Row Responsive Control Bar (Touch & Desktop Unified) */}
        <div className="max-w-full overflow-x-auto lecture-scroll rounded-2xl bg-[#131417]/88 backdrop-blur-md border border-white/15 shadow-2xl px-2 py-1.5 flex items-center gap-1.5 sm:gap-2 text-[#f3f4f6]">
          {/* Aspect Ratio + Display Mode Selector Button */}
          <button
            type="button"
            onClick={() => {
              playMechanicalClick('on');
              setMenuOpen((v) => !v);
            }}
            aria-expanded={menuOpen}
            aria-label="Select aspect ratio and display mode"
            className={`min-h-[40px] px-2.5 sm:px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              menuOpen || aspectRatio !== 'auto' || displayMode !== 'auto'
                ? 'bg-[#e09f3e]/18 border-[#e09f3e]/55 text-[#f6efe0]'
                : 'bg-[#1b1d22]/90 border-white/12 text-[#f3f4f6] hover:border-white/30'
            }`}
          >
            <Maximize className="w-3.5 h-3.5 text-[#e5a94e] shrink-0" />
            <span>
              {activeRatioMeta.shortLabel}
              <span className="text-white/45 mx-1">·</span>
              {activeModeMeta.label}
            </span>
            <ChevronUp
              className={`w-3.5 h-3.5 text-white/70 transition-transform ${
                menuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {/* Desktop quick Fit/Fill cycle pill for faster 1-click desktop switching */}
          <div className="hidden md:flex items-center gap-1 bg-[#1b1d22] p-0.5 rounded-xl border border-white/10 shrink-0">
            {DISPLAY_MODE_OPTIONS.map((mode) => {
              const selected = displayMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    onChangeDisplayMode(mode.id);
                  }}
                  title={mode.description}
                  className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    selected
                      ? 'bg-[#e09f3e] text-[#131417] font-semibold'
                      : 'text-[#d1d5db] hover:text-white hover:bg-white/5'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>

          <div className="w-px h-6 bg-white/15 shrink-0" aria-hidden="true" />

          {/* Unified +/- Zoom Controls (operating on exact same transform state as pinch/double-tap) */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                playMechanicalClick('off');
                onZoomOut();
              }}
              disabled={!isZoomed}
              aria-label="Zoom out"
              title="Zoom out"
              className="min-w-[40px] min-h-[40px] rounded-xl bg-[#1b1d22] border border-white/12 hover:border-white/30 disabled:opacity-40 flex items-center justify-center cursor-pointer transition-colors"
            >
              <Minus className="w-4 h-4" />
            </button>

            <span
              aria-live="polite"
              aria-label={`Zoom level ${zoomPct} percent`}
              className="min-w-[46px] text-center text-xs font-mono font-semibold tabular-nums text-[#f6efe0] select-none px-1"
            >
              {zoomPct}%
            </span>

            <button
              type="button"
              onClick={() => {
                playMechanicalClick('on');
                onZoomIn();
              }}
              disabled={zoomScale >= MAX_MEDIA_ZOOM - 0.02}
              aria-label="Zoom in"
              title="Zoom in"
              className="min-w-[40px] min-h-[40px] rounded-xl bg-[#1b1d22] border border-white/12 hover:border-white/30 disabled:opacity-40 flex items-center justify-center cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>

            {isZoomed && (
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('off');
                  onResetZoom();
                }}
                aria-label="Reset zoom"
                title="Reset zoom to 100%"
                className="min-h-[40px] px-2.5 rounded-xl bg-[#e09f3e] hover:bg-[#eab354] text-[#131417] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Reset</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
