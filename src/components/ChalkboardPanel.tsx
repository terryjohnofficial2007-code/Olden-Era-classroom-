import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  Hand,
  Lock,
  Minus,
  PenTool,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { ChalkPage, ChalkPoint, ChalkStroke } from '../types/classroom';
import {
  AspectRatioOption,
  clampPan,
  clampScale,
  computeViewportFrameSize,
  DEFAULT_DOUBLE_TAP_ZOOM,
  DEFAULT_MEDIA_TRANSFORM,
  MAX_MEDIA_ZOOM,
  MediaTransformState,
  MIN_MEDIA_ZOOM,
  sanitizeTransformForFrame,
  stepZoomTransform,
  zoomAtPoint,
} from '../utils/mediaViewport';
import { playMechanicalClick } from '../utils/sound';

interface ChalkboardPanelProps {
  selfId: string;
  canDraw?: boolean;
  pages: ChalkPage[];
  activePageId: string;
  onSelectPage: (pageId: string) => void;
  onAddPage: () => void;
  onAddStroke: (stroke: ChalkStroke) => void;
  onUndoStroke: (pageId: string) => void;
  onClearPage: (pageId: string) => void;
  isFullscreen?: boolean;
  aspectRatio?: AspectRatioOption;
  zoomTransform?: MediaTransformState;
  onZoomTransformChange?: (next: MediaTransformState) => void;
  onFrameSizeChange?: (width: number, height: number) => void;
}

const CHALK_COLORS = [
  { label: 'Chalk White', value: '#F4F1EA' },
  { label: 'Amber Gold', value: '#E8AE58' },
  { label: 'Dusty Rose', value: '#E48B7B' },
  { label: 'Sage Blue', value: '#8CC4BA' },
];

const WIDTH_OPTIONS = [
  { label: 'Fine', value: 2.5 },
  { label: 'Medium', value: 5 },
  { label: 'Broad', value: 9 },
];

export const ChalkboardPanel: React.FC<ChalkboardPanelProps> = ({
  selfId,
  canDraw = true,
  pages,
  activePageId,
  onSelectPage,
  onAddPage,
  onAddStroke,
  onUndoStroke,
  onClearPage,
  isFullscreen = false,
  aspectRatio = 'auto',
  zoomTransform,
  onZoomTransformChange,
  onFrameSizeChange,
}) => {
  const [chalkColor, setChalkColor] = useState(CHALK_COLORS[0].value);
  const [strokeWidth, setStrokeWidth] = useState(WIDTH_OPTIONS[1].value);
  const [tool, setTool] = useState<'chalk' | 'eraser' | 'pan'>('chalk');
  const [internalZoom, setInternalZoom] = useState<MediaTransformState>(DEFAULT_MEDIA_TRANSFORM);
  const [outerSize, setOuterSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  const activeZoom = zoomTransform ?? internalZoom;
  const setActiveZoom = onZoomTransformChange ?? setInternalZoom;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const outerBoardRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const transformLayerRef = useRef<HTMLDivElement | null>(null);
  const zoomTextRef = useRef<HTMLSpanElement | null>(null);

  const drawingPointsRef = useRef<ChalkPoint[] | null>(null);
  const drawingStartedAtRef = useRef<number>(0);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const liveZoomRef = useRef<MediaTransformState>(activeZoom);
  const rafRef = useRef<number | null>(null);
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

  const activeIndex = Math.max(
    0,
    pages.findIndex((p) => p.id === activePageId),
  );
  const currentPage = pages[activeIndex] ?? pages[0];

  const frameSize =
    outerSize.width > 0 && outerSize.height > 0
      ? computeViewportFrameSize(outerSize.width, outerSize.height, aspectRatio, 16, 10)
      : { width: 0, height: 0 };

  const applyZoomVisual = useCallback((t: MediaTransformState, smooth = false) => {
    const layer = transformLayerRef.current;
    if (layer) {
      layer.style.transition = smooth ? 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)' : 'none';
      layer.style.transform = `translate3d(${t.panX}px, ${t.panY}px, 0) scale(${t.scale})`;
    }
    if (zoomTextRef.current) {
      zoomTextRef.current.textContent = `${Math.round(t.scale * 100)}%`;
    }
  }, []);

  useEffect(() => {
    liveZoomRef.current = activeZoom;
    applyZoomVisual(activeZoom, false);
  }, [activeZoom, applyZoomVisual]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const scheduleZoomVisual = useCallback(
    (next: MediaTransformState) => {
      liveZoomRef.current = next;
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        applyZoomVisual(liveZoomRef.current, false);
      });
    },
    [applyZoomVisual],
  );

  // If board exits zoom cleanly and Pan tool was selected, return to Chalk
  useEffect(() => {
    if (activeZoom.scale <= MIN_MEDIA_ZOOM + 0.02 && tool === 'pan') {
      setTool('chalk');
    }
  }, [activeZoom.scale, tool]);

  // Measure outer slate area & keep pan bounds valid across orientation/screen changes
  useEffect(() => {
    const outer = outerBoardRef.current;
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

  useEffect(() => {
    if (frameSize.width <= 0 || frameSize.height <= 0) return;
    onFrameSizeChange?.(frameSize.width, frameSize.height);
    const sanitized = sanitizeTransformForFrame(
      liveZoomRef.current,
      frameSize.width,
      frameSize.height,
    );
    if (
      Math.abs(sanitized.panX - liveZoomRef.current.panX) > 0.5 ||
      Math.abs(sanitized.panY - liveZoomRef.current.panY) > 0.5 ||
      Math.abs(sanitized.scale - liveZoomRef.current.scale) > 0.002
    ) {
      liveZoomRef.current = sanitized;
      applyZoomVisual(sanitized, false);
      setActiveZoom(sanitized);
    }
  }, [frameSize.width, frameSize.height, onFrameSizeChange, setActiveZoom, applyZoomVisual]);

  const renderStrokes = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      width: number,
      height: number,
      strokes: ChalkStroke[],
      previewPoints?: ChalkPoint[] | null,
    ) => {
      ctx.clearRect(0, 0, width, height);

      const drawSingle = (
        points: ChalkPoint[],
        strokeTool: 'chalk' | 'eraser',
        color: string,
        lineWidth: number,
      ) => {
        if (points.length === 0) return;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = lineWidth;

        if (strokeTool === 'eraser') {
          ctx.globalCompositeOperation = 'destination-out';
          ctx.strokeStyle = 'rgba(0,0,0,1)';
          ctx.lineWidth = lineWidth * 3.2;
        } else {
          ctx.globalCompositeOperation = 'source-over';
          ctx.strokeStyle = color;
          ctx.shadowColor = color;
          ctx.shadowBlur = 1.2;
        }

        ctx.beginPath();
        ctx.moveTo(points[0].x * width, points[0].y * height);
        if (points.length === 1) {
          ctx.lineTo(points[0].x * width + 0.1, points[0].y * height + 0.1);
        } else {
          for (let i = 1; i < points.length; i++) {
            ctx.lineTo(points[i].x * width, points[i].y * height);
          }
        }
        ctx.stroke();
        ctx.restore();
      };

      for (const stroke of strokes) {
        drawSingle(stroke.points, stroke.tool, stroke.color, stroke.width);
      }
      if (previewPoints && previewPoints.length > 0 && tool !== 'pan') {
        drawSingle(previewPoints, tool, chalkColor, strokeWidth);
      }
    },
    [tool, chalkColor, strokeWidth],
  );

  // Resize canvas cleanly & redraw on stroke updates
  useEffect(() => {
    const canvas = canvasRef.current;
    const frame = frameRef.current;
    if (!canvas || !frame || !currentPage) return;

    const syncSizeAndDraw = () => {
      const baseW = Math.max(260, frame.clientWidth);
      const baseH = Math.max(200, frame.clientHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.floor(baseW * dpr);
      const targetH = Math.floor(baseH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);
      renderStrokes(ctx, baseW, baseH, currentPage.strokes, drawingPointsRef.current);
      ctx.restore();
    };

    syncSizeAndDraw();
    const observer = new ResizeObserver(syncSizeAndDraw);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [currentPage, renderStrokes, frameSize.width, frameSize.height]);

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): ChalkPoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / Math.max(1, rect.height)));
    return { x, y };
  };

  const redrawImmediate = () => {
    const canvas = canvasRef.current;
    const frame = frameRef.current;
    if (!canvas || !frame || !currentPage) return;
    const baseW = Math.max(260, frame.clientWidth);
    const baseH = Math.max(200, frame.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    renderStrokes(ctx, baseW, baseH, currentPage.strokes, drawingPointsRef.current);
    ctx.restore();
  };

  const getBoardDims = () => {
    const frame = frameRef.current;
    return {
      width: Math.max(1, frame?.clientWidth ?? 320),
      height: Math.max(1, frame?.clientHeight ?? 240),
    };
  };

  const startPinchFromPointers = () => {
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
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // 2 fingers always switch cleanly to pinch-zoom & pan without leaving accidental strokes
    if (pointersRef.current.size >= 2) {
      if (
        drawingPointsRef.current &&
        (drawingPointsRef.current.length <= 4 || Date.now() - drawingStartedAtRef.current < 160)
      ) {
        drawingPointsRef.current = null;
        redrawImmediate();
      }
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      startPinchFromPointers();
      return;
    }

    const usePanGesture = !canDraw || tool === 'pan';
    if (usePanGesture) {
      panSessionRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startPanX: liveZoomRef.current.panX,
        startPanY: liveZoomRef.current.panY,
        didPan: false,
      };
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    drawingStartedAtRef.current = Date.now();
    drawingPointsRef.current = [getNormalizedPoint(e)];
    redrawImmediate();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    const frame = frameRef.current;
    if (pointersRef.current.size >= 2 && frame) {
      if (!pinchSessionRef.current) {
        startPinchFromPointers();
        return;
      }
      const pts = Array.from(pointersRef.current.values());
      const rect = frame.getBoundingClientRect();
      const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
      const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
      const dist = Math.max(8, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));

      const prevPinch = pinchSessionRef.current;
      const cur = liveZoomRef.current;
      const nextScale = clampScale(cur.scale * (dist / Math.max(8, prevPinch.lastDist)));

      const offsetPrevX = prevPinch.lastMidX - rect.width / 2;
      const offsetPrevY = prevPinch.lastMidY - rect.height / 2;
      const offsetNewX = midX - rect.width / 2;
      const offsetNewY = midY - rect.height / 2;

      const contentX = (offsetPrevX - cur.panX) / Math.max(1, cur.scale);
      const contentY = (offsetPrevY - cur.panY) / Math.max(1, cur.scale);

      const clamped = clampPan(
        offsetNewX - contentX * nextScale,
        offsetNewY - contentY * nextScale,
        rect.width,
        rect.height,
        nextScale,
      );

      prevPinch.lastDist = dist;
      prevPinch.lastMidX = midX;
      prevPinch.lastMidY = midY;
      prevPinch.didPinch = true;

      scheduleZoomVisual({
        scale: nextScale,
        panX: clamped.panX,
        panY: clamped.panY,
      });
      return;
    }

    const pan = panSessionRef.current;
    const cur = liveZoomRef.current;
    if (
      (!canDraw || tool === 'pan') &&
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
        const { width, height } = getBoardDims();
        const clamped = clampPan(pan.startPanX + dx, pan.startPanY + dy, width, height, cur.scale);
        scheduleZoomVisual({
          scale: cur.scale,
          panX: clamped.panX,
          panY: clamped.panY,
          previousScale: cur.previousScale,
        });
      }
      return;
    }

    if (!canDraw || tool === 'pan' || !drawingPointsRef.current) return;
    drawingPointsRef.current.push(getNormalizedPoint(e));
    redrawImmediate();
  };

  const finishPointer = (e: React.PointerEvent<HTMLCanvasElement>, cancelled = false) => {
    pointersRef.current.delete(e.pointerId);

    if (pointersRef.current.size === 1 && pinchSessionRef.current) {
      const [remainingId, remainingPt] = Array.from(pointersRef.current.entries())[0];
      pinchSessionRef.current = null;
      panSessionRef.current = {
        pointerId: remainingId,
        startX: remainingPt.x,
        startY: remainingPt.y,
        startPanX: liveZoomRef.current.panX,
        startPanY: liveZoomRef.current.panY,
        didPan: true,
      };
      setActiveZoom(liveZoomRef.current);
      return;
    }

    if (pointersRef.current.size === 0 && (pinchSessionRef.current || panSessionRef.current)) {
      const wasPan = Boolean(panSessionRef.current?.didPan);
      const wasPinch = Boolean(pinchSessionRef.current?.didPinch);
      panSessionRef.current = null;
      pinchSessionRef.current = null;

      const { width, height } = getBoardDims();
      let finalZoom = sanitizeTransformForFrame(liveZoomRef.current, width, height);
      if (finalZoom.scale <= 1.04) {
        finalZoom = { ...DEFAULT_MEDIA_TRANSFORM };
      }

      // View-only double-tap / pan mode double-tap toggles 2.2x / 1x
      if (!cancelled && !wasPan && !wasPinch && e.pointerType !== 'mouse' && frameRef.current) {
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
          finalZoom =
            finalZoom.scale > 1.05
              ? { scale: 1, panX: 0, panY: 0, previousScale: finalZoom.scale }
              : zoomAtPoint(
                  finalZoom,
                  finalZoom.previousScale && finalZoom.previousScale > 1.2
                    ? finalZoom.previousScale
                    : DEFAULT_DOUBLE_TAP_ZOOM,
                  localX,
                  localY,
                  rect.width,
                  rect.height,
                );
          liveZoomRef.current = finalZoom;
          applyZoomVisual(finalZoom, true);
          setActiveZoom(finalZoom);
          return;
        }
        lastTapRef.current = { time: now, x: localX, y: localY };
      }

      liveZoomRef.current = finalZoom;
      applyZoomVisual(finalZoom, false);
      setActiveZoom(finalZoom);
    }

    const points = drawingPointsRef.current;
    drawingPointsRef.current = null;
    if (!canDraw || tool === 'pan' || !points || points.length === 0 || !currentPage) return;

    const stroke: ChalkStroke = {
      id: `${selfId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      pageId: currentPage.id,
      senderId: selfId,
      color: chalkColor,
      width: strokeWidth,
      tool,
      points,
      timestamp: Date.now(),
    };
    onAddStroke(stroke);
  };

  const handleBoardWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey || !frameRef.current) return;
    e.preventDefault();
    const rect = frameRef.current.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    const localY = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const next = zoomAtPoint(
      liveZoomRef.current,
      liveZoomRef.current.scale * factor,
      localX,
      localY,
      rect.width,
      rect.height,
    );
    liveZoomRef.current = next;
    applyZoomVisual(next, false);
    setActiveZoom(next);
  };

  const handleExportPng = () => {
    if (!currentPage) return;
    playMechanicalClick('on');

    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = 1600;
    exportCanvas.height = 1000;
    const ctx = exportCanvas.getContext('2d');
    if (!ctx) return;

    const grad = ctx.createLinearGradient(0, 0, 0, exportCanvas.height);
    grad.addColorStop(0, '#1B2A22');
    grad.addColorStop(1, '#16231C');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);

    const strokeLayer = document.createElement('canvas');
    strokeLayer.width = exportCanvas.width;
    strokeLayer.height = exportCanvas.height;
    const sCtx = strokeLayer.getContext('2d');
    if (sCtx) {
      renderStrokes(sCtx, strokeLayer.width, strokeLayer.height, currentPage.strokes);
      ctx.drawImage(strokeLayer, 0, 0);
    }

    ctx.fillStyle = 'rgba(244, 241, 234, 0.55)';
    ctx.font = '500 20px Georgia, serif';
    ctx.fillText(`Olden era · ${currentPage.title}`, 36, exportCanvas.height - 32);

    const url = exportCanvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = url;
    link.download = `olden-era-${currentPage.title.toLowerCase().replace(/\s+/g, '-')}.png`;
    link.click();
  };

  const isZoomed = activeZoom.scale > MIN_MEDIA_ZOOM + 0.02;
  const zoomPct = Math.round(activeZoom.scale * 100);

  return (
    <div
      className={`w-full h-full flex flex-col bg-[var(--bg-surface)] overflow-hidden ${
        isFullscreen ? 'rounded-none border-0' : 'border border-[var(--border-strong)] rounded-2xl'
      }`}
    >
      {/* Chalkboard header & multi-page + zoom controls (safe right pad when fullscreen HUD floats at top-right) */}
      <div
        className={`px-3 sm:px-4 py-2.5 bg-[var(--bg-header)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 shrink-0 ${
          isFullscreen ? 'pr-32 sm:pr-40 pt-[max(0.625rem,env(safe-area-inset-top))]' : ''
        }`}
      >
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              if (activeIndex > 0) {
                playMechanicalClick('on');
                onSelectPage(pages[activeIndex - 1].id);
              }
            }}
            disabled={activeIndex <= 0}
            aria-label="Previous lesson page"
            className="min-w-[36px] min-h-[36px] rounded-lg border border-[var(--border-strong)] flex items-center justify-center text-[var(--text-primary)] disabled:opacity-35 hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-xs font-mono tabular-nums text-[var(--text-primary)] px-1.5 whitespace-nowrap">
            Page {activeIndex + 1} / {pages.length}
          </span>
          <button
            type="button"
            onClick={() => {
              if (activeIndex < pages.length - 1) {
                playMechanicalClick('on');
                onSelectPage(pages[activeIndex + 1].id);
              }
            }}
            disabled={activeIndex >= pages.length - 1}
            aria-label="Next lesson page"
            className="min-w-[36px] min-h-[36px] rounded-lg border border-[var(--border-strong)] flex items-center justify-center text-[var(--text-primary)] disabled:opacity-35 hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          {canDraw && (
            <button
              type="button"
              onClick={() => {
                playMechanicalClick('on');
                onAddPage();
              }}
              className="min-h-[36px] px-2.5 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent)]/35 text-[var(--accent-text)] hover:opacity-90 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Page</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {canDraw ? (
            <>
              {/* Colors */}
              <div className="flex items-center gap-1 mr-1">
                {CHALK_COLORS.map((swatch) => {
                  const selected = tool === 'chalk' && chalkColor === swatch.value;
                  return (
                    <button
                      key={swatch.value}
                      type="button"
                      title={swatch.label}
                      aria-label={swatch.label}
                      onClick={() => {
                        playMechanicalClick('on');
                        setTool('chalk');
                        setChalkColor(swatch.value);
                      }}
                      className={`w-7 h-7 rounded-full border-2 transition-transform cursor-pointer ${
                        selected
                          ? 'border-[var(--accent)] scale-110'
                          : 'border-black/15 opacity-85 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: swatch.value }}
                    />
                  );
                })}
              </div>

              {/* Brush width */}
              <div className="hidden sm:flex items-center gap-1 bg-[var(--bg-recessed)] p-0.5 rounded-lg border border-[var(--border-strong)]">
                {WIDTH_OPTIONS.map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => {
                      playMechanicalClick('on');
                      setStrokeWidth(opt.value);
                    }}
                    className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
                      strokeWidth === opt.value
                        ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  setTool(tool === 'eraser' ? 'chalk' : 'eraser');
                }}
                aria-label={tool === 'eraser' ? 'Switch to chalk' : 'Switch to eraser'}
                className={`min-h-[36px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  tool === 'eraser'
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
                    : 'border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                {tool === 'eraser' ? <PenTool className="w-3.5 h-3.5" /> : <Eraser className="w-3.5 h-3.5" />}
                <span className="hidden md:inline">{tool === 'eraser' ? 'Chalk' : 'Eraser'}</span>
              </button>

              {isZoomed && (
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    setTool((t) => (t === 'pan' ? 'chalk' : 'pan'));
                  }}
                  aria-label={tool === 'pan' ? 'Return to chalk' : 'Pan zoomed board'}
                  className={`min-h-[36px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                    tool === 'pan'
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)] font-semibold'
                      : 'border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                  }`}
                >
                  <Hand className="w-3.5 h-3.5" />
                  <span>{tool === 'pan' ? 'Drawing Off' : 'Pan'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (!currentPage) return;
                  playMechanicalClick('off');
                  onUndoStroke(currentPage.id);
                }}
                aria-label="Undo last stroke"
                className="min-w-[36px] min-h-[36px] px-2 rounded-lg border border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] inline-flex items-center justify-center cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!currentPage) return;
                  playMechanicalClick('off');
                  onClearPage(currentPage.id);
                }}
                aria-label="Clear chalkboard page"
                className="min-w-[36px] min-h-[36px] px-2 rounded-lg border border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--danger-soft)] hover:border-[var(--danger)]/45 inline-flex items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          ) : (
            <span className="px-2.5 py-1 rounded-lg bg-[var(--bg-recessed)] border border-[var(--border-strong)] text-[11px] font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5">
              <Lock className="w-3 h-3 text-[var(--accent-text)]" />
              <span>View Only</span>
            </span>
          )}

          {/* Unified Blackboard Zoom +/- Controls (shown outside fullscreen when fullscreen bar is not active) */}
          {!isFullscreen && (
            <div className="flex items-center gap-0.5 bg-[var(--bg-recessed)] border border-[var(--border-strong)] rounded-lg px-1 py-0.5">
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('off');
                  const { width, height } = getBoardDims();
                  setActiveZoom(stepZoomTransform(activeZoom, -0.25, width, height));
                }}
                disabled={!isZoomed}
                aria-label="Zoom out blackboard"
                className="min-w-[30px] min-h-[30px] rounded flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-35 cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span
                ref={zoomTextRef}
                className="min-w-[38px] text-center text-[11px] font-mono font-semibold tabular-nums text-[var(--text-primary)]"
              >
                {zoomPct}%
              </span>
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  const { width, height } = getBoardDims();
                  setActiveZoom(stepZoomTransform(activeZoom, 0.25, width, height));
                }}
                disabled={activeZoom.scale >= MAX_MEDIA_ZOOM - 0.02}
                aria-label="Zoom in blackboard"
                className="min-w-[30px] min-h-[30px] rounded flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-35 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              {isZoomed && (
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('off');
                    setActiveZoom({ ...DEFAULT_MEDIA_TRANSFORM });
                  }}
                  aria-label="Reset blackboard zoom"
                  className="px-1.5 py-0.5 rounded bg-[var(--accent)] text-[var(--accent-contrast)] text-[10px] font-semibold cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handleExportPng}
            className="min-h-[36px] px-2.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export PNG</span>
          </button>
        </div>
      </div>

      {/* Interactive slate canvas with pinch-to-zoom & pan */}
      <div
        ref={outerBoardRef}
        onWheel={handleBoardWheel}
        className={`relative flex-1 min-h-0 flex items-center justify-center overflow-hidden touch-none select-none ${
          aspectRatio !== 'auto' ? 'bg-black' : 'chalkboard-surface'
        }`}
      >
        <div
          ref={frameRef}
          style={
            frameSize.width > 0 && frameSize.height > 0
              ? { width: `${frameSize.width}px`, height: `${frameSize.height}px` }
              : { width: '100%', height: '100%' }
          }
          className="relative overflow-hidden chalkboard-surface"
        >
          <div
            ref={transformLayerRef}
            style={{
              transform: `translate3d(${activeZoom.panX}px, ${activeZoom.panY}px, 0) scale(${activeZoom.scale})`,
              willChange: isZoomed ? 'transform' : 'auto',
            }}
            className="w-full h-full origin-center"
          >
            <canvas
              ref={canvasRef}
              data-blackboard-canvas="true"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={(e) => finishPointer(e, false)}
              onPointerCancel={(e) => finishPointer(e, true)}
              className={`w-full h-full block ${
                !canDraw || tool === 'pan'
                  ? isZoomed
                    ? 'cursor-grab'
                    : 'cursor-default'
                  : 'cursor-crosshair'
              }`}
            />
          </div>

          {currentPage && currentPage.strokes.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-4 text-center">
              <p className="text-sm text-[#F4F1EA]/40 font-medium">
                {canDraw
                  ? 'Draw or write on the board. Pinch with 2 fingers to zoom & pan'
                  : 'Viewing blackboard. Pinch or double-tap to zoom in'}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
