# Olden Era — Firestore Security Specification & Adversarial Test Plan

## Core Security Invariants
1. **Default Deny**: No wildcard (`/{document=**}`) allowances. Every match path explicitly grants only required operations (`get`, `list`, `create`, `update`, `delete`), or explicitly denies `list`/`delete` where prohibited.
2. **Verified Owner Isolation**:
   - `/users/{userId}`: Only an authenticated user whose `request.auth.uid == userId` may `get`, `create`, or `update` their own profile. Global `list` and `delete` are denied (`allow list, delete: if false;`) to prevent user directory scraping. Writes require `request.auth.token.email_verified == true`.
   - `/users/{userId}/private/{docId}`: `docId == 'account'`. Strictly `isOwner(userId)` for `get`, `create`, `update`; `list, delete: if false`. Isolates `email` (PII) away from `/users/{userId}`.
   - `/users/{userId}/savedHalls/{hallId}`: Strictly `isOwner(userId)` for `get`, `list`, `create`, `update`, `delete`, with `resource.data.uid == request.auth.uid` enforced on reads and `hallId` constrained by `isValidRoomCode(hallId)`.
   - `/test/connection`: Read-only (`allow get: if true; allow list, write: if false;`) strictly for verifying client SDK network connectivity at startup without exposing user data.
3. **Strict Field & Shape Validation (No Ghost Fields, Immutable Ownership)**:
   - Every `create` checks `keys().hasAll(...) && keys().hasOnly(...)` against the exact blueprint schema.
   - Every `update` checks `affectedKeys().hasOnly(...)` and immutability of `uid` and `createdAt` (plus `roomCode` on `savedHalls`).
   - All timestamps must equal `request.time`.
   - Every string length is bounded (`displayName`: 1..60, `affiliation`: 0..80, `email`: 1..160, `title`: 1..80, `hostName`: 0..60, `roomCode`: 3..24 matching `^[a-z0-9-]+$`). Base64 image strings are banned from Firestore (avatars live locally and sync via authenticated WebSocket).
   - Enums are strictly validated (`rolePreference`, `videoQuality`, `preferredTheme`, `role`).

## Dirty Dozen Adversarial Payloads (Red Team Suite)
1. **Identity Spoofing on Create**: User `alice` attempts `create` on `/users/bob` or `/users/alice` with `{ uid: "bob" }` -> **MUST DENY**.
2. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts `create` on `/users/{uid}` -> **MUST DENY**.
3. **Ghost / Privilege Escalation Field**: User attempts `create` or `update` on `/users/{uid}` injecting `{ role: "admin" }` or `{ isAdmin: true }` -> **MUST DENY**.
4. **Profile Directory Scraping (`list`)**: Authenticated user attempts `list` on `/users` or `/users/{otherUid}/savedHalls` -> **MUST DENY**.
5. **Cross-User PII Snooping**: User `alice` attempts `get` on `/users/bob/private/account` -> **MUST DENY**.
6. **Oversized String / DoS Blob Injection**: User attempts `create` on `/users/{uid}` with `displayName` length > 60 or injects a large base64 `avatarUrl` field -> **MUST DENY**.
7. **Timestamp Tampering**: User attempts `create` or `update` with backdated `createdAt` or `updatedAt` (`!= request.time`) -> **MUST DENY**.
8. **Immutable Field Mutation**: User attempts `update` on `/users/{uid}` modifying `uid` or `createdAt` -> **MUST DENY**.
9. **Path Traversal / Malformed Document ID**: User attempts `create` on `/users/alice/savedHalls/..%2Fadmin` or `/users/alice/private/secret_tokens` -> **MUST DENY**.
10. **Invalid Enum Value**: User attempts `update` on `/users/{uid}` with `videoQuality: "8k-raw"` or `rolePreference: "superadmin"` -> **MUST DENY**.
11. **RoomCode / Hall ID Mismatch**: User attempts `create` on `/users/alice/savedHalls/oak-101` with `roomCode: "other-999"` -> **MUST DENY**.
12. **Profile Deletion Attempt**: User attempts `delete` on `/users/{uid}` or `/users/{uid}/private/account` -> **MUST DENY**.
