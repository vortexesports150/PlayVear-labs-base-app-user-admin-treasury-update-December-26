import { getFirebaseIdToken } from '../lib/firebase';
import { getApiUrl } from './apiUrl';

export const MAX_VIDEO_UPLOAD_MB = 160;
export const MAX_VIDEO_UPLOAD_BYTES = Math.round(160.5 * 1024 * 1024);

export type R2Scope =
  | 'auto-caption'
  | 'character-replace'
  | 'video-reference'
  | 'overlay'
  | 'render-payload';

export interface R2UploadResult {
  success: boolean;
  objectKey?: string;
  r2NotConfigured?: boolean;
  errorCode?: string;
  error?: string;
}

export async function uploadFileToR2(
  file: Blob,
  fileName: string,
  scope: R2Scope = 'auto-caption',
  onProgress?: (pct: number, statusText?: string) => void
): Promise<R2UploadResult> {
  if (!file || file.size <= 0) {
    return { success: false, errorCode: 'EMPTY_FILE', error: 'Selected video file is empty.' };
  }

  if (file.size > MAX_VIDEO_UPLOAD_BYTES) {
    const sizeMB = (file.size / (1024 * 1024)).toFixed(1);
    return {
      success: false,
      errorCode: 'FILE_TOO_LARGE',
      error: `Size limit exceeded: Video file is more than ${MAX_VIDEO_UPLOAD_MB} MB (${sizeMB} MB). Please select a video under ${MAX_VIDEO_UPLOAD_MB} MB.`,
    };
  }

  const idToken = await getFirebaseIdToken().catch(() => null);
  if (!idToken) {
    return {
      success: false,
      errorCode: 'AUTH_REQUIRED',
      error: 'Please sign in with Google to upload videos.',
    };
  }

  const cleanName = fileName || 'video.mp4';
  const contentType = file.type || 'video/mp4';

  const presignUrl = getApiUrl('/api/r2/presign-upload');
  const presignRes = await fetch(presignUrl, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      fileName: cleanName,
      contentType,
      fileSizeBytes: file.size,
      scope,
    }),
  });

  const presignCt = (presignRes.headers.get('content-type') || '').toLowerCase();
  if (!presignCt.includes('application/json')) {
    return {
      success: false,
      errorCode: 'SESSION_EXPIRED',
      error: 'Browser session timed out while idle. Please reload the page and try again.',
    };
  }

  const presignData = await presignRes.json().catch(() => ({} as any));
  if (presignData?.configured === false) {
    return {
      success: false,
      r2NotConfigured: true,
      errorCode: 'R2_NOT_CONFIGURED',
      error: presignData?.error || 'Cloudflare R2 storage is not configured.',
    };
  }

  if (!presignRes.ok || !presignData?.success || !presignData?.uploadUrl || !presignData?.objectKey) {
    return {
      success: false,
      errorCode: presignData?.errorCode || `R2_PRESIGN_HTTP_${presignRes.status}`,
      error: presignData?.error || `Failed to prepare cloud upload (${presignRes.status}).`,
    };
  }

  // Stream Blob/File directly to Cloudflare R2 via XHR PUT (zero base64 / zero ArrayBuffer bloat)
  const putResult = await new Promise<{ ok: boolean; status: number; error?: string }>((resolve) => {
    const xhr = new XMLHttpRequest();
    let settled = false;
    let lastActivityAt = Date.now();

    const finish = (res: { ok: boolean; status: number; error?: string }) => {
      if (settled) return;
      settled = true;
      clearInterval(watchdog);
      resolve(res);
    };

    const watchdog = setInterval(() => {
      if (Date.now() - lastActivityAt > 45000) {
        try { xhr.abort(); } catch {}
        finish({
          ok: false,
          status: 408,
          error: 'Cloud upload stalled due to slow or interrupted connection. Please try again.',
        });
      }
    }, 5000);

    xhr.open('PUT', presignData.uploadUrl, true);
    xhr.withCredentials = false;
    xhr.timeout = 10 * 60 * 1000; // 10 minutes max for up to 160 MB on mobile connections
    xhr.setRequestHeader('Content-Type', presignData.contentType || contentType);

    xhr.upload.onloadstart = () => {
      lastActivityAt = Date.now();
    };
    xhr.upload.onprogress = (ev) => {
      lastActivityAt = Date.now();
      if (ev.lengthComputable && onProgress) {
        const pct = Math.min(100, Math.max(1, Math.round((ev.loaded / ev.total) * 100)));
        onProgress(pct, `Uploading to cloud (${pct}%)...`);
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        finish({ ok: true, status: xhr.status });
      } else {
        finish({
          ok: false,
          status: xhr.status,
          error: `Cloud storage rejected upload (HTTP ${xhr.status}).`,
        });
      }
    };
    xhr.onerror = () => {
      finish({
        ok: false,
        status: 0,
        error: 'Cloud upload was blocked or interrupted. Please check your internet connection and R2 CORS policy.',
      });
    };
    xhr.ontimeout = () => {
      finish({
        ok: false,
        status: 408,
        error: 'Cloud upload timed out. Please try again on a stable connection.',
      });
    };

    xhr.send(file);
  });

  if (!putResult.ok) {
    return {
      success: false,
      errorCode: putResult.status ? `R2_PUT_HTTP_${putResult.status}` : 'R2_PUT_FAILED',
      error: putResult.error || 'Failed to upload video to cloud storage.',
    };
  }

  return {
    success: true,
    objectKey: presignData.objectKey,
  };
}

export async function getR2SignedReadUrl(objectKey: string): Promise<string> {
  const idToken = await getFirebaseIdToken().catch(() => null);
  const readUrl = getApiUrl('/api/r2/signed-read-url');
  const res = await fetch(readUrl, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    },
    body: JSON.stringify({ objectKey }),
  });
  const data = await res.json().catch(() => ({} as any));
  if (!res.ok || !data?.success || !data?.url) {
    throw new Error(data?.error || 'Failed to generate cloud read URL.');
  }
  return data.url;
}

export async function uploadJsonToR2(
  jsonStr: string,
  onProgress?: (pct: number, statusText?: string) => void
): Promise<R2UploadResult> {
  const blob = new Blob([jsonStr], { type: 'application/json' });
  return uploadFileToR2(blob, 'render_payload.json', 'render-payload', onProgress);
}
