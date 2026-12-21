import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Minus,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import {
  buildContextGreeting,
  getSuggestedPromptsForContext,
  getVelvetSurfaceSubtitle,
  matchLocalVelvetAnswer,
  VelvetActionId,
  VelvetQuickAction,
} from '../data/platformDocs';
import { AssistantScreenContext } from '../types/classroom';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { playMechanicalClick } from '../utils/sound';

interface VelvetMessage {
  id: string;
  sender: 'user' | 'velvet';
  text: string;
  source?: 'guide' | 'ai';
  actions?: VelvetQuickAction[];
}

interface AskVelvetWidgetProps {
  context: AssistantScreenContext;
  onTriggerAction?: (actionId: VelvetActionId) => void;
  externalOpen?: boolean;
  onExternalOpenChange?: (open: boolean) => void;
  dockSafe?: boolean;
  hideTriggerOnMobile?: boolean;
}

interface ViewportMetrics {
  width: number;
  height: number;
  keyboardOpen: boolean;
  isCompactLandscape: boolean;
  deviceClass: 'mobile' | 'tablet' | 'desktop';
}

interface TriggerPosRatio {
  xPct: number;
  yPct: number;
}

const VELVET_TRIGGER_POS_KEY = 'olden-era-velvet-trigger-pos';
const VELVET_TRIGGER_SIZE = 44;
const VELVET_EDGE_MARGIN = 8;
const VELVET_DRAG_THRESHOLD_PX = 6;

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function loadSavedTriggerPos(): TriggerPosRatio | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(VELVET_TRIGGER_POS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TriggerPosRatio>;
    if (
      typeof parsed.xPct === 'number' &&
      Number.isFinite(parsed.xPct) &&
      typeof parsed.yPct === 'number' &&
      Number.isFinite(parsed.yPct)
    ) {
      return {
        xPct: clampNumber(parsed.xPct, 0, 1),
        yPct: clampNumber(parsed.yPct, 0, 1),
      };
    }
  } catch {
    // Ignore storage issues
  }
  return null;
}

function readViewportMetrics(): ViewportMetrics {
  if (typeof window === 'undefined') {
    return {
      width: 1280,
      height: 800,
      keyboardOpen: false,
      isCompactLandscape: false,
      deviceClass: 'desktop',
    };
  }
  const vv = window.visualViewport;
  const width = Math.round(vv?.width ?? window.innerWidth);
  const height = Math.round(vv?.height ?? window.innerHeight);
  const keyboardOpen = Boolean(vv && window.innerHeight - vv.height > 120);
  const isCompactLandscape = height < 520 && width > height;
  const deviceClass: 'mobile' | 'tablet' | 'desktop' =
    width < 640 ? 'mobile' : width < 1024 ? 'tablet' : 'desktop';

  return {
    width,
    height,
    keyboardOpen,
    isCompactLandscape,
    deviceClass,
  };
}

/**
 * Safely collects visible, non-PII UI landmark labels (buttons, headings, dialogs)
 * so Ask Velvet continuously understands new or changed controls on the active screen
 * without ever reading chat threads, DMs, inputs, or personal data.
 */
function scanVisibleInterfaceControls(): string[] {
  if (typeof document === 'undefined') return [];
  const seen = new Set<string>();
  const labels: string[] = [];
  const selectors =
    'header button, main h1, main h2, main button, [role="dialog"] h2, [role="dialog"] h3, [role="dialog"] button';
  const nodes = document.querySelectorAll(selectors);

  for (const el of nodes) {
    if (!(el instanceof HTMLElement)) continue;
    // Strictly skip Ask Velvet's own panel, chat/roster scroll regions, and form inputs
    if (el.closest('[data-velvet-root="true"], .lecture-scroll')) continue;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;

    const rawLabel = (
      el.getAttribute('aria-label') ||
      el.innerText ||
      el.textContent ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim();

    if (
      rawLabel.length < 2 ||
      rawLabel.length > 42 ||
      rawLabel.includes('@') ||
      /^\d[\d\s:/.-]*$/.test(rawLabel)
    ) {
      continue;
    }

    const key = rawLabel.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      labels.push(rawLabel);
      if (labels.length >= 20) break;
    }
  }
  return labels;
}

/**
 * Safely renders Velvet's lightweight bold/code formatting into React nodes
 * without ever injecting raw HTML.
 */
function renderFormattedInline(line: string, keyPrefix: string): React.ReactNode[] {
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return (
        <strong key={`${keyPrefix}-b-${idx}`} className="font-semibold">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code
          key={`${keyPrefix}-c-${idx}`}
          className="px-1 py-0.5 rounded bg-[var(--velvet-code-bg)] font-mono text-[11px]"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={`${keyPrefix}-t-${idx}`}>{token}</React.Fragment>;
  });
}

function renderFormattedMessage(text: string): React.ReactNode {
  const lines = text.split('\n');
  return lines.map((line, idx) => (
    <React.Fragment key={`ln-${idx}`}>
      {renderFormattedInline(line, `ln-${idx}`)}
      {idx < lines.length - 1 && <br />}
    </React.Fragment>
  ));
}

export const AskVelvetWidget: React.FC<AskVelvetWidgetProps> = ({
  context,
  onTriggerAction,
  externalOpen,
  onExternalOpenChange,
  dockSafe = false,
  hideTriggerOnMobile = false,
}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = externalOpen !== undefined ? externalOpen : internalOpen;
  const setOpen = (next: boolean) => {
    setInternalOpen(next);
    onExternalOpenChange?.(next);
  };

  const [viewport, setViewport] = useState<ViewportMetrics>(readViewportMetrics);
  const isOnline = useOnlineStatus();
  const { isInstalled: pwaInstalled } = usePWAInstall();
  const [liveControls, setLiveControls] = useState<string[]>([]);
  const [appTheme, setAppTheme] = useState<'dark' | 'light'>(() =>
    typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light'
      ? 'light'
      : 'dark',
  );
  const invertedPanelTheme: 'dark' | 'light' = appTheme === 'light' ? 'dark' : 'light';

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const readTheme = () => {
      setAppTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
    };
    readTheme();
    const observer = new MutationObserver(readTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const update = () => setViewport(readViewportMetrics());
    update();
    window.addEventListener('resize', update);
    window.visualViewport?.addEventListener('resize', update);
    return () => {
      window.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('resize', update);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    let timer: number | null = null;

    const refreshControls = () => {
      const next = scanVisibleInterfaceControls();
      setLiveControls((prev) => {
        if (prev.length === next.length && prev.every((v, idx) => v === next[idx])) {
          return prev;
        }
        return next;
      });
    };

    const scheduleRefresh = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(refreshControls, 450);
    };

    refreshControls();
    const observer = new MutationObserver(scheduleRefresh);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-selected', 'aria-expanded', 'data-theme'],
    });

    return () => {
      observer.disconnect();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [context.view, context.activeSurface, isOpen]);

  const enrichedContext = useMemo<AssistantScreenContext>(
    () => ({
      ...context,
      deviceClass: context.deviceClass ?? viewport.deviceClass,
      pwaInstalled: context.pwaInstalled ?? pwaInstalled,
      isOnline: context.isOnline ?? isOnline,
      liveControls,
    }),
    [context, viewport.deviceClass, pwaInstalled, isOnline, liveControls],
  );

  const [messages, setMessages] = useState<VelvetMessage[]>(() => [
    {
      id: 'velvet-welcome',
      sender: 'velvet',
      text: buildContextGreeting(enrichedContext),
      source: 'guide',
    },
  ]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(false);
  const [savedTriggerPos, setSavedTriggerPos] = useState<TriggerPosRatio | null>(
    loadSavedTriggerPos,
  );
  const [dragPixelPos, setDragPixelPos] = useState<{ left: number; top: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const suppressClickRef = useRef(false);
  const dragSessionRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startLeft: number;
    startTop: number;
    moved: boolean;
  } | null>(null);

  // Refresh greeting live when user switches screens or modals BEFORE asking a custom question
  useEffect(() => {
    setMessages((prev) => {
      if (prev.length === 1 && prev[0]?.id === 'velvet-welcome') {
        const nextText = buildContextGreeting(enrichedContext);
        if (prev[0].text === nextText) return prev;
        return [{ ...prev[0], text: nextText }];
      }
      return prev;
    });
  }, [enrichedContext]);

  useEffect(() => {
    if (isOpen) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  const askQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || loading) return;

    playMechanicalClick('on');
    const userMsg: VelvetMessage = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setDraft('');

    // Fast grounded local retrieval for core Olden Era documentation & live diagnostics
    const localMatch = matchLocalVelvetAnswer(trimmed, enrichedContext);
    if (localMatch) {
      setMessages((prev) => [
        ...prev,
        {
          id: `v-${Date.now()}`,
          sender: 'velvet',
          text: localMatch.answer,
          source: 'guide',
          actions: localMatch.actions,
        },
      ]);
      return;
    }

    setLoading(true);
    try {
      const historyPayload = messages.slice(-6).map((m) => ({
        role: m.sender === 'user' ? 'user' : 'model',
        text: m.text,
      }));
      const res = await fetch('/api/velvet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          history: historyPayload,
          context: enrichedContext,
        }),
      });

      const data = (await res.json()) as {
        reply?: string;
        actions?: VelvetQuickAction[];
        source?: 'ai' | 'guide';
        error?: string;
      };

      if (res.ok && data.reply) {
        setMessages((prev) => [
          ...prev,
          {
            id: `v-${Date.now()}`,
            sender: 'velvet',
            text: data.reply!,
            actions: data.actions,
            source: data.source ?? 'ai',
          },
        ]);
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `v-${Date.now()}`,
          sender: 'velvet',
          text:
            data.error ||
            'Ask Velvet AI could not complete that request right now. Please try again shortly.',
          source: 'guide',
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `v-${Date.now()}`,
          sender: 'velvet',
          text: 'Could not reach the Velvet AI service right now (check your connection). Built-in Olden Era guides remain available offline.',
          source: 'guide',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const resetConversation = () => {
    playMechanicalClick('off');
    setMessages([
      {
        id: 'velvet-welcome',
        sender: 'velvet',
        text: buildContextGreeting(enrichedContext),
        source: 'guide',
      },
    ]);
    setDraft('');
  };

  const quickPrompts = useMemo(
    () => getSuggestedPromptsForContext(enrichedContext),
    [enrichedContext],
  );
  const surfaceSubtitle = useMemo(
    () => getVelvetSurfaceSubtitle(enrichedContext),
    [enrichedContext],
  );

  // Reserve room for top-right cluster inside classroom & virtual keyboard on mobile
  const bottomReservePx = viewport.keyboardOpen ? 10 : dockSafe ? (viewport.width < 640 ? 74 : 82) : 16;
  const topReservePx = enrichedContext.view === 'classroom' ? 62 : 16;
  const adaptiveMaxHeightPx = Math.max(
    230,
    Math.min(
      viewport.deviceClass === 'desktop' ? 590 : viewport.deviceClass === 'tablet' ? 520 : 500,
      viewport.height - bottomReservePx - topReservePx,
    ),
  );

  const hasUserMessages = messages.some((m) => m.sender === 'user');

  const maxTriggerLeft = Math.max(
    VELVET_EDGE_MARGIN,
    viewport.width - VELVET_TRIGGER_SIZE - VELVET_EDGE_MARGIN,
  );
  const maxTriggerTop = Math.max(
    VELVET_EDGE_MARGIN,
    viewport.height - VELVET_TRIGGER_SIZE - VELVET_EDGE_MARGIN,
  );
  const triggerSpanX = Math.max(0, maxTriggerLeft - VELVET_EDGE_MARGIN);
  const triggerSpanY = Math.max(0, maxTriggerTop - VELVET_EDGE_MARGIN);

  const defaultRightGap = viewport.width < 640 ? 12 : 20;
  const defaultBottomGap = dockSafe
    ? viewport.width < 640
      ? 74
      : 80
    : viewport.width < 640
    ? 16
    : 20;
  const defaultLeft = clampNumber(
    viewport.width - VELVET_TRIGGER_SIZE - defaultRightGap,
    VELVET_EDGE_MARGIN,
    maxTriggerLeft,
  );
  const defaultTop = clampNumber(
    viewport.height - VELVET_TRIGGER_SIZE - defaultBottomGap,
    VELVET_EDGE_MARGIN,
    maxTriggerTop,
  );

  const triggerPos = dragPixelPos
    ? {
        left: clampNumber(dragPixelPos.left, VELVET_EDGE_MARGIN, maxTriggerLeft),
        top: clampNumber(dragPixelPos.top, VELVET_EDGE_MARGIN, maxTriggerTop),
      }
    : savedTriggerPos
    ? {
        left: Math.round(VELVET_EDGE_MARGIN + savedTriggerPos.xPct * triggerSpanX),
        top: Math.round(VELVET_EDGE_MARGIN + savedTriggerPos.yPct * triggerSpanY),
      }
    : { left: defaultLeft, top: defaultTop };

  const handleTriggerPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    suppressClickRef.current = false;
    dragSessionRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startLeft: triggerPos.left,
      startTop: triggerPos.top,
      moved: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore environments without pointer capture
    }
  };

  const handleTriggerPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const activeDrag = dragSessionRef.current;
    if (!activeDrag || activeDrag.pointerId !== e.pointerId) return;
    const dx = e.clientX - activeDrag.startClientX;
    const dy = e.clientY - activeDrag.startClientY;
    if (!activeDrag.moved && Math.hypot(dx, dy) > VELVET_DRAG_THRESHOLD_PX) {
      activeDrag.moved = true;
      setIsDragging(true);
    }
    if (activeDrag.moved) {
      setDragPixelPos({
        left: clampNumber(activeDrag.startLeft + dx, VELVET_EDGE_MARGIN, maxTriggerLeft),
        top: clampNumber(activeDrag.startTop + dy, VELVET_EDGE_MARGIN, maxTriggerTop),
      });
    }
  };

  const finishTriggerDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const activeDrag = dragSessionRef.current;
    if (!activeDrag || activeDrag.pointerId !== e.pointerId) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    if (activeDrag.moved) {
      const dx = e.clientX - activeDrag.startClientX;
      const dy = e.clientY - activeDrag.startClientY;
      const finalLeft = clampNumber(
        activeDrag.startLeft + dx,
        VELVET_EDGE_MARGIN,
        maxTriggerLeft,
      );
      const finalTop = clampNumber(
        activeDrag.startTop + dy,
        VELVET_EDGE_MARGIN,
        maxTriggerTop,
      );
      const nextRatio: TriggerPosRatio = {
        xPct: triggerSpanX > 0 ? clampNumber((finalLeft - VELVET_EDGE_MARGIN) / triggerSpanX, 0, 1) : 1,
        yPct: triggerSpanY > 0 ? clampNumber((finalTop - VELVET_EDGE_MARGIN) / triggerSpanY, 0, 1) : 1,
      };
      setSavedTriggerPos(nextRatio);
      try {
        window.localStorage.setItem(VELVET_TRIGGER_POS_KEY, JSON.stringify(nextRatio));
      } catch {
        // Ignore storage write errors
      }
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 80);
    }

    dragSessionRef.current = null;
    setIsDragging(false);
    setDragPixelPos(null);
  };

  const panelWidthPx =
    viewport.width >= 1024
      ? 430
      : viewport.width >= 640
      ? Math.min(400, viewport.width - 20)
      : Math.min(430, viewport.width - 20);
  const triggerCenterX = triggerPos.left + VELVET_TRIGGER_SIZE / 2;
  const preferredPanelLeft =
    triggerCenterX < viewport.width / 2
      ? triggerPos.left
      : triggerPos.left + VELVET_TRIGGER_SIZE - panelWidthPx;
  const clampedPanelLeft = clampNumber(
    preferredPanelLeft,
    10,
    Math.max(10, viewport.width - panelWidthPx - 10),
  );
  const openPanelStyle: React.CSSProperties =
    viewport.width >= 640 || viewport.isCompactLandscape
      ? {
          maxHeight: `${adaptiveMaxHeightPx}px`,
          bottom: `${bottomReservePx}px`,
          left: `${clampedPanelLeft}px`,
          width: `${panelWidthPx}px`,
        }
      : {
          maxHeight: `${adaptiveMaxHeightPx}px`,
          bottom: `${bottomReservePx}px`,
        };

  return (
    <>
      {!isOpen && (
        <button
          type="button"
          onPointerDown={handleTriggerPointerDown}
          onPointerMove={handleTriggerPointerMove}
          onPointerUp={finishTriggerDrag}
          onPointerCancel={finishTriggerDrag}
          onClick={() => {
            if (suppressClickRef.current) {
              suppressClickRef.current = false;
              return;
            }
            playMechanicalClick('on');
            setOpen(true);
          }}
          style={{
            left: `${triggerPos.left}px`,
            top: `${triggerPos.top}px`,
            width: `${VELVET_TRIGGER_SIZE}px`,
            height: `${VELVET_TRIGGER_SIZE}px`,
          }}
          aria-label="Ask Velvet assistant (drag to move)"
          title="Ask Velvet · Drag anywhere on screen"
          className={`fixed z-40 rounded-full bg-[var(--academy-burgundy)] hover:opacity-95 text-[#f6efe0] border border-[var(--academy-gold)]/60 shadow-xl items-center justify-center touch-none select-none ${
            isDragging
              ? 'cursor-grabbing scale-105 shadow-2xl'
              : 'cursor-grab transition-transform active:scale-95'
          } ${hideTriggerOnMobile ? 'hidden sm:inline-flex' : 'inline-flex'}`}
        >
          <Sparkles className="w-5 h-5 text-[#d9a74a] shrink-0 pointer-events-none" />
        </button>
      )}

      {isOpen && (
        <section
          data-velvet-root="true"
          data-velvet-theme={invertedPanelTheme}
          aria-label="Ask Velvet assistant"
          style={openPanelStyle}
          className={`fixed z-50 flex flex-col bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded-2xl shadow-2xl overflow-hidden ${
            viewport.width < 640 && !viewport.isCompactLandscape ? 'inset-x-2.5' : ''
          }`}
        >
          {/* Vintage Burgundy & Antique Gold Header */}
          <div
            className={`px-3.5 sm:px-4 ${
              viewport.isCompactLandscape ? 'py-2' : 'py-3'
            } bg-[var(--academy-surface)] text-[var(--academy-ink)] border-b border-[var(--academy-border)] flex items-center justify-between gap-2 shrink-0`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-[var(--academy-gold)] shrink-0" />
              <div className="min-w-0">
                <h2
                  className="text-sm font-semibold leading-tight"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Ask Velvet
                </h2>
                <p className="text-[11px] text-[var(--academy-ink-muted)] truncate">
                  {surfaceSubtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {hasUserMessages && (
                <button
                  type="button"
                  onClick={resetConversation}
                  aria-label="Start new Ask Velvet conversation"
                  title="Reset thread"
                  className="min-w-[34px] min-h-[34px] rounded-lg hover:bg-[var(--velvet-header-hover)] text-[var(--academy-ink-muted)] hover:text-[var(--academy-ink)] flex items-center justify-center cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('off');
                  setOpen(false);
                }}
                aria-label="Minimize Ask Velvet"
                title="Minimize"
                className="min-w-[34px] min-h-[34px] rounded-lg hover:bg-[var(--velvet-header-hover)] text-[var(--academy-ink-muted)] hover:text-[var(--academy-ink)] flex items-center justify-center cursor-pointer"
              >
                <Minus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('off');
                  setOpen(false);
                }}
                aria-label="Close Ask Velvet"
                title="Close"
                className="min-w-[34px] min-h-[34px] rounded-lg hover:bg-[var(--velvet-header-hover)] text-[var(--academy-ink-muted)] hover:text-[var(--academy-ink)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Conversation History */}
          <div className="flex-1 min-h-[96px] overflow-y-auto lecture-scroll p-3 sm:p-3.5 space-y-2.5 sm:space-y-3">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.sender === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-2xl text-xs sm:text-[13px] leading-relaxed ${
                    m.sender === 'user'
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)] font-medium'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)]'
                  }`}
                >
                  {m.sender === 'user' ? m.text : renderFormattedMessage(m.text)}
                </div>

                {m.actions && m.actions.length > 0 && onTriggerAction && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5 max-w-[92%]">
                    {m.actions.map((act) => (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() => {
                          playMechanicalClick('on');
                          if (viewport.deviceClass === 'mobile') {
                            setOpen(false);
                          }
                          onTriggerAction(act.id);
                        }}
                        className="min-h-[34px] px-3 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent)]/40 hover:border-[var(--accent)] text-xs font-semibold text-[var(--accent-text)] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>{act.label}</span>
                        <ArrowRight className="w-3 h-3 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div
                role="status"
                aria-label="Velvet is thinking"
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-text)] velvet-dot" />
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-text)] velvet-dot velvet-dot-2" />
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-text)] velvet-dot velvet-dot-3" />
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Screen-Aware Quick Prompts */}
          {!hasUserMessages && !viewport.keyboardOpen && quickPrompts.length > 0 && (
            <div
              className={`px-3 sm:px-3.5 pb-2 shrink-0 ${
                viewport.isCompactLandscape
                  ? 'flex items-center gap-1.5 overflow-x-auto lecture-scroll'
                  : 'flex flex-col gap-1.5'
              }`}
            >
              {quickPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void askQuestion(prompt)}
                  className={`${
                    viewport.isCompactLandscape ? 'shrink-0 max-w-[260px] truncate' : 'w-full text-left'
                  } px-3 py-2 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] hover:border-[var(--accent)]/50 text-xs text-[var(--text-primary)] transition-colors cursor-pointer`}
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}

          {/* Input Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void askQuestion(draft);
            }}
            className="p-2 sm:p-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-header)] flex items-center gap-2 shrink-0"
          >
            <input
              ref={inputRef}
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Ask Velvet about this screen or tool…"
              aria-label="Ask Velvet a question"
              maxLength={400}
              className="flex-1 min-h-[42px] px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
            <button
              type="submit"
              disabled={!draft.trim() || loading}
              aria-label="Send question to Ask Velvet"
              className="min-w-[42px] min-h-[42px] rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-[var(--accent-contrast)] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </section>
      )}
    </>
  );
};
