/**
 * Direct video uploader (up to 160 MB via cloud storage presigned PUT or direct OVH backend streaming).
 * Wakes up idle browser/proxy connections before streaming, detects stalls quickly,
 * tracks real upload progress, and polls server MP4 optimization if needed.
 */

import { safeFetchJson, wakeUpConnection } from './apiClient';
import { getFirebaseIdToken } from '../../lib/firebase';
import { getApiUrl } from '../../utils/apiUrl';
import { uploadFileToR2, MAX_VIDEO_UPLOAD_BYTES, MAX_VIDEO_UPLOAD_MB } from '../../utils/r2Upload';

export interface DirectUploadResult {
  success: boolean;
  processing?: boolean;
  status?: 'converting' | 'extracting_audio' | 'done' | 'error';
  progress?: number;
  stageMessage?: string;
  videoId?: string;
  duration?: number;
  width?: number;
  height?: number;
  isLandscape?: boolean;
  isAudioSource?: boolean;
  compressed?: boolean;
  originalSizeMB?: number;
  finalSizeBytes?: number;
  finalSizeMB?: number;
  compressionReasons?: string[];
  previewUrl?: string;
  error?: string;
  errorCode?: string;
}

export async function uploadVideoDirect(
  file: File,
  onProgress?: (progressPct: number, statusText?: string) => void
): Promise<DirectUploadResult> {
  const MAX_BYTES = MAX_VIDEO_UPLOAD_BYTES;
  if (file.size > MAX_BYTES) {
    const sizeMB = (file.size / (1024 * 1024)).toFixed(1);
    return {
      success: false,
      errorCode: 'AC_FILE_TOO_LARGE',
      error: `Size limit exceeded: Video file is more than ${MAX_VIDEO_UPLOAD_MB} MB (${sizeMB} MB). Please select a video under ${MAX_VIDEO_UPLOAD_MB} MB.`,
    };
  }

  // 1. Pre-flight wake-up: re-establishes fresh HTTP/2 socket & checks session if browser was idle
  if (onProgress) onProgress(2, 'Connecting...');
  const conn = await wakeUpConnection(8000);
  if (conn.sessionExpired) {
    return {
      success: false,
      errorCode: 'AC_SESSION_EXPIRED',
      error: 'Browser session timed out after staying idle. Please reload the page and try uploading again.',
    };
  }

  const isAudioExt = /\.(mp3|wav|m4a|aac|ogg|opus|flac)$/i.test(file.name || '') || (file.type || '').toLowerCase().startsWith('audio/');
  const skipR2ForSmallAudio = isAudioExt && file.size > 0 && file.size <= 15 * 1024 * 1024;

  // 2. Primary Path: Direct Browser-to-Cloudflare R2 upload (for video / large files; small audio goes directly to VPS)
  let uploadRes: { ok: boolean; status: number; sessionExpired?: boolean; data: DirectUploadResult } | null = null;
  let usedR2Path = false;

  if (!skipR2ForSmallAudio) {
    const r2Upload = await uploadFileToR2(file, file.name || 'video.mp4', 'auto-caption', (pct, text) => {
      if (onProgress) onProgress(pct, text);
    });

    if (r2Upload.success && r2Upload.objectKey) {
      usedR2Path = true;
      if (onProgress) onProgress(100, 'Preparing video on server...');
      const prepRes = await safeFetchJson<DirectUploadResult>(
        `/api/prepare-video?filename=${encodeURIComponent(file.name || 'video.mp4')}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            r2Key: r2Upload.objectKey,
            filename: file.name || 'video.mp4',
            fileSizeBytes: file.size,
          }),
        }
      );
      uploadRes = {
        ok: prepRes.ok && Boolean(prepRes.data?.success),
        status: prepRes.status,
        sessionExpired: prepRes.data?.errorCode === 'AC_SESSION_EXPIRED',
        data: prepRes.data || { success: false },
      };
    } else if (!r2Upload.r2NotConfigured) {
      return {
        success: false,
        errorCode: r2Upload.errorCode || 'AC_R2_UPLOAD_FAILED',
        error: r2Upload.error || 'Could not upload video. Please try again.',
      };
    }
  }

  const baseQueryUrl = getApiUrl(
    `/api/prepare-video?filename=${encodeURIComponent(file.name || 'video.mp4')}`
  );

  const fallbackMime = isAudioExt ? 'audio/mpeg' : 'video/mp4';

  // 3. Legacy direct upload fallback (only when R2 is not configured and file <= 30.5 MB)
  let safeBlob: Blob = file;
  if (!usedR2Path && !uploadRes && file.size <= 35 * 1024 * 1024) {
    try {
      const ab = await Promise.race<ArrayBuffer>([
        file.arrayBuffer(),
        new Promise<ArrayBuffer>((_, reject) =>
          setTimeout(() => reject(new Error('File read timeout')), 12000)
        ),
      ]);
      safeBlob = new Blob([ab], { type: file.type || fallbackMime });
    } catch {
      safeBlob = file;
    }
  }

  const idToken = await getFirebaseIdToken().catch(() => null);

  const sendViaXhr = (url: string, body: FormData | Blob, rawContentType?: string) =>
    new Promise<{ ok: boolean; status: number; sessionExpired?: boolean; data: DirectUploadResult }>((resolve) => {
      const xhr = new XMLHttpRequest();
      let settled = false;
      let lastActivityAt = Date.now();
      let uploadDoneAt = 0;

      const finish = (res: { ok: boolean; status: number; sessionExpired?: boolean; data: DirectUploadResult }) => {
        if (settled) return;
        settled = true;
        clearInterval(stallWatchdog);
        resolve(res);
      };

      // Stall watchdog: abort dead idle sockets cleanly while allowing large direct uploads & transcodes
      const stallWatchdog = setInterval(() => {
        const now = Date.now();
        if (!uploadDoneAt && now - lastActivityAt > 60000) {
          try { xhr.abort(); } catch {}
          finish({ ok: false, status: 0, data: { success: false } });
        } else if (uploadDoneAt && now - lastActivityAt > 120000) {
          try { xhr.abort(); } catch {}
          finish({ ok: false, status: 408, data: { success: false } });
        }
      }, 5000);

      xhr.open('POST', url, true);
      xhr.withCredentials = true;
      xhr.timeout = 10 * 60 * 1000;
      if (idToken) {
        xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
      }
      if (rawContentType) {
        xhr.setRequestHeader('Content-Type', rawContentType);
      }

      xhr.upload.onloadstart = () => {
        lastActivityAt = Date.now();
      };

      xhr.upload.onprogress = (ev) => {
        lastActivityAt = Date.now();
        if (ev.lengthComputable && onProgress) {
          const pct = Math.min(100, Math.max(1, Math.round((ev.loaded / ev.total) * 100)));
          onProgress(pct);
        }
      };

      xhr.upload.onload = () => {
        lastActivityAt = Date.now();
        uploadDoneAt = Date.now();
      };

      xhr.onreadystatechange = () => {
        lastActivityAt = Date.now();
      };

      xhr.onload = () => {
        const rawText = xhr.responseText || '';
        const ct = (xhr.getResponseHeader('content-type') || '').toLowerCase();
        let parsed: DirectUploadResult | null = null;
        try {
          if (rawText.trim().startsWith('{')) {
            parsed = JSON.parse(rawText);
          }
        } catch {}

        if (xhr.status === 413) {
          finish({
            ok: false,
            status: 413,
            data: {
              success: false,
              error: `Size limit exceeded: Video file is more than ${MAX_VIDEO_UPLOAD_MB} MB. Please select a video under ${MAX_VIDEO_UPLOAD_MB} MB.`,
            },
          });
          return;
        }

        const isJsonError =
          Boolean(parsed && typeof parsed === 'object' && ('errorCode' in parsed || 'error' in parsed)) &&
          !ct.includes('text/html');

        if ((xhr.status === 401 || xhr.status === 403) && isJsonError) {
          finish({
            ok: false,
            status: xhr.status,
            data: parsed || { success: false, error: 'Access denied' },
          });
          return;
        }

        const isHtmlAuth =
          xhr.status === 401 ||
          xhr.status === 403 ||
          ct.includes('text/html') ||
          rawText.includes('<!DOCTYPE') ||
          rawText.includes('<html');

        if (isHtmlAuth) {
          finish({
            ok: false,
            status: xhr.status === 200 ? 401 : xhr.status,
            sessionExpired: true,
            data: {
              success: false,
              error: 'Browser session timed out while idle. Please reload the page and try again.',
            },
          });
          return;
        }

        const validJson = Boolean(parsed && typeof parsed === 'object' && 'success' in parsed);
        finish({
          ok: xhr.status >= 200 && xhr.status < 300 && validJson,
          status: xhr.status,
          data: parsed || { success: false },
        });
      };

      xhr.onerror = () => {
        finish({ ok: false, status: 0, data: { success: false } });
      };

      xhr.ontimeout = () => {
        finish({
          ok: false,
          status: 408,
          data: {
            success: false,
            error: 'Upload timed out. Please check your internet connection and try again.',
          },
        });
      };

      xhr.send(body);
    });

  const safeExtMatch = (file.name || '').match(/\.(mp4|mov|webm|mkv|m4v|3gp|avi|mp3|wav|m4a|aac|ogg|opus|flac)$/i);
  const safeMultipartName = `upload_media${safeExtMatch ? safeExtMatch[0].toLowerCase() : '.mp4'}`;

  const makeFormData = () => {
    const fd = new FormData();
    fd.append('video', safeBlob, safeMultipartName);
    return fd;
  };

  // Attempt 1: XHR FormData (legacy fallback only when uploadRes is not already resolved via R2)
  if (!uploadRes) {
    uploadRes = await sendViaXhr(`${baseQueryUrl}&t=${Date.now()}`, makeFormData());
  }

  const canRetryLegacyBinary =
    !usedR2Path && file.size <= MAX_VIDEO_UPLOAD_BYTES;

  // Attempt 2: If Attempt 1 hit status 0 / timeout / 5xx / non-JSON, re-wake socket and retry with XHR Raw Binary
  if (
    canRetryLegacyBinary &&
    !uploadRes.ok &&
    !uploadRes.sessionExpired &&
    uploadRes.status !== 400 &&
    uploadRes.status !== 401 &&
    uploadRes.status !== 403 &&
    uploadRes.status !== 413
  ) {
    await new Promise((r) => setTimeout(r, 450));
    await wakeUpConnection(6000);
    if (onProgress) onProgress(5, 'Retrying connection...');
    uploadRes = await sendViaXhr(
      `${baseQueryUrl}&retry=2_${Date.now()}`,
      safeBlob,
      'application/octet-stream'
    );
  }

  // Attempt 3: Retry via fetch Raw Binary (fresh fetch pipeline with AbortController)
  if (
    canRetryLegacyBinary &&
    !uploadRes.ok &&
    !uploadRes.sessionExpired &&
    uploadRes.status !== 400 &&
    uploadRes.status !== 401 &&
    uploadRes.status !== 403 &&
    uploadRes.status !== 413
  ) {
    await new Promise((r) => setTimeout(r, 600));
    if (onProgress) onProgress(10, 'Retrying server upload...');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 75000);
    try {
      const fetchHeaders: Record<string, string> = { 'Content-Type': 'application/octet-stream' };
      if (idToken) fetchHeaders['Authorization'] = `Bearer ${idToken}`;
      const bRes = await fetch(`${baseQueryUrl}&retry=3_${Date.now()}`, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: fetchHeaders,
        body: safeBlob,
        signal: controller.signal,
      });
      const ct = (bRes.headers.get('content-type') || '').toLowerCase();
      if (bRes.status === 413) {
        uploadRes = {
          ok: false,
          status: 413,
          data: {
            success: false,
            error: `Size limit exceeded: Video file is more than ${MAX_VIDEO_UPLOAD_MB} MB. Please select a video under ${MAX_VIDEO_UPLOAD_MB} MB.`,
          },
        };
      } else if ((bRes.status === 401 || bRes.status === 403) && ct.includes('application/json')) {
        const parsed = await bRes.json().catch(() => ({ success: false }));
        uploadRes = { ok: false, status: bRes.status, data: parsed };
      } else if (bRes.status === 401 || bRes.status === 403 || ct.includes('text/html')) {
        uploadRes = {
          ok: false,
          status: 401,
          sessionExpired: true,
          data: {
            success: false,
            error: 'Browser session timed out while idle. Please reload the page and try again.',
          },
        };
      } else {
        const parsed = await bRes.json().catch(() => ({ success: false }));
        uploadRes = { ok: bRes.ok && Boolean(parsed && 'success' in parsed), status: bRes.status, data: parsed };
      }
    } catch {} finally {
      clearTimeout(timer);
    }
  }

  // Attempt 4: Final fallback via fetch FormData
  if (
    canRetryLegacyBinary &&
    !uploadRes.ok &&
    !uploadRes.sessionExpired &&
    uploadRes.status !== 400 &&
    uploadRes.status !== 401 &&
    uploadRes.status !== 403 &&
    uploadRes.status !== 413
  ) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 75000);
    try {
      const fHeaders: Record<string, string> = {};
      if (idToken) fHeaders['Authorization'] = `Bearer ${idToken}`;
      const fRes = await fetch(`${baseQueryUrl}&retry=4_${Date.now()}`, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: fHeaders,
        body: makeFormData(),
        signal: controller.signal,
      });
      const ct = (fRes.headers.get('content-type') || '').toLowerCase();
      if (fRes.status === 413) {
        uploadRes = {
          ok: false,
          status: 413,
          data: {
            success: false,
            error: `Size limit exceeded: Video file is more than ${MAX_VIDEO_UPLOAD_MB} MB. Please select a video under ${MAX_VIDEO_UPLOAD_MB} MB.`,
          },
        };
      } else if ((fRes.status === 401 || fRes.status === 403) && ct.includes('application/json')) {
        const parsed = await fRes.json().catch(() => ({ success: false }));
        uploadRes = { ok: false, status: fRes.status, data: parsed };
      } else if (fRes.status === 401 || fRes.status === 403 || ct.includes('text/html')) {
        uploadRes = {
          ok: false,
          status: 401,
          sessionExpired: true,
          data: {
            success: false,
            error: 'Browser session timed out while idle. Please reload the page and try again.',
          },
        };
      } else {
        const parsed = await fRes.json().catch(() => ({ success: false }));
        uploadRes = { ok: fRes.ok && Boolean(parsed && 'success' in parsed), status: fRes.status, data: parsed };
      }
    } catch {} finally {
      clearTimeout(timer);
    }
  }

  if (!uploadRes.ok) {
    if (uploadRes.sessionExpired) {
      return {
        success: false,
        errorCode: 'AC_SESSION_EXPIRED',
        error: 'Browser session timed out while idle. Please reload the page and try uploading again.',
      };
    }

    if (uploadRes.status === 0 && !uploadRes.data?.error) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return {
          success: false,
          errorCode: 'AC_NO_INTERNET',
          error: 'No internet connection. Please reconnect and try again.',
        };
      }
      const ping = await wakeUpConnection(6000);
      if (ping.sessionExpired) {
        return {
          success: false,
          errorCode: 'AC_SESSION_EXPIRED',
          error: 'Browser session timed out while idle. Please reload the page and try uploading again.',
        };
      }
      if (ping.alive && !usedR2Path && file.size > 25 * 1024 * 1024) {
        const sizeMB = (file.size / (1024 * 1024)).toFixed(1);
        return {
          success: false,
          errorCode: 'AC_PROXY_REJECTED_SIZE',
          error: `Upload could not be completed (${sizeMB} MB). Please check your connection or try a smaller video.`,
        };
      }
      return {
        success: false,
        errorCode: 'AC_CONNECTION_TIMEOUT',
        error: 'Connection timed out. Please reload the page and try again.',
      };
    }

    return {
      success: false,
      errorCode: uploadRes.data?.errorCode || (uploadRes.status ? `AC_UPLOAD_HTTP_${uploadRes.status}` : 'AC_UPLOAD_FAILED'),
      error: uploadRes.data?.error || `Video upload error (${uploadRes.status}). Please try again.`,
    };
  }

  const data = uploadRes.data;

  // If server kicked off background R2 download / 1080p MP4 compression + WAV decode, poll cleanly until finished
  if (data && data.success && data.processing && data.videoId) {
    if (onProgress && data.stageMessage) {
      onProgress(100, data.stageMessage);
    }

    let consecutiveErrors = 0;
    for (let poll = 0; poll < 240; poll++) {
      await new Promise((r) => setTimeout(r, 1200));
      const pollRes = await safeFetchJson<DirectUploadResult>(
        `/api/upload-status?uploadId=${encodeURIComponent(data.videoId)}`
      );
      if (!pollRes.ok) {
        consecutiveErrors++;
        if (pollRes.status === 404 && consecutiveErrors >= 3) {
          return {
            success: false,
            errorCode: 'AC_UPLOAD_JOB_NOT_FOUND',
            error: 'Video processing session not found on server. Please try again.',
          };
        }
        if (consecutiveErrors >= 5) {
          return {
            success: false,
            errorCode: pollRes.status ? `AC_UPLOAD_POLL_HTTP_${pollRes.status}` : 'AC_UPLOAD_POLL_FAILED',
            error: pollRes.data?.error || 'Could not compress and convert the video.',
          };
        }
        continue;
      }
      consecutiveErrors = 0;
      const job = pollRes.data;
      if (job?.status === 'done' && job.success) {
        return job;
      }
      if (job?.status === 'error') {
        return {
          success: false,
          errorCode: job?.errorCode || 'AC_VIDEO_CONVERSION_FAILED',
          error: job?.error || 'Could not compress and convert the video.',
        };
      }
      if (onProgress && job?.stageMessage) {
        onProgress(job.progress || 100, job.stageMessage);
      }
    }

    return {
      success: false,
      errorCode: 'AC_PROCESS_TIMEOUT',
      error: 'Video processing took longer than expected. Please try again.',
    };
  }

  return data && data.success
    ? data
    : { success: false, errorCode: data?.errorCode || 'AC_PROCESS_FAILED', error: data?.error || 'Unable to process video.' };
}


