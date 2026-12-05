import { WordItem, ImageOverlayItem, SubtitleStyle } from '../auto-caption/types';
import { VideoMetadata } from '../auto-caption/utils/videoAspectDetector';

export type RecentProjectStep = 'review_text' | 'select_style';

export interface RecentProjectMeta {
  id: string;
  title: string;
  updatedAt: number;
  step: RecentProjectStep;
  videoFilename?: string;
  videoDuration?: number;
  wordsCount: number;
  hasMotion: boolean;
}

export interface RecentProjectData {
  id: string;
  title: string;
  updatedAt: number;
  step: RecentProjectStep;
  videoId?: string | null;
  videoUrl?: string | null;
  videoFilename?: string;
  videoFileSizeBytes?: number;
  videoMetadata?: VideoMetadata | null;
  words: WordItem[];
  overlays: ImageOverlayItem[];
  greenScreenBgClips: ImageOverlayItem[];
  style: SubtitleStyle;
}

export interface LoadedRecentProject extends RecentProjectData {
  videoFile?: File | null;
}

const META_STORAGE_KEY = 'playvear_recent_projects_meta_v1';
const LEGACY_STORAGE_KEY = 'playvear_recent_projects_v1';
const DB_NAME = 'playvear_recent_projects_db';
const DB_VERSION = 1;
const PROJECTS_STORE = 'projects';
const VIDEOS_STORE = 'videos';
export const MAX_RECENT_PROJECTS = 3;
export const RECENT_PROJECTS_UPDATED_EVENT = 'recent-projects-updated';

const savedVideoIdCache = new Set<string>();

function emitRecentProjectsUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(RECENT_PROJECTS_UPDATED_EVENT));
  }
}

function openRecentProjectsDB(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof window === 'undefined' || !window.indexedDB) {
        resolve(null);
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
          db.createObjectStore(PROJECTS_STORE);
        }
        if (!db.objectStoreNames.contains(VIDEOS_STORE)) {
          db.createObjectStore(VIDEOS_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function writeMetaList(list: RecentProjectMeta[]): void {
  try {
    localStorage.setItem(META_STORAGE_KEY, JSON.stringify(list.slice(0, MAX_RECENT_PROJECTS)));
  } catch (err) {
    console.warn('Failed to write recent project metadata:', err);
  }
}

export function getRecentProjectsMeta(): RecentProjectMeta[] {
  try {
    // Clean up any legacy full-payload localStorage key if present
    if (localStorage.getItem(LEGACY_STORAGE_KEY)) {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
    const raw = localStorage.getItem(META_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is RecentProjectMeta => Boolean(item && typeof item.id === 'string'))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, MAX_RECENT_PROJECTS);
  } catch {
    return [];
  }
}

export function invalidateRecentProjectVideoCache(id: string): void {
  if (id) {
    savedVideoIdCache.delete(id);
  }
}

async function hasStoredVideoBlob(db: IDBDatabase, id: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction([VIDEOS_STORE], 'readonly');
      const req = tx.objectStore(VIDEOS_STORE).get(id);
      req.onsuccess = () => {
        const val = req.result as Blob | undefined;
        resolve(Boolean(val && typeof val.size === 'number' && val.size > 0));
      };
      req.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function saveRecentProject(
  project: Omit<RecentProjectData, 'updatedAt'>,
  videoFile?: File | null
): Promise<void> {
  const now = Date.now();
  const normalizedData: RecentProjectData = {
    ...project,
    updatedAt: now,
  };

  const nextMetaItem: RecentProjectMeta = {
    id: project.id,
    title: project.title,
    updatedAt: now,
    step: project.step,
    videoFilename: project.videoFilename,
    videoDuration: project.videoMetadata?.duration,
    wordsCount: project.words?.length || 0,
    hasMotion:
      project.style?.animationMode === 'motion_explainer' ||
      Boolean(project.style?.motionExplainerPlan),
  };

  const existingMeta = getRecentProjectsMeta().filter((m) => m.id !== project.id);
  const combined = [nextMetaItem, ...existingMeta];
  const kept = combined.slice(0, MAX_RECENT_PROJECTS);
  const evictedIds = combined.slice(MAX_RECENT_PROJECTS).map((m) => m.id);

  writeMetaList(kept);
  emitRecentProjectsUpdated();

  const db = await openRecentProjectsDB();
  if (!db) return;

  // Prepare detached in-memory Blob BEFORE starting the IndexedDB write transaction
  // so mobile content:// file descriptors remain readable after browser reloads.
  let videoBlobToStore: Blob | null = null;
  if (videoFile && videoFile.size > 0 && !savedVideoIdCache.has(project.id)) {
    const alreadyStored = await hasStoredVideoBlob(db, project.id);
    if (alreadyStored) {
      savedVideoIdCache.add(project.id);
    } else {
      try {
        const ab = await videoFile.arrayBuffer();
        if (ab && ab.byteLength > 0) {
          videoBlobToStore = new Blob([ab], { type: videoFile.type || 'video/mp4' });
        }
      } catch (err) {
        console.warn('Could not buffer video file for IndexedDB storage:', err);
      }
    }
  }

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([PROJECTS_STORE, VIDEOS_STORE], 'readwrite');
      const projectsStore = tx.objectStore(PROJECTS_STORE);
      const videosStore = tx.objectStore(VIDEOS_STORE);

      projectsStore.put(normalizedData, project.id);

      if (videoBlobToStore && videoBlobToStore.size > 0) {
        videosStore.put(videoBlobToStore, project.id);
      }

      for (const oldId of evictedIds) {
        projectsStore.delete(oldId);
        videosStore.delete(oldId);
        savedVideoIdCache.delete(oldId);
      }

      tx.oncomplete = () => {
        if (videoBlobToStore && videoBlobToStore.size > 0) {
          savedVideoIdCache.add(project.id);
        }
        resolve();
      };
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadRecentProjectById(id: string): Promise<LoadedRecentProject | null> {
  const db = await openRecentProjectsDB();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction([PROJECTS_STORE, VIDEOS_STORE], 'readonly');
      const projectsStore = tx.objectStore(PROJECTS_STORE);
      const videosStore = tx.objectStore(VIDEOS_STORE);

      const projReq = projectsStore.get(id);
      const vidReq = videosStore.get(id);

      let projectData: RecentProjectData | null = null;
      let storedBlob: Blob | File | null = null;

      projReq.onsuccess = () => {
        projectData = (projReq.result as RecentProjectData) || null;
      };
      vidReq.onsuccess = () => {
        storedBlob = (vidReq.result as Blob | File) || null;
      };

      tx.oncomplete = () => {
        if (!projectData) {
          resolve(null);
          return;
        }
        let restoredFile: File | null = null;
        if (storedBlob && storedBlob.size > 0) {
          if (storedBlob instanceof File) {
            restoredFile = storedBlob;
          } else {
            restoredFile = new File(
              [storedBlob],
              projectData.videoFilename || 'video.mp4',
              { type: storedBlob.type || 'video/mp4' }
            );
          }
          savedVideoIdCache.add(id);
        }
        resolve({
          ...projectData,
          videoFile: restoredFile,
        });
      };
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function deleteRecentProject(id: string): Promise<void> {
  const nextMeta = getRecentProjectsMeta().filter((m) => m.id !== id);
  writeMetaList(nextMeta);
  savedVideoIdCache.delete(id);
  emitRecentProjectsUpdated();

  const db = await openRecentProjectsDB();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([PROJECTS_STORE, VIDEOS_STORE], 'readwrite');
      tx.objectStore(PROJECTS_STORE).delete(id);
      tx.objectStore(VIDEOS_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearRecentProjects(): Promise<void> {
  try {
    localStorage.removeItem(META_STORAGE_KEY);
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {}
  savedVideoIdCache.clear();
  emitRecentProjectsUpdated();

  const db = await openRecentProjectsDB();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([PROJECTS_STORE, VIDEOS_STORE], 'readwrite');
      tx.objectStore(PROJECTS_STORE).clear();
      tx.objectStore(VIDEOS_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
