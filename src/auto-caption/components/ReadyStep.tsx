import React, { useEffect, useRef, useState } from 'react';
import { Download, RotateCcw, RefreshCw, Loader2, Copy, Check, Share2, ExternalLink } from 'lucide-react';
import { getApiUrl } from '../../utils/apiUrl';

interface ReadyStepProps {
  videoUrl: string;
  downloadUrl?: string;
  filename: string;
  metadata?: {
    title: string;
    tags: string;
    hashtags: string;
  };
  onVideoBlobReady?: (blob: Blob) => void;
  onReset: () => void;
}

const CHUNK_SIZE_BYTES = 4 * 1024 * 1024; // 4 MB chunks stay safely below Cloud Run's HTTP/1.1 response limit

export const ReadyStep: React.FC<ReadyStepProps> = ({
  videoUrl,
  downloadUrl,
  filename,
  metadata,
  onVideoBlobReady,
  onReset,
}) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [prepProgress, setPrepProgress] = useState<number>(0);
  const [isPreparing, setIsPreparing] = useState<boolean>(true);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const onVideoBlobReadyRef = useRef(onVideoBlobReady);
  onVideoBlobReadyRef.current = onVideoBlobReady;

  const safeFilename = filename || `playvear_labs_${Date.now()}.mp4`;
  const sourceUrl = downloadUrl || videoUrl;

  const handleCopy = (text: string, fieldKey: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldKey);
    setTimeout(() => setCopiedField(null), 2000);
  };

  // Pre-fetch the rendered MP4 into a local Blob URL using resilient Range chunks.
  useEffect(() => {
    if (!sourceUrl) return;

    if (sourceUrl.startsWith('blob:')) {
      setBlobUrl(sourceUrl);
      setIsPreparing(false);
      setDownloadError(null);
      setPrepProgress(100);
      fetch(sourceUrl)
        .then((res) => (res.ok ? res.blob() : null))
        .then((blob) => {
          if (blob && blob.size >= 1024) {
            onVideoBlobReadyRef.current?.(blob);
          }
        })
        .catch(() => {});
      return;
    }

    let cancelled = false;
    let createdObjectUrl: string | null = null;
    const controller = new AbortController();

    async function fetchSingleUrlResilient(url: string): Promise<Blob> {
      const chunks: BlobPart[] = [];
      let offset = 0;
      let totalBytes = 0;

      while (true) {
        if (cancelled) throw new DOMException('Aborted', 'AbortError');

        let response: Response | null = null;
        let lastErr: unknown = null;

        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            response = await fetch(url, {
              credentials: 'include',
              cache: 'no-store',
              headers: {
                Range: `bytes=${offset}-${offset + CHUNK_SIZE_BYTES - 1}`,
              },
              signal: controller.signal,
            });

            if (response.status === 416) {
              const contentRange = response.headers.get('content-range') || '';
              const totalMatch = contentRange.match(/\/(\d+)/);
              const serverTotal = totalMatch ? parseInt(totalMatch[1], 10) : 0;
              if (serverTotal > 0 && offset >= serverTotal && chunks.length > 0) {
                totalBytes = serverTotal;
                response = null;
                break;
              }
              throw new Error(`Invalid range (${response.status})`);
            }

            if (response.status === 200 || response.status === 206) {
              break;
            }

            const errText = await response.text().catch(() => '');
            throw new Error(`HTTP ${response.status}${errText ? `: ${errText.slice(0, 120)}` : ''}`);
          } catch (err: any) {
            if (cancelled || err?.name === 'AbortError') throw err;
            lastErr = err;
            response = null;
            if (attempt < 2) {
              await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
            }
          }
        }

        if (!response) {
          if (totalBytes > 0 && offset >= totalBytes && chunks.length > 0) {
            break;
          }
          throw lastErr instanceof Error ? lastErr : new Error('Failed to download video chunk');
        }

        const contentType = (response.headers.get('content-type') || '').toLowerCase();
        if (contentType.includes('text/html') || contentType.includes('application/json')) {
          throw new Error('Video stream unavailable on server');
        }

        // If proxy/server returned full 200 instead of 206 Partial Content, stream directly once.
        if (response.status === 200 && offset === 0) {
          const fullLength = parseInt(response.headers.get('content-length') || '0', 10) || 0;
          let fullBlob: Blob;
          if (response.body && fullLength > 0) {
            const reader = response.body.getReader();
            const fullChunks: BlobPart[] = [];
            let received = 0;
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (cancelled) throw new DOMException('Aborted', 'AbortError');
              if (value) {
                fullChunks.push(value);
                received += value.length;
                const pct = Math.min(99, Math.max(5, Math.round((received / fullLength) * 100)));
                setPrepProgress(pct);
              }
            }
            fullBlob = new Blob(fullChunks, { type: 'video/mp4' });
          } else {
            fullBlob = await response.blob();
            if (fullBlob.type.includes('text/html')) {
              throw new Error('Invalid video received');
            }
            fullBlob = new Blob([fullBlob], { type: 'video/mp4' });
          }
          return fullBlob;
        }

        const contentRange = response.headers.get('content-range') || '';
        const rangeMatch = contentRange.match(/bytes\s+(\d+)-(\d+)\/(\d+|\*)/i);
        if (rangeMatch && rangeMatch[3] !== '*') {
          totalBytes = parseInt(rangeMatch[3], 10) || totalBytes;
        }

        const buf = await response.arrayBuffer();
        if (cancelled) throw new DOMException('Aborted', 'AbortError');
        if (buf.byteLength === 0) {
          if (chunks.length > 0) break;
          throw new Error('Empty video chunk received');
        }

        chunks.push(buf);
        offset += buf.byteLength;

        if (totalBytes > 0) {
          const pct = Math.min(99, Math.max(5, Math.round((offset / totalBytes) * 100)));
          setPrepProgress(pct);
          if (offset >= totalBytes) break;
        } else if (buf.byteLength < CHUNK_SIZE_BYTES) {
          break;
        }
      }

      return new Blob(chunks, { type: 'video/mp4' });
    }

    async function prepareLocalBlob() {
      setIsPreparing(true);
      setDownloadError(null);
      setBlobUrl(null);
      setPrepProgress(5);

      // Prefer /api/video (inline stream) first, then fall back to /api/download if distinct
      const candidateUrls = Array.from(
        new Set(
          [videoUrl, downloadUrl]
            .filter((u): u is string => Boolean(u && !u.startsWith('blob:')))
            .map((u) => getApiUrl(u))
        )
      );

      let lastError: Error | null = null;
      try {
        for (const candidate of candidateUrls) {
          try {
            const finalBlob = await fetchSingleUrlResilient(candidate);
            if (cancelled) return;
            if (finalBlob.size < 1024) {
              throw new Error('Video file incomplete');
            }

            createdObjectUrl = URL.createObjectURL(finalBlob);
            setBlobUrl(createdObjectUrl);
            setPrepProgress(100);
            onVideoBlobReadyRef.current?.(finalBlob);
            return;
          } catch (err: any) {
            if (cancelled || err?.name === 'AbortError') return;
            console.warn(`Download candidate failed (${candidate}):`, err);
            lastError = err instanceof Error ? err : new Error(String(err));
          }
        }

        throw lastError || new Error('Could not prepare video');
      } catch (err: any) {
        if (cancelled || err?.name === 'AbortError') return;
        console.warn('Download preparation error:', err);
        setDownloadError(err?.message || 'Could not prepare video');
      } finally {
        if (!cancelled) {
          setIsPreparing(false);
        }
      }
    }

    prepareLocalBlob();

    return () => {
      cancelled = true;
      controller.abort();
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [videoUrl, downloadUrl, sourceUrl, retryToken]);

  return (
    <div className="w-full flex flex-col items-center justify-center py-10 px-4 animate-in fade-in duration-300">
      <div className="flex flex-col items-center justify-center gap-3 w-full max-w-xl">
        {blobUrl ? (
          <a
            href={blobUrl}
            download={safeFilename}
            className="px-6 py-3 min-h-[44px] rounded-xl font-bold text-xs bg-gradient-to-r from-[#00f5d4] via-[#00f5d4] via-[78%] to-[#f72585] text-slate-950 border border-[#00f5d4]/60 shadow-[0_0_18px_-3px_rgba(0,245,212,0.55),4px_0_14px_-4px_rgba(247,37,133,0.45)] hover:shadow-[0_0_24px_-2px_rgba(0,245,212,0.75),6px_0_18px_-2px_rgba(247,37,133,0.6)] hover:brightness-105 active:scale-[0.98] inline-flex items-center justify-center gap-2 transition-all cursor-pointer no-underline select-none whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00f5d4]"
          >
            <Download className="w-4 h-4 text-slate-950 stroke-[2.5]" />
            <span>Download Video</span>
          </a>
        ) : downloadError ? (
          <div className="flex flex-col items-center gap-2">
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setRetryToken((t) => t + 1)}
                className="px-5 py-2.5 min-h-[40px] rounded-lg font-medium text-xs bg-amber-500/20 border border-amber-400/50 text-amber-300 hover:bg-amber-500/30 inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry Download</span>
              </button>
              {sourceUrl && (
                <a
                  href={downloadUrl || videoUrl}
                  download={safeFilename}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-5 py-2.5 min-h-[40px] rounded-lg font-medium text-xs bg-[#00f5d4]/15 border border-[#00f5d4]/50 text-[#00f5d4] hover:bg-[#00f5d4]/25 inline-flex items-center justify-center gap-2 transition-all cursor-pointer no-underline whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Direct Download</span>
                </a>
              )}
            </div>
            <p className="text-[11px] text-amber-300/80 text-center max-w-sm">
              {downloadError}
            </p>
          </div>
        ) : (
          <div className="px-5 py-2.5 min-h-[40px] rounded-lg font-medium text-xs bg-slate-900/90 border border-[#00f5d4]/30 text-[#00f5d4] inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 tabular-nums">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>{isPreparing ? `Preparing (${prepProgress}%)...` : 'Preparing...'}</span>
          </div>
        )}

        {/* AI Social Media Kit Card */}
        {metadata && (
          <div className="mt-2 w-full rounded-xl bg-[#0d1320] border border-cyan-500/30 p-4 space-y-3.5 text-left shadow-lg">
            <div className="flex items-center gap-2 text-cyan-300 text-xs font-bold border-b border-slate-800 pb-2">
              <Share2 className="w-4 h-4 text-[#00f3ff]" />
              <span>AI Social Media Kit (YouTube &amp; TikTok / FB)</span>
            </div>

            {/* YouTube Title */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-400 font-semibold">
                <span>YouTube Video Title (Bangla)</span>
                <button
                  type="button"
                  onClick={() => handleCopy(metadata.title, 'title')}
                  className="text-[#00f3ff] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  {copiedField === 'title' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedField === 'title' ? 'Copied!' : 'Copy'}</span>
                </button>
              </div>
              <div className="p-2.5 rounded-lg bg-black/40 border border-slate-800 text-xs text-white font-medium leading-relaxed">
                {metadata.title}
              </div>
            </div>

            {/* YouTube Tags */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-400 font-semibold">
                <span>YouTube Tags (Comma separated)</span>
                <button
                  type="button"
                  onClick={() => handleCopy(metadata.tags, 'tags')}
                  className="text-[#00f3ff] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  {copiedField === 'tags' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedField === 'tags' ? 'Copied!' : 'Copy'}</span>
                </button>
              </div>
              <div className="p-2.5 rounded-lg bg-black/40 border border-slate-800 text-xs text-slate-300 font-mono leading-relaxed">
                {metadata.tags}
              </div>
            </div>

            {/* TikTok & FB Hashtags */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-400 font-semibold">
                <span>TikTok &amp; FB Hashtags</span>
                <button
                  type="button"
                  onClick={() => handleCopy(metadata.hashtags, 'hashtags')}
                  className="text-[#00f3ff] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  {copiedField === 'hashtags' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedField === 'hashtags' ? 'Copied!' : 'Copy'}</span>
                </button>
              </div>
              <div className="p-2.5 rounded-lg bg-black/40 border border-slate-800 text-xs text-cyan-200 font-mono leading-relaxed">
                {metadata.hashtags}
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onReset}
          className="mt-2 px-4 py-2 min-h-[40px] rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-slate-900/70 hover:bg-slate-800 border border-slate-800 transition-colors cursor-pointer inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Process Another Video</span>
        </button>
      </div>
    </div>
  );
};
