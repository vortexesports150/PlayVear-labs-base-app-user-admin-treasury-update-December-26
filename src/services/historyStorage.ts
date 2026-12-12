import { CharacterId, CHARACTERS } from '../types';
import { generatePlayVearFileName } from '../utils/fileNameHelper';
import { generateSrtContent, generateSrtFromWordTimestamps } from '../utils/subtitleGenerator';
import { getScopedStorageKey, resolveUserScope } from './userStorageScope';

export interface HistoryVoiceWordTimestamp {
  id?: string;
  word: string;
  start: number;
  end: number;
}

export interface HistoryVoiceItem {
  id: string;
  ownerScope?: string;
  title?: string;
  character: string;
  characterName: string;
  script: string;
  audioBase64: string;
  mimeType: string;
  format?: string;
  createdAt: number;
  formattedDate: string;
  srtContent?: string;
  srtPath?: string;
  duration?: number;
  wordTimestamps?: HistoryVoiceWordTimestamp[];
  hasExactSrt?: boolean;
}

export interface SaveVoiceInput {
  title?: string;
  character: string;
  script: string;
  audioBase64: string;
  mimeType?: string;
  format?: string;
  srtContent?: string;
  duration?: number;
  wordTimestamps?: HistoryVoiceWordTimestamp[];
  hasExactSrt?: boolean;
}

export interface HistoryVideoItem {
  id: string;
  ownerScope?: string;
  title: string;
  videoBlob?: Blob;
  videoUrl: string;
  thumbnailUrl?: string;
  duration: number;
  resolution: string;
  model: string;
  prompt?: string;
  metadata?: {
    title: string;
    tags: string;
    hashtags: string;
  };
  createdAt: number;
  formattedDate: string;
}

export interface SaveVideoInput {
  title: string;
  videoUrl: string;
  videoBlob?: Blob;
  thumbnailUrl?: string;
  duration: number;
  resolution?: string;
  model?: string;
  prompt?: string;
  metadata?: {
    title: string;
    tags: string;
    hashtags: string;
  };
}

const DB_NAME = 'playvear_media_db';
const VOICE_STORE = 'voices';
const VIDEO_STORE = 'videos';
const DB_VERSION = 2;

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      return reject(new Error('IndexedDB not supported'));
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(VOICE_STORE)) {
        db.createObjectStore(VOICE_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(VIDEO_STORE)) {
        db.createObjectStore(VIDEO_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function formatDate(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatHistoryDateInEnglish(createdAt?: number | string, fallbackFormattedDate?: string): string {
  if (createdAt) {
    const timestamp = typeof createdAt === 'string' ? new Date(createdAt).getTime() : createdAt;
    if (!isNaN(timestamp) && timestamp > 0) {
      return formatDate(timestamp);
    }
  }

  if (fallbackFormattedDate) {
    const banglaToEnglishDigits: Record<string, string> = {
      '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
      '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
      'জানু': 'Jan', 'ফেব্রু': 'Feb', 'মার্চ': 'Mar', 'এপ্রিল': 'Apr',
      'মে': 'May', 'জুন': 'Jun', 'জুলাই': 'Jul', 'আগস্ট': 'Aug',
      'সেপ্টে': 'Sep', 'অক্টো': 'Oct', 'নভে': 'Nov', 'ডিসেম্বর': 'Dec',
      'অপরাহ্ন': 'PM', 'পূর্বাহ্ন': 'AM', 'এএম': 'AM', 'পিএম': 'PM',
    };
    let converted = fallbackFormattedDate;
    Object.entries(banglaToEnglishDigits).forEach(([bn, en]) => {
      converted = converted.replaceAll(bn, en);
    });
    return converted;
  }

  return formatDate(Date.now());
}

function getCharacterDisplayName(characterId: string): string {
  const found = CHARACTERS.find((c) => c.id === characterId);
  return found ? found.name : characterId;
}

// ======================== VOICE STORAGE ========================

export async function getAllVoicesFromDevice(userId?: string | null): Promise<HistoryVoiceItem[]> {
  const scope = resolveUserScope(userId);
  try {
    try {
      if (localStorage.getItem('playvear_history_items')) {
        localStorage.removeItem('playvear_history_items');
      }
      if (localStorage.getItem('playvear_last_generated_srt')) {
        localStorage.removeItem('playvear_last_generated_srt');
      }
    } catch {}

    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(VOICE_STORE, 'readonly');
      const store = tx.objectStore(VOICE_STORE);
      const request = store.getAll();
      request.onsuccess = () => {
        const items = ((request.result as HistoryVoiceItem[]) || []).filter(
          (item) => item?.ownerScope === scope
        );
        items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        const kept = items.slice(0, MAX_VOICE_HISTORY_ITEMS);
        const overflow = items.slice(MAX_VOICE_HISTORY_ITEMS);
        if (overflow.length > 0) {
          try {
            const delTx = db.transaction(VOICE_STORE, 'readwrite');
            const delStore = delTx.objectStore(VOICE_STORE);
            for (const oldItem of overflow) {
              delStore.delete(oldItem.id);
              try {
                localStorage.removeItem(`playvear_srt_${scope}_${oldItem.id}`);
              } catch {}
            }
          } catch {}
        }
        resolve(kept);
      };
      request.onerror = () => {
        resolve(getFromLocalStorageVoices(scope));
      };
    });
  } catch {
    return getFromLocalStorageVoices(scope);
  }
}

export const MAX_VOICE_HISTORY_ITEMS = 10;
export const MAX_VIDEO_HISTORY_ITEMS = 10;

export function extractFirstThreeWordsTitle(text: string, fallback = 'Untitled'): string {
  const words = String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  if (words.length === 0) return fallback;
  return words.length > 3 ? `${words.slice(0, 3).join(' ')}...` : words.join(' ');
}

function getFromLocalStorageVoices(scope?: string): HistoryVoiceItem[] {
  try {
    const resolvedScope = scope || resolveUserScope();
    const data = localStorage.getItem(getScopedStorageKey('playvear_history_items', resolvedScope));
    const parsed = data ? JSON.parse(data) : [];
    const filtered = Array.isArray(parsed)
      ? parsed.filter((item: HistoryVoiceItem) => !item.ownerScope || item.ownerScope === resolvedScope)
      : [];
    filtered.sort((a: HistoryVoiceItem, b: HistoryVoiceItem) => (b.createdAt || 0) - (a.createdAt || 0));
    return filtered.slice(0, MAX_VOICE_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

function saveToLocalStorageVoices(items: HistoryVoiceItem[], scope?: string): void {
  try {
    const resolvedScope = scope || resolveUserScope();
    const sorted = [...items].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const kept = sorted.slice(0, MAX_VOICE_HISTORY_ITEMS);
    const removed = sorted.slice(MAX_VOICE_HISTORY_ITEMS);
    for (const oldItem of removed) {
      if (oldItem?.id) {
        try {
          localStorage.removeItem(`playvear_srt_${resolvedScope}_${oldItem.id}`);
        } catch {}
      }
    }
    localStorage.setItem(
      getScopedStorageKey('playvear_history_items', resolvedScope),
      JSON.stringify(kept)
    );
  } catch {
    // Ignore storage limit
  }
}

export function extractVoiceFirstLineTitle(script: string): string {
  return extractFirstThreeWordsTitle(script, 'Untitled Voice');
}

export async function saveVoiceToDevice(
  input: SaveVoiceInput,
  userId?: string | null
): Promise<HistoryVoiceItem> {
  const scope = resolveUserScope(userId);
  const now = Date.now();
  const hasWordTimestamps = Array.isArray(input.wordTimestamps) && input.wordTimestamps.length > 0;
  const lastTsEnd = hasWordTimestamps
    ? Math.max(...input.wordTimestamps!.map((w) => Number(w.end) || 0))
    : 0;
  const estimatedDuration =
    input.duration && input.duration > 0
      ? input.duration
      : lastTsEnd > 0
      ? lastTsEnd
      : Math.max(2, Math.round(input.script.length / 13));

  const srt =
    input.srtContent ||
    (hasWordTimestamps
      ? generateSrtFromWordTimestamps(input.wordTimestamps)
      : generateSrtContent(input.script, estimatedDuration));
  const hasExactSrt = Boolean(input.hasExactSrt ?? hasWordTimestamps);
  const voiceId = `voice_${now}_${Math.random().toString(36).substring(2, 8)}`;
  const srtPath = `playvear://srt/${voiceId}`;
  const title = (input.title || '').trim() || extractVoiceFirstLineTitle(input.script);

  const newItem: HistoryVoiceItem = {
    id: voiceId,
    ownerScope: scope,
    title,
    character: input.character,
    characterName: getCharacterDisplayName(input.character),
    script: input.script,
    audioBase64: input.audioBase64,
    mimeType: input.mimeType || 'audio/mpeg',
    format: input.format || 'mp3',
    createdAt: now,
    formattedDate: formatDate(now),
    srtContent: srt,
    srtPath: srtPath,
    duration: estimatedDuration,
    wordTimestamps: hasWordTimestamps ? input.wordTimestamps : undefined,
    hasExactSrt,
  };

  try {
    // Also cache the raw SRT in localStorage scoped by account for fast path retrieval
    localStorage.setItem(`playvear_srt_${scope}_${voiceId}`, srt);
    localStorage.setItem(getScopedStorageKey('playvear_last_generated_srt', scope), JSON.stringify({
      id: voiceId,
      script: input.script,
      srtContent: srt,
      srtPath: srtPath,
      duration: estimatedDuration,
      wordTimestamps: hasWordTimestamps ? input.wordTimestamps : undefined,
      hasExactSrt,
    }));
  } catch {}

  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(VOICE_STORE, 'readwrite');
      const store = tx.objectStore(VOICE_STORE);
      const putReq = store.put(newItem);
      putReq.onsuccess = () => {
        const getAllReq = store.getAll();
        getAllReq.onsuccess = () => {
          const scoped = ((getAllReq.result as HistoryVoiceItem[]) || []).filter(
            (item) => item?.ownerScope === scope
          );
          scoped.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
          const overflow = scoped.slice(MAX_VOICE_HISTORY_ITEMS);
          for (const oldItem of overflow) {
            store.delete(oldItem.id);
            try {
              localStorage.removeItem(`playvear_srt_${scope}_${oldItem.id}`);
            } catch {}
          }
        };
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const items = getFromLocalStorageVoices(scope);
    saveToLocalStorageVoices([newItem, ...items], scope);
  }

  return newItem;
}

/**
 * Retrieves SRT data and script using a path (e.g. playvear://srt/voice_123 or voice_123 or direct content).
 */
export async function getSrtByPath(
  pathOrId: string,
  userId?: string | null
): Promise<{ script: string; srtContent: string; duration: number; title: string } | null> {
  if (!pathOrId || typeof pathOrId !== 'string') return null;
  const clean = pathOrId.trim();
  const scope = resolveUserScope(userId);

  // If user pasted raw SRT content directly
  if (clean.includes('-->') && clean.includes(':')) {
    const lines = clean.split('\n');
    const textWords = lines.filter((l) => !l.includes('-->') && isNaN(Number(l.trim()))).join(' ').trim();
    return {
      script: textWords || 'Imported SRT Script',
      srtContent: clean,
      duration: Math.max(5, Math.round(textWords.length / 13)),
      title: 'Pasted Raw SRT',
    };
  }

  // Extract ID from path like playvear://srt/voice_123 or playvear_srt_voice_123 or voice_123
  let id = clean.replace(/^playvear:\/\/srt\//i, '').replace(/^playvear_srt_/i, '');

  // 1. Check account-scoped local storage direct cache
  try {
    const cachedSrt = localStorage.getItem(`playvear_srt_${scope}_${id}`);
    if (cachedSrt) {
      return {
        script: '',
        srtContent: cachedSrt,
        duration: 15,
        title: `SRT ${id.slice(-6)}`,
      };
    }
  } catch {}

  // 2. Check all voices in storage for active user scope
  const voices = await getAllVoicesFromDevice(scope);
  const matched = voices.find((v) => v.id === id || v.srtPath === clean || v.id.includes(id));
  if (matched) {
    const dur = matched.duration || Math.max(2, Math.round(matched.script.length / 13));
    const srt = matched.srtContent || generateSrtContent(matched.script, dur);
    return {
      script: matched.script,
      srtContent: srt,
      duration: dur,
      title: `${matched.characterName} - ${matched.formattedDate}`,
    };
  }

  return null;
}

export async function deleteVoiceFromDevice(id: string, userId?: string | null): Promise<void> {
  const scope = resolveUserScope(userId);
  try {
    localStorage.removeItem(`playvear_srt_${scope}_${id}`);
  } catch {}

  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(VOICE_STORE, 'readwrite');
      const store = tx.objectStore(VOICE_STORE);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const existing = getReq.result as HistoryVoiceItem | undefined;
        if (!existing || existing.ownerScope === scope) {
          store.delete(id);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const items = getFromLocalStorageVoices(scope).filter((item) => item.id !== id);
    saveToLocalStorageVoices(items, scope);
  }
}

export async function clearAllVoicesFromDevice(userId?: string | null): Promise<void> {
  const scope = resolveUserScope(userId);
  try {
    localStorage.removeItem(getScopedStorageKey('playvear_history_items', scope));
    localStorage.removeItem(getScopedStorageKey('playvear_last_generated_srt', scope));
    const srtPrefix = `playvear_srt_${scope}_`;
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && key.startsWith(srtPrefix)) {
        localStorage.removeItem(key);
      }
    }
  } catch {}

  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(VOICE_STORE, 'readwrite');
      const store = tx.objectStore(VOICE_STORE);
      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const all = (getAllReq.result as HistoryVoiceItem[]) || [];
        for (const item of all) {
          if (item?.ownerScope === scope) {
            store.delete(item.id);
          }
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    saveToLocalStorageVoices([], scope);
  }
}

export async function downloadVoiceMP3(item: HistoryVoiceItem): Promise<void> {
  try {
    const byteCharacters = atob(item.audioBase64);
    const byteNumbers = new Array(byteCharacters.length);
    for (let i = 0; i < byteCharacters.length; i++) {
      byteNumbers[i] = byteCharacters.charCodeAt(i);
    }
    const byteArray = new Uint8Array(byteNumbers);
    const blob = new Blob([byteArray], { type: item.mimeType || 'audio/mpeg' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const ext = item.format === 'wav' ? 'wav' : 'mp3';
    a.download = generatePlayVearFileName(item.script, ext, item.createdAt);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    console.error('Download error:', err);
  }
}

// ======================== VIDEO STORAGE (LOCAL DEVICE CACHE) ========================

/**
 * Fetch video blob either directly or via proxy to guarantee binary caching in IndexedDB
 */
async function fetchVideoAsBlob(videoUrl: string): Promise<Blob | null> {
  try {
    const res = await fetch(videoUrl);
    if (res.ok) {
      return await res.blob();
    }
  } catch (err) {
    console.warn('Direct fetch failed, trying proxy download for local cache:', err);
  }

  try {
    const proxyUrl = `/api/download-video?url=${encodeURIComponent(videoUrl)}`;
    const res = await fetch(proxyUrl);
    if (res.ok) {
      return await res.blob();
    }
  } catch (err) {
    console.warn('Proxy video fetch also failed:', err);
  }
  return null;
}

/**
 * Save and cache generated video into device's IndexedDB.
 * Strictly local - no online database or server storage.
 */
export async function saveVideoToDevice(
  input: SaveVideoInput,
  userId?: string | null
): Promise<HistoryVideoItem> {
  const scope = resolveUserScope(userId);
  const now = Date.now();
  
  // Reuse an already-downloaded Blob when available, otherwise fetch once for local IndexedDB caching
  const blob =
    input.videoBlob instanceof Blob && input.videoBlob.size > 0
      ? input.videoBlob
      : await fetchVideoAsBlob(input.videoUrl);

  const newItem: HistoryVideoItem = {
    id: `vid_${now}_${Math.random().toString(36).substring(2, 8)}`,
    ownerScope: scope,
    title: input.title || 'AI Presenter Video',
    videoBlob: blob || undefined,
    videoUrl: input.videoUrl,
    thumbnailUrl: input.thumbnailUrl,
    duration: input.duration || 12,
    resolution: input.resolution || '720p',
    model: input.model || 'PlayVear AI Video',
    prompt: input.prompt || '',
    metadata: input.metadata,
    createdAt: now,
    formattedDate: formatDate(now),
  };

  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(VIDEO_STORE, 'readwrite');
      const store = tx.objectStore(VIDEO_STORE);
      const putReq = store.put(newItem);
      putReq.onsuccess = () => {
        const getAllReq = store.getAll();
        getAllReq.onsuccess = () => {
          const scoped = ((getAllReq.result as HistoryVideoItem[]) || []).filter(
            (item) => item?.ownerScope === scope
          );
          scoped.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
          const overflow = scoped.slice(MAX_VIDEO_HISTORY_ITEMS);
          for (const oldItem of overflow) {
            store.delete(oldItem.id);
          }
        };
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.error('IndexedDB video save error:', err);
    // Fallback: save metadata to scoped localStorage if IndexedDB fails
    const metaList = getFromLocalStorageVideos(scope);
    const safeItem = { ...newItem, videoBlob: undefined };
    localStorage.setItem(
      getScopedStorageKey('playvear_video_history_meta', scope),
      JSON.stringify([safeItem, ...metaList].slice(0, MAX_VIDEO_HISTORY_ITEMS))
    );
  }

  // Dispatch custom event to notify components that history was updated
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('video-saved-to-history', { detail: newItem }));
  }

  return newItem;
}

function getFromLocalStorageVideos(scope?: string): HistoryVideoItem[] {
  try {
    const resolvedScope = scope || resolveUserScope();
    const data = localStorage.getItem(getScopedStorageKey('playvear_video_history_meta', resolvedScope));
    const parsed = data ? JSON.parse(data) : [];
    const filtered = Array.isArray(parsed)
      ? parsed.filter((item: HistoryVideoItem) => !item.ownerScope || item.ownerScope === resolvedScope)
      : [];
    filtered.sort((a: HistoryVideoItem, b: HistoryVideoItem) => (b.createdAt || 0) - (a.createdAt || 0));
    return filtered.slice(0, MAX_VIDEO_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

export async function getAllVideosFromDevice(userId?: string | null): Promise<HistoryVideoItem[]> {
  const scope = resolveUserScope(userId);
  try {
    try {
      if (localStorage.getItem('playvear_video_history_meta')) {
        localStorage.removeItem('playvear_video_history_meta');
      }
    } catch {}

    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(VIDEO_STORE, 'readonly');
      const store = tx.objectStore(VIDEO_STORE);
      const request = store.getAll();
      request.onsuccess = () => {
        const items = ((request.result as HistoryVideoItem[]) || []).filter(
          (item) => item?.ownerScope === scope
        );
        items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        const kept = items.slice(0, MAX_VIDEO_HISTORY_ITEMS);
        const overflow = items.slice(MAX_VIDEO_HISTORY_ITEMS);
        if (overflow.length > 0) {
          try {
            const delTx = db.transaction(VIDEO_STORE, 'readwrite');
            const delStore = delTx.objectStore(VIDEO_STORE);
            for (const oldItem of overflow) {
              delStore.delete(oldItem.id);
            }
          } catch {}
        }
        resolve(kept);
      };
      request.onerror = () => {
        resolve(getFromLocalStorageVideos(scope));
      };
    });
  } catch {
    return getFromLocalStorageVideos(scope);
  }
}

export async function deleteVideoFromDevice(id: string, userId?: string | null): Promise<void> {
  const scope = resolveUserScope(userId);
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(VIDEO_STORE, 'readwrite');
      const store = tx.objectStore(VIDEO_STORE);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const existing = getReq.result as HistoryVideoItem | undefined;
        if (!existing || existing.ownerScope === scope) {
          store.delete(id);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const items = getFromLocalStorageVideos(scope).filter((item) => item.id !== id);
    localStorage.setItem(getScopedStorageKey('playvear_video_history_meta', scope), JSON.stringify(items));
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('video-saved-to-history'));
  }
}

export async function clearAllVideosFromDevice(userId?: string | null): Promise<void> {
  const scope = resolveUserScope(userId);
  try {
    localStorage.removeItem(getScopedStorageKey('playvear_video_history_meta', scope));
  } catch {}

  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(VIDEO_STORE, 'readwrite');
      const store = tx.objectStore(VIDEO_STORE);
      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const all = (getAllReq.result as HistoryVideoItem[]) || [];
        for (const item of all) {
          if (item?.ownerScope === scope) {
            store.delete(item.id);
          }
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    localStorage.removeItem(getScopedStorageKey('playvear_video_history_meta', scope));
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('video-saved-to-history'));
  }
}

export async function downloadVideoMP4(item: HistoryVideoItem): Promise<void> {
  try {
    let downloadUrl = item.videoUrl;
    let isBlobUrl = false;

    if (item.videoBlob) {
      downloadUrl = URL.createObjectURL(item.videoBlob);
      isBlobUrl = true;
    }

    const a = document.createElement('a');
    a.href = downloadUrl;
    const cleanTitle = (item.title || 'playvear_video').replace(/[^a-zA-Z0-9_\u0980-\u09FF]/g, '_');
    a.download = `${cleanTitle}_${item.id}.mp4`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    if (isBlobUrl) {
      setTimeout(() => URL.revokeObjectURL(downloadUrl), 2000);
    }
  } catch (err) {
    console.error('Video download error:', err);
  }
}
