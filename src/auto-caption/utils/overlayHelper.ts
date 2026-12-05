import { ImageOverlayItem, OverlayAnimation, OverlayPosition, OverlaySize, ResolvedOverlayPayload, WordItem } from '../types';
import { wakeUpConnection } from './apiClient';
import { getFirebaseIdToken } from '../../lib/firebase';

export const OVERLAY_ANIMATION_OPTIONS: Array<{
  id: OverlayAnimation;
  label: string;
  shortLabel: string;
}> = [
  { id: 'none', label: 'None', shortLabel: 'None' },
  { id: 'fade', label: 'Fade In / Out', shortLabel: 'Fade' },
  { id: 'zoom', label: 'Zoom In / Out', shortLabel: 'Zoom' },
  { id: 'slide_up', label: 'Slide Up In / Out', shortLabel: 'Slide Up' },
  { id: 'slide_down', label: 'Slide Down In / Out', shortLabel: 'Slide Down' },
  { id: 'slide_left', label: 'Slide Left In / Out', shortLabel: 'Slide Left' },
  { id: 'slide_right', label: 'Slide Right In / Out', shortLabel: 'Slide Right' },
];

export const MAX_OVERLAY_IMAGES = 12;
export const MAX_OVERLAY_VIDEOS = 8;
export const MAX_COMBINED_IMAGES = 12;
export const MAX_COMBINED_VIDEOS = 8;
export const MAX_VIDEO_OVERLAY_BYTES = 4 * 1024 * 1024; // 4.0 MB max upload per video clip
export const MAX_VIDEO_OVERLAY_DURATION_SEC = 3.5; // 3-second clips (small 0.5s phone-trim tolerance)
export const MAX_COMBINED_STORAGE_BYTES = 200 * 1024 * 1024; // 200.0 MB combined cap (original video + overlays + green screen BG clips)
export const OVERLAY_TARGET_MAX_BYTES = 850 * 1024; // Safety cap per oversized photo so 8 images never exceed Cloud Run's 32 MB JSON limit
export const OVERLAY_ORIGINAL_PASSTHROUGH_BYTES = 1.2 * 1024 * 1024; // <= 1.2 MB & <= 1920px images stay 100% uncompressed original format

export const OVERLAY_BADGE_COLORS = [
  '#00f5d4',
  '#f72585',
  '#38bdf8',
  '#fbbf24',
  '#a78bfa',
  '#34d399',
  '#fb7185',
  '#f97316',
];

async function computeFileFingerprint(
  fileOrBuffer: File | Blob | ArrayBuffer,
  fileMeta?: { name?: string; size?: number; lastModified?: number; type?: string }
): Promise<string> {
  try {
    const buffer =
      fileOrBuffer instanceof ArrayBuffer
        ? fileOrBuffer
        : await fileOrBuffer.arrayBuffer();
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', buffer);
      const bytes = Array.from(new Uint8Array(digest));
      return bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    // Fallback deterministic fingerprint using byte sampling
    const view = new Uint8Array(buffer);
    let hash = view.length;
    const step = Math.max(1, Math.floor(view.length / 256));
    for (let i = 0; i < view.length; i += step) {
      hash = ((hash << 5) - hash + view[i]) | 0;
    }
    return `fb_${view.length}_${fileMeta?.type || ''}_${hash}`;
  } catch {
    return `meta_${fileMeta?.name || 'file'}_${fileMeta?.size || 0}_${fileMeta?.lastModified || Date.now()}`;
  }
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode selected image. Please choose a valid JPG, PNG, or WebP image.'));
    img.src = src;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode compressed image.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read compressed image data.'));
    reader.readAsDataURL(blob);
  });
}

const mainVideoThumbCache = new Map<string, string>();
const overlayTinyThumbCache = new Map<string, string>();

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return dataUrl.length;
  return Math.round((dataUrl.length - commaIdx - 1) * 0.75);
}

/**
 * Downscales any image/video frame into a tiny static dataURL strictly under `maxBytes`
 * (~6-7 KB for main video backdrop, ~3-4 KB for overlays) and frees the canvas immediately.
 */
function encodeTinyPreviewDataUrl(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  maxBytes: number,
  initialMaxSide: number,
  preferAlphaWebp = false
): string {
  const safeW = Math.max(2, srcW || 240);
  const safeH = Math.max(2, srcH || 240);
  const sideSteps = [
    initialMaxSide,
    Math.max(72, Math.round(initialMaxSide * 0.8)),
    Math.max(56, Math.round(initialMaxSide * 0.62)),
  ];
  const qualities = [0.54, 0.44, 0.35, 0.26, 0.20];
  let bestUrl = '';

  for (const maxSide of sideSteps) {
    const sc = Math.min(1, maxSide / Math.max(safeW, safeH));
    const cw = Math.max(16, Math.round((safeW * sc) / 2) * 2);
    const ch = Math.max(16, Math.round((safeH * sc) / 2) * 2);
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'medium';
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(source, 0, 0, cw, ch);

    for (const q of qualities) {
      let candidate = '';
      if (preferAlphaWebp) {
        const webp = canvas.toDataURL('image/webp', q);
        if (webp.startsWith('data:image/webp')) {
          candidate = webp;
        }
      }
      if (!candidate) {
        candidate = canvas.toDataURL('image/jpeg', q);
      }
      bestUrl = candidate;
      if (estimateDataUrlBytes(candidate) <= maxBytes) {
        canvas.width = 1;
        canvas.height = 1;
        return candidate;
      }
    }

    canvas.width = 1;
    canvas.height = 1;
  }

  return bestUrl;
}

/**
 * Extracts a single ~6-7 KB static JPEG thumbnail from the main video once per URL
 * and immediately releases the <video> decoder so Live Preview never plays video or lags.
 */
export function extractTinyVideoThumbnail(videoUrl?: string | null): Promise<string | null> {
  if (!videoUrl) return Promise.resolve(null);
  const cached = mainVideoThumbCache.get(videoUrl);
  if (cached) return Promise.resolve(cached);

  return new Promise((resolve) => {
    let settled = false;
    const video = document.createElement('video');
    if (!videoUrl.startsWith('blob:') && !videoUrl.startsWith('data:')) {
      video.crossOrigin = 'anonymous';
    }
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    const finish = (res: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(safetyTimer);
      video.removeEventListener('loadeddata', onLoaded);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onErr);
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {}
      if (res) {
        if (mainVideoThumbCache.size >= 12) {
          const oldest = mainVideoThumbCache.keys().next().value;
          if (oldest) mainVideoThumbCache.delete(oldest);
        }
        mainVideoThumbCache.set(videoUrl, res);
      }
      resolve(res);
    };

    const capture = () => {
      try {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        if (!vw || !vh) {
          finish(null);
          return;
        }
        // ~6-7 KB target (max 6800 bytes)
        const tinyUrl = encodeTinyPreviewDataUrl(video, vw, vh, 6800, 224, false);
        finish(tinyUrl || null);
      } catch {
        finish(null);
      }
    };

    const onSeeked = () => capture();
    const onErr = () => finish(null);
    const onLoaded = () => {
      try {
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
        const seekAt = Math.min(0.4, Math.max(0.08, dur * 0.1));
        if (video.currentTime < 0.04 && dur > 0.15) {
          video.currentTime = seekAt;
          return;
        }
      } catch {}
      capture();
    };

    const safetyTimer = setTimeout(() => {
      if (!settled && video.readyState >= 2) {
        capture();
      } else {
        finish(null);
      }
    }, 2200);

    video.addEventListener('loadeddata', onLoaded, { once: true });
    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onErr, { once: true });
    video.src = videoUrl;
  });
}

/**
 * Generates and caches an ultra-lightweight ~3-4 KB static thumbnail for any image/video overlay
 * strictly for Live Preview while keeping full-resolution `dataUrl` untouched for FFmpeg rendering.
 */
export async function generateTinyOverlayThumbnail(
  sourceDataUrl: string,
  cacheKey?: string
): Promise<string> {
  if (!sourceDataUrl) return '';
  if (estimateDataUrlBytes(sourceDataUrl) <= 4096) {
    return sourceDataUrl;
  }
  const key = cacheKey || sourceDataUrl.slice(0, 120) + ':' + sourceDataUrl.length;
  const cached = overlayTinyThumbCache.get(key);
  if (cached) return cached;

  try {
    const img = await loadImageElement(sourceDataUrl);
    const iw = img.naturalWidth || img.width || 320;
    const ih = img.naturalHeight || img.height || 320;
    // ~3-4 KB target (max 3850 bytes), preserving alpha via WebP when needed
    const tiny = encodeTinyPreviewDataUrl(img, iw, ih, 3850, 144, true);
    if (tiny) {
      if (overlayTinyThumbCache.size >= 40) {
        const oldest = overlayTinyThumbCache.keys().next().value;
        if (oldest) overlayTinyThumbCache.delete(oldest);
      }
      overlayTinyThumbCache.set(key, tiny);
      return tiny;
    }
  } catch {}

  return sourceDataUrl;
}

/**
 * Preserves normal crisp overlay images (<= 1.2 MB and <= 1920px) in their original format with zero loss.
 * Only downscales/optimizes oversized camera photos (> 1.2 MB or > 1920px) to 1080p HD WebP (<= 850 KB)
 * so 8 simultaneous images stay safely under Cloud Run's 32 MB request body limit & browser RAM.
 */
export async function compressImageToWebP(file: File): Promise<{
  dataUrl: string;
  previewThumbUrl: string;
  sizeBytes: number;
  width: number;
  height: number;
  fileHash: string;
}> {
  const fileHash = await computeFileFingerprint(file, {
    name: file.name,
    size: file.size,
    lastModified: file.lastModified,
    type: file.type,
  });
  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await loadImageElement(objectUrl);
    const origW = img.naturalWidth || img.width || 720;
    const origH = img.naturalHeight || img.height || 720;
    const previewThumbUrl = encodeTinyPreviewDataUrl(img, origW, origH, 3850, 144, true);
    const isStandardStaticFormat = /^image\/(png|jpeg|jpg)$/i.test(file.type || '');

    if (
      isStandardStaticFormat &&
      file.size <= OVERLAY_ORIGINAL_PASSTHROUGH_BYTES &&
      Math.max(origW, origH) <= 1920
    ) {
      const dataUrl = await blobToDataUrl(file);
      return {
        dataUrl,
        previewThumbUrl,
        sizeBytes: file.size,
        width: origW,
        height: origH,
        fileHash,
      };
    }

    // Scale cap (max 1920px long edge — full 1080p HD clarity)
    let maxEdge = 1920;
    let bestBlob: Blob | null = null;
    let finalW = origW;
    let finalH = origH;

    for (let pass = 0; pass < 3; pass++) {
      const ratio = Math.min(1, maxEdge / Math.max(origW, origH));
      const targetW = Math.max(2, Math.round((origW * ratio) / 2) * 2);
      const targetH = Math.max(2, Math.round((origH * ratio) / 2) * 2);

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Canvas 2D context is unavailable.');
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.clearRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      // Iteratively tune WebP quality while preserving crisp Full HD clarity
      const qualities = [0.94, 0.89, 0.84, 0.78];
      for (const q of qualities) {
        const blob = await canvasToBlob(canvas, 'image/webp', q);
        if (!blob) continue;
        bestBlob = blob;
        finalW = targetW;
        finalH = targetH;
        if (blob.size <= OVERLAY_TARGET_MAX_BYTES) {
          break;
        }
      }

      canvas.width = 1;
      canvas.height = 1;

      if (bestBlob && bestBlob.size <= OVERLAY_TARGET_MAX_BYTES) {
        break;
      }

      // Slightly reduce dimensions only if photo is extremely complex/huge
      maxEdge = Math.round(maxEdge * 0.85);
    }

    if (!bestBlob || bestBlob.size === 0) {
      throw new Error('Could not process image format.');
    }

    const dataUrl = await blobToDataUrl(bestBlob);
    return {
      dataUrl,
      previewThumbUrl,
      sizeBytes: bestBlob.size,
      width: finalW,
      height: finalH,
      fileHash,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Reads a gallery video clip's metadata + hash, enforces max 3s duration,
 * captures a compact WebP preview thumbnail, and uploads it to the server
 * for muted, compressed, reduced-resolution optimization.
 */
export async function prepareAndUploadOverlayVideo(file: File): Promise<{
  overlayVideoId: string;
  thumbnailDataUrl: string;
  fileHash: string;
  compressedSizeBytes: number;
  duration: number;
  width: number;
  height: number;
}> {
  if (file.size > MAX_VIDEO_OVERLAY_BYTES) {
    const sizeMB = (file.size / (1024 * 1024)).toFixed(2);
    throw new Error(
      `File size limit exceeded: Each video overlay clip must be 4.0 MB or smaller (selected: ${sizeMB} MB).`
    );
  }

  // 1. Buffer file into RAM Blob to detach from Android content:// descriptor locks
  let safeBlob: Blob = file;
  let fileHash = '';
  try {
    const ab = await Promise.race<ArrayBuffer>([
      file.arrayBuffer(),
      new Promise<ArrayBuffer>((_, reject) =>
        setTimeout(() => reject(new Error('File read timeout')), 10000)
      ),
    ]);
    safeBlob = new Blob([ab], { type: file.type || 'video/mp4' });
    fileHash = await computeFileFingerprint(ab, {
      name: file.name,
      size: file.size,
      lastModified: file.lastModified,
      type: file.type,
    });
  } catch {
    safeBlob = file;
    fileHash = await computeFileFingerprint(file, {
      name: file.name,
      size: file.size,
      lastModified: file.lastModified,
      type: file.type,
    });
  }
  const objectUrl = URL.createObjectURL(safeBlob);

  let thumbnailDataUrl = '';
  let detectedDuration = 0;

  try {
    const video = document.createElement('video');
    video.playsInline = true;
    video.muted = true;
    video.preload = 'auto';
    video.src = objectUrl;

    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        video.removeEventListener('loadeddata', onLoaded);
        video.removeEventListener('loadedmetadata', onMeta);
        video.removeEventListener('error', onErr);
      };
      const onMeta = () => {
        detectedDuration = Number(video.duration) || 0;
        if (detectedDuration > MAX_VIDEO_OVERLAY_DURATION_SEC) {
          cleanup();
          reject(
            new Error(
              `Duration limit exceeded: Overlay video clips must be 3 seconds or less (selected: ${detectedDuration.toFixed(1)}s).`
            )
          );
        }
      };
      const onLoaded = () => {
        detectedDuration = Number(video.duration) || detectedDuration;
        cleanup();
        resolve();
      };
      const onErr = () => {
        cleanup();
        reject(new Error('Could not decode selected video clip. Please pick a standard MP4 or MOV clip.'));
      };
      video.addEventListener('loadedmetadata', onMeta);
      video.addEventListener('loadeddata', onLoaded);
      video.addEventListener('error', onErr);
      video.load();
    });

    if (detectedDuration > MAX_VIDEO_OVERLAY_DURATION_SEC) {
      throw new Error(
        `Duration limit exceeded: Overlay video clips must be 3 seconds or less (selected: ${detectedDuration.toFixed(1)}s).`
      );
    }

    // Seek briefly to capture a crisp frame thumbnail for Step 3 & Step 4 previews
    try {
      const targetSeek = Math.min(0.25, Math.max(0.05, detectedDuration * 0.2));
      if (Number.isFinite(targetSeek) && targetSeek > 0) {
        await new Promise<void>((resolve) => {
          const onSeeked = () => {
            video.removeEventListener('seeked', onSeeked);
            resolve();
          };
          video.addEventListener('seeked', onSeeked);
          video.currentTime = targetSeek;
          setTimeout(() => {
            video.removeEventListener('seeked', onSeeked);
            resolve();
          }, 500);
        });
      }

      const vw = video.videoWidth || 480;
      const vh = video.videoHeight || 480;
      // ~3-4 KB ultra-lightweight preview thumbnail so Live Preview never hangs
      thumbnailDataUrl = encodeTinyPreviewDataUrl(video, vw, vh, 3850, 144, true);
    } catch {}
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  // Pre-wake connection if idle
  try {
    await wakeUpConnection(4000);
  } catch {}

  const safeFilename = file.name || 'overlay.mp4';
  const idToken = await getFirebaseIdToken().catch(() => null);
  let uploadData: any = null;

  const parseErrorStatusMessage = (status: number, bodyObj: any): string => {
    const serverMsg = bodyObj?.error || bodyObj?.message;
    if (typeof serverMsg === 'string' && serverMsg.trim()) return serverMsg.trim();
    if (status === 401) return 'Please sign in with Google to upload overlay videos.';
    if (status === 403) return 'Access permission denied for overlay video upload.';
    if (status === 413) return 'Size limit exceeded: Each video overlay clip must be 4.0 MB or smaller.';
    if (status >= 500) return `Temporary server issue (Status ${status}). Please try again.`;
    return `Upload failed (Status ${status || 'unknown'})`;
  };

  // Attempt 1: Fetch with FormData + credentials: 'include'
  try {
    const formData = new FormData();
    formData.append('video', safeBlob, safeFilename);
    const attempt1Headers: Record<string, string> = {};
    if (idToken) attempt1Headers['Authorization'] = `Bearer ${idToken}`;

    const resp = await fetch('/api/upload-overlay-video', {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: attempt1Headers,
      body: formData,
    });
    if (resp.ok) {
      uploadData = await resp.json().catch(() => null);
    } else {
      const errText = await resp.text().catch(() => '');
      let errJson: any = null;
      try {
        errJson = errText ? JSON.parse(errText) : null;
      } catch {
        errJson = null;
      }
      if (errJson?.error || errJson?.message || resp.status === 401 || resp.status === 403 || resp.status === 400 || resp.status === 413) {
        throw new Error(parseErrorStatusMessage(resp.status, errJson));
      }
    }
  } catch (err: any) {
    console.warn('Overlay video upload attempt 1 notice:', err);
    if (err?.message && !err.message.toLowerCase().includes('fetch') && !err.message.toLowerCase().includes('network')) {
      throw err;
    }
  }

  // Attempt 2: Fetch with raw binary stream (application/octet-stream) + credentials: 'include'
  if (!uploadData || !uploadData.success || !uploadData.overlayVideoId) {
    try {
      await new Promise((r) => setTimeout(r, 250));
      const attempt2Headers: Record<string, string> = { 'Content-Type': 'application/octet-stream' };
      if (idToken) attempt2Headers['Authorization'] = `Bearer ${idToken}`;
      const resp = await fetch(`/api/upload-overlay-video?filename=${encodeURIComponent(safeFilename)}`, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: attempt2Headers,
        body: safeBlob,
      });
      if (resp.ok) {
        uploadData = await resp.json().catch(() => null);
      } else {
        const errText = await resp.text().catch(() => '');
        let errJson: any = null;
        try {
          errJson = errText ? JSON.parse(errText) : null;
        } catch {
          errJson = null;
        }
        if (errJson?.error || errJson?.message || resp.status === 401 || resp.status === 403 || resp.status === 400 || resp.status === 413) {
          throw new Error(parseErrorStatusMessage(resp.status, errJson));
        }
      }
    } catch (err2: any) {
      console.warn('Overlay video upload attempt 2 notice:', err2);
      if (err2?.message && !err2.message.toLowerCase().includes('fetch') && !err2.message.toLowerCase().includes('network')) {
        throw err2;
      }
    }
  }

  // Attempt 3: XHR with withCredentials = true fallback
  if (!uploadData || !uploadData.success || !uploadData.overlayVideoId) {
    uploadData = await new Promise<any>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/upload-overlay-video', true);
      xhr.withCredentials = true;
      xhr.timeout = 45000;
      if (idToken) xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
      xhr.onload = () => {
        let res: any = null;
        try {
          res = xhr.responseText ? JSON.parse(xhr.responseText) : null;
        } catch {
          res = null;
        }
        if (xhr.status >= 200 && xhr.status < 300 && res?.success) {
          resolve(res);
        } else {
          reject(new Error(parseErrorStatusMessage(xhr.status, res)));
        }
      };
      xhr.onerror = () => reject(new Error('Network error during overlay upload'));
      xhr.ontimeout = () => reject(new Error('Overlay video upload timed out'));
      const fd = new FormData();
      fd.append('video', safeBlob, safeFilename);
      xhr.send(fd);
    });
  }

  if (!uploadData?.success || !uploadData?.overlayVideoId) {
    throw new Error(uploadData?.error || 'Could not process and compress the overlay video clip.');
  }

  return {
    overlayVideoId: String(uploadData.overlayVideoId),
    thumbnailDataUrl,
    fileHash,
    compressedSizeBytes: Number(uploadData.compressedSizeBytes) || file.size,
    duration: Number(uploadData.duration) || Math.min(3, detectedDuration || 3),
    width: Number(uploadData.width) || 480,
    height: Number(uploadData.height) || 480,
  };
}

export function formatBytesCompact(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Resolves each active overlay (with >=1 assigned word) into exact start/end timestamps.
 */
export function resolveOverlayIntervals(
  overlays: ImageOverlayItem[],
  words: WordItem[]
): ResolvedOverlayPayload[] {
  if (!overlays || overlays.length === 0 || !words || words.length === 0) return [];

  const wordMap = new Map<string, WordItem>();
  words.forEach((w) => wordMap.set(w.id, w));

  const resolved: ResolvedOverlayPayload[] = [];
  for (const ov of overlays) {
    if (!ov.wordIds || ov.wordIds.length === 0) continue;
    const matched = ov.wordIds
      .map((id) => wordMap.get(id))
      .filter((w): w is WordItem => Boolean(w));
    if (matched.length === 0) continue;

    const start = Math.min(...matched.map((w) => Number(w.start) || 0));
    const end = Math.max(...matched.map((w) => Number(w.end) || 0));
    const safeStart = Math.max(0, Math.round(start * 100) / 100);
    const safeEnd = Math.max(safeStart + 0.12, Math.round(end * 100) / 100);
    const mediaType = ov.mediaType === 'video' ? 'video' : 'image';

    resolved.push({
      id: ov.id,
      mediaType,
      dataUrl: ov.dataUrl,
      ...(mediaType === 'video' && ov.overlayVideoId ? { overlayVideoId: ov.overlayVideoId } : {}),
      ...(mediaType === 'video' && ov.duration ? { duration: ov.duration } : {}),
      size: ov.size,
      position: ov.position,
      animation: ov.animation || 'none',
      start: safeStart,
      end: safeEnd,
      width: ov.width || 720,
      height: ov.height || 720,
    });
  }

  return resolved.sort((a, b) => a.start - b.start);
}

/**
 * Computes consistent box geometry across preview & renderers.
 */
export function computeOverlayBox(
  frameW: number,
  frameH: number,
  imgW: number,
  imgH: number,
  size: OverlaySize,
  position: OverlayPosition
): { x: number; y: number; w: number; h: number; isCover: boolean } {
  if (size === 'fullscreen') {
    return { x: 0, y: 0, w: frameW, h: frameH, isCover: true };
  }

  const safeImgW = Math.max(1, imgW || 720);
  const safeImgH = Math.max(1, imgH || 720);

  const maxWFrac = size === 'large' ? 0.78 : 0.48;
  const maxHFrac = size === 'large' ? 0.56 : 0.38;

  const maxW = Math.round(frameW * maxWFrac);
  const maxH = Math.round(frameH * maxHFrac);
  const scale = Math.min(maxW / safeImgW, maxH / safeImgH);

  const w = Math.max(2, Math.floor((safeImgW * scale) / 2) * 2);
  const h = Math.max(2, Math.floor((safeImgH * scale) / 2) * 2);
  const x = Math.max(0, Math.floor(((frameW - w) / 2) / 2) * 2);

  let y = Math.floor(((frameH - h) / 2) / 2) * 2;
  if (position === 'top') {
    y = Math.round(frameH * 0.10);
  } else if (position === 'bottom') {
    y = Math.max(0, Math.round(frameH * 0.88 - h));
  }
  y = Math.max(0, Math.min(frameH - h, Math.floor(y / 2) * 2));

  return { x, y, w, h, isCover: false };
}
