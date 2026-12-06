const DEFAULT_PROD_RENDER_API_URL = 'https://render.playvear.com';

function getCustomBackendUrl(): string {
  return (
    import.meta.env.VITE_RENDER_API_URL ||
    import.meta.env.VITE_API_BASE_URL ||
    ''
  )
    .trim()
    .replace(/\/$/, '');
}

function shouldUseRemoteBackend(): boolean {
  if (typeof window === 'undefined') return import.meta.env.PROD;
  const host = window.location.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.run.app')
  ) {
    return false;
  }
  return import.meta.env.PROD;
}

export function getApiUrl(url: string): string {
  if (!url || typeof url !== 'string') return url;
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:') || url.startsWith('data:')) {
    return url;
  }
  const customUrl = getCustomBackendUrl();
  if (customUrl && url.startsWith('/api/')) {
    return `${customUrl}${url}`;
  }
  if (shouldUseRemoteBackend() && url.startsWith('/api/')) {
    return `${DEFAULT_PROD_RENDER_API_URL}${url}`;
  }
  return url;
}

let globalRoutingInstalled = false;

export function installGlobalApiRouting(): void {
  if (globalRoutingInstalled || typeof window === 'undefined') return;
  globalRoutingInstalled = true;

  // Skip patching globals when running on same-origin dev/preview hosts
  if (!getCustomBackendUrl() && !shouldUseRemoteBackend()) {
    return;
  }

  try {
    const originalFetch = window.fetch.bind(window);
    const patchedFetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      if (typeof input === 'string' && input.startsWith('/api/')) {
        return originalFetch(getApiUrl(input), init);
      }
      if (input instanceof URL && input.origin === window.location.origin && input.pathname.startsWith('/api/')) {
        return originalFetch(getApiUrl(input.pathname + input.search), init);
      }
      if (input instanceof Request) {
        try {
          const parsed = new URL(input.url);
          if (parsed.origin === window.location.origin && parsed.pathname.startsWith('/api/')) {
            const rewritten = getApiUrl(parsed.pathname + parsed.search);
            if (rewritten !== parsed.pathname + parsed.search) {
              return originalFetch(new Request(rewritten, input), init);
            }
          }
        } catch {}
      }
      return originalFetch(input, init);
    };

    const desc = Object.getOwnPropertyDescriptor(window, 'fetch');
    if (!desc || desc.writable) {
      window.fetch = patchedFetch;
    } else if (desc.configurable) {
      Object.defineProperty(window, 'fetch', {
        value: patchedFetch,
        configurable: true,
        writable: true,
      });
    }
  } catch (err) {
    console.warn('[apiUrl] Could not wrap window.fetch safely:', err);
  }

  try {
    const originalXhrOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (
      method: string,
      url: string | URL,
      async?: boolean,
      username?: string | null,
      password?: string | null
    ) {
      const rawUrl = typeof url === 'string' ? url : url.toString();
      const targetUrl = rawUrl.startsWith('/api/') ? getApiUrl(rawUrl) : url;
      return originalXhrOpen.call(
        this,
        method,
        targetUrl as string,
        async !== undefined ? async : true,
        username ?? null,
        password ?? null
      );
    };
  } catch (err) {
    console.warn('[apiUrl] Could not wrap XMLHttpRequest.open safely:', err);
  }
}
