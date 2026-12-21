import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let cachedPrompt: BeforeInstallPromptEvent | null = null;
let cachedInstalled = false;
let listenerAttached = false;
const promptSubscribers = new Set<() => void>();

function notifyPromptSubscribers(): void {
  for (const cb of promptSubscribers) cb();
}

function attachGlobalListeners(): void {
  if (listenerAttached || typeof window === 'undefined') return;
  listenerAttached = true;

  cachedInstalled =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    cachedPrompt = e as BeforeInstallPromptEvent;
    notifyPromptSubscribers();
  });

  window.addEventListener('appinstalled', () => {
    cachedInstalled = true;
    cachedPrompt = null;
    notifyPromptSubscribers();
  });
}

export function usePWAInstall() {
  attachGlobalListeners();

  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(cachedPrompt);
  const [isInstalled, setIsInstalled] = useState<boolean>(cachedInstalled);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const userAgent = window.navigator.userAgent.toLowerCase();
    const isIOSDevice =
      /iphone|ipad|ipod/.test(userAgent) ||
      (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
    setIsIOS(isIOSDevice);

    const sync = () => {
      setDeferredPrompt(cachedPrompt);
      setIsInstalled(cachedInstalled);
    };
    promptSubscribers.add(sync);
    sync();

    return () => {
      promptSubscribers.delete(sync);
    };
  }, []);

  const install = async (): Promise<boolean> => {
    const activePrompt = cachedPrompt ?? deferredPrompt;
    if (!activePrompt) return false;
    await activePrompt.prompt();
    const { outcome } = await activePrompt.userChoice;
    if (outcome === 'accepted') {
      cachedInstalled = true;
      cachedPrompt = null;
      notifyPromptSubscribers();
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}
