'use client';

export const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
export const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
export const LIBRARY_ROOT_FOLDER_NAME = 'The Library';
export const LIBRARY_BOOKS_FOLDER_NAME = 'Books';
export const LIBRARY_EXPORTS_FOLDER_NAME = 'Exports';

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const PDF_MIME = 'application/pdf';

export class DriveAuthError extends Error {
  constructor(message = 'Your Google Drive session expired. Please reconnect Google Drive to continue.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export class DriveApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
  }
}

export interface DriveFileSummary {
  id: string;
  name: string;
  size?: number;
  mimeType?: string;
  modifiedTime?: string;
  webViewLink?: string;
  appProperties?: Record<string, string>;
}

export interface DriveFolders {
  rootId: string;
  booksId: string;
  exportsId: string;
}

export interface DriveUploadResult {
  id: string;
  name: string;
  size?: number;
  webViewLink?: string;
  modifiedTime?: string;
}

export type DriveProgressCallback = (fraction: number, loadedBytes: number, totalBytes: number) => void;

const folderCacheByToken = new WeakMap<object, DriveFolders>();
let lastTokenKey: { token: string } | null = null;

function getTokenCacheKey(token: string): { token: string } {
  if (!lastTokenKey || lastTokenKey.token !== token) {
    lastTokenKey = { token };
  }
  return lastTokenKey;
}

export function clearDriveFolderCache(): void {
  lastTokenKey = null;
}

export function escapeDriveQueryValue(value: string): string {
  return String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function sanitizeDriveFileName(name: string, fallback = 'document.pdf'): string {
  const cleaned = String(name || '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim();
  const base = cleaned || fallback;
  return base.toLowerCase().endsWith('.pdf') ? base.slice(0, 180) : `${base.slice(0, 176)}.pdf`;
}

export function computeTransferFraction(loaded: number, total: number): number {
  if (!Number.isFinite(loaded) || loaded <= 0) return 0;
  if (!Number.isFinite(total) || total <= 0) return 0;
  return Math.max(0, Math.min(1, loaded / total));
}

export function parseDriveFileSummary(raw: unknown): DriveFileSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  const sizeNum = r.size !== undefined ? Number(r.size) : undefined;
  const appProps =
    r.appProperties && typeof r.appProperties === 'object'
      ? Object.entries(r.appProperties as Record<string, unknown>).reduce<Record<string, string>>(
          (acc, [k, v]) => {
            if (typeof v === 'string') acc[k] = v;
            return acc;
          },
          {}
        )
      : undefined;
  return {
    id: r.id,
    name: typeof r.name === 'string' && r.name ? r.name : 'document.pdf',
    size: Number.isFinite(sizeNum) && (sizeNum as number) >= 0 ? sizeNum : undefined,
    mimeType: typeof r.mimeType === 'string' ? r.mimeType : undefined,
    modifiedTime: typeof r.modifiedTime === 'string' ? r.modifiedTime : undefined,
    webViewLink: typeof r.webViewLink === 'string' ? r.webViewLink : undefined,
    appProperties: appProps,
  };
}

export function isDriveAuthStatus(status: number): boolean {
  return status === 401;
}

async function driveFetch(token: string, url: string, init: RequestInit = {}): Promise<Response> {
  if (!token || !token.trim()) {
    throw new DriveAuthError('Google Drive is not connected yet.');
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(url, { ...init, headers });
  if (isDriveAuthStatus(res.status)) {
    clearDriveFolderCache();
    throw new DriveAuthError();
  }
  if (!res.ok) {
    let detail = `Google Drive request failed (${res.status}).`;
    try {
      const json = (await res.json()) as { error?: { message?: string } };
      if (json?.error?.message) detail = json.error.message;
    } catch {
      // keep fallback message
    }
    throw new DriveApiError(res.status, detail);
  }
  return res;
}

export async function findOrCreateDriveFolder(
  token: string,
  folderName: string,
  parentId?: string
): Promise<string> {
  const safeName = escapeDriveQueryValue(folderName);
  const parts = [
    `mimeType = '${FOLDER_MIME}'`,
    `name = '${safeName}'`,
    'trashed = false',
  ];
  if (parentId) {
    parts.push(`'${escapeDriveQueryValue(parentId)}' in parents`);
  }
  const q = parts.join(' and ');
  const listUrl = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5`;
  const listRes = await driveFetch(token, listUrl);
  const listJson = (await listRes.json()) as { files?: Array<{ id?: string }> };
  const existingId = listJson.files?.[0]?.id;
  if (existingId) return existingId;

  const createRes = await driveFetch(token, `${DRIVE_API_BASE}/files?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: folderName,
      mimeType: FOLDER_MIME,
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });
  const created = (await createRes.json()) as { id?: string };
  if (!created.id) {
    throw new DriveApiError(500, `Could not create "${folderName}" folder in Google Drive.`);
  }
  return created.id;
}

export async function ensureLibraryFolders(token: string): Promise<DriveFolders> {
  const key = getTokenCacheKey(token);
  const cached = folderCacheByToken.get(key);
  if (cached) return cached;

  const rootId = await findOrCreateDriveFolder(token, LIBRARY_ROOT_FOLDER_NAME);
  const [booksId, exportsId] = await Promise.all([
    findOrCreateDriveFolder(token, LIBRARY_BOOKS_FOLDER_NAME, rootId),
    findOrCreateDriveFolder(token, LIBRARY_EXPORTS_FOLDER_NAME, rootId),
  ]);
  const folders: DriveFolders = { rootId, booksId, exportsId };
  folderCacheByToken.set(key, folders);
  return folders;
}

export async function listDriveFilesInFolder(
  token: string,
  folderId: string
): Promise<DriveFileSummary[]> {
  const q = `'${escapeDriveQueryValue(folderId)}' in parents and trashed = false`;
  const results: DriveFileSummary[] = [];
  let pageToken: string | undefined;

  for (let page = 0; page < 20; page += 1) {
    const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const url = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(q)}&fields=nextPageToken,files(id,name,size,mimeType,modifiedTime,webViewLink,appProperties)&pageSize=200${tokenParam}`;
    const res = await driveFetch(token, url);
    const json = (await res.json()) as { files?: unknown[]; nextPageToken?: string };
    for (const raw of json.files || []) {
      const parsed = parseDriveFileSummary(raw);
      if (parsed) results.push(parsed);
    }
    if (!json.nextPageToken) break;
    pageToken = json.nextPageToken;
  }

  return results;
}

export async function findDriveBookByAppProperty(
  token: string,
  bookId: string,
  booksFolderId?: string
): Promise<DriveFileSummary | null> {
  const parts = [
    `appProperties has { key='theLibraryBookId' and value='${escapeDriveQueryValue(bookId)}' }`,
    'trashed = false',
  ];
  if (booksFolderId) {
    parts.push(`'${escapeDriveQueryValue(booksFolderId)}' in parents`);
  }
  const q = parts.join(' and ');
  const url = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(q)}&fields=files(id,name,size,mimeType,modifiedTime,webViewLink,appProperties)&pageSize=5`;
  const res = await driveFetch(token, url);
  const json = (await res.json()) as { files?: unknown[] };
  return parseDriveFileSummary(json.files?.[0]);
}

export async function uploadPdfToDriveResumable(params: {
  token: string;
  blob: Blob;
  fileName: string;
  folderId: string;
  existingFileId?: string;
  appProperties?: Record<string, string>;
  onProgress?: DriveProgressCallback;
}): Promise<DriveUploadResult> {
  const { token, blob, fileName, folderId, existingFileId, appProperties, onProgress } = params;
  if (!token || !token.trim()) {
    throw new DriveAuthError('Google Drive is not connected yet.');
  }

  const safeName = sanitizeDriveFileName(fileName);
  const totalBytes = blob.size || 0;
  const isUpdate = Boolean(existingFileId && existingFileId.trim());
  const initUrl = isUpdate
    ? `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(existingFileId!.trim())}?uploadType=resumable&fields=id,name,size,webViewLink,modifiedTime`
    : `${DRIVE_UPLOAD_BASE}/files?uploadType=resumable&fields=id,name,size,webViewLink,modifiedTime`;

  const metadata: Record<string, unknown> = {
    name: safeName,
    mimeType: PDF_MIME,
    ...(isUpdate ? {} : { parents: [folderId] }),
    ...(appProperties ? { appProperties } : {}),
  };

  const initRes = await driveFetch(token, initUrl, {
    method: isUpdate ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': PDF_MIME,
      'X-Upload-Content-Length': String(totalBytes),
    },
    body: JSON.stringify(metadata),
  });

  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) {
    throw new DriveApiError(500, 'Google Drive did not return a resumable upload session URL.');
  }

  const uploaded = await new Promise<DriveFileSummary>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Type', PDF_MIME);

    xhr.upload.onprogress = (evt) => {
      if (onProgress && evt.lengthComputable) {
        onProgress(computeTransferFraction(evt.loaded, evt.total), evt.loaded, evt.total);
      }
    };

    xhr.onload = () => {
      if (isDriveAuthStatus(xhr.status)) {
        clearDriveFolderCache();
        reject(new DriveAuthError());
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = parseDriveFileSummary(JSON.parse(xhr.responseText));
          if (!parsed) {
            reject(new DriveApiError(500, 'Google Drive upload succeeded but returned no file ID.'));
            return;
          }
          onProgress?.(1, totalBytes, totalBytes);
          resolve(parsed);
        } catch {
          reject(new DriveApiError(500, 'Could not parse Google Drive upload response.'));
        }
        return;
      }
      reject(new DriveApiError(xhr.status, `Google Drive upload failed (${xhr.status}).`));
    };

    xhr.onerror = () => {
      reject(new DriveApiError(0, 'Network interrupted while uploading PDF to Google Drive.'));
    };

    xhr.onabort = () => {
      reject(new DriveApiError(0, 'Google Drive upload was canceled.'));
    };

    xhr.send(blob);
  });

  return {
    id: uploaded.id,
    name: uploaded.name,
    size: uploaded.size,
    webViewLink: uploaded.webViewLink,
    modifiedTime: uploaded.modifiedTime,
  };
}

export async function downloadPdfFromDrive(params: {
  token: string;
  fileId: string;
  expectedSize?: number;
  onProgress?: DriveProgressCallback;
}): Promise<Blob> {
  const { token, fileId, expectedSize = 0, onProgress } = params;
  const url = `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`;
  const res = await driveFetch(token, url, { method: 'GET' });

  const contentLengthHeader = res.headers.get('Content-Length');
  const totalBytes = Number(contentLengthHeader) > 0 ? Number(contentLengthHeader) : expectedSize;

  if (!res.body || !onProgress) {
    const blob = await res.blob();
    onProgress?.(1, blob.size, blob.size);
    return blob;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loadedBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loadedBytes += value.byteLength;
      onProgress(computeTransferFraction(loadedBytes, totalBytes), loadedBytes, totalBytes);
    }
  }

  onProgress(1, loadedBytes, totalBytes || loadedBytes);
  return new Blob(chunks as BlobPart[], { type: PDF_MIME });
}

export async function deleteDriveFile(token: string, fileId: string): Promise<void> {
  const url = `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`;
  await driveFetch(token, url, { method: 'DELETE' });
}

export async function fetchDriveUserEmail(token: string): Promise<string | null> {
  try {
    const res = await driveFetch(
      token,
      `${DRIVE_API_BASE}/about?fields=user(emailAddress,displayName)`
    );
    const json = (await res.json()) as {
      user?: { emailAddress?: string; displayName?: string };
    };
    const email = json.user?.emailAddress?.trim();
    return email || null;
  } catch {
    return null;
  }
}

/**
 * Verifies a Google Drive file still exists and is NOT in Drive's trash.
 * Rethrows DriveAuthError on 401 so callers prompt reconnection rather than
 * treating an expired token as a missing backup.
 */
export async function verifyDriveFileExists(
  token: string,
  fileId: string
): Promise<{ exists: boolean; size?: number }> {
  const trimmed = String(fileId || '').trim();
  if (!trimmed) return { exists: false };
  try {
    const url = `${DRIVE_API_BASE}/files/${encodeURIComponent(trimmed)}?fields=id,trashed,size`;
    const res = await driveFetch(token, url, { method: 'GET' });
    const json = (await res.json()) as { id?: string; trashed?: boolean; size?: string | number };
    if (!json.id || json.trashed === true) {
      return { exists: false };
    }
    const sizeNum = json.size !== undefined ? Number(json.size) : undefined;
    return {
      exists: true,
      size: Number.isFinite(sizeNum) && (sizeNum as number) >= 0 ? sizeNum : undefined,
    };
  } catch (err) {
    if (err instanceof DriveAuthError) throw err;
    if (err instanceof DriveApiError && (err.status === 404 || err.status === 410)) {
      return { exists: false };
    }
    throw err;
  }
}
