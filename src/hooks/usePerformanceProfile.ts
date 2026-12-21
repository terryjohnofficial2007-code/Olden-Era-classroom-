import { useEffect, useMemo, useState } from 'react';
import {
  EffectivePerformanceProfile,
  NetworkTelemetrySnapshot,
  PerformanceProfilePreference,
} from '../types/classroom';

const PROFILE_STORAGE_KEY = 'olden-era-performance-profile';

interface NavigatorNetworkInfo {
  downlink?: number;
  effectiveType?: string;
  saveData?: boolean;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

function readPreference(): PerformanceProfilePreference {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw === 'auto' || raw === 'full' || raw === 'balanced' || raw === 'lite') {
      return raw;
    }
  } catch {
    // Ignore storage issues
  }
  return 'auto';
}

export function usePerformanceProfile(liveTelemetry?: {
  rttMs: number | null;
  packetLossPct: number | null;
}) {
  const [preference, setPreferenceState] =
    useState<PerformanceProfilePreference>(readPreference);
  const [online, setOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [netInfo, setNetInfo] = useState<{
    downlinkMbps: number | null;
    effectiveType: string | null;
    saveData: boolean;
  }>(() => {
    const conn =
      typeof navigator !== 'undefined'
        ? ((navigator as unknown as { connection?: NavigatorNetworkInfo }).connection ?? null)
        : null;
    return {
      downlinkMbps: typeof conn?.downlink === 'number' ? conn.downlink : null,
      effectiveType: typeof conn?.effectiveType === 'string' ? conn.effectiveType : null,
      saveData: Boolean(conn?.saveData),
    };
  });

  const hardware = useMemo(() => {
    const cores =
      typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
        ? navigator.hardwareConcurrency
        : null;
    const memoryGb =
      typeof navigator !== 'undefined' &&
      typeof (navigator as unknown as { deviceMemory?: number }).deviceMemory === 'number'
        ? (navigator as unknown as { deviceMemory: number }).deviceMemory
        : null;
    const isCoarsePointer =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;
    return { cores, memoryGb, isCoarsePointer };
  }, []);

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const conn = (navigator as unknown as { connection?: NavigatorNetworkInfo }).connection;
    const syncConn = () => {
      if (!conn) return;
      setNetInfo({
        downlinkMbps: typeof conn.downlink === 'number' ? conn.downlink : null,
        effectiveType: typeof conn.effectiveType === 'string' ? conn.effectiveType : null,
        saveData: Boolean(conn.saveData),
      });
    };
    conn?.addEventListener?.('change', syncConn);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      conn?.removeEventListener?.('change', syncConn);
    };
  }, []);

  const setPreference = (next: PerformanceProfilePreference) => {
    setPreferenceState(next);
    try {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, next);
    } catch {
      // Ignore storage error
    }
  };

  const networkTelemetry: NetworkTelemetrySnapshot = useMemo(() => {
    const rttMs = liveTelemetry?.rttMs ?? null;
    const packetLossPct = liveTelemetry?.packetLossPct ?? null;

    let health: NetworkTelemetrySnapshot['health'] = 'good';
    if (!online) {
      health = 'offline';
    } else if (
      (typeof rttMs === 'number' && rttMs > 280) ||
      (typeof packetLossPct === 'number' && packetLossPct > 4) ||
      netInfo.effectiveType === 'slow-2g' ||
      netInfo.effectiveType === '2g' ||
      (typeof netInfo.downlinkMbps === 'number' && netInfo.downlinkMbps < 1.0)
    ) {
      health = 'poor';
    } else if (
      (typeof rttMs === 'number' && rttMs > 140) ||
      (typeof packetLossPct === 'number' && packetLossPct > 1.5) ||
      netInfo.effectiveType === '3g' ||
      (typeof netInfo.downlinkMbps === 'number' && netInfo.downlinkMbps < 3.0)
    ) {
      health = 'fair';
    }

    return {
      online,
      rttMs,
      packetLossPct,
      downlinkMbps: netInfo.downlinkMbps,
      effectiveType: netInfo.effectiveType,
      health,
    };
  }, [online, netInfo, liveTelemetry?.rttMs, liveTelemetry?.packetLossPct]);

  const detectedProfile: EffectivePerformanceProfile = useMemo(() => {
    const lowRam = hardware.memoryGb !== null && hardware.memoryGb <= 2;
    const lowCpu = hardware.cores !== null && hardware.cores <= 2;
    const midHardware =
      (hardware.memoryGb !== null && hardware.memoryGb <= 4) ||
      (hardware.cores !== null && hardware.cores <= 4) ||
      hardware.isCoarsePointer;

    if (
      lowRam ||
      lowCpu ||
      netInfo.saveData ||
      networkTelemetry.health === 'poor' ||
      networkTelemetry.health === 'offline'
    ) {
      return 'lite';
    }
    if (midHardware || networkTelemetry.health === 'fair') {
      return 'balanced';
    }
    return 'full';
  }, [hardware, netInfo.saveData, networkTelemetry.health]);

  const effectiveProfile: EffectivePerformanceProfile =
    preference === 'auto' ? detectedProfile : preference;

  const caps = useMemo(() => {
    if (effectiveProfile === 'lite') {
      return {
        maxVideoFps: 15,
        maxFilterFps: 0, // Bypass canvas filter loop completely to protect CPU/battery
        maxPeerSlots: 8,
        reduceAnimations: true,
        galleryPageSize: 8,
      };
    }
    if (effectiveProfile === 'balanced') {
      return {
        maxVideoFps: 24,
        maxFilterFps: 18,
        maxPeerSlots: 16,
        reduceAnimations: false,
        galleryPageSize: 12,
      };
    }
    return {
      maxVideoFps: 30,
      maxFilterFps: 24,
      maxPeerSlots: 28,
      reduceAnimations: false,
      galleryPageSize: 16,
    };
  }, [effectiveProfile]);

  return {
    preference,
    setPreference,
    detectedProfile,
    effectiveProfile,
    hardware,
    networkTelemetry,
    caps,
  };
}
