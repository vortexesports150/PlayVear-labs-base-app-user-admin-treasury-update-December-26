/**
 * Failsafe JSON fetch helper that safely parses JSON responses and handles
 * HTML error pages (502, 504, 404, auth redirects, Vite fallbacks) without throwing JSON SyntaxError.
 */

import { getFirebaseIdToken } from '../../lib/firebase';
import { getApiUrl } from '../../utils/apiUrl';

export async function safeFetchJson<T = any>(
  url: string,
  options?: RequestInit
): Promise<{ ok: boolean; status: number; data: T }> {
  const executeOnce = async (
    forceTokenRefresh: boolean
  ): Promise<{
    ok: boolean;
    status: number;
    data: T;
    shouldRetryWithWakeup?: boolean;
    sessionExpired?: boolean;
  }> => {
    try {
      const mergedHeaders = new Headers(options?.headers || undefined);
      if (url.startsWith('/api/') && (!mergedHeaders.has('Authorization') || forceTokenRefresh)) {
        const token = await getFirebaseIdToken(forceTokenRefresh).catch(() => null);
        if (token) {
          mergedHeaders.set('Authorization', `Bearer ${token}`);
        }
      }
      const targetUrl = getApiUrl(url);
      const res = await fetch(targetUrl, {
        credentials: 'include',
        cache: 'no-store',
        ...options,
        headers: mergedHeaders,
      });
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const text = await res.text();
      const trimmed = text.trim();

      if (
        contentType.includes('application/json') ||
        trimmed.startsWith('{') ||
        trimmed.startsWith('[')
      ) {
        try {
          const json = JSON.parse(text);
          // Retry once with force-refreshed token if our backend rejected a stale Firebase token
          if (res.status === 401 && url.startsWith('/api/') && !forceTokenRefresh) {
            return {
              ok: false,
              status: res.status,
              data: json as T,
              shouldRetryWithWakeup: true,
            };
          }
          return { ok: res.ok, status: res.status, data: json as T };
        } catch {
          console.warn('JSON parse error on response:', text.slice(0, 200));
        }
      }

      // HTML or plain text error page / proxy auth redirect fallback
      const isHtml =
        text.includes('<html') || text.includes('<!DOCTYPE') || contentType.includes('text/html');

      const isRateLimited =
        res.status === 429 ||
        trimmed.toLowerCase().includes('rate exceeded') ||
        trimmed.toLowerCase().includes('too many requests') ||
        trimmed.toLowerCase().includes('quota');

      console.warn('[apiClient] Non-JSON response:', {
        url,
        status: res.status,
        redirected: res.redirected,
        contentType,
        isRateLimited,
        preview: trimmed.slice(0, 160),
      });

      let cleanErrorMsg = 'Temporary server issue. Please try again.';
      if (isRateLimited) {
        cleanErrorMsg = 'Server rate limit reached. Please wait a few seconds before trying again.';
      } else if (res.status === 401) {
        cleanErrorMsg = 'Browser session timed out while idle. Please reload the page and try again.';
      } else if (res.status === 403) {
        cleanErrorMsg = isHtml
          ? 'Browser session timed out while idle. Please reload the page and try again.'
          : 'Request blocked by proxy (403). Please reload the page and try again.';
      } else if (isHtml) {
        if (res.status === 404) {
          cleanErrorMsg = 'API service not found (404). Please reload the page and upload again.';
        } else if (res.status === 413) {
          cleanErrorMsg = url.includes('/api/render')
            ? 'Render assets payload exceeded direct transfer limit. Please try again or reduce oversized overlay images.'
            : 'Size limit exceeded: Video file is more than 160 MB. Please select a video under 160 MB.';
        } else if (res.status >= 500) {
          cleanErrorMsg = `Server internal error (${res.status}). Please try again shortly.`;
        } else {
          cleanErrorMsg = 'Browser session timed out while idle. Please reload the page and try again.';
        }
      } else if (trimmed.length > 0 && trimmed.length < 200) {
        cleanErrorMsg = trimmed;
      }

      const isSessionBounce =
        !isRateLimited &&
        (res.status === 401 ||
        (res.status === 403 && isHtml) ||
        (isHtml && res.status !== 404 && res.status !== 413 && res.status < 500));

      return {
        ok: false,
        status: res.status,
        shouldRetryWithWakeup:
          !isRateLimited && (isSessionBounce || res.status === 403) && !forceTokenRefresh,
        sessionExpired: isSessionBounce,
        data: {
          success: false,
          ...(isSessionBounce ? { errorCode: 'AC_SESSION_EXPIRED' } : {}),
          ...(isRateLimited ? { errorCode: 'RATE_EXCEEDED' } : {}),
          error: cleanErrorMsg,
        } as unknown as T,
      };
    } catch (err: any) {
      let rawMsg = err?.message || '';
      const isAbort = err?.name === 'AbortError' || options?.signal?.aborted;
      if (rawMsg === 'Failed to fetch' || rawMsg.includes('fetch')) {
        rawMsg = 'Unable to connect to the server. Please try again.';
      }
      return {
        ok: false,
        status: 0,
        shouldRetryWithWakeup: !isAbort && !forceTokenRefresh,
        data: { success: false, error: rawMsg || 'Network error' } as unknown as T,
      };
    }
  };

  const firstAttempt = await executeOnce(false);
  if (firstAttempt.ok || !firstAttempt.shouldRetryWithWakeup || options?.signal?.aborted) {
    return { ok: firstAttempt.ok, status: firstAttempt.status, data: firstAttempt.data };
  }

  // Wake up idle HTTP/2 socket, silently refresh same-origin proxy cookies, and refresh Firebase ID token
  try {
    await wakeUpConnection(7000);
  } catch {}

  const retryAttempt = await executeOnce(true);
  return { ok: retryAttempt.ok, status: retryAttempt.status, data: retryAttempt.data };
}

async function pingStatusOnce(
  timeoutMs: number
): Promise<'ok' | 'auth_html' | 'rate_exceeded' | 'network_error'> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const statusUrl = getApiUrl(`/api/status?ping=${Date.now()}`);
    const res = await fetch(statusUrl, {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      signal: controller.signal,
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const text = await res.text();
    const trimmed = text.trim();
    if (res.status === 429 || trimmed.toLowerCase().includes('rate exceeded') || trimmed.toLowerCase().includes('quota')) {
      return 'rate_exceeded';
    }
    if (res.ok && trimmed.startsWith('{')) {
      return 'ok';
    }
    if (
      res.status === 401 ||
      res.status === 403 ||
      ct.includes('text/html') ||
      trimmed.includes('<!DOCTYPE') ||
      trimmed.includes('<html')
    ) {
      return 'auth_html';
    }
    return res.redirected ? 'auth_html' : 'network_error';
  } catch {
    return 'network_error';
  } finally {
    clearTimeout(timer);
  }
}

let lastWakeUpTimestamp = 0;

/**
 * Wakes up stale HTTP/2 connections and checks whether the browser proxy session
 * is still valid after long idle periods. Throttled to avoid overwhelming the proxy.
 */
export async function wakeUpConnection(
  timeoutMs = 7000
): Promise<{ alive: boolean; sessionExpired: boolean }> {
  const now = Date.now();
  // Throttle wakeUpConnection calls to at most once per 8 seconds
  if (now - lastWakeUpTimestamp < 8000) {
    return { alive: true, sessionExpired: false };
  }
  lastWakeUpTimestamp = now;

  const first = await pingStatusOnce(timeoutMs);
  if (first === 'ok') {
    return { alive: true, sessionExpired: false };
  }
  if (first === 'rate_exceeded') {
    console.warn('[wakeUpConnection] Rate limit detected. Backing off quietly.');
    return { alive: false, sessionExpired: false };
  }

  if (first === 'auth_html') {
    // Attempt a quiet cache-busted document refresh to see if proxy refreshes session cookies silently
    try {
      await fetch(`/?_wake=${Date.now()}`, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
      });
    } catch {}
    const afterRefresh = await pingStatusOnce(timeoutMs);
    if (afterRefresh === 'ok') {
      return { alive: true, sessionExpired: false };
    }
    if (afterRefresh === 'rate_exceeded') {
      return { alive: false, sessionExpired: false };
    }
    if (afterRefresh === 'auth_html') {
      return { alive: false, sessionExpired: true };
    }
  }

  // Transient stale socket or cold container wake-up: retry once after short pause
  await new Promise((r) => setTimeout(r, 600));
  const second = await pingStatusOnce(timeoutMs);
  if (second === 'ok') {
    return { alive: true, sessionExpired: false };
  }
  return {
    alive: false,
    sessionExpired: second === 'auth_html',
  };
}

