const DEVICE_ID_STORAGE_KEY = 'playvear_device_id_v1';
const IDB_NAME = 'playvear_device_meta_v1';
const IDB_STORE = 'kv';
const IDB_KEY = 'device_id';

let cachedDeviceId: string | null = null;
let inflightDeviceIdPromise: Promise<string> | null = null;

function fnv1aHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (ch + i) & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
  const p3 = ((h1 ^ h2) >>> 0).toString(16).padStart(8, '0');
  const p4 = ((h1 + h2) >>> 0).toString(16).padStart(8, '0');
  return `${p1}${p2}${p3}${p4}`;
}

async function sha256Hex(input: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
      const encoded = new TextEncoder().encode(input);
      const digest = await crypto.subtle.digest('SHA-256', encoded);
      const bytes = Array.from(new Uint8Array(digest));
      return bytes.map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
    }
  } catch {}
  return fnv1aHex(input);
}

function getCanvasSignature(): string {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 240;
    canvas.height = 60;
    const ctx = canvas.getContext('2d');
    if (!ctx) return 'no-2d';
    ctx.textBaseline = 'top';
    ctx.font = '14px "Arial", sans-serif';
    ctx.fillStyle = '#f60';
    ctx.fillRect(12, 6, 80, 24);
    ctx.fillStyle = '#069';
    ctx.fillText('Playvear_Device_FP_v1_bn', 4, 10);
    ctx.fillStyle = 'rgba(102, 204, 0, 0.7)';
    ctx.fillText('1234567890!@#', 6, 30);
    return canvas.toDataURL().slice(-64);
  } catch {
    return 'canvas-err';
  }
}

function getWebGLSignature(): string {
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl') as WebGLRenderingContext | null) ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
    if (!gl) return 'no-webgl';
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const vendor = debugInfo ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
    const renderer = debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return `${String(vendor || '')}|${String(renderer || '')}`;
  } catch {
    return 'webgl-err';
  }
}

async function computeHardwareFingerprint(): Promise<string> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'dev_server_runtime_0000';
  }
  const scr = typeof screen !== 'undefined' ? screen : null;
  const tz = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch {
      return '';
    }
  })();

  const traits = [
    navigator.platform || '',
    navigator.language || '',
    Array.isArray(navigator.languages) ? navigator.languages.join(',') : '',
    String(navigator.hardwareConcurrency || 0),
    String((navigator as any).deviceMemory || 0),
    String(navigator.maxTouchPoints || 0),
    scr ? `${scr.width}x${scr.height}x${scr.colorDepth}` : '',
    String(window.devicePixelRatio || 1),
    tz,
    String(new Date().getTimezoneOffset()),
    getCanvasSignature(),
    getWebGLSignature(),
  ].join('||');

  const hash = await sha256Hex(traits);
  return `dev_${hash}`;
}

function readIdbDeviceId(): Promise<string | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        try {
          if (!req.result.objectStoreNames.contains(IDB_STORE)) {
            req.result.createObjectStore(IDB_STORE);
          }
        } catch {}
      };
      req.onsuccess = () => {
        try {
          const db = req.result;
          const tx = db.transaction(IDB_STORE, 'readonly');
          const store = tx.objectStore(IDB_STORE);
          const getReq = store.get(IDB_KEY);
          getReq.onsuccess = () => {
            const val = typeof getReq.result === 'string' ? getReq.result : null;
            db.close();
            resolve(val && isValidClientDeviceId(val) ? val : null);
          };
          getReq.onerror = () => {
            db.close();
            resolve(null);
          };
        } catch {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function writeIdbDeviceId(id: string): void {
  if (typeof indexedDB === 'undefined') return;
  try {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      try {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      } catch {}
    };
    req.onsuccess = () => {
      try {
        const db = req.result;
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(id, IDB_KEY);
        tx.oncomplete = () => db.close();
      } catch {}
    };
  } catch {}
}

export function isValidClientDeviceId(val: unknown): val is string {
  return typeof val === 'string' && /^[a-zA-Z0-9_-]{12,128}$/.test(val);
}

/**
 * Best-effort synchronous getter for already initialized device ID.
 */
export function getCachedDeviceId(): string | null {
  if (cachedDeviceId && isValidClientDeviceId(cachedDeviceId)) return cachedDeviceId;
  try {
    const ls = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (isValidClientDeviceId(ls)) {
      cachedDeviceId = ls;
      return ls;
    }
  } catch {}
  return null;
}

/**
 * Returns a persistent, hardware-bound Device ID (`dev_<hash>`) shared across logout/login & multiple Google accounts on the same device.
 */
export async function getDeviceFingerprintId(): Promise<string> {
  const existingCached = getCachedDeviceId();
  if (existingCached) return existingCached;

  if (inflightDeviceIdPromise) return inflightDeviceIdPromise;

  inflightDeviceIdPromise = (async () => {
    try {
      const idbId = await readIdbDeviceId();
      if (idbId && isValidClientDeviceId(idbId)) {
        cachedDeviceId = idbId;
        try {
          localStorage.setItem(DEVICE_ID_STORAGE_KEY, idbId);
        } catch {}
        return idbId;
      }

      const hwId = await computeHardwareFingerprint();
      const finalId = isValidClientDeviceId(hwId) ? hwId : `dev_${fnv1aHex(navigator.userAgent || 'unknown')}`;
      cachedDeviceId = finalId;
      try {
        localStorage.setItem(DEVICE_ID_STORAGE_KEY, finalId);
      } catch {}
      writeIdbDeviceId(finalId);
      return finalId;
    } finally {
      inflightDeviceIdPromise = null;
    }
  })();

  return inflightDeviceIdPromise;
}
