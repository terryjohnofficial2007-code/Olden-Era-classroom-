import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  Lock,
  PenTool,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { ChalkPage, ChalkPoint, ChalkStroke } from '../types/classroom';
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
}) => {
  const [chalkColor, setChalkColor] = useState(CHALK_COLORS[0].value);
  const [strokeWidth, setStrokeWidth] = useState(WIDTH_OPTIONS[1].value);
  const [tool, setTool] = useState<'chalk' | 'eraser'>('chalk');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const drawingPointsRef = useRef<ChalkPoint[] | null>(null);

  const activeIndex = Math.max(
    0,
    pages.findIndex((p) => p.id === activePageId),
  );
  const currentPage = pages[activeIndex] ?? pages[0];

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
      if (previewPoints && previewPoints.length > 0) {
        drawSingle(previewPoints, tool, chalkColor, strokeWidth);
      }
    },
    [tool, chalkColor, strokeWidth],
  );

  // Resize canvas cleanly & redraw on stroke updates
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || !currentPage) return;

    const syncSizeAndDraw = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(300, Math.floor(rect.width * dpr));
      const targetH = Math.max(220, Math.floor(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);
      renderStrokes(
        ctx,
        rect.width,
        rect.height,
        currentPage.strokes,
        drawingPointsRef.current,
      );
      ctx.restore();
    };

    syncSizeAndDraw();
    const observer = new ResizeObserver(syncSizeAndDraw);
    observer.observe(container);
    return () => observer.disconnect();
  }, [currentPage, renderStrokes]);

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): ChalkPoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const redrawImmediate = () => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || !currentPage) return;
    const rect = container.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    renderStrokes(
      ctx,
      rect.width,
      rect.height,
      currentPage.strokes,
      drawingPointsRef.current,
    );
    ctx.restore();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingPointsRef.current = [getNormalizedPoint(e)];
    redrawImmediate();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw || !drawingPointsRef.current) return;
    drawingPointsRef.current.push(getNormalizedPoint(e));
    redrawImmediate();
  };

  const finishStroke = () => {
    const points = drawingPointsRef.current;
    drawingPointsRef.current = null;
    if (!canDraw || !points || points.length === 0 || !currentPage) return;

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

  const handleExportPng = () => {
    if (!currentPage) return;
    playMechanicalClick('on');

    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = 1600;
    exportCanvas.height = 1000;
    const ctx = exportCanvas.getContext('2d');
    if (!ctx) return;

    // Slate chalkboard background gradient
    const grad = ctx.createLinearGradient(0, 0, 0, exportCanvas.height);
    grad.addColorStop(0, '#1B2A22');
    grad.addColorStop(1, '#16231C');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);

    // Draw strokes onto an intermediate transparent layer so eraser doesn't punch through background
    const strokeLayer = document.createElement('canvas');
    strokeLayer.width = exportCanvas.width;
    strokeLayer.height = exportCanvas.height;
    const sCtx = strokeLayer.getContext('2d');
    if (sCtx) {
      renderStrokes(sCtx, strokeLayer.width, strokeLayer.height, currentPage.strokes);
      ctx.drawImage(strokeLayer, 0, 0);
    }

    // Subtle footer watermark stamp
    ctx.fillStyle = 'rgba(244, 241, 234, 0.55)';
    ctx.font = '500 20px Georgia, serif';
    ctx.fillText(`Olden era · ${currentPage.title}`, 36, exportCanvas.height - 32);

    const url = exportCanvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = url;
    link.download = `olden-era-${currentPage.title.toLowerCase().replace(/\s+/g, '-')}.png`;
    link.click();
  };

  return (
    <div className="w-full h-full flex flex-col bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl overflow-hidden">
      {/* Chalkboard header & multi-page controls */}
      <div className="px-3 sm:px-4 py-2.5 bg-[var(--bg-header)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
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

      {/* Interactive slate canvas */}
      <div ref={containerRef} className="relative flex-1 chalkboard-surface touch-none select-none">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className={`w-full h-full block ${canDraw ? 'cursor-crosshair' : 'cursor-default'}`}
        />

        {currentPage && currentPage.strokes.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-4 text-center">
            <p className="text-sm text-[#F4F1EA]/40 font-medium">
              {canDraw
                ? 'Draw or write on the board — synced live with your class'
                : 'Viewing blackboard — drawing is currently limited by the professor'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
