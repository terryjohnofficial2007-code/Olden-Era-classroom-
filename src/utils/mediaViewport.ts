export type AspectRatioOption =
  | 'auto'
  | 'original'
  | '16:9'
  | '4:3'
  | '1:1'
  | '21:9'
  | '3:2'
  | '9:16';

export type DisplayFitMode = 'auto' | 'fit' | 'fill' | 'original';

export interface MediaTransformState {
  scale: number;
  panX: number;
  panY: number;
  previousScale?: number;
}

export interface MediaViewportPreferences {
  aspectRatio: AspectRatioOption;
  displayMode: DisplayFitMode;
}

export const MIN_MEDIA_ZOOM = 1;
export const MAX_MEDIA_ZOOM = 5;
export const MEDIA_ZOOM_STEP = 0.25;
export const DEFAULT_DOUBLE_TAP_ZOOM = 2.2;

export const DEFAULT_MEDIA_TRANSFORM: MediaTransformState = {
  scale: 1,
  panX: 0,
  panY: 0,
};

export const ASPECT_RATIO_OPTIONS: {
  id: AspectRatioOption;
  label: string;
  shortLabel: string;
}[] = [
  { id: 'auto', label: 'Auto (Fill Screen)', shortLabel: 'Auto' },
  { id: 'original', label: 'Original Source', shortLabel: 'Original' },
  { id: '16:9', label: '16:9 Widescreen', shortLabel: '16:9' },
  { id: '4:3', label: '4:3 Classic', shortLabel: '4:3' },
  { id: '1:1', label: '1:1 Square', shortLabel: '1:1' },
  { id: '21:9', label: '21:9 Cinema', shortLabel: '21:9' },
  { id: '3:2', label: '3:2 Slide / Photo', shortLabel: '3:2' },
  { id: '9:16', label: '9:16 Portrait', shortLabel: '9:16' },
];

export const DISPLAY_MODE_OPTIONS: {
  id: DisplayFitMode;
  label: string;
  description: string;
}[] = [
  { id: 'auto', label: 'Auto', description: 'Fit slides & boards uncropped; fill camera smoothly' },
  { id: 'fit', label: 'Fit', description: 'Show full image uncropped with letterboxing' },
  { id: 'fill', label: 'Fill', description: 'Fill viewing frame edge-to-edge, cropping edges' },
  { id: 'original', label: 'Original', description: 'Preserve source natural aspect without cropping' },
];

export function parseAspectRatioValue(option: AspectRatioOption): number | null {
  switch (option) {
    case '16:9':
      return 16 / 9;
    case '4:3':
      return 4 / 3;
    case '1:1':
      return 1;
    case '21:9':
      return 21 / 9;
    case '3:2':
      return 3 / 2;
    case '9:16':
      return 9 / 16;
    case 'auto':
    case 'original':
    default:
      return null;
  }
}

export function clampScale(value: number): number {
  if (!Number.isFinite(value)) return MIN_MEDIA_ZOOM;
  const clamped = Math.min(MAX_MEDIA_ZOOM, Math.max(MIN_MEDIA_ZOOM, value));
  return Math.round(clamped * 1000) / 1000;
}

export function clampPan(
  panX: number,
  panY: number,
  frameW: number,
  frameH: number,
  scale: number,
): { panX: number; panY: number } {
  if (!Number.isFinite(scale) || scale <= 1.005 || frameW <= 0 || frameH <= 0) {
    return { panX: 0, panY: 0 };
  }
  const maxX = Math.max(0, (frameW * (scale - 1)) / 2);
  const maxY = Math.max(0, (frameH * (scale - 1)) / 2);
  return {
    panX: Math.min(maxX, Math.max(-maxX, Number.isFinite(panX) ? panX : 0)),
    panY: Math.min(maxY, Math.max(-maxY, Number.isFinite(panY) ? panY : 0)),
  };
}

export function sanitizeTransformForFrame(
  state: MediaTransformState,
  frameW: number,
  frameH: number,
): MediaTransformState {
  const scale = clampScale(state.scale);
  if (scale <= 1.02) {
    return { scale: 1, panX: 0, panY: 0, previousScale: state.previousScale };
  }
  const { panX, panY } = clampPan(state.panX, state.panY, frameW, frameH, scale);
  return {
    scale,
    panX,
    panY,
    previousScale: state.previousScale,
  };
}

export function stepZoomTransform(
  prev: MediaTransformState,
  delta: number,
  frameW: number,
  frameH: number,
): MediaTransformState {
  const rawNext = prev.scale + delta;
  const scale = clampScale(Math.round(rawNext * 100) / 100);
  if (scale <= 1.02) {
    return { scale: 1, panX: 0, panY: 0 };
  }
  const ratio = prev.scale > 0 ? scale / prev.scale : 1;
  const { panX, panY } = clampPan(prev.panX * ratio, prev.panY * ratio, frameW, frameH, scale);
  return { scale, panX, panY };
}

export function zoomAtPoint(
  prev: MediaTransformState,
  nextScaleRaw: number,
  anchorLocalX: number,
  anchorLocalY: number,
  frameW: number,
  frameH: number,
): MediaTransformState {
  const nextScale = clampScale(nextScaleRaw);
  if (nextScale <= 1.02) {
    return { scale: 1, panX: 0, panY: 0 };
  }
  const safePrevScale = prev.scale > 0 ? prev.scale : 1;
  // Offset relative to container center
  const offsetX = anchorLocalX - frameW / 2;
  const offsetY = anchorLocalY - frameH / 2;
  const contentX = (offsetX - prev.panX) / safePrevScale;
  const contentY = (offsetY - prev.panY) / safePrevScale;
  const rawPanX = offsetX - contentX * nextScale;
  const rawPanY = offsetY - contentY * nextScale;
  const { panX, panY } = clampPan(rawPanX, rawPanY, frameW, frameH, nextScale);
  return { scale: nextScale, panX, panY, previousScale: prev.previousScale };
}

/**
 * Computes the inner viewing container rectangle inside `(availW, availH)`
 * matching `aspectRatio` cleanly without ever exceeding bounds or stretching media.
 */
export function computeViewportFrameSize(
  availW: number,
  availH: number,
  aspectRatio: AspectRatioOption,
  naturalW?: number | null,
  naturalH?: number | null,
): { width: number; height: number } {
  const w = Math.max(1, Math.floor(availW));
  const h = Math.max(1, Math.floor(availH));

  if (aspectRatio === 'auto') {
    return { width: w, height: h };
  }

  let targetRatio = parseAspectRatioValue(aspectRatio);
  if (aspectRatio === 'original') {
    if (naturalW && naturalH && naturalW > 0 && naturalH > 0) {
      targetRatio = naturalW / naturalH;
    } else {
      return { width: w, height: h };
    }
  }

  if (!targetRatio || !Number.isFinite(targetRatio) || targetRatio <= 0) {
    return { width: w, height: h };
  }

  const availRatio = w / h;
  if (availRatio > targetRatio) {
    return {
      width: Math.max(1, Math.round(h * targetRatio)),
      height: h,
    };
  }
  return {
    width: w,
    height: Math.max(1, Math.round(w / targetRatio)),
  };
}

/**
 * Resolves `object-fit` strictly between `contain` and `cover`.
 * Never returns `fill`, ensuring media is never stretched or distorted.
 */
export function resolveObjectFitMode(
  displayMode: DisplayFitMode,
  aspectRatio: AspectRatioOption,
  isPresentation: boolean,
  naturalRatio?: number | null,
  frameRatio?: number | null,
): 'contain' | 'cover' {
  if (displayMode === 'fit' || displayMode === 'original') {
    return 'contain';
  }
  if (displayMode === 'fill') {
    return 'cover';
  }
  // Auto mode: never crop slides, shared screens, or formulas
  if (isPresentation || aspectRatio === 'original') {
    return 'contain';
  }
  // For camera video: crop lightly if ratio delta is comfortable, otherwise letterbox to protect framing
  if (naturalRatio && frameRatio && naturalRatio > 0 && frameRatio > 0) {
    const mismatch = Math.max(naturalRatio / frameRatio, frameRatio / naturalRatio);
    if (mismatch > 1.7) {
      return 'contain';
    }
  }
  return 'cover';
}

type VendorFullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: (options?: FullscreenOptions) => Promise<void> | void;
  mozRequestFullScreen?: () => Promise<void> | void;
  msRequestFullscreen?: () => Promise<void> | void;
};

type VendorFullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  mozFullScreenElement?: Element | null;
  msFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
  mozCancelFullScreen?: () => Promise<void> | void;
  msExitFullscreen?: () => Promise<void> | void;
};

export function getActiveFullscreenElement(): Element | null {
  if (typeof document === 'undefined') return null;
  const doc = document as VendorFullscreenDocument;
  return (
    document.fullscreenElement ??
    doc.webkitFullscreenElement ??
    doc.mozFullScreenElement ??
    doc.msFullscreenElement ??
    null
  );
}

export function isNativeFullscreenSupported(el?: HTMLElement | null): boolean {
  if (typeof document === 'undefined') return false;
  const target = (el ?? document.documentElement) as VendorFullscreenElement | null;
  if (!target) return false;
  return Boolean(
    typeof target.requestFullscreen === 'function' ||
      typeof target.webkitRequestFullscreen === 'function' ||
      typeof target.mozRequestFullScreen === 'function' ||
      typeof target.msRequestFullscreen === 'function',
  );
}

export async function requestElementFullscreen(el?: HTMLElement | null): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const target = (el ?? document.documentElement) as VendorFullscreenElement | null;
  if (!target) return false;
  try {
    if (typeof target.requestFullscreen === 'function') {
      try {
        await target.requestFullscreen({ navigationUI: 'hide' });
      } catch {
        await target.requestFullscreen();
      }
      return Boolean(getActiveFullscreenElement());
    }
    if (typeof target.webkitRequestFullscreen === 'function') {
      await target.webkitRequestFullscreen();
      return Boolean(getActiveFullscreenElement());
    }
    if (typeof target.mozRequestFullScreen === 'function') {
      await target.mozRequestFullScreen();
      return Boolean(getActiveFullscreenElement());
    }
    if (typeof target.msRequestFullscreen === 'function') {
      await target.msRequestFullscreen();
      return Boolean(getActiveFullscreenElement());
    }
  } catch {
    return false;
  }
  return false;
}

export async function exitAnyFullscreen(): Promise<void> {
  if (typeof document === 'undefined') return;
  const doc = document as VendorFullscreenDocument;
  if (!getActiveFullscreenElement()) return;
  try {
    if (typeof document.exitFullscreen === 'function') {
      await document.exitFullscreen();
    } else if (typeof doc.webkitExitFullscreen === 'function') {
      await doc.webkitExitFullscreen();
    } else if (typeof doc.mozCancelFullScreen === 'function') {
      await doc.mozCancelFullScreen();
    } else if (typeof doc.msExitFullscreen === 'function') {
      await doc.msExitFullscreen();
    }
  } catch {
    // Ignore errors when leaving fullscreen
  }
}
