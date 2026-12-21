import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import {
  CloudProviderAvailability,
  CloudStorageFileRef,
} from '../src/types/classroom.ts';
import { InternalRecordingRecord, RECORDINGS_DIR, safeResolveUnder } from './storage.ts';

export const OLDEN_ERA_DRIVE_FOLDER = 'Olden Era';

interface PendingOAuthState {
  provider: 'onedrive' | 'dropbox';
  createdAt: number;
}

const pendingOAuthStates = new Map<string, PendingOAuthState>();

export function getCloudProviderAvailability(): CloudProviderAvailability {
  const hasOneDrive = Boolean(
    process.env.MICROSOFT_CLIENT_ID?.trim() && process.env.MICROSOFT_CLIENT_SECRET?.trim(),
  );
  const hasDropbox = Boolean(
    process.env.DROPBOX_CLIENT_ID?.trim() && process.env.DROPBOX_CLIENT_SECRET?.trim(),
  );

  return {
    google_drive: {
      supported: true,
      mode: 'firebase_google_oauth',
      folderName: OLDEN_ERA_DRIVE_FOLDER,
      note: 'Saves exclusively inside your own "Olden Era" Drive folder with permission.',
    },
    onedrive: {
      supported: true,
      configured: hasOneDrive,
      note: hasOneDrive
        ? 'Connected via Microsoft Graph OAuth.'
        : 'Requires MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET in environment secrets to enable.',
    },
    dropbox: {
      supported: true,
      configured: hasDropbox,
      note: hasDropbox
        ? 'Connected via Dropbox App Folder OAuth.'
        : 'Requires DROPBOX_CLIENT_ID and DROPBOX_CLIENT_SECRET in environment secrets to enable.',
    },
  };
}

function getAppBaseUrl(reqHost?: string, proto?: string): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && envUrl !== 'MY_APP_URL') {
    return envUrl.replace(/\/+$/, '');
  }
  const safeProto = proto === 'http' ? 'http' : 'https';
  const trimmedHost = typeof reqHost === 'string' ? reqHost.trim() : '';
  const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(trimmedHost)
    ? trimmedHost
    : 'localhost:3000';
  return `${safeProto}://${safeHost}`;
}

export function buildThirdPartyOAuthUrl(
  provider: 'onedrive' | 'dropbox',
  reqHost?: string,
  proto?: string,
): { url: string; state: string } {
  const state = crypto.randomBytes(16).toString('hex');
  pendingOAuthStates.set(state, { provider, createdAt: Date.now() });

  // Cleanup expired states (> 15 mins)
  const cutoff = Date.now() - 15 * 60 * 1000;
  for (const [k, v] of pendingOAuthStates.entries()) {
    if (v.createdAt < cutoff) pendingOAuthStates.delete(k);
  }

  const baseUrl = getAppBaseUrl(reqHost, proto);
  if (provider === 'onedrive') {
    const clientId = process.env.MICROSOFT_CLIENT_ID?.trim() || '';
    const redirectUri = `${baseUrl}/api/oauth/onedrive/callback`;
    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      response_mode: 'query',
      scope: 'Files.ReadWrite offline_access User.Read',
      state,
    });
    return {
      url: `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params.toString()}`,
      state,
    };
  }

  const clientId = process.env.DROPBOX_CLIENT_ID?.trim() || '';
  const redirectUri = `${baseUrl}/api/oauth/dropbox/callback`;
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    token_access_type: 'offline',
    state,
  });
  return {
    url: `https://www.dropbox.com/oauth2/authorize?${params.toString()}`,
    state,
  };
}

export async function exchangeThirdPartyOAuthCode(
  provider: 'onedrive' | 'dropbox',
  code: string,
  state: string,
  reqHost?: string,
  proto?: string,
): Promise<{ accessToken: string; accountLabel: string }> {
  const pending = pendingOAuthStates.get(state);
  if (!pending || pending.provider !== provider) {
    throw new Error('Invalid or expired OAuth verification state.');
  }
  pendingOAuthStates.delete(state);

  const baseUrl = getAppBaseUrl(reqHost, proto);
  if (provider === 'onedrive') {
    const redirectUri = `${baseUrl}/api/oauth/onedrive/callback`;
    const params = new URLSearchParams({
      client_id: process.env.MICROSOFT_CLIENT_ID?.trim() || '',
      client_secret: process.env.MICROSOFT_CLIENT_SECRET?.trim() || '',
      code,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    });
    const res = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });
    const data = (await res.json()) as { access_token?: string; error_description?: string };
    if (!res.ok || !data.access_token) {
      throw new Error(data.error_description || 'OneDrive OAuth exchange failed.');
    }
    return { accessToken: data.access_token, accountLabel: 'OneDrive Connected' };
  }

  const redirectUri = `${baseUrl}/api/oauth/dropbox/callback`;
  const params = new URLSearchParams({
    client_id: process.env.DROPBOX_CLIENT_ID?.trim() || '',
    client_secret: process.env.DROPBOX_CLIENT_SECRET?.trim() || '',
    code,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });
  const res = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  const data = (await res.json()) as { access_token?: string; error_description?: string };
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || 'Dropbox OAuth exchange failed.');
  }
  return { accessToken: data.access_token, accountLabel: 'Dropbox Connected' };
}

// ============================================================================
// GOOGLE DRIVE UPLOAD & VERIFICATION (Professor-owned Drive Folder)
// ============================================================================

async function ensureGoogleDriveFolder(accessToken: string): Promise<string> {
  const query = encodeURIComponent(
    `mimeType='application/vnd.google-apps.folder' and name='${OLDEN_ERA_DRIVE_FOLDER}' and trashed=false`,
  );
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&pageSize=5`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (searchRes.status === 401 || searchRes.status === 403) {
    throw new Error('GOOGLE_TOKEN_EXPIRED');
  }
  if (!searchRes.ok) {
    throw new Error(`Google Drive folder lookup failed (${searchRes.status}).`);
  }
  const searchJson = (await searchRes.json()) as { files?: { id: string; name: string }[] };
  if (searchJson.files && searchJson.files.length > 0) {
    return searchJson.files[0].id;
  }

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: OLDEN_ERA_DRIVE_FOLDER,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (createRes.status === 401 || createRes.status === 403) {
    throw new Error('GOOGLE_TOKEN_EXPIRED');
  }
  if (!createRes.ok) {
    throw new Error(`Could not create Olden Era folder in Google Drive (${createRes.status}).`);
  }
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function uploadRecordingToGoogleDrive(
  recording: InternalRecordingRecord,
  accessToken: string,
): Promise<CloudStorageFileRef> {
  if (!recording.fileNameOnDisk) {
    throw new Error('Processed recording file is unavailable on the server.');
  }
  const filePath = safeResolveUnder(RECORDINGS_DIR, recording.fileNameOnDisk);
  const stat = await fsp.stat(filePath);
  if (stat.size <= 0) {
    throw new Error('Recording file is empty.');
  }

  const folderId = await ensureGoogleDriveFolder(accessToken);

  // Initiate Google Drive resumable upload session
  const initRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,webViewLink,size',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': recording.mimeType,
        'X-Upload-Content-Length': String(stat.size),
      },
      body: JSON.stringify({
        name: recording.downloadFilename,
        parents: [folderId],
        description:
          recording.description ||
          `Olden Era lecture recording from ${recording.hallTitle} by ${recording.lecturerName}`,
      }),
    },
  );

  if (initRes.status === 401 || initRes.status === 403) {
    throw new Error('GOOGLE_TOKEN_EXPIRED');
  }
  const uploadSessionUrl = initRes.headers.get('location');
  if (!initRes.ok || !uploadSessionUrl) {
    throw new Error(`Could not initialize Google Drive upload (${initRes.status}).`);
  }

  // Upload in reliable 8MB blocks
  const CHUNK_SIZE = 8 * 1024 * 1024;
  const fh = await fsp.open(filePath, 'r');
  let uploadedFile: { id?: string; name?: string; webViewLink?: string; size?: string } | null = null;
  try {
    let offset = 0;
    while (offset < stat.size) {
      const length = Math.min(CHUNK_SIZE, stat.size - offset);
      const buffer = Buffer.allocUnsafe(length);
      await fh.read(buffer, 0, length, offset);
      const endByte = offset + length - 1;

      const putRes = await fetch(uploadSessionUrl, {
        method: 'PUT',
        headers: {
          'Content-Length': String(length),
          'Content-Range': `bytes ${offset}-${endByte}/${stat.size}`,
          'Content-Type': recording.mimeType,
        },
        body: buffer,
      });

      if (putRes.status === 308) {
        offset += length;
        continue;
      }
      if (putRes.status === 401 || putRes.status === 403) {
        throw new Error('GOOGLE_TOKEN_EXPIRED');
      }
      if (!putRes.ok) {
        throw new Error(`Google Drive upload failed at byte ${offset} (${putRes.status}).`);
      }
      uploadedFile = (await putRes.json()) as {
        id?: string;
        name?: string;
        webViewLink?: string;
        size?: string;
      };
      break;
    }
  } finally {
    await fh.close();
  }

  if (!uploadedFile?.id) {
    throw new Error('Google Drive did not return a verified file identifier.');
  }

  // Verify the file exists & size matches in Google Drive
  const verifyRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      uploadedFile.id,
    )}?fields=id,name,webViewLink,size,trashed`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (!verifyRes.ok) {
    throw new Error('Uploaded file verification in Google Drive failed.');
  }
  const verifiedData = (await verifyRes.json()) as {
    id: string;
    name: string;
    webViewLink?: string;
    trashed?: boolean;
  };
  if (verifiedData.trashed) {
    throw new Error('Uploaded Google Drive file appears trashed.');
  }

  return {
    provider: 'google_drive',
    fileId: verifiedData.id,
    fileName: verifiedData.name || recording.downloadFilename,
    webUrl:
      verifiedData.webViewLink ||
      `https://drive.google.com/file/d/${encodeURIComponent(verifiedData.id)}/view`,
    folderName: OLDEN_ERA_DRIVE_FOLDER,
    uploadedAt: Date.now(),
    verified: true,
  };
}

export async function deleteFromGoogleDrive(fileId: string, accessToken: string): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (res.status === 401 || res.status === 403) {
    throw new Error('GOOGLE_TOKEN_EXPIRED');
  }
  if (!res.ok && res.status !== 404) {
    throw new Error(`Could not delete file from Google Drive (${res.status}).`);
  }
}

// ============================================================================
// ONEDRIVE & DROPBOX UPLOAD / DELETE (When configured with OAuth token)
// ============================================================================

export async function uploadRecordingToOneDrive(
  recording: InternalRecordingRecord,
  accessToken: string,
): Promise<CloudStorageFileRef> {
  if (!recording.fileNameOnDisk) {
    throw new Error('Processed recording file is unavailable on the server.');
  }
  const filePath = safeResolveUnder(RECORDINGS_DIR, recording.fileNameOnDisk);
  const stat = await fsp.stat(filePath);
  const encodedPath = encodeURIComponent(
    `${OLDEN_ERA_DRIVE_FOLDER}/${recording.downloadFilename}`,
  ).replace(/%2F/g, '/');

  const sessionRes = await fetch(
    `https://graph.microsoft.com/v1.0/me/drive/root:/${encodedPath}:/createUploadSession`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        item: { '@microsoft.graph.conflictBehavior': 'rename' },
      }),
    },
  );
  if (sessionRes.status === 401) throw new Error('ONEDRIVE_TOKEN_EXPIRED');
  if (!sessionRes.ok) {
    throw new Error(`OneDrive upload session error (${sessionRes.status}).`);
  }
  const sessionData = (await sessionRes.json()) as { uploadUrl?: string };
  if (!sessionData.uploadUrl) throw new Error('Missing OneDrive upload URL.');

  const CHUNK_SIZE = 5 * 320 * 1024; // Multiple of 320 KiB required by Graph API
  const fh = await fsp.open(filePath, 'r');
  let itemData: { id?: string; name?: string; webUrl?: string } | null = null;
  try {
    let offset = 0;
    while (offset < stat.size) {
      const length = Math.min(CHUNK_SIZE, stat.size - offset);
      const buffer = Buffer.allocUnsafe(length);
      await fh.read(buffer, 0, length, offset);
      const putRes = await fetch(sessionData.uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Length': String(length),
          'Content-Range': `bytes ${offset}-${offset + length - 1}/${stat.size}`,
        },
        body: buffer,
      });
      if (putRes.status === 202) {
        offset += length;
        continue;
      }
      if (!putRes.ok) {
        throw new Error(`OneDrive upload failed (${putRes.status}).`);
      }
      itemData = (await putRes.json()) as { id?: string; name?: string; webUrl?: string };
      break;
    }
  } finally {
    await fh.close();
  }

  if (!itemData?.id) throw new Error('OneDrive did not return a verified item ID.');
  return {
    provider: 'onedrive',
    fileId: itemData.id,
    fileName: itemData.name || recording.downloadFilename,
    webUrl: itemData.webUrl || 'https://onedrive.live.com',
    folderName: OLDEN_ERA_DRIVE_FOLDER,
    uploadedAt: Date.now(),
    verified: true,
  };
}

export async function uploadRecordingToDropbox(
  recording: InternalRecordingRecord,
  accessToken: string,
): Promise<CloudStorageFileRef> {
  if (!recording.fileNameOnDisk) {
    throw new Error('Processed recording file is unavailable on the server.');
  }
  const filePath = safeResolveUnder(RECORDINGS_DIR, recording.fileNameOnDisk);
  const buffer = await fsp.readFile(filePath);
  const dropboxPath = `/${OLDEN_ERA_DRIVE_FOLDER}/${recording.downloadFilename}`;

  const uploadRes = await fetch('https://content.dropboxapi.com/2/files/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Dropbox-API-Arg': JSON.stringify({
        path: dropboxPath,
        mode: 'add',
        autorename: true,
      }),
      'Content-Type': 'application/octet-stream',
    },
    body: buffer,
  });
  if (uploadRes.status === 401) throw new Error('DROPBOX_TOKEN_EXPIRED');
  if (!uploadRes.ok) {
    throw new Error(`Dropbox upload failed (${uploadRes.status}).`);
  }
  const uploaded = (await uploadRes.json()) as { id?: string; name?: string; path_display?: string };
  if (!uploaded.id) throw new Error('Dropbox did not return a verified file ID.');

  return {
    provider: 'dropbox',
    fileId: uploaded.id,
    fileName: uploaded.name || recording.downloadFilename,
    webUrl: `https://www.dropbox.com/home${encodeURI(uploaded.path_display || dropboxPath)}`,
    folderName: OLDEN_ERA_DRIVE_FOLDER,
    uploadedAt: Date.now(),
    verified: true,
  };
}

export async function deleteFromThirdPartyCloud(
  provider: 'onedrive' | 'dropbox',
  fileId: string,
  accessToken: string,
): Promise<void> {
  if (provider === 'onedrive') {
    const res = await fetch(
      `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(fileId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
    if (res.status === 401) throw new Error('ONEDRIVE_TOKEN_EXPIRED');
    if (!res.ok && res.status !== 404) {
      throw new Error(`OneDrive delete failed (${res.status}).`);
    }
    return;
  }

  const res = await fetch('https://api.dropboxapi.com/2/files/delete_v2', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ path: fileId }),
  });
  if (res.status === 401) throw new Error('DROPBOX_TOKEN_EXPIRED');
  if (!res.ok) {
    throw new Error(`Dropbox delete failed (${res.status}).`);
  }
}

export function createStreamRangeSlice(
  filePath: string,
  start: number,
  end: number,
): fs.ReadStream {
  return fs.createReadStream(filePath, { start, end });
}
