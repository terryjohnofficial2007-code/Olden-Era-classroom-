import { CloudProviderAvailability, StorageDestinationId } from '../types/classroom';

const DEFAULT_STORAGE_KEY = 'olden-era-default-storage';

export type CloudProviderId = 'onedrive' | 'dropbox';

interface MemoryCloudConnection {
  accessToken: string;
  accountLabel: string;
  connectedAt: number;
}

// Cloud access tokens stay strictly in JavaScript memory (never localStorage/sessionStorage)
const memoryTokens = new Map<CloudProviderId, MemoryCloudConnection>();
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const cb of listeners) cb();
}

export function subscribeCloudConnections(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getCloudConnection(provider: CloudProviderId): MemoryCloudConnection | null {
  return memoryTokens.get(provider) ?? null;
}

export function clearCloudConnection(provider: CloudProviderId): void {
  memoryTokens.delete(provider);
  notifyListeners();
}

export async function connectThirdPartyCloud(
  provider: 'onedrive' | 'dropbox',
): Promise<MemoryCloudConnection> {
  const res = await fetch(`/api/oauth/${provider}/url`);
  const data = (await res.json()) as { url?: string; error?: string };
  if (!res.ok || !data.url) {
    throw new Error(data.error || `Unable to initialize ${provider} sign-in.`);
  }

  return new Promise<MemoryCloudConnection>((resolve, reject) => {
    const popup = window.open(
      data.url,
      `olden_era_${provider}_oauth`,
      'width=540,height=660,menubar=no,toolbar=no,status=no',
    );
    if (!popup) {
      reject(
        new Error('Popup window was blocked. Please allow popups for this site and try again.'),
      );
      return;
    }

    let settled = false;
    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(closeTimer);
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const payload = event.data as {
        type?: string;
        provider?: string;
        accessToken?: string;
        accountLabel?: string;
        error?: string;
      } | null;
      if (!payload || payload.type !== 'OLDEN_ERA_CLOUD_OAUTH' || payload.provider !== provider) {
        return;
      }
      settled = true;
      cleanup();
      if (payload.error || !payload.accessToken) {
        reject(new Error(payload.error || 'Cloud connection was cancelled.'));
        return;
      }
      const conn: MemoryCloudConnection = {
        accessToken: payload.accessToken,
        accountLabel: payload.accountLabel || provider,
        connectedAt: Date.now(),
      };
      memoryTokens.set(provider, conn);
      notifyListeners();
      resolve(conn);
    };

    const closeTimer = window.setInterval(() => {
      if (popup.closed && !settled) {
        settled = true;
        cleanup();
        reject(new Error('Cloud sign-in window was closed before completing authorization.'));
      }
    }, 400);

    window.addEventListener('message', onMessage);
  });
}

export async function fetchCloudProviderAvailability(): Promise<CloudProviderAvailability> {
  const res = await fetch('/api/cloud/providers');
  if (!res.ok) {
    throw new Error('Could not check cloud storage provider status.');
  }
  const data = (await res.json()) as { providers: CloudProviderAvailability };
  return data.providers;
}

export function getSavedDefaultStorageDestination(): StorageDestinationId {
  try {
    const val = window.localStorage.getItem(DEFAULT_STORAGE_KEY);
    if (val === 'server' || val === 'device' || val === 'onedrive' || val === 'dropbox') {
      return val;
    }
  } catch {
    // Ignore storage read errors
  }
  return 'server';
}

export function saveDefaultStorageDestination(dest: StorageDestinationId): void {
  try {
    window.localStorage.setItem(DEFAULT_STORAGE_KEY, dest);
  } catch {
    // Ignore storage write errors
  }
}
