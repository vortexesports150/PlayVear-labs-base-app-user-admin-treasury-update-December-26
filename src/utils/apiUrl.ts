export function getApiUrl(url: string): string {
  if (!url || typeof url !== 'string') return url;
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }
  const customUrl = (
    import.meta.env.VITE_RENDER_API_URL ||
    import.meta.env.VITE_API_BASE_URL ||
    ''
  )
    .trim()
    .replace(/\/$/, '');
  if (customUrl && url.startsWith('/api/')) {
    return `${customUrl}${url}`;
  }
  if (import.meta.env.PROD && url.startsWith('/api/')) {
    return `https://render.playvear.com${url}`;
  }
  return url;
}
