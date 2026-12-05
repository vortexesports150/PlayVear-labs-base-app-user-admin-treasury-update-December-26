/**
 * Persistent device storage for character reference slot photos.
 * Uses both LocalStorage and IndexedDB so large uncompressed photos
 * remain safely saved on the user's device across browser sessions without quota crashes.
 */

const DB_NAME = 'playvear_slots_db';
const STORE_NAME = 'slots_photos';
const LOCAL_STORAGE_KEY = 'playvear_reference_slots_photos';
const MULTI_SCENE_LS_KEY = 'playvear_multi_scene_slots_photos';
const RECENT_IMAGE_LS_KEY = 'playvear_recent_custom_image';

function openSlotsPhotosDB(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof window === 'undefined' || !window.indexedDB) {
        resolve(null);
        return;
      }
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveSlotPhotosToStorage(photos: Record<string, string | null>): Promise<void> {
  const normalized: Record<string, string | null> = {
    front: photos.front || null,
    left: photos.left || null,
    right: photos.right || null,
    smile: photos.smile || null,
  };

  // 1. Best-effort sync cache in LocalStorage; clear stale entry if quota exceeded
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    try {
      localStorage.removeItem(LOCAL_STORAGE_KEY);
    } catch {}
  }

  // 2. Primary persistent write in IndexedDB (handles large original photos reliably)
  const db = await openSlotsPhotosDB();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(normalized, 'current_slots');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadSlotPhotosFromStorage(): Promise<Record<string, string | null>> {
  // 1. Always read IndexedDB first (never shadowed by stale/quota-truncated localStorage)
  const db = await openSlotsPhotosDB();
  if (db) {
    const idbVal = await new Promise<Record<string, string | null> | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const getReq = store.get('current_slots');
        getReq.onsuccess = () => {
          const val = getReq.result;
          if (val && typeof val === 'object') {
            resolve({
              front: val.front || null,
              left: val.left || null,
              right: val.right || null,
              smile: val.smile || null,
            });
          } else {
            resolve(null);
          }
        };
        getReq.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });

    if (idbVal) {
      return idbVal;
    }
  }

  // 2. Fallback to LocalStorage only if IndexedDB had nothing
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          front: parsed.front || null,
          left: parsed.left || null,
          right: parsed.right || null,
          smile: parsed.smile || null,
        };
      }
    }
  } catch {}

  return { front: null, left: null, right: null, smile: null };
}

export async function clearSlotPhotosFromStorage(): Promise<void> {
  try {
    localStorage.removeItem(LOCAL_STORAGE_KEY);
  } catch {}

  const db = await openSlotsPhotosDB();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete('current_slots');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveMultiScenePhotosToStorage(photos: Record<string, string | null>): Promise<void> {
  const normalized: Record<string, string | null> = {
    scene1: photos.scene1 || null,
    scene2: photos.scene2 || null,
    scene3: photos.scene3 || null,
    scene4: photos.scene4 || null,
  };

  try {
    localStorage.setItem(MULTI_SCENE_LS_KEY, JSON.stringify(normalized));
  } catch {
    try {
      localStorage.removeItem(MULTI_SCENE_LS_KEY);
    } catch {}
  }

  const db = await openSlotsPhotosDB();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(normalized, 'multi_scene_slots');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadMultiScenePhotosFromStorage(): Promise<Record<string, string | null>> {
  const db = await openSlotsPhotosDB();
  if (db) {
    const idbVal = await new Promise<Record<string, string | null> | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const getReq = store.get('multi_scene_slots');
        getReq.onsuccess = () => {
          const val = getReq.result;
          if (val && typeof val === 'object') {
            resolve({
              scene1: val.scene1 || null,
              scene2: val.scene2 || null,
              scene3: val.scene3 || null,
              scene4: val.scene4 || null,
            });
          } else {
            resolve(null);
          }
        };
        getReq.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });

    if (idbVal) {
      return idbVal;
    }
  }

  try {
    const raw = localStorage.getItem(MULTI_SCENE_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          scene1: parsed.scene1 || null,
          scene2: parsed.scene2 || null,
          scene3: parsed.scene3 || null,
          scene4: parsed.scene4 || null,
        };
      }
    }
  } catch {}

  return { scene1: null, scene2: null, scene3: null, scene4: null };
}

export async function clearMultiScenePhotosFromStorage(): Promise<void> {
  try {
    localStorage.removeItem(MULTI_SCENE_LS_KEY);
  } catch {}

  const db = await openSlotsPhotosDB();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete('multi_scene_slots');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveRecentCustomImageToStorage(imageDataUrl: string | null): Promise<void> {
  try {
    if (imageDataUrl) {
      localStorage.setItem(RECENT_IMAGE_LS_KEY, imageDataUrl);
    } else {
      localStorage.removeItem(RECENT_IMAGE_LS_KEY);
    }
  } catch {
    try {
      localStorage.removeItem(RECENT_IMAGE_LS_KEY);
    } catch {}
  }

  const db = await openSlotsPhotosDB();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      if (imageDataUrl) {
        store.put(imageDataUrl, 'recent_custom_image');
      } else {
        store.delete('recent_custom_image');
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadRecentCustomImageFromStorage(): Promise<string | null> {
  const db = await openSlotsPhotosDB();
  if (db) {
    const idbImg = await new Promise<string | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get('recent_custom_image');
        req.onsuccess = () => {
          resolve(typeof req.result === 'string' && req.result ? req.result : null);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (idbImg) return idbImg;
  }

  try {
    return localStorage.getItem(RECENT_IMAGE_LS_KEY);
  } catch {
    return null;
  }
}
