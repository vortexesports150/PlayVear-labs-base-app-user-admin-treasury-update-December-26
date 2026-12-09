/**
 * Persistent device storage for character reference slot photos.
 * Uses both LocalStorage and IndexedDB so large uncompressed photos
 * remain safely saved on the user's device across browser sessions without quota crashes.
 */

import { getScopedRecordKey, getScopedStorageKey } from './userStorageScope';

const DB_NAME = 'playvear_slots_db';
const STORE_NAME = 'slots_photos';
const LEGACY_LOCAL_STORAGE_KEY = 'playvear_reference_slots_photos';
const LEGACY_MULTI_SCENE_LS_KEY = 'playvear_multi_scene_slots_photos';
const LEGACY_RECENT_IMAGE_LS_KEY = 'playvear_recent_custom_image';

function getSlotLsKey(): string {
  return getScopedStorageKey('playvear_reference_slots_photos');
}

function getMultiSceneLsKey(): string {
  return getScopedStorageKey('playvear_multi_scene_slots_photos');
}

export function getRecentCustomImageLsKey(): string {
  return getScopedStorageKey('playvear_recent_custom_image');
}

function cleanupLegacyUnscopedSlotKeys(): void {
  try {
    if (localStorage.getItem(LEGACY_LOCAL_STORAGE_KEY)) {
      localStorage.removeItem(LEGACY_LOCAL_STORAGE_KEY);
    }
    if (localStorage.getItem(LEGACY_MULTI_SCENE_LS_KEY)) {
      localStorage.removeItem(LEGACY_MULTI_SCENE_LS_KEY);
    }
    if (localStorage.getItem(LEGACY_RECENT_IMAGE_LS_KEY)) {
      localStorage.removeItem(LEGACY_RECENT_IMAGE_LS_KEY);
    }
  } catch {}
}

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
  const lsKey = getSlotLsKey();
  const idbKey = getScopedRecordKey('current_slots');
  const normalized: Record<string, string | null> = {
    front: photos.front || null,
    left: photos.left || null,
    right: photos.right || null,
    smile: photos.smile || null,
  };

  // 1. Best-effort sync cache in LocalStorage; clear stale entry if quota exceeded
  try {
    localStorage.setItem(lsKey, JSON.stringify(normalized));
  } catch {
    try {
      localStorage.removeItem(lsKey);
    } catch {}
  }

  // 2. Primary persistent write in IndexedDB (handles large original photos reliably)
  const db = await openSlotsPhotosDB();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(normalized, idbKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadSlotPhotosFromStorage(): Promise<Record<string, string | null>> {
  cleanupLegacyUnscopedSlotKeys();
  const lsKey = getSlotLsKey();
  const idbKey = getScopedRecordKey('current_slots');

  // 1. Always read IndexedDB first (never shadowed by stale/quota-truncated localStorage)
  const db = await openSlotsPhotosDB();
  if (db) {
    const idbVal = await new Promise<Record<string, string | null> | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const getReq = store.get(idbKey);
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
    const raw = localStorage.getItem(lsKey);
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
  const lsKey = getSlotLsKey();
  const idbKey = getScopedRecordKey('current_slots');
  try {
    localStorage.removeItem(lsKey);
  } catch {}

  const db = await openSlotsPhotosDB();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(idbKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveMultiScenePhotosToStorage(photos: Record<string, string | null>): Promise<void> {
  const lsKey = getMultiSceneLsKey();
  const idbKey = getScopedRecordKey('multi_scene_slots');
  const normalized: Record<string, string | null> = {
    scene1: photos.scene1 || null,
    scene2: photos.scene2 || null,
    scene3: photos.scene3 || null,
    scene4: photos.scene4 || null,
  };

  try {
    localStorage.setItem(lsKey, JSON.stringify(normalized));
  } catch {
    try {
      localStorage.removeItem(lsKey);
    } catch {}
  }

  const db = await openSlotsPhotosDB();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(normalized, idbKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadMultiScenePhotosFromStorage(): Promise<Record<string, string | null>> {
  cleanupLegacyUnscopedSlotKeys();
  const lsKey = getMultiSceneLsKey();
  const idbKey = getScopedRecordKey('multi_scene_slots');

  const db = await openSlotsPhotosDB();
  if (db) {
    const idbVal = await new Promise<Record<string, string | null> | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const getReq = store.get(idbKey);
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
    const raw = localStorage.getItem(lsKey);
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
  const lsKey = getMultiSceneLsKey();
  const idbKey = getScopedRecordKey('multi_scene_slots');
  try {
    localStorage.removeItem(lsKey);
  } catch {}

  const db = await openSlotsPhotosDB();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(idbKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveRecentCustomImageToStorage(imageDataUrl: string | null): Promise<void> {
  const lsKey = getRecentCustomImageLsKey();
  const idbKey = getScopedRecordKey('recent_custom_image');
  try {
    if (imageDataUrl) {
      localStorage.setItem(lsKey, imageDataUrl);
    } else {
      localStorage.removeItem(lsKey);
    }
  } catch {
    try {
      localStorage.removeItem(lsKey);
    } catch {}
  }

  const db = await openSlotsPhotosDB();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      if (imageDataUrl) {
        store.put(imageDataUrl, idbKey);
      } else {
        store.delete(idbKey);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadRecentCustomImageFromStorage(): Promise<string | null> {
  cleanupLegacyUnscopedSlotKeys();
  const lsKey = getRecentCustomImageLsKey();
  const idbKey = getScopedRecordKey('recent_custom_image');
  const db = await openSlotsPhotosDB();
  if (db) {
    const idbImg = await new Promise<string | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(idbKey);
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
    return localStorage.getItem(lsKey);
  } catch {
    return null;
  }
}
