export const USER_STORAGE_SCOPE_CHANGED_EVENT = 'playvear-user-storage-scope-changed';
export const RECENT_PROJECTS_UPDATED_EVENT = 'recent-projects-updated';

const GUEST_USER_SCOPE = 'guest';
let activeUserScope: string | null = null;

function readStoredGoogleUid(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem('playvear_google_user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.uid === 'string' && parsed.uid.trim()) {
      return parsed.uid.trim();
    }
  } catch {}
  return null;
}

export function normalizeUserScope(userId?: string | null): string {
  if (typeof userId === 'string' && userId.trim()) {
    return userId.trim();
  }
  return GUEST_USER_SCOPE;
}

export function resolveUserScope(userId?: string | null): string {
  if (userId !== undefined) {
    return normalizeUserScope(userId);
  }
  if (activeUserScope !== null) {
    return activeUserScope;
  }
  return normalizeUserScope(readStoredGoogleUid());
}

export function getScopedStorageKey(baseKey: string, userId?: string | null): string {
  return `${baseKey}_${resolveUserScope(userId)}`;
}

export function getScopedRecordKey(id: string, userId?: string | null): string {
  return `${resolveUserScope(userId)}::${id}`;
}

export function setActiveUserStorageScope(userId?: string | null): void {
  const nextScope = normalizeUserScope(userId);
  if (activeUserScope === nextScope) return;
  activeUserScope = nextScope;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(USER_STORAGE_SCOPE_CHANGED_EVENT, { detail: { scope: nextScope } })
    );
    window.dispatchEvent(new CustomEvent(RECENT_PROJECTS_UPDATED_EVENT));
  }
}
