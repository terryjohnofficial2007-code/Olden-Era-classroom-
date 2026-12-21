import { useCallback, useEffect, useRef, useState } from 'react';

export type PiPMode = 'none' | 'document' | 'video';
export type PiPCapability = 'document-pip' | 'video-pip' | 'unsupported';

interface DocumentPictureInPictureApi {
  requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>;
  window: Window | null;
}

interface UseClassroomPiPOptions {
  hallTitle: string;
  speakerName: string;
  participantCount: number;
  spotlightVideoEl: HTMLVideoElement | null;
  hasLiveSpotlightVideo: boolean;
}

function detectPiPCapability(): PiPCapability {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return 'unsupported';
  }
  if ('documentPictureInPicture' in window) {
    return 'document-pip';
  }
  const hasStdVideoPiP = Boolean(
    document.pictureInPictureEnabled &&
      typeof HTMLVideoElement !== 'undefined' &&
      typeof HTMLVideoElement.prototype.requestPictureInPicture === 'function',
  );
  const proto =
    typeof HTMLVideoElement !== 'undefined'
      ? (HTMLVideoElement.prototype as unknown as {
          webkitSetPresentationMode?: (mode: string) => void;
        })
      : null;
  const hasWebKitPiP = Boolean(proto && typeof proto.webkitSetPresentationMode === 'function');
  return hasStdVideoPiP || hasWebKitPiP ? 'video-pip' : 'unsupported';
}

export function useClassroomPiP({
  hallTitle,
  speakerName,
  participantCount,
  spotlightVideoEl,
  hasLiveSpotlightVideo,
}: UseClassroomPiPOptions) {
  const capability = detectPiPCapability();
  const [pipMode, setPipMode] = useState<PiPMode>('none');
  const [docPipContainer, setDocPipContainer] = useState<HTMLElement | null>(null);
  const [pipNotice, setPipNotice] = useState<string | null>(null);

  const docPipWindowRef = useRef<Window | null>(null);
  const activeVideoPipElRef = useRef<HTMLVideoElement | null>(null);
  const syntheticCleanupRef = useRef<(() => void) | null>(null);
  const metaRef = useRef({ hallTitle, speakerName, participantCount });
  metaRef.current = { hallTitle, speakerName, participantCount };

  const cleanupSyntheticVideo = useCallback(() => {
    syntheticCleanupRef.current?.();
    syntheticCleanupRef.current = null;
  }, []);

  const exitPiP = useCallback(async () => {
    if (docPipWindowRef.current && !docPipWindowRef.current.closed) {
      try {
        docPipWindowRef.current.close();
      } catch {
        // Ignore close errors
      }
      docPipWindowRef.current = null;
      setDocPipContainer(null);
    }

    if (typeof document !== 'undefined' && document.pictureInPictureElement) {
      try {
        await document.exitPictureInPicture();
      } catch {
        // Ignore exit errors
      }
    }

    const activeEl = activeVideoPipElRef.current as
      | (HTMLVideoElement & {
          webkitPresentationMode?: string;
          webkitSetPresentationMode?: (mode: string) => void;
        })
      | null;
    if (
      activeEl &&
      activeEl.webkitPresentationMode === 'picture-in-picture' &&
      typeof activeEl.webkitSetPresentationMode === 'function'
    ) {
      try {
        activeEl.webkitSetPresentationMode('inline');
      } catch {
        // Ignore Safari exit error
      }
    }

    activeVideoPipElRef.current = null;
    cleanupSyntheticVideo();
    setPipMode('none');
  }, [cleanupSyntheticVideo]);

  const enterVideoPiP = useCallback(async () => {
    let targetEl: HTMLVideoElement | null = null;

    if (spotlightVideoEl && hasLiveSpotlightVideo && spotlightVideoEl.srcObject) {
      targetEl = spotlightVideoEl;
    } else {
      // Synthesize a clean vintage lecture-card video stream when speaker camera is off
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const ctx = canvas.getContext('2d');
      if (!ctx || typeof canvas.captureStream !== 'function') {
        throw new Error('Video Picture-in-Picture requires an active video canvas.');
      }

      const drawCard = () => {
        const { hallTitle: title, speakerName: spk, participantCount: count } = metaRef.current;
        ctx.fillStyle = '#17100c';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.fillStyle = '#6f1f2a';
        ctx.fillRect(0, 0, canvas.width, 76);

        ctx.strokeStyle = '#d9a74a';
        ctx.lineWidth = 2;
        ctx.strokeRect(14, 14, canvas.width - 28, canvas.height - 28);

        ctx.fillStyle = '#e5b75f';
        ctx.font = '600 18px sans-serif';
        ctx.fillText('OLDEN ERA · LECTURE IN PROGRESS', 32, 46);

        ctx.fillStyle = '#f6efe0';
        ctx.font = '600 30px serif';
        ctx.fillText((title || 'Main Hall').slice(0, 34), 32, 165);

        ctx.fillStyle = '#cbbba3';
        ctx.font = '500 22px sans-serif';
        ctx.fillText(`Speaker: ${(spk || 'Educator').slice(0, 32)}`, 32, 222);

        ctx.fillStyle = '#d9a74a';
        ctx.font = '500 18px monospace';
        ctx.fillText(`${count} present · Audio & session active`, 32, 298);
      };

      drawCard();
      const stream = canvas.captureStream(2);
      const timerId = window.setInterval(drawCard, 1200);

      const hiddenVideo = document.createElement('video');
      hiddenVideo.muted = true;
      hiddenVideo.playsInline = true;
      hiddenVideo.autoplay = true;
      hiddenVideo.srcObject = stream;
      hiddenVideo.style.position = 'fixed';
      hiddenVideo.style.width = '2px';
      hiddenVideo.style.height = '2px';
      hiddenVideo.style.opacity = '0';
      hiddenVideo.style.pointerEvents = 'none';
      hiddenVideo.style.bottom = '0';
      hiddenVideo.style.right = '0';
      document.body.appendChild(hiddenVideo);

      await hiddenVideo.play().catch(() => {});
      targetEl = hiddenVideo;

      syntheticCleanupRef.current = () => {
        window.clearInterval(timerId);
        stream.getTracks().forEach((t) => t.stop());
        hiddenVideo.srcObject = null;
        hiddenVideo.remove();
      };
    }

    const onLeave = () => {
      activeVideoPipElRef.current = null;
      cleanupSyntheticVideo();
      setPipMode('none');
      targetEl?.removeEventListener('leavepictureinpicture', onLeave);
    };

    targetEl.addEventListener('leavepictureinpicture', onLeave);

    const webkitEl = targetEl as HTMLVideoElement & {
      webkitSupportsPresentationMode?: (mode: string) => boolean;
      webkitSetPresentationMode?: (mode: string) => void;
    };

    if (typeof targetEl.requestPictureInPicture === 'function') {
      await targetEl.requestPictureInPicture();
    } else if (
      typeof webkitEl.webkitSupportsPresentationMode === 'function' &&
      webkitEl.webkitSupportsPresentationMode('picture-in-picture') &&
      typeof webkitEl.webkitSetPresentationMode === 'function'
    ) {
      webkitEl.webkitSetPresentationMode('picture-in-picture');
    } else {
      throw new Error('Picture-in-Picture is unsupported in this browser.');
    }

    activeVideoPipElRef.current = targetEl;
    setPipMode('video');
  }, [spotlightVideoEl, hasLiveSpotlightVideo, cleanupSyntheticVideo]);

  const openDocumentPiP = useCallback(async (): Promise<boolean> => {
    if (capability !== 'document-pip') return false;
    const docPip = (
      window as unknown as { documentPictureInPicture?: DocumentPictureInPictureApi }
    ).documentPictureInPicture;
    if (!docPip) return false;
    try {
      const pipWin = await docPip.requestWindow({ width: 390, height: 280 });
      docPipWindowRef.current = pipWin;

      pipWin.document.documentElement.dataset.theme =
        document.documentElement.dataset.theme || 'dark';
      pipWin.document.title = 'Olden Era · Lecture Mini-Player';

      for (const sheet of Array.from(document.styleSheets)) {
        try {
          const rules = Array.from(sheet.cssRules)
            .map((r) => r.cssText)
            .join('\n');
          const styleEl = pipWin.document.createElement('style');
          styleEl.textContent = rules;
          pipWin.document.head.appendChild(styleEl);
        } catch {
          if (sheet.href) {
            const linkEl = pipWin.document.createElement('link');
            linkEl.rel = 'stylesheet';
            linkEl.href = sheet.href;
            pipWin.document.head.appendChild(linkEl);
          }
        }
      }

      const container = pipWin.document.createElement('div');
      pipWin.document.body.style.margin = '0';
      pipWin.document.body.appendChild(container);

      pipWin.addEventListener('pagehide', () => {
        docPipWindowRef.current = null;
        setDocPipContainer(null);
        setPipMode('none');
      });

      setDocPipContainer(container);
      setPipMode('document');
      return true;
    } catch {
      return false;
    }
  }, [capability]);

  const enterPiP = useCallback(async () => {
    setPipNotice(null);
    if (pipMode !== 'none') {
      await exitPiP();
      return;
    }

    if (capability === 'unsupported') {
      setPipNotice(
        'Picture-in-Picture is not supported by this browser. Classroom audio continues normally when switching tabs where allowed.',
      );
      return;
    }

    if (await openDocumentPiP()) {
      return;
    }

    try {
      await enterVideoPiP();
    } catch {
      cleanupSyntheticVideo();
      const inIframe = typeof window !== 'undefined' && window.self !== window.top;
      setPipNotice(
        inIframe
          ? 'Picture-in-Picture is restricted inside embedded previews. Open in a dedicated browser tab to float the lecture window.'
          : 'Could not start Picture-in-Picture in this browser. Classroom audio remains connected when permitted.',
      );
    }
  }, [pipMode, capability, exitPiP, openDocumentPiP, enterVideoPiP, cleanupSyntheticVideo]);

  const enterPiPIfNeeded = useCallback(async (): Promise<boolean> => {
    if (pipMode !== 'none' || capability === 'unsupported') return pipMode !== 'none';
    if (await openDocumentPiP()) return true;
    try {
      await enterVideoPiP();
      return true;
    } catch {
      cleanupSyntheticVideo();
      return false;
    }
  }, [pipMode, capability, openDocumentPiP, enterVideoPiP, cleanupSyntheticVideo]);

  const tryBackgroundPiP = useCallback(async (): Promise<boolean> => {
    if (pipMode !== 'none' || capability === 'unsupported') return false;
    try {
      await enterVideoPiP();
      return true;
    } catch {
      cleanupSyntheticVideo();
      return false;
    }
  }, [pipMode, capability, enterVideoPiP, cleanupSyntheticVideo]);

  const returnFromPiP = useCallback(() => {
    try {
      window.focus();
    } catch {
      // Ignore
    }
    void exitPiP();
  }, [exitPiP]);

  // Keep Document PiP theme synchronized with Main Hall Light/Dark toggle
  useEffect(() => {
    const pipWin = docPipWindowRef.current;
    if (!pipWin || pipWin.closed) return;
    const observer = new MutationObserver(() => {
      if (!pipWin.closed) {
        pipWin.document.documentElement.dataset.theme =
          document.documentElement.dataset.theme || 'dark';
      }
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, [pipMode]);

  useEffect(() => {
    return () => {
      void exitPiP();
    };
  }, [exitPiP]);

  return {
    capability,
    pipSupported: capability !== 'unsupported',
    pipActive: pipMode !== 'none',
    pipMode,
    docPipContainer,
    pipNotice,
    clearPipNotice: () => setPipNotice(null),
    togglePiP: enterPiP,
    enterPiPIfNeeded,
    tryBackgroundPiP,
    exitPiP,
    returnFromPiP,
  };
}
