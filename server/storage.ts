import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  AttendanceAuditEntry,
  AttendanceEntryRecord,
  AttendanceSessionRecord,
  LectureRecordingRecord,
} from '../src/types/classroom.ts';

export const DATA_ROOT = path.resolve(process.cwd(), '.data');
export const RECORDINGS_DIR = path.resolve(DATA_ROOT, 'recordings');
export const CHUNKS_DIR = path.resolve(DATA_ROOT, 'chunks');
export const ARCHIVE_FILE = path.resolve(DATA_ROOT, 'archive.json');
export const ATTENDANCE_FILE = path.resolve(DATA_ROOT, 'attendance.json');

export const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{4,64}$/;
export const MAX_RECORDING_SIZE_BYTES = 1024 * 1024 * 1024; // 1 GB safety quota per recording
export const DEFAULT_SERVER_RETENTION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export interface InternalRecordingRecord extends LectureRecordingRecord {
  lecturerClientId: string;
  fileNameOnDisk: string | null;
  captionsFileOnDisk: string | null;
  sha256: string | null;
  chunkSizeBytes: number;
}

export interface InternalAttendanceSession extends AttendanceSessionRecord {
  lecturerClientId: string;
}

let writeQueue: Promise<unknown> = Promise.resolve();

function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(task, task);
  writeQueue = next.catch(() => {});
  return next;
}

export function safeResolveUnder(baseDir: string, ...segments: string[]): string {
  const root = path.resolve(baseDir);
  const target = path.resolve(root, ...segments);
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new Error('Path traversal attempt blocked.');
  }
  return target;
}

export function sanitizeFilenamePart(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9 _-]+/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

export function buildDownloadFilename(
  title: string,
  hallTitle: string,
  ext: 'mp4' | 'webm',
): string {
  const t = sanitizeFilenamePart(title, 'Olden-Era-Lecture');
  const h = sanitizeFilenamePart(hallTitle, 'Main-Hall');
  return `${t}-${h}.${ext}`;
}

export async function ensureDataDirs(): Promise<void> {
  await fsp.mkdir(DATA_ROOT, { recursive: true });
  await fsp.mkdir(RECORDINGS_DIR, { recursive: true });
  await fsp.mkdir(CHUNKS_DIR, { recursive: true });
}

async function readJsonFile<T>(filePath: string, fallback: T): Promise<T> {
  try {
    const raw = await fsp.readFile(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  await ensureDataDirs();
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fsp.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await fsp.rename(tmpPath, filePath);
}

const recordingsCache = new Map<string, InternalRecordingRecord>();
const attendanceCache = new Map<string, InternalAttendanceSession>();
let storesLoaded = false;

export async function loadPersistentStores(): Promise<void> {
  if (storesLoaded) return;
  await ensureDataDirs();

  const savedRecordings = await readJsonFile<InternalRecordingRecord[]>(ARCHIVE_FILE, []);
  recordingsCache.clear();
  for (const item of savedRecordings) {
    if (item && typeof item.id === 'string' && SAFE_ID_REGEX.test(item.id)) {
      // Recover interrupted processing states cleanly as failed with retry guidance
      if (item.status === 'processing' || item.status === 'recording') {
        item.status = 'failed';
        item.errorMessage =
          'Server restarted before processing completed. You can retry upload or finalization.';
      }
      recordingsCache.set(item.id, item);
    }
  }

  const savedAttendance = await readJsonFile<InternalAttendanceSession[]>(ATTENDANCE_FILE, []);
  attendanceCache.clear();
  for (const sess of savedAttendance) {
    if (sess && typeof sess.id === 'string' && SAFE_ID_REGEX.test(sess.id)) {
      attendanceCache.set(sess.id, sess);
    }
  }

  storesLoaded = true;
}

async function persistRecordings(): Promise<void> {
  const list = Array.from(recordingsCache.values()).sort((a, b) => b.createdAt - a.createdAt);
  await enqueueWrite(() => atomicWriteJson(ARCHIVE_FILE, list));
}

async function persistAttendance(): Promise<void> {
  const list = Array.from(attendanceCache.values()).sort((a, b) => b.createdAt - a.createdAt);
  await enqueueWrite(() => atomicWriteJson(ATTENDANCE_FILE, list));
}

export function toPublicRecording(rec: InternalRecordingRecord): LectureRecordingRecord {
  const {
    lecturerClientId: _clientId,
    fileNameOnDisk: _file,
    captionsFileOnDisk: _capFile,
    sha256: _sha,
    chunkSizeBytes: _chunkSize,
    ...pub
  } = rec;
  return pub;
}

export async function listRoomRecordings(
  roomCode: string,
  includeUnpublished: boolean,
): Promise<InternalRecordingRecord[]> {
  await loadPersistentStores();
  const normalized = roomCode.trim().toLowerCase();
  return Array.from(recordingsCache.values())
    .filter(
      (r) =>
        r.roomCode === normalized &&
        (includeUnpublished || (r.published && r.status === 'ready')),
    )
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function getRecordingById(id: string): Promise<InternalRecordingRecord | null> {
  await loadPersistentStores();
  if (!SAFE_ID_REGEX.test(id)) return null;
  return recordingsCache.get(id) ?? null;
}

export async function createRecordingRecord(
  record: InternalRecordingRecord,
  captionsVtt?: string | null,
): Promise<InternalRecordingRecord> {
  await loadPersistentStores();
  const chunkDir = safeResolveUnder(CHUNKS_DIR, record.id);
  await fsp.mkdir(chunkDir, { recursive: true });

  if (captionsVtt && captionsVtt.trim().length > 0) {
    const capName = `${record.id}.vtt`;
    const capPath = safeResolveUnder(RECORDINGS_DIR, capName);
    await fsp.writeFile(capPath, captionsVtt, 'utf8');
    record.captionsFileOnDisk = capName;
    record.hasCaptions = true;
  }

  recordingsCache.set(record.id, record);
  await persistRecordings();
  return record;
}

export async function saveRecordingChunk(
  id: string,
  chunkIndex: number,
  data: Buffer,
): Promise<InternalRecordingRecord> {
  await loadPersistentStores();
  const rec = recordingsCache.get(id);
  if (!rec) throw new Error('Recording not found.');
  if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex > 20000) {
    throw new Error('Invalid chunk index.');
  }

  const chunkDir = safeResolveUnder(CHUNKS_DIR, id);
  await fsp.mkdir(chunkDir, { recursive: true });
  const chunkPath = safeResolveUnder(chunkDir, `${String(chunkIndex).padStart(6, '0')}.part`);

  const projectedSize = rec.fileSizeBytes + data.length;
  if (projectedSize > MAX_RECORDING_SIZE_BYTES) {
    throw new Error('Recording exceeded 1 GB server safety quota.');
  }

  const existed = fs.existsSync(chunkPath);
  const prevSize = existed ? (await fsp.stat(chunkPath)).size : 0;
  await fsp.writeFile(chunkPath, data);

  if (!rec.receivedChunks.includes(chunkIndex)) {
    rec.receivedChunks.push(chunkIndex);
    rec.receivedChunks.sort((a, b) => a - b);
  }
  rec.fileSizeBytes = Math.max(0, rec.fileSizeBytes - prevSize + data.length);
  rec.status = 'uploading';
  rec.errorMessage = null;
  rec.updatedAt = Date.now();
  await persistRecordings();
  return rec;
}

function runFfmpegRemuxOrTranscode(inputPath: string, outputPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const ffmpegBin = fs.existsSync('/usr/bin/ffmpeg') ? '/usr/bin/ffmpeg' : 'ffmpeg';
    const args = [
      '-y',
      '-i',
      inputPath,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '23',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart',
      outputPath,
    ];

    const proc = spawn(ffmpegBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 4096) stderr = stderr.slice(-4096);
    });
    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      if (code === 0 && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0) {
        resolve();
      } else {
        reject(new Error(`ffmpeg exited with code ${code}: ${stderr.slice(-300)}`));
      }
    });
  });
}

async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (d) => hash.update(d));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

export async function finalizeRecordingUpload(
  id: string,
  totalChunks: number,
  durationSec: number,
  rawExt: 'mp4' | 'webm',
): Promise<InternalRecordingRecord> {
  await loadPersistentStores();
  const rec = recordingsCache.get(id);
  if (!rec) throw new Error('Recording not found.');

  if (!Number.isInteger(totalChunks) || totalChunks < 1) {
    rec.status = 'failed';
    rec.errorMessage = 'Recording cannot be finalized with zero uploaded segments.';
    rec.updatedAt = Date.now();
    await persistRecordings();
    throw new Error(rec.errorMessage);
  }

  const chunkDir = safeResolveUnder(CHUNKS_DIR, id);
  const missing: number[] = [];
  for (let i = 0; i < totalChunks; i += 1) {
    const partPath = safeResolveUnder(chunkDir, `${String(i).padStart(6, '0')}.part`);
    if (!fs.existsSync(partPath)) {
      missing.push(i);
    }
  }

  if (missing.length > 0) {
    rec.totalChunks = totalChunks;
    rec.status = 'failed';
    rec.errorMessage = `Upload incomplete (${missing.length} segment(s) missing). Please resume upload to complete processing.`;
    rec.updatedAt = Date.now();
    await persistRecordings();
    throw new Error(rec.errorMessage);
  }

  rec.totalChunks = totalChunks;
  rec.status = 'processing';
  rec.errorMessage = null;
  rec.durationSec = Math.max(1, Math.round(durationSec || rec.durationSec || 1));
  rec.updatedAt = Date.now();
  await persistRecordings();

  const assembledRawPath = safeResolveUnder(chunkDir, `assembled.${rawExt}`);
  try {
    const writeStream = fs.createWriteStream(assembledRawPath);
    for (let i = 0; i < totalChunks; i += 1) {
      const partPath = safeResolveUnder(chunkDir, `${String(i).padStart(6, '0')}.part`);
      const buf = await fsp.readFile(partPath);
      await new Promise<void>((res, rej) => {
        writeStream.write(buf, (err) => (err ? rej(err) : res()));
      });
    }
    await new Promise<void>((res, rej) => {
      writeStream.end((err?: Error | null) => (err ? rej(err) : res()));
    });

    const rawStats = await fsp.stat(assembledRawPath);
    if (rawStats.size === 0) {
      throw new Error('Assembled recording is empty.');
    }

    let finalExt: 'mp4' | 'webm' = 'mp4';
    let finalMime = 'video/mp4';
    const mp4DiskName = `${id}.mp4`;
    const mp4DiskPath = safeResolveUnder(RECORDINGS_DIR, mp4DiskName);
    let finalDiskName = mp4DiskName;
    let finalDiskPath = mp4DiskPath;

    try {
      await runFfmpegRemuxOrTranscode(assembledRawPath, mp4DiskPath);
    } catch {
      // Fallback honestly to original container if ffmpeg transcoding fails for an unusual stream
      finalExt = rawExt;
      finalMime = rawExt === 'mp4' ? 'video/mp4' : 'video/webm';
      finalDiskName = `${id}.${rawExt}`;
      finalDiskPath = safeResolveUnder(RECORDINGS_DIR, finalDiskName);
      await fsp.copyFile(assembledRawPath, finalDiskPath);
    }

    const finalStats = await fsp.stat(finalDiskPath);
    if (finalStats.size === 0) {
      throw new Error('Processed recording output is zero bytes.');
    }

    rec.fileNameOnDisk = finalDiskName;
    rec.ext = finalExt;
    rec.mimeType = finalMime;
    rec.downloadFilename = buildDownloadFilename(rec.title, rec.hallTitle, finalExt);
    rec.fileSizeBytes = finalStats.size;
    rec.sha256 = await computeFileSha256(finalDiskPath);
    rec.status = 'ready';
    rec.errorMessage = null;
    rec.retentionExpiresAt = Date.now() + DEFAULT_SERVER_RETENTION_MS;
    rec.updatedAt = Date.now();
    await persistRecordings();

    // Clean up verified chunks only AFTER ready output is persisted on disk
    await fsp.rm(chunkDir, { recursive: true, force: true }).catch(() => {});
    return rec;
  } catch (err) {
    rec.status = 'failed';
    rec.errorMessage =
      err instanceof Error ? err.message : 'Unable to process recorded lecture video.';
    rec.updatedAt = Date.now();
    await persistRecordings();
    throw err;
  }
}

export async function updateRecordingMetadata(
  id: string,
  patch: Partial<
    Pick<
      InternalRecordingRecord,
      | 'title'
      | 'description'
      | 'published'
      | 'allowStudentDownload'
      | 'storageDestination'
      | 'cloudFile'
      | 'retentionExpiresAt'
    >
  >,
): Promise<InternalRecordingRecord | null> {
  await loadPersistentStores();
  const rec = recordingsCache.get(id);
  if (!rec) return null;

  if (typeof patch.title === 'string' && patch.title.trim()) {
    rec.title = patch.title.trim().slice(0, 120);
    rec.downloadFilename = buildDownloadFilename(rec.title, rec.hallTitle, rec.ext);
  }
  if (typeof patch.description === 'string') {
    rec.description = patch.description.trim().slice(0, 500);
  }
  if (typeof patch.published === 'boolean') {
    rec.published = patch.published;
  }
  if (typeof patch.allowStudentDownload === 'boolean') {
    rec.allowStudentDownload = patch.allowStudentDownload;
  }
  if (patch.storageDestination) {
    rec.storageDestination = patch.storageDestination;
  }
  if (patch.cloudFile !== undefined) {
    rec.cloudFile = patch.cloudFile;
  }
  if (patch.retentionExpiresAt !== undefined) {
    rec.retentionExpiresAt = patch.retentionExpiresAt;
  }
  rec.updatedAt = Date.now();
  await persistRecordings();
  return rec;
}

export async function deleteRecordingFromArchive(id: string): Promise<boolean> {
  await loadPersistentStores();
  const rec = recordingsCache.get(id);
  if (!rec) return false;

  if (rec.fileNameOnDisk) {
    const filePath = safeResolveUnder(RECORDINGS_DIR, rec.fileNameOnDisk);
    await fsp.rm(filePath, { force: true }).catch(() => {});
  }
  if (rec.captionsFileOnDisk) {
    const capPath = safeResolveUnder(RECORDINGS_DIR, rec.captionsFileOnDisk);
    await fsp.rm(capPath, { force: true }).catch(() => {});
  }
  const chunkDir = safeResolveUnder(CHUNKS_DIR, id);
  await fsp.rm(chunkDir, { recursive: true, force: true }).catch(() => {});

  recordingsCache.delete(id);
  await persistRecordings();
  return true;
}

export async function runStorageRetentionCleanup(): Promise<void> {
  await loadPersistentStores();
  const now = Date.now();
  let changed = false;

  for (const [id, rec] of recordingsCache.entries()) {
    // Clean stale incomplete uploads (> 24 hours without progress)
    if (
      (rec.status === 'uploading' || rec.status === 'failed') &&
      now - rec.updatedAt > 24 * 60 * 60 * 1000 &&
      !rec.fileNameOnDisk
    ) {
      const chunkDir = safeResolveUnder(CHUNKS_DIR, id);
      await fsp.rm(chunkDir, { recursive: true, force: true }).catch(() => {});
    }

    // Remove expired local disk copies while keeping verified cloud link if stored externally
    if (rec.retentionExpiresAt && rec.retentionExpiresAt < now && rec.fileNameOnDisk) {
      const filePath = safeResolveUnder(RECORDINGS_DIR, rec.fileNameOnDisk);
      await fsp.rm(filePath, { force: true }).catch(() => {});
      rec.fileNameOnDisk = null;
      changed = true;
    }
  }

  if (changed) {
    await persistRecordings();
  }
}

// ============================================================================
// DIGITAL ATTENDANCE REGISTER PERSISTENCE
// ============================================================================

export function createAuditEntry(
  actorName: string,
  actorRole: 'professor' | 'ta' | 'student',
  action: string,
  details: string,
): AttendanceAuditEntry {
  return {
    id: `aud-${crypto.randomBytes(5).toString('hex')}`,
    timestamp: Date.now(),
    actorName,
    actorRole,
    action,
    details,
  };
}

export async function createAttendanceSession(
  session: InternalAttendanceSession,
): Promise<InternalAttendanceSession> {
  await loadPersistentStores();
  attendanceCache.set(session.id, session);
  await persistAttendance();
  return session;
}

export async function getAttendanceSessionById(
  sessionId: string,
): Promise<InternalAttendanceSession | null> {
  await loadPersistentStores();
  if (!SAFE_ID_REGEX.test(sessionId)) return null;
  const session = attendanceCache.get(sessionId) ?? null;
  if (session && session.status === 'open' && session.closingTime && Date.now() > session.closingTime) {
    session.status = 'closed';
    session.auditTrail.push(
      createAuditEntry('System', 'professor', 'Auto-closed session', 'Closing deadline reached.'),
    );
    await persistAttendance();
  }
  return session;
}

export async function listAttendanceSessionsForRoom(
  roomCode: string,
): Promise<InternalAttendanceSession[]> {
  await loadPersistentStores();
  const normalized = roomCode.trim().toLowerCase();
  let mutated = false;
  const result: InternalAttendanceSession[] = [];
  for (const session of attendanceCache.values()) {
    if (session.roomCode === normalized) {
      if (
        session.status === 'open' &&
        session.closingTime &&
        Date.now() > session.closingTime
      ) {
        session.status = 'closed';
        session.auditTrail.push(
          createAuditEntry('System', 'professor', 'Auto-closed session', 'Closing deadline reached.'),
        );
        mutated = true;
      }
      result.push(session);
    }
  }
  if (mutated) await persistAttendance();
  return result.sort((a, b) => b.createdAt - a.createdAt);
}

export async function submitStudentAttendance(
  sessionId: string,
  payload: { fullName: string; registrationNumber: string; email: string },
): Promise<
  | { ok: true; entry: AttendanceEntryRecord; session: InternalAttendanceSession }
  | { ok: false; statusCode: number; error: string }
> {
  await loadPersistentStores();
  const session = await getAttendanceSessionById(sessionId);
  if (!session) {
    return { ok: false, statusCode: 404, error: 'Attendance register session not found.' };
  }
  if (session.status !== 'open') {
    return { ok: false, statusCode: 403, error: 'This attendance register is closed.' };
  }
  if (session.closingTime && Date.now() > session.closingTime) {
    session.status = 'closed';
    await persistAttendance();
    return { ok: false, statusCode: 403, error: 'The closing time for this attendance register has passed.' };
  }

  const fullName = payload.fullName.trim().replace(/\s+/g, ' ').slice(0, 80);
  const registrationNumber = payload.registrationNumber.trim().slice(0, 48);
  const email = payload.email.trim().slice(0, 120);

  if (fullName.length < 2 || registrationNumber.length < 2) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Please enter both your full name and student registration number.',
    };
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, statusCode: 400, error: 'Please provide a valid email address.' };
  }

  const normalizedReg = registrationNumber.toLowerCase();

  // Optional class roster verification when lecturer uploaded one
  if (session.roster.length > 0) {
    const matched = session.roster.some(
      (r) => r.registrationNumber.trim().toLowerCase() === normalizedReg,
    );
    if (!matched) {
      return {
        ok: false,
        statusCode: 403,
        error:
          'Your registration number was not found on the class roster for this session. Contact your lecturer or TA.',
      };
    }
  }

  const duplicate = session.submissions.some(
    (s) => s.registrationNumber.trim().toLowerCase() === normalizedReg,
  );
  if (duplicate) {
    return {
      ok: false,
      statusCode: 409,
      error: `Attendance for registration number "${registrationNumber}" has already been recorded for this session.`,
    };
  }

  const now = Date.now();
  const entry: AttendanceEntryRecord = {
    id: `att-${crypto.randomBytes(6).toString('hex')}`,
    fullName,
    registrationNumber,
    email,
    submittedAt: now,
    status: 'student_submitted',
    recordedBy: fullName,
    updatedAt: now,
  };

  session.submissions.push(entry);
  session.auditTrail.push(
    createAuditEntry(
      fullName,
      'student',
      'Submitted attendance',
      `Reg # ${registrationNumber}`,
    ),
  );
  await persistAttendance();
  return { ok: true, entry, session };
}

export async function updateAttendanceSessionStatus(
  sessionId: string,
  status: 'open' | 'closed',
  closingTime: number | null | undefined,
  actorName: string,
  actorRole: 'professor' | 'ta',
): Promise<InternalAttendanceSession | null> {
  await loadPersistentStores();
  const session = attendanceCache.get(sessionId);
  if (!session) return null;

  session.status = status;
  if (closingTime !== undefined) {
    session.closingTime = closingTime;
  } else if (status === 'open' && session.closingTime && session.closingTime < Date.now()) {
    session.closingTime = null;
  }

  session.auditTrail.push(
    createAuditEntry(
      actorName,
      actorRole,
      status === 'open' ? 'Reopened attendance register' : 'Closed attendance register',
      session.closingTime
        ? `Closing time: ${new Date(session.closingTime).toLocaleString()}`
        : 'Manual close',
    ),
  );
  await persistAttendance();
  return session;
}

export async function addManualAttendanceEntry(
  sessionId: string,
  payload: { fullName: string; registrationNumber: string; email?: string },
  actorName: string,
  actorRole: 'professor' | 'ta',
): Promise<
  | { ok: true; entry: AttendanceEntryRecord; session: InternalAttendanceSession }
  | { ok: false; statusCode: number; error: string }
> {
  await loadPersistentStores();
  const session = attendanceCache.get(sessionId);
  if (!session) return { ok: false, statusCode: 404, error: 'Attendance session not found.' };

  const fullName = payload.fullName.trim().replace(/\s+/g, ' ').slice(0, 80);
  const registrationNumber = payload.registrationNumber.trim().slice(0, 48);
  const email = (payload.email ?? '').trim().slice(0, 120);

  if (fullName.length < 2 || registrationNumber.length < 2) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Full name and registration number are required.',
    };
  }

  const normalizedReg = registrationNumber.toLowerCase();
  if (
    session.submissions.some((s) => s.registrationNumber.trim().toLowerCase() === normalizedReg)
  ) {
    return {
      ok: false,
      statusCode: 409,
      error: `Registration number "${registrationNumber}" is already listed in this register.`,
    };
  }

  const now = Date.now();
  const entry: AttendanceEntryRecord = {
    id: `att-${crypto.randomBytes(6).toString('hex')}`,
    fullName,
    registrationNumber,
    email,
    submittedAt: now,
    status: 'manually_added',
    recordedBy: actorName,
    updatedAt: now,
  };

  session.submissions.push(entry);
  session.auditTrail.push(
    createAuditEntry(
      actorName,
      actorRole,
      'Manually added student',
      `${fullName} (${registrationNumber})`,
    ),
  );
  await persistAttendance();
  return { ok: true, entry, session };
}

export async function editAttendanceEntry(
  sessionId: string,
  entryId: string,
  patch: {
    fullName?: string;
    registrationNumber?: string;
    email?: string;
    status?: AttendanceEntryRecord['status'];
  },
  actorName: string,
  actorRole: 'professor' | 'ta',
): Promise<
  | { ok: true; entry: AttendanceEntryRecord; session: InternalAttendanceSession }
  | { ok: false; statusCode: number; error: string }
> {
  await loadPersistentStores();
  const session = attendanceCache.get(sessionId);
  if (!session) return { ok: false, statusCode: 404, error: 'Attendance session not found.' };

  const entry = session.submissions.find((s) => s.id === entryId);
  if (!entry) return { ok: false, statusCode: 404, error: 'Attendance record not found.' };

  const changes: string[] = [];
  if (typeof patch.fullName === 'string' && patch.fullName.trim().length >= 2) {
    const nextName = patch.fullName.trim().slice(0, 80);
    if (nextName !== entry.fullName) {
      changes.push(`Name: ${entry.fullName} -> ${nextName}`);
      entry.fullName = nextName;
    }
  }
  if (
    typeof patch.registrationNumber === 'string' &&
    patch.registrationNumber.trim().length >= 2
  ) {
    const nextReg = patch.registrationNumber.trim().slice(0, 48);
    const conflict = session.submissions.some(
      (s) =>
        s.id !== entry.id &&
        s.registrationNumber.trim().toLowerCase() === nextReg.toLowerCase(),
    );
    if (conflict) {
      return {
        ok: false,
        statusCode: 409,
        error: `Registration number "${nextReg}" belongs to another entry.`,
      };
    }
    if (nextReg !== entry.registrationNumber) {
      changes.push(`Reg #: ${entry.registrationNumber} -> ${nextReg}`);
      entry.registrationNumber = nextReg;
    }
  }
  if (typeof patch.email === 'string') {
    entry.email = patch.email.trim().slice(0, 120);
  }
  if (
    patch.status === 'student_submitted' ||
    patch.status === 'teacher_verified' ||
    patch.status === 'manually_added'
  ) {
    if (patch.status !== entry.status) {
      changes.push(`Status: ${entry.status} -> ${patch.status}`);
      entry.status = patch.status;
    }
  }

  entry.updatedAt = Date.now();
  session.auditTrail.push(
    createAuditEntry(
      actorName,
      actorRole,
      'Edited attendance entry',
      changes.length > 0 ? changes.join('; ') : `Updated ${entry.fullName}`,
    ),
  );
  await persistAttendance();
  return { ok: true, entry, session };
}

export async function removeAttendanceEntry(
  sessionId: string,
  entryId: string,
  actorName: string,
  actorRole: 'professor' | 'ta',
): Promise<InternalAttendanceSession | null> {
  await loadPersistentStores();
  const session = attendanceCache.get(sessionId);
  if (!session) return null;

  const idx = session.submissions.findIndex((s) => s.id === entryId);
  if (idx === -1) return null;

  const [removed] = session.submissions.splice(idx, 1);
  session.auditTrail.push(
    createAuditEntry(
      actorName,
      actorRole,
      'Removed attendance entry',
      `${removed.fullName} (${removed.registrationNumber})`,
    ),
  );
  await persistAttendance();
  return session;
}
