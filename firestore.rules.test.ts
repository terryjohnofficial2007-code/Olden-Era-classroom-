/**
 * Pure TypeScript contract & Dirty Dozen security assertion suite aligned with
 * /security_spec.md and /firebase-blueprint.json.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  targetPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expectedAllowed: boolean;
  reason: string;
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{3,128}$/;
const VALID_ROOM_RE = /^[a-z0-9-]{3,24}$/;
const VALID_ROLES = new Set(['student', 'professor', 'both']);
const VALID_QUALITIES = new Set(['auto', '480p', '720p', '1080p']);
const VALID_THEMES = new Set(['light', 'dark']);

export function simulateScholarProfileCreate(
  auth: { uid: string; emailVerified: boolean } | null,
  pathUserId: string,
  payload: Record<string, unknown>,
  serverNowMs: number,
): boolean {
  if (!auth || !auth.emailVerified || auth.uid !== pathUserId || !VALID_ID_RE.test(pathUserId)) {
    return false;
  }
  const requiredKeys = [
    'uid',
    'displayName',
    'affiliation',
    'rolePreference',
    'videoQuality',
    'preferredTheme',
    'createdAt',
    'updatedAt',
  ];
  const keys = Object.keys(payload);
  if (keys.length !== requiredKeys.length || !requiredKeys.every((k) => keys.includes(k))) {
    return false;
  }
  if (payload.uid !== auth.uid) return false;
  if (
    typeof payload.displayName !== 'string' ||
    payload.displayName.length < 1 ||
    payload.displayName.length > 60
  ) {
    return false;
  }
  if (typeof payload.affiliation !== 'string' || payload.affiliation.length > 80) {
    return false;
  }
  if (typeof payload.rolePreference !== 'string' || !VALID_ROLES.has(payload.rolePreference)) {
    return false;
  }
  if (typeof payload.videoQuality !== 'string' || !VALID_QUALITIES.has(payload.videoQuality)) {
    return false;
  }
  if (typeof payload.preferredTheme !== 'string' || !VALID_THEMES.has(payload.preferredTheme)) {
    return false;
  }
  return payload.createdAt === serverNowMs && payload.updatedAt === serverNowMs;
}

export function simulateSavedHallCreate(
  auth: { uid: string; emailVerified: boolean } | null,
  pathUserId: string,
  hallId: string,
  payload: Record<string, unknown>,
  serverNowMs: number,
): boolean {
  if (
    !auth ||
    !auth.emailVerified ||
    auth.uid !== pathUserId ||
    !VALID_ID_RE.test(pathUserId) ||
    !VALID_ROOM_RE.test(hallId)
  ) {
    return false;
  }
  const requiredKeys = ['uid', 'roomCode', 'title', 'hostName', 'role', 'lastVisitedAt'];
  const keys = Object.keys(payload);
  if (keys.length !== requiredKeys.length || !requiredKeys.every((k) => keys.includes(k))) {
    return false;
  }
  if (payload.uid !== auth.uid || payload.roomCode !== hallId) return false;
  if (typeof payload.title !== 'string' || payload.title.length < 1 || payload.title.length > 80) {
    return false;
  }
  if (typeof payload.hostName !== 'string' || payload.hostName.length > 60) {
    return false;
  }
  if (payload.role !== 'professor' && payload.role !== 'student') return false;
  return payload.lastVisitedAt === serverNowMs;
}

export const DIRTY_DOZEN_SPECS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Create',
    targetPath: '/users/alice',
    operation: 'create',
    expectedAllowed: false,
    reason: 'uid inside document must match request.auth.uid',
  },
  {
    id: 2,
    name: 'Unverified Email Write',
    targetPath: '/users/alice',
    operation: 'create',
    expectedAllowed: false,
    reason: 'email_verified must be true',
  },
  {
    id: 3,
    name: 'Ghost Privilege Escalation Field',
    targetPath: '/users/alice',
    operation: 'create',
    expectedAllowed: false,
    reason: 'unexpected field role/isAdmin rejected by keys().hasOnly()',
  },
  {
    id: 4,
    name: 'User Directory Scraping',
    targetPath: '/users',
    operation: 'list',
    expectedAllowed: false,
    reason: 'allow list: if false on /users/{userId}',
  },
  {
    id: 5,
    name: 'Cross-User PII Snooping',
    targetPath: '/users/bob/private/account',
    operation: 'get',
    expectedAllowed: false,
    reason: 'strict owner match required',
  },
  {
    id: 6,
    name: 'Oversized String / Base64 Blob Injection',
    targetPath: '/users/alice',
    operation: 'create',
    expectedAllowed: false,
    reason: 'displayName > 60 chars and avatarUrl field rejected',
  },
  {
    id: 7,
    name: 'Timestamp Tampering',
    targetPath: '/users/alice',
    operation: 'create',
    expectedAllowed: false,
    reason: 'createdAt/updatedAt must equal request.time',
  },
  {
    id: 8,
    name: 'Immutable Field Mutation',
    targetPath: '/users/alice',
    operation: 'update',
    expectedAllowed: false,
    reason: 'uid and createdAt cannot be mutated',
  },
  {
    id: 9,
    name: 'Path Traversal / Invalid Doc ID',
    targetPath: '/users/alice/savedHalls/../admin',
    operation: 'create',
    expectedAllowed: false,
    reason: 'isValidRoomCode rejects non-[a-z0-9-] IDs',
  },
  {
    id: 10,
    name: 'Invalid Enum Value',
    targetPath: '/users/alice',
    operation: 'create',
    expectedAllowed: false,
    reason: 'videoQuality and rolePreference enforce closed enum sets',
  },
  {
    id: 11,
    name: 'RoomCode / Hall ID Mismatch',
    targetPath: '/users/alice/savedHalls/oak-101',
    operation: 'create',
    expectedAllowed: false,
    reason: 'roomCode field must equal hallId',
  },
  {
    id: 12,
    name: 'Profile Deletion Attempt',
    targetPath: '/users/alice',
    operation: 'delete',
    expectedAllowed: false,
    reason: 'allow delete: if false on user profile and private account docs',
  },
];

export function runDirtyDozenSelfCheck(): void {
  const now = 1700000000000;
  const alice = { uid: 'alice_123', emailVerified: true };
  const unverified = { uid: 'alice_123', emailVerified: false };

  const checks: Array<[string, boolean, boolean]> = [
    [
      'valid profile create',
      simulateScholarProfileCreate(
        alice,
        'alice_123',
        {
          uid: 'alice_123',
          displayName: 'Prof. Vance',
          affiliation: 'Oxford',
          rolePreference: 'professor',
          videoQuality: '720p',
          preferredTheme: 'dark',
          createdAt: now,
          updatedAt: now,
        },
        now,
      ),
      true,
    ],
    [
      'identity spoof',
      simulateScholarProfileCreate(
        alice,
        'alice_123',
        {
          uid: 'bob_999',
          displayName: 'Prof. Vance',
          affiliation: 'Oxford',
          rolePreference: 'professor',
          videoQuality: '720p',
          preferredTheme: 'dark',
          createdAt: now,
          updatedAt: now,
        },
        now,
      ),
      false,
    ],
    [
      'unverified email',
      simulateScholarProfileCreate(
        unverified,
        'alice_123',
        {
          uid: 'alice_123',
          displayName: 'Prof. Vance',
          affiliation: 'Oxford',
          rolePreference: 'professor',
          videoQuality: '720p',
          preferredTheme: 'dark',
          createdAt: now,
          updatedAt: now,
        },
        now,
      ),
      false,
    ],
    [
      'ghost field / base64 blob',
      simulateScholarProfileCreate(
        alice,
        'alice_123',
        {
          uid: 'alice_123',
          displayName: 'Prof. Vance',
          affiliation: 'Oxford',
          rolePreference: 'professor',
          videoQuality: '720p',
          preferredTheme: 'dark',
          avatarUrl: 'data:image/png;base64,AAAA',
          createdAt: now,
          updatedAt: now,
        },
        now,
      ),
      false,
    ],
    [
      'timestamp tampering',
      simulateScholarProfileCreate(
        alice,
        'alice_123',
        {
          uid: 'alice_123',
          displayName: 'Prof. Vance',
          affiliation: 'Oxford',
          rolePreference: 'professor',
          videoQuality: '720p',
          preferredTheme: 'dark',
          createdAt: now - 5000,
          updatedAt: now,
        },
        now,
      ),
      false,
    ],
    [
      'hall id mismatch',
      simulateSavedHallCreate(
        alice,
        'alice_123',
        'oak-101',
        {
          uid: 'alice_123',
          roomCode: 'elm-999',
          title: 'Seminar',
          hostName: 'Vance',
          role: 'student',
          lastVisitedAt: now,
        },
        now,
      ),
      false,
    ],
  ];

  for (const [label, actual, expected] of checks) {
    if (actual !== expected) {
      throw new Error(`Security spec check failed for ${label}: expected ${expected}, got ${actual}`);
    }
  }
}
