import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import {
  AspectRatioOption,
  clampPan,
  clampScale,
  computeViewportFrameSize,
  DEFAULT_DOUBLE_TAP_ZOOM,
  DEFAULT_MEDIA_TRANSFORM,
  DisplayFitMode,
  MAX_MEDIA_ZOOM,
  MediaTransformState,
  MIN_MEDIA_ZOOM,
  resolveObjectFitMode,
  sanitizeTransformForFrame,
  stepZoomTransform,
  zoomAtPoint,
} from '../utils/mediaViewport';
import { playMechanicalClick } from '../utils/sound';

interface ZoomableMediaStageProps {
  mediaKey: string;
  transform: MediaTransformState;
  onTransformChange: (next: MediaTransformState) => void;
  aspectRatio?: AspectRatioOption;
  displayMode?: DisplayFitMode;
  naturalWidth?: number | null;
  naturalHeight?: number | null;
  isPresentation?: boolean;
  enableGestures?: boolean;
  showInlineZoomControls?: boolean;
  inlineControlsClassName?: string;
  isFullscreen?: boolean;
  onFrameSizeChange?: (width: number, height: number) => void;
  className?: string;
  children: (resolved: {
    objectFit: 'contain' | 'cover';
    frameWidth: number;
    frameHeight: number;
  }) => React.ReactNode;
}

export const ZoomableMediaStage: React.FC<ZoomableMediaStageProps> = ({
  mediaKey,
  transform,
  onTransformChange,
  aspectRatio = 'auto',
  displayMode = 'auto',
  naturalWidth = null,
  naturalHeight = null,
  isPresentation = false,
  enableGestures = true,
  showInlineZoomControls = false,
  inlineControlsClassName = 'bottom-12 right-2.5',
  isFullscreen = false,
  onFrameSizeChange,
  className = '',
  children,
}) => {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const transformLayerRef = useRef<HTMLDivElement | null>(null);
  const badgeTextRef = useRef<HTMLSpanElement | null>(null);

  const [outerSize, setOuterSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [gestureActive, setGestureActive] = useState(false);

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const liveTransformRef = useRef<MediaTransformState>(transform);
  const rafRef = useRef<number | null>(null);
  const lastMediaKeyRef = useRef(mediaKey);

  const panSessionRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    didPan: boolean;
  } | null>(null);

  const pinchSessionRef = useRef<{
    lastDist: number;
    lastMidX: number;
    lastMidY: number;
    didPinch: boolean;
  } | null>(null);

  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);

  const frameSize =
    outerSize.width > 0 && outerSize.height > 0
      ? computeViewportFrameSize(
          outerSize.width,
          outerSize.height,
          aspectRatio,
          naturalWidth,
          naturalHeight,
        )
      : { width: 0, height: 0 };

  const naturalRatio =
    naturalWidth && naturalHeight && naturalWidth > 0 && naturalHeight > 0
      ? naturalWidth / naturalHeight
      : null;
  const frameRatio =
    frameSize.width > 0 && frameSize.height > 0 ? frameSize.width / frameSize.height : null;

  const objectFit = resolveObjectFitMode(
    displayMode,
    aspectRatio,
    isPresentation,
    naturalRatio,
    frameRatio,
  );

  const applyTransformToDom = useCallback((t: MediaTransformState, smooth = false) => {
    const layer = transformLayerRef.current;
    if (layer) {
      layer.style.transition = smooth ? 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)' : 'none';
      layer.style.transform = `translate3d(${t.panX}px, ${t.panY}px, 0) scale(${t.scale})`;
    }
    if (badgeTextRef.current) {
      badgeTextRef.current.textContent = `${Math.round(t.scale * 100)}%`;
    }
  }, []);

  // Keep DOM transform synced whenever prop or mediaKey updates externally (e.g., +/- buttons or tab switch)
  useEffect(() => {
    const switchedKey = lastMediaKeyRef.current !== mediaKey;
    lastMediaKeyRef.current = mediaKey;
    if (switchedKey) {
      pointersRef.current.clear();
      panSessionRef.current = null;
      pinchSessionRef.current = null;
      setGestureActive(false);
    }
    liveTransformRef.current = transform;
    applyTransformToDom(transform, !gestureActive && !switchedKey);
  }, [mediaKey, transform, gestureActive, applyTransformToDom]);

  // Measure outer box reliably on mount, orientation change, fullscreen transition, and layout shifts
  useEffect(() => {
    const outer = outerRef.current;
    if (!outer) return;

    const measure = () => {
      const rect = outer.getBoundingClientRect();
      const nextW = Math.max(0, Math.round(rect.width));
      const nextH = Math.max(0, Math.round(rect.height));
      setOuterSize((prev) =>
        prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH },
      );
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(outer);
    window.addEventListener('orientationchange', measure);
    window.visualViewport?.addEventListener('resize', measure);

    return () => {
      observer.disconnect();
      window.removeEventListener('orientationchange', measure);
      window.visualViewport?.removeEventListener('resize', measure);
    };
  }, []);

  // Report live frame dimensions & preserve zoom while recalculating pan boundaries on rotation/resize
  useEffect(() => {
    if (frameSize.width <= 0 || frameSize.height <= 0) return;
    onFrameSizeChange?.(frameSize.width, frameSize.height);

    const sanitized = sanitizeTransformForFrame(
      liveTransformRef.current,
      frameSize.width,
      frameSize.height,
    );
    if (
      Math.abs(sanitized.panX - liveTransformRef.current.panX) > 0.5 ||
      Math.abs(sanitized.panY - liveTransformRef.current.panY) > 0.5 ||
      Math.abs(sanitized.scale - liveTransformRef.current.scale) > 0.002
    ) {
      liveTransformRef.current = sanitized;
      applyTransformToDom(sanitized, false);
      onTransformChange(sanitized);
    }
  }, [frameSize.width, frameSize.height, onFrameSizeChange, onTransformChange, applyTransformToDom]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const scheduleDomApply = useCallback(
    (next: MediaTransformState) => {
      liveTransformRef.current = next;
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        applyTransformToDom(liveTransformRef.current, false);
      });
    },
    [applyTransformToDom],
  );

  const getFrameDims = () => {
    if (frameSize.width > 0 && frameSize.height > 0) {
      return frameSize;
    }
    const rect = frameRef.current?.getBoundingClientRect();
    return {
      width: Math.max(1, rect?.width ?? 320),
      height: Math.max(1, rect?.height ?? 240),
    };
  };

  const isInteractiveTarget = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(target.closest('button, select, input, textarea, a, [data-no-pan="true"]'));
  };

  const startPinchFromActivePointers = () => {
    const frame = frameRef.current;
    if (!frame || pointersRef.current.size < 2) return;
    const pts = Array.from(pointersRef.current.values());
    const rect = frame.getBoundingClientRect();
    const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
    const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
    const dist = Math.max(8, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
    pinchSessionRef.current = {
      lastDist: dist,
      lastMidX: midX,
      lastMidY: midY,
      didPinch: true,
    };
    panSessionRef.current = null;
    lastTapRef.current = null;
    setGestureActive(true);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!enableGestures || isInteractiveTarget(e.target)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      try {
        for (const pid of pointersRef.current.keys()) {
          e.currentTarget.setPointerCapture(pid);
        }
      } catch {
        // Ignore capture failure on synthetic pointers
      }
      startPinchFromActivePointers();
      return;
    }

    if (pointersRef.current.size === 1) {
      const current = liveTransformRef.current;
      panSessionRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startPanX: current.panX,
        startPanY: current.panY,
        didPan: false,
      };
      if (current.scale > MIN_MEDIA_ZOOM + 0.02) {
        setGestureActive(true);
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!enableGestures || !pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const frame = frameRef.current;
    if (!frame) return;

    if (pointersRef.current.size >= 2) {
      if (!pinchSessionRef.current) {
        startPinchFromActivePointers();
        return;
      }
      const pts = Array.from(pointersRef.current.values());
      const rect = frame.getBoundingClientRect();
      const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
      const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
      const dist = Math.max(8, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));

      const prevPinch = pinchSessionRef.current;
      const cur = liveTransformRef.current;
      const scaleRatio = dist / Math.max(8, prevPinch.lastDist);
      const nextScale = clampScale(cur.scale * scaleRatio);

      const offsetPrevX = prevPinch.lastMidX - rect.width / 2;
      const offsetPrevY = prevPinch.lastMidY - rect.height / 2;
      const offsetNewX = midX - rect.width / 2;
      const offsetNewY = midY - rect.height / 2;

      const contentX = (offsetPrevX - cur.panX) / Math.max(1, cur.scale);
      const contentY = (offsetPrevY - cur.panY) / Math.max(1, cur.scale);

      const rawPanX = offsetNewX - contentX * nextScale;
      const rawPanY = offsetNewY - contentY * nextScale;
      const clamped = clampPan(rawPanX, rawPanY, rect.width, rect.height, nextScale);

      prevPinch.lastDist = dist;
      prevPinch.lastMidX = midX;
      prevPinch.lastMidY = midY;
      prevPinch.didPinch = true;

      scheduleDomApply({
        scale: nextScale,
        panX: clamped.panX,
        panY: clamped.panY,
      });
      return;
    }

    const pan = panSessionRef.current;
    const cur = liveTransformRef.current;
    if (
      pointersRef.current.size === 1 &&
      pan &&
      pan.pointerId === e.pointerId &&
      cur.scale > MIN_MEDIA_ZOOM + 0.02
    ) {
      const dx = e.clientX - pan.startX;
      const dy = e.clientY - pan.startY;
      if (!pan.didPan && Math.hypot(dx, dy) > 4) {
        pan.didPan = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      }
      if (pan.didPan) {
        const { width, height } = getFrameDims();
        const clamped = clampPan(pan.startPanX + dx, pan.startPanY + dy, width, height, cur.scale);
        scheduleDomApply({
          scale: cur.scale,
          panX: clamped.panX,
          panY: clamped.panY,
          previousScale: cur.previousScale,
        });
      }
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const hadPointer = pointersRef.current.has(e.pointerId);
    pointersRef.current.delete(e.pointerId);
    if (!hadPointer) return;

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    // Transitioning smoothly from 2-finger pinch down to 1 remaining finger
    if (pointersRef.current.size === 1 && pinchSessionRef.current) {
      const [remainingId, remainingPt] = Array.from(pointersRef.current.entries())[0];
      pinchSessionRef.current = null;
      panSessionRef.current = {
        pointerId: remainingId,
        startX: remainingPt.x,
        startY: remainingPt.y,
        startPanX: liveTransformRef.current.panX,
        startPanY: liveTransformRef.current.panY,
        didPan: true,
      };
      onTransformChange(liveTransformRef.current);
      return;
    }

    if (pointersRef.current.size === 0) {
      const wasPan = Boolean(panSessionRef.current?.didPan);
      const wasPinch = Boolean(pinchSessionRef.current?.didPinch);
      panSessionRef.current = null;
      pinchSessionRef.current = null;
      setGestureActive(false);

      const { width, height } = getFrameDims();
      let finalTransform = sanitizeTransformForFrame(liveTransformRef.current, width, height);
      if (finalTransform.scale <= 1.04) {
        finalTransform = { ...DEFAULT_MEDIA_TRANSFORM };
      }

      // Detect clean double-tap for touch / pen pointers
      if (
        !cancelled &&
        !wasPan &&
        !wasPinch &&
        e.pointerType !== 'mouse' &&
        !isInteractiveTarget(e.target) &&
        frameRef.current
      ) {
        const now = Date.now();
        const rect = frameRef.current.getBoundingClientRect();
        const localX = e.clientX - rect.left;
        const localY = e.clientY - rect.top;
        const prevTap = lastTapRef.current;

        if (
          prevTap &&
          now - prevTap.time < 320 &&
          Math.hypot(localX - prevTap.x, localY - prevTap.y) < 34
        ) {
          lastTapRef.current = null;
          if (finalTransform.scale > 1.05) {
            finalTransform = {
              scale: 1,
              panX: 0,
              panY: 0,
              previousScale: finalTransform.scale,
            };
          } else {
            const targetScale =
              finalTransform.previousScale && finalTransform.previousScale > 1.2
                ? finalTransform.previousScale
                : DEFAULT_DOUBLE_TAP_ZOOM;
            finalTransform = zoomAtPoint(
              finalTransform,
              targetScale,
              localX,
              localY,
              rect.width,
              rect.height,
            );
          }
          liveTransformRef.current = finalTransform;
          applyTransformToDom(finalTransform, true);
          onTransformChange(finalTransform);
          return;
        }
        lastTapRef.current = { time: now, x: localX, y: localY };
      }

      liveTransformRef.current = finalTransform;
      applyTransformToDom(finalTransform, false);
      onTransformChange(finalTransform);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!enableGestures || isInteractiveTarget(e.target) || !frameRef.current) return;
    const rect = frameRef.current.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    const localY = e.clientY - rect.top;
    const cur = liveTransformRef.current;

    const next =
      cur.scale > 1.05
        ? { scale: 1, panX: 0, panY: 0, previousScale: cur.scale }
        : zoomAtPoint(
            cur,
            cur.previousScale && cur.previousScale > 1.2
              ? cur.previousScale
              : DEFAULT_DOUBLE_TAP_ZOOM,
            localX,
            localY,
            rect.width,
            rect.height,
          );
    liveTransformRef.current = next;
    applyTransformToDom(next, true);
    onTransformChange(next);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!enableGestures || !e.ctrlKey || !frameRef.current) return;
    e.preventDefault();
    const rect = frameRef.current.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    const localY = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const next = zoomAtPoint(
      liveTransformRef.current,
      liveTransformRef.current.scale * factor,
      localX,
      localY,
      rect.width,
      rect.height,
    );
    liveTransformRef.current = next;
    applyTransformToDom(next, false);
    onTransformChange(next);
  };

  const isZoomed = transform.scale > MIN_MEDIA_ZOOM + 0.02;
  const zoomPct = Math.round(transform.scale * 100);

  return (
    <div
      ref={outerRef}
      className={`w-full h-full flex items-center justify-center overflow-hidden relative select-none ${
        isFullscreen || aspectRatio !== 'auto' ? 'bg-black' : ''
      } ${className}`}
    >
      <div
        ref={frameRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishPointer(e, false)}
        onPointerCancel={(e) => finishPointer(e, true)}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
        style={
          frameSize.width > 0 && frameSize.height > 0
            ? { width: `${frameSize.width}px`, height: `${frameSize.height}px` }
            : { width: '100%', height: '100%' }
        }
        className={`relative overflow-hidden ${
          enableGestures ? 'touch-none' : ''
        } ${isZoomed ? (gestureActive ? 'cursor-grabbing' : 'cursor-grab') : ''}`}
      >
        <div
          ref={transformLayerRef}
          style={{
            transform: `translate3d(${transform.panX}px, ${transform.panY}px, 0) scale(${transform.scale})`,
            willChange: isZoomed || gestureActive ? 'transform' : 'auto',
          }}
          className="w-full h-full origin-center"
        >
          {children({
            objectFit,
            frameWidth: frameSize.width,
            frameHeight: frameSize.height,
          })}
        </div>

        {/* Inline unified +/- Zoom HUD when outside fullscreen (e.g. Spotlight stage) */}
        {showInlineZoomControls && (
          <div
            data-no-pan="true"
            className={`absolute ${inlineControlsClassName} z-20 flex items-center gap-1 px-1.5 py-1 rounded-xl bg-[var(--bg-surface)]/92 backdrop-blur-md border border-[var(--border-strong)] shadow-lg`}
          >
            <button
              type="button"
              onClick={() => {
                playMechanicalClick('off');
                const { width, height } = getFrameDims();
                onTransformChange(stepZoomTransform(transform, -0.25, width, height));
              }}
              disabled={!isZoomed}
              aria-label="Zoom out"
              title="Zoom out"
              className="min-w-[32px] min-h-[32px] rounded-lg hover:bg-[var(--bg-elevated)] disabled:opacity-35 text-[var(--text-primary)] flex items-center justify-center cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>

            <span
              ref={badgeTextRef}
              aria-label={`Zoom ${zoomPct} percent`}
              className="min-w-[40px] text-center text-[11px] font-mono font-semibold tabular-nums text-[var(--text-primary)]"
            >
              {zoomPct}%
            </span>

            <button
              type="button"
              onClick={() => {
                playMechanicalClick('on');
                const { width, height } = getFrameDims();
                onTransformChange(stepZoomTransform(transform, 0.25, width, height));
              }}
              disabled={transform.scale >= MAX_MEDIA_ZOOM - 0.02}
              aria-label="Zoom in"
              title="Zoom in"
              className="min-w-[32px] min-h-[32px] rounded-lg hover:bg-[var(--bg-elevated)] disabled:opacity-35 text-[var(--text-primary)] flex items-center justify-center cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>

            {isZoomed && (
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('off');
                  onTransformChange({ ...DEFAULT_MEDIA_TRANSFORM });
                }}
                aria-label="Reset zoom"
                title="Reset zoom"
                className="min-w-[32px] min-h-[32px] px-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
