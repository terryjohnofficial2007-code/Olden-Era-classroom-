import { useEffect, useRef, useState } from 'react';
import { CameraFilterId } from '../types/classroom';

interface UseFilteredStreamResult {
  processedStream: MediaStream | null;
  videoTrack: MediaStreamTrack | null;
}

export function useFilteredStream(
  rawVideoStream: MediaStream | null,
  filter: CameraFilterId,
  enabled: boolean,
): UseFilteredStreamResult {
  const [processedStream, setProcessedStream] = useState<MediaStream | null>(null);
  const [videoTrack, setVideoTrack] = useState<MediaStreamTrack | null>(null);
  const filterRef = useRef<CameraFilterId>(filter);
  filterRef.current = filter;

  useEffect(() => {
    if (!enabled || !rawVideoStream || rawVideoStream.getVideoTracks().length === 0) {
      setProcessedStream(null);
      setVideoTrack(null);
      return;
    }

    let cancelled = false;
    let rafId = 0;

    const sourceVideo = document.createElement('video');
    sourceVideo.muted = true;
    sourceVideo.playsInline = true;
    sourceVideo.autoplay = true;
    sourceVideo.srcObject = rawVideoStream;

    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext('2d', { alpha: false });

    const outStream = canvas.captureStream(24);
    const outTrack = outStream.getVideoTracks()[0] ?? null;

    if (!ctx || !outTrack) {
      setProcessedStream(rawVideoStream);
      setVideoTrack(rawVideoStream.getVideoTracks()[0] ?? null);
      return;
    }

    setProcessedStream(outStream);
    setVideoTrack(outTrack);

    let frameTick = 0;

    const drawFrame = () => {
      if (cancelled) return;

      if (sourceVideo.readyState >= 2) {
        const vw = sourceVideo.videoWidth || 640;
        const vh = sourceVideo.videoHeight || 480;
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
        } else {
          ctx.filter = 'none';
        }

        ctx.drawImage(sourceVideo, 0, 0, w, h);
        ctx.restore();

        if (activeFilter === 'super8') {
          // Warm amber film wash
          ctx.fillStyle = 'rgba(212, 148, 58, 0.09)';
          ctx.fillRect(0, 0, w, h);

          // Subtle film grain speckles (lightweight 24fps procedural)
          frameTick = (frameTick + 1) % 60;
          ctx.fillStyle = 'rgba(255, 244, 224, 0.14)';
          for (let i = 0; i < 45; i++) {
            const gx = ((i * 197 + frameTick * 89) % 997) / 997 * w;
            const gy = ((i * 313 + frameTick * 53) % 991) / 991 * h;
            ctx.fillRect(gx, gy, 1.5, 1.5);
          }

          // Warm edge vignette
          const vig = ctx.createRadialGradient(w / 2, h / 2, w * 0.28, w / 2, h / 2, w * 0.72);
          vig.addColorStop(0, 'rgba(0,0,0,0)');
          vig.addColorStop(1, 'rgba(18, 12, 6, 0.45)');
          ctx.fillStyle = vig;
          ctx.fillRect(0, 0, w, h);
        } else if (activeFilter === 'polaroid74') {
          // Creamy 1974 shadow lift & warm edge vignette
          ctx.fillStyle = 'rgba(232, 174, 88, 0.08)';
          ctx.fillRect(0, 0, w, h);
          const vig = ctx.createRadialGradient(w / 2, h / 2, w * 0.34, w / 2, h / 2, w * 0.75);
          vig.addColorStop(0, 'rgba(0,0,0,0)');
          vig.addColorStop(1, 'rgba(35, 24, 14, 0.35)');
          ctx.fillStyle = vig;
          ctx.fillRect(0, 0, w, h);
        } else if (activeFilter === 'crt_noir') {
          // Broadcast horizontal scanlines
          ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
          for (let y = 0; y < h; y += 4) {
            ctx.fillRect(0, y, w, 1.5);
          }
          const vig = ctx.createRadialGradient(w / 2, h / 2, w * 0.32, w / 2, h / 2, w * 0.72);
          vig.addColorStop(0, 'rgba(0,0,0,0)');
          vig.addColorStop(1, 'rgba(0, 0, 0, 0.5)');
          ctx.fillStyle = vig;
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
  }, [rawVideoStream, enabled]);

  return { processedStream, videoTrack };
}
