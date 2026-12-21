import { useEffect, useRef, useState } from 'react';
import { CameraFilterId } from '../types/classroom';

interface UseFilteredStreamOptions {
  liteMode?: boolean;
  maxFps?: number;
}

interface UseFilteredStreamResult {
  processedStream: MediaStream | null;
  videoTrack: MediaStreamTrack | null;
  isBypassed: boolean;
}

export function useFilteredStream(
  rawVideoStream: MediaStream | null,
  filter: CameraFilterId,
  enabled: boolean,
  options: UseFilteredStreamOptions = {},
): UseFilteredStreamResult {
  const { liteMode = false, maxFps = 24 } = options;
  const shouldBypass = filter === 'natural' || liteMode;

  const [processedStream, setProcessedStream] = useState<MediaStream | null>(null);
  const [videoTrack, setVideoTrack] = useState<MediaStreamTrack | null>(null);
  const filterRef = useRef<CameraFilterId>(filter);
  filterRef.current = filter;

  useEffect(() => {
    if (!enabled || !rawVideoStream) {
      setProcessedStream(null);
      setVideoTrack(null);
      return;
    }

    const rawVideoTracks = rawVideoStream.getVideoTracks().filter((t) => t.readyState === 'live');
    if (rawVideoTracks.length === 0) {
      setProcessedStream(null);
      setVideoTrack(null);
      return;
    }

    // Native pass-through when Original filter is chosen or Lite profile is active:
    // preserves genuine 720p/1080p resolution with zero canvas CPU overhead
    if (shouldBypass) {
      const passStream = new MediaStream(rawVideoTracks);
      setProcessedStream(passStream);
      setVideoTrack(rawVideoTracks[0] ?? null);
      return;
    }

    let cancelled = false;
    let rafId = 0;

    const sourceVideo = document.createElement('video');
    sourceVideo.muted = true;
    sourceVideo.playsInline = true;
    sourceVideo.autoplay = true;
    sourceVideo.srcObject = rawVideoStream;

    const trackSettings = rawVideoTracks[0]?.getSettings();
    const initialW = typeof trackSettings?.width === 'number' ? trackSettings.width : 1280;
    const initialH = typeof trackSettings?.height === 'number' ? trackSettings.height : 720;

    const canvas = document.createElement('canvas');
    canvas.width = initialW;
    canvas.height = initialH;
    const ctx = canvas.getContext('2d', { alpha: false });

    const captureFps = Math.max(15, Math.min(30, maxFps));
    const outStream = canvas.captureStream(captureFps);
    const outTrack = outStream.getVideoTracks()[0] ?? null;

    if (!ctx || !outTrack) {
      const fallbackStream = new MediaStream(rawVideoTracks);
      setProcessedStream(fallbackStream);
      setVideoTrack(rawVideoTracks[0] ?? null);
      return;
    }

    setProcessedStream(outStream);
    setVideoTrack(outTrack);

    let frameTick = 0;
    let lastDrawMs = 0;
    const minFrameGapMs = 1000 / captureFps;

    const drawFrame = (now = performance.now()) => {
      if (cancelled) return;

      if (sourceVideo.readyState >= 2 && now - lastDrawMs >= minFrameGapMs * 0.85) {
        lastDrawMs = now;
        const vw = sourceVideo.videoWidth || initialW;
        const vh = sourceVideo.videoHeight || initialH;
        if (canvas.width !== vw || canvas.height !== vh) {
          canvas.width = vw;
          canvas.height = vh;
        }

        const w = canvas.width;
        const h = canvas.height;
        const activeFilter = filterRef.current;

        ctx.save();
        if (activeFilter === 'super8') {
          ctx.filter = 'sepia(0.62) contrast(1.14) saturate(1.12) brightness(0.95)';
        } else if (activeFilter === 'polaroid74') {
          ctx.filter = 'contrast(0.93) saturate(1.18) sepia(0.24) brightness(1.04)';
        } else if (activeFilter === 'crt_noir') {
          ctx.filter = 'grayscale(1) contrast(1.4) brightness(0.97)';
        } else if (activeFilter === 'porcelain_glow') {
          ctx.filter = 'brightness(1.08) contrast(0.95) saturate(1.05)';
        } else if (activeFilter === 'rose_quartz') {
          ctx.filter = 'brightness(1.07) contrast(0.96) saturate(1.14) sepia(0.05)';
        } else if (activeFilter === 'golden_hour') {
          ctx.filter = 'brightness(1.06) contrast(1.01) saturate(1.18) sepia(0.14)';
        } else if (activeFilter === 'velvet_bloom') {
          ctx.filter = 'brightness(1.07) contrast(0.92) saturate(1.08)';
        } else {
          ctx.filter = 'none';
        }

        ctx.drawImage(sourceVideo, 0, 0, w, h);
        ctx.restore();

        if (activeFilter === 'super8') {
          ctx.fillStyle = 'rgba(212, 148, 58, 0.09)';
          ctx.fillRect(0, 0, w, h);

          frameTick = (frameTick + 1) % 60;
          ctx.fillStyle = 'rgba(255, 244, 224, 0.14)';
          for (let i = 0; i < 40; i++) {
            const gx = (((i * 197 + frameTick * 89) % 997) / 997) * w;
            const gy = (((i * 313 + frameTick * 53) % 991) / 991) * h;
            ctx.fillRect(gx, gy, 1.5, 1.5);
          }

          const vig = ctx.createRadialGradient(w / 2, h / 2, w * 0.28, w / 2, h / 2, w * 0.72);
          vig.addColorStop(0, 'rgba(0,0,0,0)');
          vig.addColorStop(1, 'rgba(18, 12, 6, 0.45)');
          ctx.fillStyle = vig;
          ctx.fillRect(0, 0, w, h);
        } else if (activeFilter === 'polaroid74') {
          ctx.fillStyle = 'rgba(232, 174, 88, 0.08)';
          ctx.fillRect(0, 0, w, h);
          const vig = ctx.createRadialGradient(w / 2, h / 2, w * 0.34, w / 2, h / 2, w * 0.75);
          vig.addColorStop(0, 'rgba(0,0,0,0)');
          vig.addColorStop(1, 'rgba(35, 24, 14, 0.35)');
          ctx.fillStyle = vig;
          ctx.fillRect(0, 0, w, h);
        } else if (activeFilter === 'crt_noir') {
          ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
          for (let y = 0; y < h; y += 4) {
            ctx.fillRect(0, y, w, 1.5);
          }
          const vig = ctx.createRadialGradient(w / 2, h / 2, w * 0.32, w / 2, h / 2, w * 0.72);
          vig.addColorStop(0, 'rgba(0,0,0,0)');
          vig.addColorStop(1, 'rgba(0, 0, 0, 0.5)');
          ctx.fillStyle = vig;
          ctx.fillRect(0, 0, w, h);
        } else if (activeFilter === 'porcelain_glow') {
          ctx.save();
          ctx.globalAlpha = 0.28;
          ctx.filter = 'blur(3.5px) brightness(1.08)';
          ctx.drawImage(sourceVideo, 0, 0, w, h);
          ctx.restore();

          const glow = ctx.createRadialGradient(w / 2, h * 0.42, w * 0.08, w / 2, h / 2, w * 0.68);
          glow.addColorStop(0, 'rgba(255, 250, 244, 0.12)');
          glow.addColorStop(1, 'rgba(255, 245, 238, 0.02)');
          ctx.fillStyle = glow;
          ctx.fillRect(0, 0, w, h);
        } else if (activeFilter === 'rose_quartz') {
          ctx.save();
          ctx.globalAlpha = 0.26;
          ctx.filter = 'blur(3px) brightness(1.07) saturate(1.12)';
          ctx.drawImage(sourceVideo, 0, 0, w, h);
          ctx.restore();

          const rose = ctx.createRadialGradient(w / 2, h * 0.45, w * 0.1, w / 2, h / 2, w * 0.7);
          rose.addColorStop(0, 'rgba(255, 198, 214, 0.11)');
          rose.addColorStop(1, 'rgba(244, 168, 190, 0.05)');
          ctx.fillStyle = rose;
          ctx.fillRect(0, 0, w, h);
        } else if (activeFilter === 'golden_hour') {
          ctx.save();
          ctx.globalAlpha = 0.22;
          ctx.filter = 'blur(3px) brightness(1.06) saturate(1.15)';
          ctx.drawImage(sourceVideo, 0, 0, w, h);
          ctx.restore();

          const sun = ctx.createRadialGradient(w * 0.5, h * 0.28, w * 0.06, w / 2, h / 2, w * 0.72);
          sun.addColorStop(0, 'rgba(255, 212, 138, 0.15)');
          sun.addColorStop(1, 'rgba(218, 148, 68, 0.04)');
          ctx.fillStyle = sun;
          ctx.fillRect(0, 0, w, h);
        } else if (activeFilter === 'velvet_bloom') {
          ctx.save();
          ctx.globalAlpha = 0.31;
          ctx.filter = 'blur(4px) brightness(1.07)';
          ctx.drawImage(sourceVideo, 0, 0, w, h);
          ctx.restore();

          ctx.fillStyle = 'rgba(255, 216, 198, 0.08)';
          ctx.fillRect(0, 0, w, h);
        }
      }

      rafId = requestAnimationFrame(drawFrame);
    };

    sourceVideo
      .play()
      .then(() => {
        if (!cancelled) drawFrame();
      })
      .catch(() => {
        if (!cancelled) drawFrame();
      });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      sourceVideo.srcObject = null;
      outStream.getTracks().forEach((t) => t.stop());
    };
  }, [rawVideoStream, enabled, shouldBypass, maxFps]);

  return { processedStream, videoTrack, isBypassed: shouldBypass };
}
