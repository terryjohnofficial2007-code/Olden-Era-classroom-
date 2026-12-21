import type { ClassroomRole } from '../types/classroom';
import { extractRoomCode, isValidRoomCode } from './rooms';

export interface LocalSavedHall {
  roomCode: string;
  title: string;
  hostName: string;
  role: ClassroomRole;
  lastVisitedAtMs: number;
}

const RECENT_HALLS_STORAGE_KEY = 'olden-era-recent-halls';

export function getSavedHalls(): LocalSavedHall[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_HALLS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const results: LocalSavedHall[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Partial<LocalSavedHall>;
      const code = typeof obj.roomCode === 'string' ? extractRoomCode(obj.roomCode) : '';
      if (!isValidRoomCode(code)) continue;
      results.push({
        roomCode: code,
        title:
          typeof obj.title === 'string' && obj.title.trim()
            ? obj.title.trim().slice(0, 80)
            : `Main Hall ${code}`,
        hostName: typeof obj.hostName === 'string' ? obj.hostName.trim().slice(0, 60) : '',
        role: obj.role === 'professor' ? 'professor' : 'student',
        lastVisitedAtMs:
          typeof obj.lastVisitedAtMs === 'number' && Number.isFinite(obj.lastVisitedAtMs)
            ? obj.lastVisitedAtMs
            : Date.now(),
      });
    }
    return results.slice(0, 12);
  } catch {
    return [];
  }
}

export function saveVisitedHallLocal(input: {
  roomCode: string;
  title: string;
  hostName: string;
  role: ClassroomRole;
}): LocalSavedHall[] {
  const cleanCode = extractRoomCode(input.roomCode);
  if (!isValidRoomCode(cleanCode)) return getSavedHalls();

  const nextItem: LocalSavedHall = {
    roomCode: cleanCode,
    title: input.title.trim().slice(0, 80) || `Main Hall ${cleanCode}`,
    hostName: input.hostName.trim().slice(0, 60),
    role: input.role,
    lastVisitedAtMs: Date.now(),
  };

  const nextList = [
    nextItem,
    ...getSavedHalls().filter((item) => item.roomCode !== cleanCode),
  ].slice(0, 12);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENT_HALLS_STORAGE_KEY, JSON.stringify(nextList));
    } catch {
      // Ignore storage quota/access errors
    }
  }
  return nextList;
}

export function removeSavedHallLocal(roomCode: string): LocalSavedHall[] {
  const cleanCode = extractRoomCode(roomCode);
  const nextList = getSavedHalls().filter((item) => item.roomCode !== cleanCode);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENT_HALLS_STORAGE_KEY, JSON.stringify(nextList));
    } catch {
      // Ignore storage access errors
    }
  }
  return nextList;
}
