export const ROOM_CODE_REGEX = /^[a-z0-9-]{3,24}$/;

const UNICODE_DASH_REGEX = /[\u2010\u2011\u2012\u2013\u2014\u2015\u2212\uFE58\uFE63\uFF0D]/g;
const CLIENT_SESSION_KEY = 'olden_era_client_session_id';
const PERSISTENT_CHAT_OWNER_KEY = 'olden_era_chat_owner_id';

function normalizeDashesAndDecode(raw: string): string {
  let working = raw.replace(UNICODE_DASH_REGEX, '-').trim();
  if (working.includes('%')) {
    try {
      working = decodeURIComponent(working).replace(UNICODE_DASH_REGEX, '-');
    } catch {
      // Ignore malformed percent-encoding
    }
  }
  return working;
}

/**
 * Extracts and normalizes an Olden Era Main Hall invitation code from raw text,
 * multi-word/multi-line WhatsApp/SMS/email messages, or pasted URLs without
 * stripping legitimate prefixes such as `hall-101` or `room-42`.
 */
export function extractRoomCode(raw: string): string {
  const normalized = normalizeDashesAndDecode(raw);
  if (!normalized) return '';

  // 1. URL or query/hash parameter anywhere in the pasted message
  const queryMatch = normalized.match(/[?&#]room=([a-zA-Z0-9-]{1,40})/i);
  if (queryMatch?.[1]) {
    return queryMatch[1].trim().toLowerCase().slice(0, 24);
  }

  // 2. Full URL parsing fallback
  const urlCandidate = normalized.match(/https?:\/\/[^\s"'<>]+/i)?.[0];
  if (urlCandidate) {
    try {
      const parsed = new URL(urlCandidate);
      const param = parsed.searchParams.get('room');
      if (param) {
        return normalizeDashesAndDecode(param).toLowerCase().slice(0, 24);
      }
    } catch {
      // Ignore malformed URL and continue
    }
  }

  // 3. Explicit labeled invitation inside text (e.g. "Join my hall! Code: oak-742b", "Room = hall-101")
  const labeledMatch = normalized.match(
    /(?:^|[\s([{"'`])(?:code|room|hall|invite|id|pin)\s*(?:is|:|=|#)\s*["'`(<[\s]*([a-zA-Z0-9][a-zA-Z0-9-]{1,22}[a-zA-Z0-9]|[a-zA-Z0-9]{3,24})/i,
  );
  if (labeledMatch?.[1]) {
    return labeledMatch[1].toLowerCase().slice(0, 24);
  }

  // 4. Multi-word/multi-line chat share message: pick hyphenated code token first, then valid code token
  if (/\s/.test(normalized)) {
    const tokens = normalized
      .split(/\s+/)
      .map((t) =>
        t
          .replace(/^["'`(<[\s]+|["'`.,;!?)>\]\s]+$/g, '')
          .toLowerCase(),
      )
      .filter(Boolean);

    const hyphenated = tokens.find(
      (t) => t.includes('-') && /^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(t) && ROOM_CODE_REGEX.test(t),
    );
    if (hyphenated) return hyphenated.slice(0, 24);

    const stopWords = new Set([
      'code',
      'room',
      'hall',
      'main',
      'open',
      'join',
      'enter',
      'invite',
      'link',
      'here',
      'this',
      'that',
      'with',
      'from',
      'your',
      'our',
      'for',
      'the',
      'and',
      'olden',
      'era',
      'class',
      'lecture',
      'session',
      'please',
      'use',
    ]);
    for (let i = tokens.length - 1; i >= 0; i--) {
      const candidate = tokens[i];
      if (!stopWords.has(candidate) && ROOM_CODE_REGEX.test(candidate)) {
        return candidate.slice(0, 24);
      }
    }
  }

  // 5. Direct code input: strip surrounding quotes/punctuation without touching internal hyphens or prefixes like "hall-101"
  const single = normalized
    .replace(/^["'`(<[\s]+|["'`.,;!?)>\]\s]+$/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '');

  return single.slice(0, 24);
}

/**
 * Light-touch normalization for interactive <input onChange> typing:
 * extracts full codes when pasting URLs/messages, while letting users type
 * characters and prefixes like "hall-101" naturally without eating characters.
 */
export function normalizeRoomCodeInput(raw: string): string {
  const dashed = raw.replace(UNICODE_DASH_REGEX, '-');
  if (
    /https?:\/\//i.test(dashed) ||
    /[?&#]room=/i.test(dashed) ||
    /[:=#]/.test(dashed) ||
    /\s{1,}\S/.test(dashed.trim())
  ) {
    const extracted = extractRoomCode(dashed);
    if (extracted) return extracted;
  }
  return dashed
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 24);
}

export function isValidRoomCode(raw: string): boolean {
  return ROOM_CODE_REGEX.test(extractRoomCode(raw));
}

export function buildRoomShareUrl(roomCode: string): string {
  const normalized = extractRoomCode(roomCode);
  if (typeof window === 'undefined') {
    return `?room=${encodeURIComponent(normalized)}`;
  }
  return `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(normalized)}`;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(textarea);
  return ok;
}

export function getOrCreateClientSessionId(): string {
  if (typeof window === 'undefined') {
    return `ses-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
  try {
    const existing = window.sessionStorage.getItem(CLIENT_SESSION_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const created =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `ses-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem(CLIENT_SESSION_KEY, created);
    return created;
  } catch {
    return `ses-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function getOrCreatePersistentChatOwnerId(): string {
  if (typeof window === 'undefined') {
    return getOrCreateClientSessionId();
  }
  try {
    const existing = window.localStorage.getItem(PERSISTENT_CHAT_OWNER_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const legacySessionId = window.sessionStorage.getItem(CLIENT_SESSION_KEY);
    const chosen =
      legacySessionId && /^[a-zA-Z0-9_-]{8,64}$/.test(legacySessionId)
        ? legacySessionId
        : typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `own-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(PERSISTENT_CHAT_OWNER_KEY, chosen);
    return chosen;
  } catch {
    return getOrCreateClientSessionId();
  }
}
