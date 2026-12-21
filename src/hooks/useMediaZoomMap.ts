import { useCallback, useState } from 'react';
import {
  AspectRatioOption,
  DEFAULT_MEDIA_TRANSFORM,
  DisplayFitMode,
  MEDIA_ZOOM_STEP,
  MediaTransformState,
  sanitizeTransformForFrame,
  stepZoomTransform,
} from '../utils/mediaViewport';

export function useMediaZoomMap() {
  const [zoomMap, setZoomMap] = useState<Record<string, MediaTransformState>>({});
  const [aspectRatio, setAspectRatio] = useState<AspectRatioOption>('auto');
  const [displayMode, setDisplayMode] = useState<DisplayFitMode>('auto');

  const getTransform = useCallback(
    (mediaKey: string): MediaTransformState => zoomMap[mediaKey] ?? DEFAULT_MEDIA_TRANSFORM,
    [zoomMap],
  );

  const setTransform = useCallback((mediaKey: string, next: MediaTransformState) => {
    setZoomMap((prev) => {
      const current = prev[mediaKey];
      if (
        next.scale <= 1.005 &&
        Math.abs(next.panX) < 0.5 &&
        Math.abs(next.panY) < 0.5 &&
        !next.previousScale
      ) {
        if (!current) return prev;
        const copy = { ...prev };
        delete copy[mediaKey];
        return copy;
      }
      if (
        current &&
        Math.abs(current.scale - next.scale) < 0.001 &&
        Math.abs(current.panX - next.panX) < 0.2 &&
        Math.abs(current.panY - next.panY) < 0.2
      ) {
        return prev;
      }
      return {
        ...prev,
        [mediaKey]: next,
      };
    });
  }, []);

  const zoomIn = useCallback((mediaKey: string, frameW: number, frameH: number) => {
    setZoomMap((prev) => {
      const current = prev[mediaKey] ?? DEFAULT_MEDIA_TRANSFORM;
      const next = stepZoomTransform(current, MEDIA_ZOOM_STEP, frameW, frameH);
      return { ...prev, [mediaKey]: next };
    });
  }, []);

  const zoomOut = useCallback((mediaKey: string, frameW: number, frameH: number) => {
    setZoomMap((prev) => {
      const current = prev[mediaKey] ?? DEFAULT_MEDIA_TRANSFORM;
      const next = stepZoomTransform(current, -MEDIA_ZOOM_STEP, frameW, frameH);
      if (next.scale <= 1.005) {
        if (!prev[mediaKey]) return prev;
        const copy = { ...prev };
        delete copy[mediaKey];
        return copy;
      }
      return { ...prev, [mediaKey]: next };
    });
  }, []);

  const resetZoom = useCallback((mediaKey: string) => {
    setZoomMap((prev) => {
      if (!prev[mediaKey]) return prev;
      const copy = { ...prev };
      delete copy[mediaKey];
      return copy;
    });
  }, []);

  const reclampForFrame = useCallback((mediaKey: string, frameW: number, frameH: number) => {
    setZoomMap((prev) => {
      const current = prev[mediaKey];
      if (!current) return prev;
      const sanitized = sanitizeTransformForFrame(current, frameW, frameH);
      if (
        Math.abs(sanitized.scale - current.scale) < 0.001 &&
        Math.abs(sanitized.panX - current.panX) < 0.5 &&
        Math.abs(sanitized.panY - current.panY) < 0.5
      ) {
        return prev;
      }
      return { ...prev, [mediaKey]: sanitized };
    });
  }, []);

  return {
    zoomMap,
    aspectRatio,
    setAspectRatio,
    displayMode,
    setDisplayMode,
    getTransform,
    setTransform,
    zoomIn,
    zoomOut,
    resetZoom,
    reclampForFrame,
  };
}
