const SHORTENER_HOSTS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'ow.ly',
  'rebrand.ly',
  'shorturl.at',
  'goo.gl',
  'rb.gy',
  'is.gd',
  'buff.ly',
  'tiny.cc',
  'lnkd.in',
  'aka.ms',
  's.id',
  'cutt.ly',
  'cli.re',
  'v.gd',
  'youtu.be',
]);

const REDIRECT_PARAM_KEYS = new Set([
  'url',
  'u',
  'redirect',
  'redirect_url',
  'redirect_uri',
  'target',
  'dest',
  'destination',
  'next',
  'continue',
  'goto',
  'to',
  'r',
]);

const SENSITIVE_QUERY_PARAMS = new Set([
  'verificationtoken',
  'token',
  'auth',
  'session',
  'clientsessionid',
]);

const BLOCKED_SCHEMES = new Set([
  'javascript:',
  'data:',
  'vbscript:',
  'file:',
  'blob:',
  'about:',
  'chrome:',
  'edge:',
  'filesystem:',
]);

const ROOM_CODE_REGEX = /^[a-z0-9-]{3,24}$/;

export interface LinkClassification {
  kind: 'internal' | 'external' | 'blocked';
  raw: string;
  safeHref: string;
  hostname: string;
  protocol: string;
  isShortenedOrRedirect: boolean;
  isInsecureHttp: boolean;
  isExternalApp: boolean;
  internalRoomCode?: string;
  reason?: string;
}

export type MessageToken =
  | {
      type: 'text';
      value: string;
    }
  | {
      type: 'link';
      value: string;
      classification: LinkClassification;
    };

function trimTrailingPunctuation(candidate: string): { clean: string; trailing: string } {
  let clean = candidate;
  let trailing = '';

  while (clean.length > 0) {
    const last = clean[clean.length - 1];
    if (/[.,;!?'"\]]/.test(last)) {
      trailing = last + trailing;
      clean = clean.slice(0, -1);
      continue;
    }
    if (last === ')') {
      const openCount = (clean.match(/\(/g) ?? []).length;
      const closeCount = (clean.match(/\)/g) ?? []).length;
      if (closeCount > openCount) {
        trailing = last + trailing;
        clean = clean.slice(0, -1);
        continue;
      }
    }
    break;
  }

  return { clean, trailing };
}

export function classifyLink(rawInput: string, currentOrigin?: string): LinkClassification {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      kind: 'blocked',
      raw: rawInput,
      safeHref: '',
      hostname: '',
      protocol: '',
      isShortenedOrRedirect: false,
      isInsecureHttp: false,
      isExternalApp: false,
      reason: 'Empty destination.',
    };
  }

  // Normalize common control/whitespace obfuscation inside schemes (e.g. "java\tscript:")
  const compactPrefix = trimmed.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
  for (const scheme of BLOCKED_SCHEMES) {
    if (compactPrefix.startsWith(scheme)) {
      return {
        kind: 'blocked',
        raw: rawInput,
        safeHref: '',
        hostname: 'Blocked link',
        protocol: scheme,
        isShortenedOrRedirect: false,
        isInsecureHttp: false,
        isExternalApp: false,
        reason: `Links using the "${scheme}" scheme are blocked for classroom safety.`,
      };
    }
  }

  let normalizedInput = trimmed;
  if (/^www\./i.test(normalizedInput)) {
    normalizedInput = `https://${normalizedInput}`;
  }

  const origin =
    currentOrigin ??
    (typeof window !== 'undefined' ? window.location.origin : 'https://olden-era.local');

  let parsed: URL;
  try {
    parsed = new URL(normalizedInput, origin);
  } catch {
    return {
      kind: 'blocked',
      raw: rawInput,
      safeHref: '',
      hostname: '',
      protocol: '',
      isShortenedOrRedirect: false,
      isInsecureHttp: false,
      isExternalApp: false,
      reason: 'Destination is not a valid web address.',
    };
  }

  const proto = parsed.protocol.toLowerCase();
  if (BLOCKED_SCHEMES.has(proto)) {
    return {
      kind: 'blocked',
      raw: rawInput,
      safeHref: '',
      hostname: 'Blocked link',
      protocol: proto,
      isShortenedOrRedirect: false,
      isInsecureHttp: false,
      isExternalApp: false,
      reason: `Links using the "${proto}" scheme are blocked for classroom safety.`,
    };
  }

  if (proto === 'mailto:') {
    const email = parsed.pathname || trimmed.slice(7);
    const domain = email.includes('@') ? email.split('@')[1] : email;
    return {
      kind: 'external',
      raw: rawInput,
      safeHref: `mailto:${email}`,
      hostname: domain ? `Email (${domain})` : 'Email Application',
      protocol: proto,
      isShortenedOrRedirect: false,
      isInsecureHttp: false,
      isExternalApp: true,
    };
  }

  if (proto !== 'http:' && proto !== 'https:') {
    return {
      kind: 'blocked',
      raw: rawInput,
      safeHref: '',
      hostname: parsed.hostname || 'Unsupported protocol',
      protocol: proto,
      isShortenedOrRedirect: false,
      isInsecureHttp: false,
      isExternalApp: false,
      reason: `Unsupported link protocol (${proto}). Only standard web links are permitted.`,
    };
  }

  if (!parsed.hostname) {
    return {
      kind: 'blocked',
      raw: rawInput,
      safeHref: '',
      hostname: '',
      protocol: proto,
      isShortenedOrRedirect: false,
      isInsecureHttp: false,
      isExternalApp: false,
      reason: 'Missing destination hostname.',
    };
  }

  // Strip any accidental credential/session params before leaving Olden Era
  for (const key of Array.from(parsed.searchParams.keys())) {
    if (SENSITIVE_QUERY_PARAMS.has(key.toLowerCase())) {
      parsed.searchParams.delete(key);
    }
  }

  const hostLower = parsed.hostname.toLowerCase();
  const isSameOrigin = parsed.origin === origin;
  const isTrustedInternalPath =
    parsed.pathname === '/' || parsed.pathname === '/index.html';

  if (isSameOrigin && isTrustedInternalPath) {
    const rawRoom = parsed.searchParams.get('room')?.trim().toLowerCase() ?? '';
    const internalRoomCode = ROOM_CODE_REGEX.test(rawRoom) ? rawRoom : undefined;
    return {
      kind: 'internal',
      raw: rawInput,
      safeHref: parsed.toString(),
      hostname: hostLower,
      protocol: proto,
      isShortenedOrRedirect: false,
      isInsecureHttp: false,
      isExternalApp: false,
      internalRoomCode,
    };
  }

  const bareHost = hostLower.replace(/^www\./, '');
  let hasRedirectParam = false;
  for (const key of parsed.searchParams.keys()) {
    if (REDIRECT_PARAM_KEYS.has(key.toLowerCase())) {
      hasRedirectParam = true;
      break;
    }
  }
  const isShortenedOrRedirect = SHORTENER_HOSTS.has(bareHost) || hasRedirectParam;

  return {
    kind: 'external',
    raw: rawInput,
    safeHref: parsed.toString(),
    hostname: hostLower,
    protocol: proto,
    isShortenedOrRedirect,
    isInsecureHttp: proto === 'http:',
    isExternalApp: false,
  };
}

const URL_TOKEN_REGEX =
  /((?:https?:\/\/|www\.|(?:javascript|data|vbscript|file|blob|about|mailto):)[^\s<>"{}|\\^`[\]]+)/gi;

export function tokenizeMessageLinks(text: string, currentOrigin?: string): MessageToken[] {
  if (!text) return [];
  const tokens: MessageToken[] = [];
  let lastIndex = 0;

  URL_TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = URL_TOKEN_REGEX.exec(text)) !== null) {
    const matchStart = match.index;
    const rawMatched = match[0];

    if (matchStart > lastIndex) {
      tokens.push({ type: 'text', value: text.slice(lastIndex, matchStart) });
    }

    const { clean, trailing } = trimTrailingPunctuation(rawMatched);
    if (clean.length > 0) {
      const classification = classifyLink(clean, currentOrigin);
      tokens.push({
        type: 'link',
        value: clean,
        classification,
      });
    }
    if (trailing.length > 0) {
      tokens.push({ type: 'text', value: trailing });
    }

    lastIndex = matchStart + rawMatched.length;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return tokens;
}
