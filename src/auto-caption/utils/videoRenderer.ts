import { WordItem, SubtitleStyle, ResolvedOverlayPayload } from '../types';
import { paginateWordsIntoParagraphs, ParagraphBoxGeometry, ParagraphPage } from './paragraphLayout';
import { computeOverlayBox } from './overlayHelper';
import { groupTopHeadlineWords, splitTopHeadlineIntoLines } from './wordSplitter';
import {
  drawDualScriptCanvasText,
  measureDualScriptCanvasText,
} from './englishFontHelper';
import { getFirebaseIdToken } from '../../lib/firebase';

export interface RenderResult {
  blob: Blob;
  url: string;
  filename: string;
}

/**
 * Robust normalization of word timings to ensure zero overlap.
 * Prevents "messy" subtitles where old text stays while new text appears.
 */
function normalizeWordTimestamps(words: WordItem[]): WordItem[] {
  if (!words || words.length === 0) return [];
  const normalized = [...words].sort((a, b) => a.start - b.start);
  
  for (let i = 0; i < normalized.length - 1; i++) {
    const current = normalized[i];
    const next = normalized[i + 1];
    
    // Ensure minimum word duration of 150ms
    if (current.end - current.start < 0.15) {
      current.end = current.start + 0.15;
    }
    
    // If overlap, force current to end exactly when next starts
    if (current.end > next.start) {
      current.end = next.start;
    }
    
    // If gap is too large (> 3s), cap it to keep rhythm, but here we just ensure no overlap
  }
  return normalized;
}

/**
 * Group words into readable chunks (e.g., 3-4 words per screen for PlayVear Labs captions)
 * This version ensures groups do NOT overlap in time.
 */
export function groupWordsIntoScreens(words: WordItem[], wordsPerScreen = 3) {
  const normalized = normalizeWordTimestamps(words);
  const groups: Array<{
    words: WordItem[];
    start: number;
    end: number;
  }> = [];

  for (let i = 0; i < normalized.length; i += wordsPerScreen) {
    const chunk = normalized.slice(i, i + normalized.length); // Take all remaining words
    const slice = chunk.slice(0, wordsPerScreen); // Take the chunk size
    
    if (slice.length > 0) {
      const gStart = slice[0].start;
      let gEnd = slice[slice.length - 1].end + 0.15;
      
      // Look ahead to the next group's start to avoid screen overlap
      const nextWord = normalized[i + wordsPerScreen];
      if (nextWord && gEnd > nextWord.start) {
        gEnd = nextWord.start;
      }

      groups.push({
        words: slice,
        start: gStart,
        end: gEnd,
      });
    }
  }
  return groups;
}

/**
 * High-Performance Local Browser Renderer:
 * 1. Renders frame-by-frame on local HTML5 Canvas (0MB Network Upload!).
 * 2. Matches UI preview 1:1 (Neon Glow, Scale Pop).
 * 3. Sends the *already rendered* video to server for final metadata fixing.
 */
export async function renderSubtitledVideo(
  videoSource: File | Blob | string,
  words: WordItem[],
  style: SubtitleStyle,
  onProgress?: (progress: number) => void,
  overlays: ResolvedOverlayPayload[] = []
): Promise<RenderResult> {
  if (onProgress) onProgress(5);
  
  let videoBlob: Blob;
  if (videoSource instanceof Blob) {
    videoBlob = videoSource;
  } else if (typeof videoSource === 'string') {
    const resp = await fetch(videoSource);
    videoBlob = await resp.blob();
  } else {
    throw new Error('Unsupported format');
  }

  if (onProgress) onProgress(10);

  return new Promise(async (resolve, reject) => {
    let videoUrl = '';
    let isBlobUrl = false;

    try {
      const video = document.createElement('video');
      video.playsInline = true;
      video.muted = true;
      video.preload = 'auto';
      video.style.position = 'fixed';
      video.style.top = '-9999px';
      video.style.left = '-9999px';
      video.style.opacity = '0';
      document.body.appendChild(video);

      videoUrl = URL.createObjectURL(videoBlob);
      isBlobUrl = true;
      video.src = videoUrl;

      await new Promise<void>((res, rej) => {
        const onLoaded = () => { cleanup(); res(); };
        const onError = (e: any) => { 
          cleanup(); 
          console.error('Video Load Error:', video.error);
          const errorMsg = video.error?.message || 'Unsupported codec or corrupted file';
          rej(new Error(`Could not load video metadata. (${errorMsg})`)); 
        };
        const cleanup = () => {
          video.removeEventListener('loadedmetadata', onLoaded);
          video.removeEventListener('canplay', onLoaded);
          video.removeEventListener('error', onError);
        };
        video.addEventListener('loadedmetadata', onLoaded);
        video.addEventListener('canplay', onLoaded);
        video.addEventListener('error', onError);
        video.load();
      });

      let width = video.videoWidth || 720;
      let height = video.videoHeight || 1280;
      const duration = video.duration || 15;

      // Target resolution: 1080p Full HD or 720p HD
      const is720p = style.resolution === '720p';
      const targetLongSide = is720p ? 1280 : 1920;
      const targetSquareSide = is720p ? 720 : 1080;
      const isSquare = Math.abs(width - height) <= 2;
      const isLandscape = width > height;
      if (isSquare) {
        width = targetSquareSide;
        height = targetSquareSide;
      } else if (isLandscape) {
        width = targetLongSide;
        height = Math.round(targetLongSide * (video.videoHeight / video.videoWidth));
      } else {
        height = targetLongSide;
        width = Math.round(targetLongSide * (video.videoWidth / video.videoHeight));
      }
      
      width = Math.round(width / 2) * 2;
      height = Math.round(height / 2) * 2;

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) throw new Error('Canvas 2D unavailable');

      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      const audioCtx = new AudioContextClass();
      const destNode = audioCtx.createMediaStreamDestination();
      
      try {
        const arrayBuf = await videoBlob.arrayBuffer();
        const decoded = await audioCtx.decodeAudioData(arrayBuf);
        const source = audioCtx.createBufferSource();
        source.buffer = decoded;
        source.connect(destNode);
        source.start(0);
      } catch {
        try {
          const ms = audioCtx.createMediaElementSource(video);
          ms.connect(destNode);
        } catch {}
      }

      const canvasStream = canvas.captureStream(30);
      if (destNode.stream.getAudioTracks().length > 0) {
        canvasStream.addTrack(destNode.stream.getAudioTracks()[0]);
      }

      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm';
      // Scale bitrate cleanly for 720p vs 1080p
      const recorder = new MediaRecorder(canvasStream, { mimeType, videoBitsPerSecond: is720p ? 6000000 : 12000000 });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };

      recorder.onstop = async () => {
        const browserBlob = new Blob(chunks, { type: mimeType });
        chunks.length = 0; // Release chunk references from memory
        canvasStream.getTracks().forEach((t) => t.stop());
        destNode.stream.getTracks().forEach((t) => t.stop());
        canvas.width = 1;
        canvas.height = 1;
        if (video.parentNode) video.parentNode.removeChild(video);
        if (isBlobUrl) URL.revokeObjectURL(videoUrl);
        try { audioCtx.close(); } catch {}

        try {
          if (onProgress) onProgress(92);
          const idToken = await getFirebaseIdToken().catch(() => null);
          const fixRes = await fetch('/api/fix-video-metadata', {
            method: 'POST',
            headers: idToken ? { Authorization: `Bearer ${idToken}` } : undefined,
            body: browserBlob,
          });
          if (fixRes.ok) {
            const finalBlob = await fixRes.blob();
            if (onProgress) onProgress(100);
            resolve({
              blob: finalBlob,
              url: URL.createObjectURL(finalBlob),
              filename: `playvear_labs_${Date.now()}.mp4`,
            });
            return;
          }
        } catch (e) { console.warn('Fix-up network notice, using raw browser blob:', e); }

        const fallbackUrl = URL.createObjectURL(browserBlob);
        if (onProgress) onProgress(100);
        resolve({ blob: browserBlob, url: fallbackUrl, filename: `video_${Date.now()}.webm` });
      };

      const loadedOverlays: Array<{
        img: HTMLImageElement;
        start: number;
        end: number;
        animation: string;
        box: { x: number; y: number; w: number; h: number; isCover: boolean };
      }> = [];
      for (const ov of overlays.slice(0, 12)) {
        if (!ov.dataUrl) continue;
        try {
          const img = await new Promise<HTMLImageElement>((res, rej) => {
            const el = new Image();
            el.onload = () => res(el);
            el.onerror = () => rej(new Error('Overlay load failed'));
            el.src = ov.dataUrl;
          });
          const box = computeOverlayBox(
            width,
            height,
            img.naturalWidth || ov.width || 720,
            img.naturalHeight || ov.height || 720,
            ov.size,
            ov.position,
            ov.customX,
            ov.customY,
            ov.customScale
          );
          loadedOverlays.push({
            img,
            start: ov.start,
            end: ov.end,
            animation: ov.animation || 'none',
            box,
          });
        } catch {}
      }

      const normalizedWords = normalizeWordTimestamps(words);
      const groups = groupWordsIntoScreens(words, style.wordsPerScreen);
      const topHeadlineGroups =
        style.animationMode === 'top_headline'
          ? groupTopHeadlineWords(normalizedWords, Math.max(3, style.wordsPerScreen || 3)).map((chunk, idx, arr) => ({
              words: chunk,
              start: chunk[0].start,
              end:
                idx < arr.length - 1
                  ? Math.min(chunk[chunk.length - 1].end + 0.4, arr[idx + 1][0].start)
                  : chunk[chunk.length - 1].end + 0.4,
            }))
          : [];
      const paragraphLayout =
        style.animationMode === 'paragraph'
          ? paginateWordsIntoParagraphs(words, width, height, style.fontSize, duration)
          : null;
      const scaleFactor = Math.min(width, height) / 1080;
      const actualFontSize = Math.max(24, Math.round((Number(style.fontSize) || 42) * scaleFactor * 2.35));
      let yPos = height * (style.position === 'center' ? 0.5 : style.position === 'top' ? 0.18 : 0.82);

      // Ensure selected Bengali font + Poppins are fully loaded before Canvas rasterization
      try {
        if (typeof document !== 'undefined' && document.fonts) {
          const requestedFont = style.fontFamily || 'Hind Siliguri';
          await Promise.allSettled([
            document.fonts.load(`700 ${actualFontSize}px "${requestedFont}"`),
            document.fonts.load(`700 ${actualFontSize}px "Poppins"`),
          ]);
          await Promise.race([
            document.fonts.ready,
            new Promise((r) => setTimeout(r, 2500)),
          ]);
        }
      } catch {
        // Proceed gracefully even if FontFaceSet check fails
      }

      let isRendering = true;
      const drawFrame = () => {
        if (!isRendering) return;
        const currentTime = video.currentTime;
        if (onProgress) onProgress(Math.min(90, 15 + Math.round((currentTime / duration) * 75)));
        
        ctx.drawImage(video, 0, 0, width, height);

        // Layer 2: Overlays with In/Out animation (strictly underneath subtitle layer)
        for (const ov of loadedOverlays) {
          if (currentTime >= ov.start && currentTime <= ov.end) {
            const span = Math.max(0.12, ov.end - ov.start);
            const animD = Math.min(0.28, span * 0.35);
            const inProg = Math.min(1, Math.max(0, (currentTime - ov.start) / animD));
            const outProg = Math.min(1, Math.max(0, (currentTime - (ov.end - animD)) / animD));
            const easeIn = 1 - Math.pow(1 - inProg, 2);
            const easeOut = Math.pow(outProg, 2);

            let alpha = 1;
            let scale = 1;
            let dx = 0;
            let dy = 0;

            if (ov.animation === 'fade') {
              alpha = currentTime < ov.start + animD ? inProg : currentTime > ov.end - animD ? 1 - outProg : 1;
            } else if (ov.animation === 'zoom') {
              alpha = currentTime < ov.start + animD ? inProg : currentTime > ov.end - animD ? 1 - outProg : 1;
              scale = currentTime < ov.start + animD
                ? 0.6 + 0.4 * Math.sin((inProg * Math.PI) / 2)
                : currentTime > ov.end - animD
                ? 0.6 + 0.4 * Math.sin(((1 - outProg) * Math.PI) / 2)
                : 1;
            } else if (ov.animation === 'slide_left') {
              dx = currentTime < ov.start + animD ? (width - ov.box.x) * (1 - easeIn) : currentTime > ov.end - animD ? -(ov.box.x + ov.box.w) * easeOut : 0;
            } else if (ov.animation === 'slide_right') {
              dx = currentTime < ov.start + animD ? -(ov.box.x + ov.box.w) * (1 - easeIn) : currentTime > ov.end - animD ? (width - ov.box.x) * easeOut : 0;
            } else if (ov.animation === 'slide_up') {
              dy = currentTime < ov.start + animD ? (height - ov.box.y) * (1 - easeIn) : currentTime > ov.end - animD ? -(ov.box.y + ov.box.h) * easeOut : 0;
            } else if (ov.animation === 'slide_down') {
              dy = currentTime < ov.start + animD ? -(ov.box.y + ov.box.h) * (1 - easeIn) : currentTime > ov.end - animD ? (height - ov.box.y) * easeOut : 0;
            }

            ctx.save();
            ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
            const cx = ov.box.x + ov.box.w / 2 + dx;
            const cy = ov.box.y + ov.box.h / 2 + dy;
            ctx.translate(cx, cy);
            ctx.scale(scale, scale);
            ctx.translate(-cx + dx, -cy + dy);

            if (ov.box.isCover) {
              const iw = ov.img.naturalWidth || width;
              const ih = ov.img.naturalHeight || height;
              const s = Math.max(width / iw, height / ih);
              const dw = iw * s;
              const dh = ih * s;
              ctx.drawImage(ov.img, (width - dw) / 2, (height - dh) / 2, dw, dh);
            } else {
              ctx.drawImage(ov.img, ov.box.x, ov.box.y, ov.box.w, ov.box.h);
            }
            ctx.restore();
          }
        }
        
        if (style.animationMode === 'ring' && width < height) {
          drawTireRingSubtitle(ctx, normalizedWords, currentTime, width, height, style);
        } else if (style.animationMode === 'paragraph' && paragraphLayout) {
          drawParagraphSubtitle(ctx, paragraphLayout, currentTime, width, height, style);
        } else if (style.animationMode === 'top_headline') {
          const thGroup = topHeadlineGroups.find((g) => currentTime >= g.start && currentTime <= g.end);
          if (thGroup) {
            drawTopHeadlineSubtitle(ctx, thGroup.words, currentTime, width, height, style);
          }
        } else {
          const group = groups.find(g => currentTime >= g.start && currentTime <= g.end);
          if (group) {
            drawSubtitleGroup(ctx, group.words, currentTime, width, yPos, actualFontSize, style);
          }
        }
        
        if (!video.paused && !video.ended) requestAnimationFrame(drawFrame);
      };

      video.onended = () => {
        isRendering = false;
        setTimeout(() => { if (recorder.state !== 'inactive') recorder.stop(); }, 300);
      };

      recorder.start(100);
      await video.play();
      requestAnimationFrame(drawFrame);

    } catch (err) {
      if (isBlobUrl && videoUrl) URL.revokeObjectURL(videoUrl);
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

/**
 * Converts hex to rgba for the shadow to achieve the "10% glow" effect
 */
function hexToRgba(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function drawSubtitleGroup(
  ctx: CanvasRenderingContext2D, 
  words: WordItem[], 
  currentTime: number, 
  canvasWidth: number, 
  y: number, 
  fontSize: number, 
  style: SubtitleStyle
) {
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${fontSize}px "${style.fontFamily}", sans-serif`;

  const spaceWidth = ctx.measureText(' ').width * 1.1;
  const metrics = words.map(w => ({ 
    word: w.word, 
    width: measureDualScriptCanvasText(ctx, w.word, 'bold', fontSize, style.fontFamily), 
    active: currentTime >= w.start && currentTime <= w.end 
  }));
  
  const totalWidth = metrics.reduce((acc, m) => acc + m.width, 0) + (words.length - 1) * spaceWidth;
  let curX = (canvasWidth - totalWidth) / 2;

  metrics.forEach(m => {
    ctx.save();
    if (m.active) {
      if (style.highlightStyle === 'pop') {
        ctx.translate(curX + m.width/2, y); 
        ctx.scale(1.12, 1.12); 
        ctx.translate(-(curX + m.width/2), -y);
      }
      
      // 10% soft glow intensity (using alpha 0.4 for visibility on video)
      ctx.shadowColor = hexToRgba(style.activeColor, 0.4);
      ctx.shadowBlur = Math.round(fontSize * 0.4);
      
      ctx.strokeStyle = '#05070d';
      ctx.lineWidth = Math.max(6, fontSize * 0.15);
      ctx.fillStyle = style.activeColor;
      drawDualScriptCanvasText(ctx, m.word, curX, y, 'bold', fontSize, style.fontFamily, true, true);
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 4;
      ctx.strokeStyle = '#05070d';
      ctx.lineWidth = Math.max(5, fontSize * 0.12);
      ctx.fillStyle = style.baseColor || '#ffffff';
      drawDualScriptCanvasText(ctx, m.word, curX, y, 'bold', fontSize, style.fontFamily, true, true);
    }
    ctx.restore();
    curX += m.width + spaceWidth;
  });
  ctx.restore();
}

function darkenHexFor3d(hex: string, factor: number): string {
  const clean = (hex || '#ffffff').replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0').slice(0, 6);
  const r = Math.max(0, Math.min(255, Math.round(parseInt(full.slice(0, 2), 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(full.slice(2, 4), 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(full.slice(4, 6), 16) * factor)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function drawTopHeadlineSubtitle(
  ctx: CanvasRenderingContext2D,
  words: WordItem[],
  currentTime: number,
  canvasWidth: number,
  canvasHeight: number,
  style: SubtitleStyle
) {
  const lines = splitTopHeadlineIntoLines(words);
  const scaleFactor = Math.min(canvasWidth, canvasHeight) / 1080;
  const sliderSize = Math.max(18, Math.min(88, Number(style.fontSize) || 60));
  let fontSize = Math.max(28, Math.round(sliderSize * scaleFactor * 2.45));

  const textColor = style.baseColor || '#ffffff';
  const outlineColor = style.outlineColor || '#05070d';
  const glowColor = style.glowColor || '#00f5d4';
  const outlinePx = Math.max(0, Math.min(20, Number(style.outlineWidth ?? 5)));
  const glowPx = Math.max(0, Math.min(40, Number(style.glowSize ?? 14)));
  const is3d = Boolean(style.topHeadline3d);

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${fontSize}px "${style.fontFamily}", sans-serif`;

  let maxW = 0;
  for (const lw of lines) {
    const sp = fontSize * 0.32 * Math.max(0, lw.length - 1);
    const lwTotal = lw.reduce((acc, w) => acc + measureDualScriptCanvasText(ctx, w.word, 'bold', fontSize, style.fontFamily), 0) + sp;
    if (lwTotal > maxW) maxW = lwTotal;
  }
  if (maxW > canvasWidth * 0.90 && maxW > 0) {
    fontSize = Math.max(24, Math.round(fontSize * ((canvasWidth * 0.90) / maxW)));
    ctx.font = `bold ${fontSize}px "${style.fontFamily}", sans-serif`;
  }

  const spaceW = fontSize * 0.32;
  const lineHeight = Math.round(fontSize * 1.24);
  const startY = Math.round(canvasHeight * (canvasWidth > canvasHeight ? 0.11 : 0.10));

  const isDarkText =
    parseInt((textColor.replace('#', '') + '000000').slice(0, 2), 16) < 40 &&
    parseInt((textColor.replace('#', '') + '000000').slice(2, 4), 16) < 40 &&
    parseInt((textColor.replace('#', '') + '000000').slice(4, 6), 16) < 40;
  const extrudeColorMid = isDarkText ? '#475569' : darkenHexFor3d(textColor, 0.52);
  const extrudeColorDeep = isDarkText ? '#1e293b' : darkenHexFor3d(textColor, 0.28);

  lines.forEach((lw, lineIdx) => {
    const metrics = lw.map((w) => ({
      word: w.word,
      width: measureDualScriptCanvasText(ctx, w.word, 'bold', fontSize, style.fontFamily),
      active: currentTime >= w.start && currentTime <= w.end,
    }));
    const totalW = metrics.reduce((acc, m) => acc + m.width, 0) + Math.max(0, metrics.length - 1) * spaceW;
    let curX = (canvasWidth - totalW) / 2;
    const lineY = startY + lineIdx * lineHeight;

    metrics.forEach((m) => {
      if (is3d) {
        const steps = [5, 4, 3, 2, 1];
        for (const step of steps) {
          ctx.save();
          if (m.active) {
            ctx.translate(curX + m.width / 2, lineY);
            ctx.scale(1.06, 1.06);
            ctx.translate(-(curX + m.width / 2), -lineY);
          }
          const dx = step * 2.1 * scaleFactor;
          const dy = step * 2.7 * scaleFactor;
          ctx.shadowColor = step === 5 && glowPx > 0 ? hexToRgba(glowColor, m.active ? 0.85 : 0.45) : 'transparent';
          ctx.shadowBlur = step === 5 && glowPx > 0 ? Math.round(glowPx * (m.active ? 2.2 : 1.5) * scaleFactor) : 0;
          ctx.strokeStyle = outlineColor;
          ctx.lineWidth = outlinePx > 0 ? Math.max(2, Math.round(outlinePx * 2.0 * scaleFactor)) : 2;
          ctx.fillStyle = step >= 4 ? extrudeColorDeep : extrudeColorMid;
          drawDualScriptCanvasText(ctx, m.word, curX + dx, lineY + dy, 'bold', fontSize, style.fontFamily, outlinePx > 0, true);
          ctx.restore();
        }
      }

      ctx.save();
      if (m.active) {
        ctx.translate(curX + m.width / 2, lineY);
        ctx.scale(1.06, 1.06);
        ctx.translate(-(curX + m.width / 2), -lineY);
      }
      ctx.shadowColor = !is3d && glowPx > 0 ? hexToRgba(glowColor, m.active ? 0.88 : 0.52) : 'transparent';
      ctx.shadowBlur = !is3d && glowPx > 0 ? Math.round(glowPx * (m.active ? 2.4 : 1.7) * scaleFactor) : 0;
      ctx.strokeStyle = outlineColor;
      ctx.lineWidth = outlinePx > 0 ? Math.max(2, Math.round(outlinePx * 2.2 * scaleFactor)) : 0;
      ctx.fillStyle = textColor;
      drawDualScriptCanvasText(ctx, m.word, curX, lineY, 'bold', fontSize, style.fontFamily, outlinePx > 0, true);
      ctx.restore();
      curX += m.width + spaceW;
    });
  });

  ctx.restore();
}

function drawTireRingSubtitle(
  ctx: CanvasRenderingContext2D,
  words: WordItem[],
  currentTime: number,
  width: number,
  height: number,
  style: SubtitleStyle
) {
  const ringColor = style.ringColor || '#00f5d4';
  const textColor = style.activeColor || '#00f5d4';
  const sideColor = style.baseColor || '#CBD5E1';
  const cx = width / 2;
  const cy = height * 0.86;
  const halfW = width * 0.398; // ~430 on 1080
  const halfHC = width * 0.07; // ~76 on 1080
  const halfHE = width * 0.041; // ~44 on 1080
  const bandHalfH = (nx: number) =>
    halfHC - (halfHC - halfHE) * Math.pow(Math.min(1, Math.abs(nx)), 1.85);

  const numTreads = 24;
  const stepAngle = (Math.PI * 2) / numTreads;
  const phase = currentTime * (stepAngle * 4); // +60 deg/sec Left -> Right

  ctx.save();
  const steps = 32;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const nx = -1 + (2 * i) / steps;
    const x = cx + nx * halfW;
    const y = cy - bandHalfH(nx);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  for (let i = steps; i >= 0; i--) {
    const nx = -1 + (2 * i) / steps;
    const x = cx + nx * halfW;
    const y = cy + bandHalfH(nx);
    ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(11, 17, 30, 0.93)';
  ctx.fill();

  ctx.shadowColor = ringColor;
  ctx.shadowBlur = 12;
  ctx.strokeStyle = ringColor;
  ctx.lineWidth = 4;

  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const nx = -1 + (2 * i) / steps;
    const x = cx + nx * halfW;
    const y = cy - bandHalfH(nx);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const nx = -1 + (2 * i) / steps;
    const x = cx + nx * halfW;
    const y = cy + bandHalfH(nx);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Rotating ring ribs (Left -> Right)
  for (let t = 0; t < numTreads; t++) {
    const raw = (((phase + t * stepAngle) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const signed = raw > Math.PI ? raw - Math.PI * 2 : raw;
    if (Math.abs(signed) >= Math.PI / 2 - 0.1) continue;

    const sinT = Math.sin(signed);
    const cosT = Math.cos(signed);
    const rx = cx + halfW * 0.96 * sinT;
    const nx = (rx - cx) / halfW;
    const hh = bandHalfH(nx);
    const fade = Math.abs(nx) > 0.74 ? Math.max(0, 1 - (Math.abs(nx) - 0.74) / 0.26) : 1;

    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 2 + cosT * 2;
    ctx.globalAlpha = (0.35 + 0.5 * cosT) * fade;
    ctx.beginPath();
    ctx.moveTo(rx, cy - hh + 5);
    ctx.lineTo(rx, cy - hh + 17);
    ctx.moveTo(rx, cy + hh - 17);
    ctx.lineTo(rx, cy + hh - 5);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // 3-word carousel: Left Upcoming rising, Center Current Big, Right Previous fading
  const activeIdx = words.findIndex((w) => currentTime >= w.start && currentTime <= w.end + 0.45);
  if (activeIdx >= 0) {
    const curW = words[activeIdx];
    const prevW = activeIdx > 0 ? words[activeIdx - 1] : null;
    const nextW = activeIdx < words.length - 1 ? words[activeIdx + 1] : null;
    const dur = Math.max(0.15, curW.end - curW.start);
    const prog = Math.min(1, Math.max(0, (currentTime - curW.start) / dur));
    const sliderSize = Math.min(76, Math.max(20, Number(style.fontSize) || 56));
    const baseFs = Math.max(40, Math.round((width / 1080) * sliderSize * 2.05));
    const wrapR = width * 0.328;

    const drawRingWord = (txt: string, x: number, y: number, sx: number, sy: number, alpha: number, color: string, maxW: number) => {
      ctx.save();
      ctx.font = `bold ${baseFs}px "${style.fontFamily}", sans-serif`;
      const mw = measureDualScriptCanvasText(ctx, txt, 'bold', baseFs, style.fontFamily);
      const fit = mw > maxW ? Math.max(0.52, maxW / mw) : 1;
      ctx.translate(x, y);
      ctx.scale(sx * fit, sy * fit);
      ctx.globalAlpha = alpha;
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = '#060a14';
      ctx.lineWidth = 4;
      ctx.fillStyle = color;
      drawDualScriptCanvasText(ctx, txt, -mw / 2, 0, 'bold', baseFs, style.fontFamily, true, true);
      ctx.restore();
    };

    if (nextW) {
      const ang = ((-66 + prog * 21) * Math.PI) / 180;
      const sc = 0.52 + prog * 0.16;
      drawRingWord(nextW.word, cx + wrapR * Math.sin(ang), cy + (20 - prog * 10), sc, sc * 0.94, 0.22 + prog * 0.5, sideColor, width * 0.26);
    }
    if (prevW) {
      const ang = ((45 + prog * 23) * Math.PI) / 180;
      const sc = 0.68 - prog * 0.18;
      drawRingWord(prevW.word, cx + wrapR * Math.sin(ang), cy + (10 + prog * 12), sc, sc * 0.94, Math.max(0.02, 0.72 - prog * 0.7), sideColor, width * 0.26);
    }
    const settle = Math.min(1, prog / 0.35);
    const curAng = ((-18 * (1 - settle)) * Math.PI) / 180;
    const curSc = 0.82 + 0.18 * settle;
    drawRingWord(curW.word, cx + wrapR * Math.sin(curAng), cy + (1 - settle) * 4, curSc, curSc, 0.85 + 0.15 * settle, textColor, width * 0.36);
  }
  ctx.restore();
}

function drawParagraphSubtitle(
  ctx: CanvasRenderingContext2D,
  layout: { geom: ParagraphBoxGeometry; pages: ParagraphPage[] },
  currentTime: number,
  width: number,
  height: number,
  style: SubtitleStyle
) {
  const { geom, pages } = layout;
  const page = pages.find((p) => currentTime >= p.start && currentTime <= p.end);
  if (!page || page.flatWords.length === 0) return;

  let stepIdx = 0;
  for (let i = 0; i < page.flatWords.length; i++) {
    if (currentTime >= page.flatWords[i].start) stepIdx = i;
  }

  const activeWord = page.flatWords[stepIdx];
  const revealStyle = style.paragraphReveal || 'fade';
  const align = style.paragraphAlign === 'left' ? 'left' : 'center';
  const useBackdrop = Boolean(style.paragraphBackdrop);
  const glowMode = style.glowEffect || 'neon';

  ctx.save();

  if (useBackdrop) {
    ctx.fillStyle = 'rgba(7, 11, 20, 0.65)';
    ctx.fillRect(0, geom.zoneTopY, width, height - geom.zoneTopY);
  }

  ctx.font = `bold ${geom.fontSize}px "${style.fontFamily}", sans-serif`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';

  const idToPageIdx = new Map<string, number>();
  page.flatWords.forEach((w, idx) => idToPageIdx.set(w.id, idx));

  const spaceW = ctx.measureText(' ').width;
  const fadeAlpha =
    revealStyle === 'fade'
      ? Math.min(1, Math.max(0.15, (currentTime - activeWord.start) / 0.16))
      : 1;

  page.lines.forEach((line, lineIdx) => {
    const visibleInLine = line.filter((w) => (idToPageIdx.get(w.id) ?? 9999) <= stepIdx);
    if (visibleInLine.length === 0) return;

    const lineY = geom.boxY + lineIdx * geom.lineHeight;
    const wordsToMeasure =
      align === 'center' && revealStyle === 'fade' ? line : visibleInLine;
    const totalLineW =
      wordsToMeasure.reduce((acc, w) => acc + measureDualScriptCanvasText(ctx, w.word, 'bold', geom.fontSize, style.fontFamily), 0) +
      Math.max(0, wordsToMeasure.length - 1) * spaceW;

    let curX =
      align === 'center' ? Math.round((width - totalLineW) / 2) : geom.boxX;

    visibleInLine.forEach((w) => {
      const pIdx = idToPageIdx.get(w.id) ?? 9999;
      const isActive = pIdx === stepIdx;
      const wWidth = measureDualScriptCanvasText(ctx, w.word, 'bold', geom.fontSize, style.fontFamily);

      ctx.save();
      ctx.globalAlpha = isActive ? fadeAlpha : 1;

      if (isActive && glowMode === 'neon') {
        ctx.shadowColor = hexToRgba(style.activeColor || '#00f5d4', 0.65);
        ctx.shadowBlur = Math.round(geom.fontSize * 0.35);
      } else if (glowMode === 'shadow') {
        ctx.shadowColor = 'rgba(0,0,0,0.85)';
        ctx.shadowBlur = 8;
      }

      ctx.strokeStyle = '#05070d';
      ctx.lineWidth =
        glowMode === 'stroke'
          ? Math.max(6, geom.fontSize * 0.16)
          : glowMode === 'clean'
          ? Math.max(2, geom.fontSize * 0.06)
          : Math.max(4, geom.fontSize * 0.11);
      ctx.fillStyle = isActive
        ? style.activeColor || '#00f5d4'
        : style.baseColor || '#ffffff';

      drawDualScriptCanvasText(ctx, w.word, curX, lineY, 'bold', geom.fontSize, style.fontFamily, true, true);

      if (isActive && revealStyle === 'typewriter') {
        ctx.shadowBlur = 0;
        ctx.fillStyle = style.activeColor || '#00f5d4';
        ctx.fillText('|', curX + wWidth + 4, lineY);
      }

      ctx.restore();
      curX += wWidth + spaceW;
    });
  });

  ctx.restore();
}



