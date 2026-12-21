import { useCallback, useEffect, useRef, useState } from 'react';

interface UseClassroomContinuityOptions {
  active: boolean;
  roomCode: string;
  hallTitle: string;
  hostName?: string;
  participantCount: number;
  remoteAudioCount: number;
  micOn: boolean;
  camOn: boolean;
  speakerMuted: boolean;
  onToggleSpeakerMuted: (muted: boolean) => void;
  onAutoEnterPiP?: () => Promise<boolean>;
  onBackgroundAutoPiP?: () => Promise<boolean>;
}

const AUTO_CONTINUITY_KEY = 'olden-era-auto-continuity';
const LECTURE_ALERTS_KEY = 'olden-era-lecture-alerts';

export function useClassroomContinuity({
  active,
  roomCode,
  hallTitle,
  hostName,
  participantCount,
  remoteAudioCount,
  micOn,
  camOn,
  speakerMuted,
  onToggleSpeakerMuted,
  onAutoEnterPiP,
  onBackgroundAutoPiP,
}: UseClassroomContinuityOptions) {
  const notificationSupported =
    typeof window !== 'undefined' && 'Notification' in window;
  const mediaSessionSupported =
    typeof navigator !== 'undefined' && 'mediaSession' in navigator;

  // Automatic continuity defaults to ON unless the user manually turns it off
  const [autoContinuityEnabled, setAutoContinuityEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      return window.localStorage.getItem(AUTO_CONTINUITY_KEY) !== 'false';
    } catch {
      return true;
    }
  });

  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => {
    if (!notificationSupported) return 'unsupported';
    return window.Notification.permission;
  });

  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    try {
      const saved = window.localStorage.getItem(LECTURE_ALERTS_KEY);
      if (saved === 'false') return false;
      if (saved === 'true') return window.Notification.permission === 'granted';
      const autoOn = window.localStorage.getItem(AUTO_CONTINUITY_KEY) !== 'false';
      return autoOn && window.Notification.permission === 'granted';
    } catch {
      return false;
    }
  });
  const [backgroundNotice, setBackgroundNotice] = useState<string | null>(null);

  const activeNotificationRef = useRef<Notification | null>(null);
  const onToggleSpeakerMutedRef = useRef(onToggleSpeakerMuted);
  onToggleSpeakerMutedRef.current = onToggleSpeakerMuted;
  const onAutoEnterPiPRef = useRef(onAutoEnterPiP);
  onAutoEnterPiPRef.current = onAutoEnterPiP;
  const onBackgroundAutoPiPRef = useRef(onBackgroundAutoPiP);
  onBackgroundAutoPiPRef.current = onBackgroundAutoPiP;
  const autoContinuityRef = useRef(autoContinuityEnabled);
  autoContinuityRef.current = autoContinuityEnabled;

  // Sync automatically if notification permission was granted on hall entry gesture
  useEffect(() => {
    if (!notificationSupported || !active) return;
    const syncPerm = () => {
      const perm = window.Notification.permission;
      setNotificationPermission(perm);
      try {
        const explicitlyDisabled = window.localStorage.getItem(LECTURE_ALERTS_KEY) === 'false';
        if (perm === 'granted' && !explicitlyDisabled && autoContinuityRef.current) {
          setNotificationsEnabled(true);
        }
      } catch {
        // Ignore storage read failures
      }
    };
    syncPerm();
    const timer = window.setTimeout(syncPerm, 1500);
    return () => window.clearTimeout(timer);
  }, [active, notificationSupported]);

  const closeActiveNotification = useCallback(() => {
    try {
      activeNotificationRef.current?.close();
    } catch {
      // Ignore close error
    }
    activeNotificationRef.current = null;
  }, []);

  const toggleAutoContinuity = useCallback(
    (next?: boolean) => {
      const resolved = typeof next === 'boolean' ? next : !autoContinuityEnabled;
      setAutoContinuityEnabled(resolved);
      try {
        window.localStorage.setItem(AUTO_CONTINUITY_KEY, resolved ? 'true' : 'false');
      } catch {
        // Ignore
      }
      if (!resolved) {
        closeActiveNotification();
      }
    },
    [autoContinuityEnabled, closeActiveNotification],
  );

  const toggleLectureNotifications = useCallback(async () => {
    if (!notificationSupported) {
      setBackgroundNotice(
        'Browser notifications are unavailable in this browser. Your classroom stays active while this tab remains open.',
      );
      return;
    }

    if (notificationsEnabled) {
      setNotificationsEnabled(false);
      closeActiveNotification();
      try {
        window.localStorage.setItem(LECTURE_ALERTS_KEY, 'false');
      } catch {
        // Ignore
      }
      return;
    }

    let perm = window.Notification.permission;
    if (perm === 'default') {
      try {
        perm = await window.Notification.requestPermission();
      } catch {
        perm = 'denied';
      }
    }
    setNotificationPermission(perm);

    if (perm === 'granted') {
      setNotificationsEnabled(true);
      try {
        window.localStorage.setItem(LECTURE_ALERTS_KEY, 'true');
      } catch {
        // Ignore
      }
      setBackgroundNotice(
        'Background lecture alerts enabled. When switching tabs or apps, OS media controls & return alerts stay active.',
      );
    } else {
      setNotificationsEnabled(false);
      setBackgroundNotice(
        'Notification permission was blocked. You can still switch apps freely and return directly via your browser tab or Media controls.',
      );
    }
  }, [notificationSupported, notificationsEnabled, closeActiveNotification]);

  // Silent WebAudio keepalive stream when no remote peers have active audio yet, so browsers
  // surface the OS "site is playing media" tray & allow automatic MediaSession PiP without waiting
  useEffect(() => {
    if (!active || !autoContinuityEnabled || speakerMuted || remoteAudioCount > 0) {
      return;
    }
    if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return;

    let ctx: AudioContext | null = null;
    let audioEl: HTMLAudioElement | null = null;
    let source: AudioBufferSourceNode | null = null;
    let cleanupGesture: (() => void) | null = null;
    let disposed = false;

    try {
      ctx = new AudioContext();
      const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const dest = ctx.createMediaStreamDestination();
      source.connect(dest);
      source.start();

      audioEl = document.createElement('audio');
      audioEl.autoplay = true;
      audioEl.volume = 0.01; // Exact digital zero buffer anyway
      audioEl.srcObject = dest.stream;

      const startSilentHold = () => {
        if (disposed || !ctx || !audioEl) return;
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        audioEl.play().catch(() => {
          if (cleanupGesture) return;
          const retry = () => {
            if (disposed) return;
            if (ctx?.state === 'suspended') {
              void ctx.resume().catch(() => {});
            }
            audioEl?.play().then(() => {
              cleanupGesture?.();
              cleanupGesture = null;
            }).catch(() => {});
          };
          window.addEventListener('pointerdown', retry, { passive: true });
          window.addEventListener('keydown', retry, { passive: true });
          cleanupGesture = () => {
            window.removeEventListener('pointerdown', retry);
            window.removeEventListener('keydown', retry);
          };
        });
      };

      startSilentHold();
    } catch {
      // Ignore AudioContext restriction if browser blocks silent media session
    }

    return () => {
      disposed = true;
      cleanupGesture?.();
      try {
        source?.stop();
      } catch {
        // Ignore
      }
      if (audioEl) {
        audioEl.pause();
        audioEl.srcObject = null;
      }
      if (ctx) {
        void ctx.close().catch(() => {});
      }
    };
  }, [active, autoContinuityEnabled, speakerMuted, remoteAudioCount]);

  // Register MediaSession metadata, OS media notification state & automatic Chrome enterpictureinpicture action
  useEffect(() => {
    if (!active || !mediaSessionSupported) return;
    const ms = navigator.mediaSession as MediaSession & {
      setMicrophoneActive?: (active: boolean) => void;
      setCameraActive?: (active: boolean) => void;
    };

    try {
      if (typeof MediaMetadata !== 'undefined') {
        ms.metadata = new MediaMetadata({
          title: `Olden Era · ${hallTitle || 'Lecture in progress'}`,
          artist: hostName ? `${hostName} · Main Hall (${participantCount})` : 'Main Hall Lecture',
          album: `Room ${roomCode}`,
          artwork: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          ],
        });
      }

      const hasAudioFlow = remoteAudioCount > 0 || micOn || autoContinuityEnabled;
      ms.playbackState = speakerMuted ? 'paused' : hasAudioFlow ? 'playing' : 'none';

      ms.setMicrophoneActive?.(micOn);
      ms.setCameraActive?.(camOn);

      ms.setActionHandler('play', () => {
        onToggleSpeakerMutedRef.current(false);
      });
      ms.setActionHandler('pause', () => {
        onToggleSpeakerMutedRef.current(true);
      });

      // Enables automatic Picture-in-Picture on tab switch in Chromium 120+ when enabled
      try {
        ms.setActionHandler('enterpictureinpicture' as MediaSessionAction, () => {
          if (autoContinuityRef.current && onAutoEnterPiPRef.current) {
            void onAutoEnterPiPRef.current();
          }
        });
      } catch {
        // Browser does not support automatic enterpictureinpicture MediaSession action
      }
    } catch {
      // Ignore MediaSession capability quirks in restricted browsers
    }

    return () => {
      try {
        ms.playbackState = 'none';
        ms.setActionHandler('play', null);
        ms.setActionHandler('pause', null);
        try {
          ms.setActionHandler('enterpictureinpicture' as MediaSessionAction, null);
        } catch {
          // Ignore
        }
      } catch {
        // Ignore
      }
    };
  }, [
    active,
    mediaSessionSupported,
    autoContinuityEnabled,
    hallTitle,
    hostName,
    roomCode,
    participantCount,
    remoteAudioCount,
    micOn,
    camOn,
    speakerMuted,
  ]);

  // Trigger automatic PiP & tap-to-return notification when user switches tabs/apps
  useEffect(() => {
    if (!active) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (autoContinuityRef.current && onBackgroundAutoPiPRef.current) {
          void onBackgroundAutoPiPRef.current();
        }
        if (
          notificationSupported &&
          notificationsEnabled &&
          window.Notification.permission === 'granted'
        ) {
          try {
            closeActiveNotification();
            const notif = new window.Notification('Olden Era · Playing lecture media', {
              body: `${hallTitle || 'Main Hall'} stays active in the background. Tap to return.`,
              tag: `olden-era-lecture-${roomCode}`,
              icon: '/icons/icon-192.png',
              silent: true,
            });
            notif.onclick = () => {
              try {
                window.focus();
                notif.close();
              } catch {
                // Ignore
              }
            };
            activeNotificationRef.current = notif;
          } catch {
            if ('serviceWorker' in navigator) {
              navigator.serviceWorker.ready
                .then((reg) =>
                  reg.showNotification('Olden Era · Playing lecture media', {
                    body: `${hallTitle || 'Main Hall'} stays active in the background. Tap to return.`,
                    tag: `olden-era-lecture-${roomCode}`,
                    icon: '/icons/icon-192.png',
                    silent: true,
                  }),
                )
                .catch(() => {});
            }
          }
        }
      } else if (document.visibilityState === 'visible') {
        closeActiveNotification();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      closeActiveNotification();
    };
  }, [
    active,
    notificationSupported,
    notificationsEnabled,
    hallTitle,
    roomCode,
    closeActiveNotification,
  ]);

  return {
    notificationSupported,
    notificationPermission,
    notificationsEnabled,
    autoContinuityEnabled,
    mediaSessionSupported,
    backgroundNotice,
    clearBackgroundNotice: () => setBackgroundNotice(null),
    toggleAutoContinuity,
    toggleLectureNotifications,
  };
}
