import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn } from 'child_process';
import type { Browser } from 'playwright-core';
import {
  MotionExplainerAutoDirectorConfig,
  MotionExplainerBox,
  MotionExplainerPlan,
  MotionExplainerScene,
} from '../types';
import { sanitizeExplainerIconId, EXPLAINER_ICON_MAP } from '../motionExplainerCatalog';
import {
  computeBoxRect,
  getCanonicalCanvasSize,
  inferAspectRatioFromDimensions,
  resolveExplainerDirectorConfig,
  resolveSceneDirectorFrame,
} from '../utils/motionExplainerLayout';
import {
  buildCodedSceneDocumentHtml,
  CodedSlotImageBinding,
} from '../utils/codedMotionSanitizer';

export interface PreparedCodedMotionOverlay {
  sceneId: string;
  filePath: string;
  x: number;
  y: number;
  widthPx: number;
  heightPx: number;
  start: number;
  end: number;
}

export interface CodedMotionRenderResult {
  overlays: PreparedCodedMotionOverlay[];
  renderedSceneIds: Set<string>;
  chromiumAvailable: boolean;
}

let cachedFontFacesCss: string | null = null;
const cachedAssetDataUriMap = new Map<string, string>();

function findPublicAssetFile(subDir: string, filename: string): string | null {
  const safeName = path.basename(filename);
  const candidates = [
    path.resolve(process.cwd(), 'public', subDir, safeName),
    path.resolve(process.cwd(), 'dist', subDir, safeName),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  }
  return null;
}

function readAssetAsDataUri(subDir: string, filename: string, mimeType: string): string | null {
  const key = `${subDir}/${filename}`;
  const cached = cachedAssetDataUriMap.get(key);
  if (cached) return cached;
  const fp = findPublicAssetFile(subDir, filename);
  if (!fp) return null;
  try {
    const b64 = fs.readFileSync(fp).toString('base64');
    const uri = `data:${mimeType};base64,${b64}`;
    cachedAssetDataUriMap.set(key, uri);
    return uri;
  } catch {
    return null;
  }
}

function getEmbeddedServerFontFacesCss(): string {
  if (cachedFontFacesCss !== null) return cachedFontFacesCss;

  const fontEntries: Array<{
    family: string;
    files: Array<{ name: string; mime: string; format: string }>;
    weight?: string;
    tryLocalFirst?: boolean;
  }> = [
    {
      family: 'Li Sweet Shreyam Unicode',
      files: [
        { name: 'SweetShreyam.woff2', mime: 'font/woff2', format: 'woff2' },
        { name: 'SweetShreyam.ttf', mime: 'font/ttf', format: 'truetype' },
      ],
    },
    {
      family: 'Li Alinur Subas Unicode',
      files: [
        { name: 'AlinurSubas.woff2', mime: 'font/woff2', format: 'woff2' },
        { name: 'AlinurSubas.ttf', mime: 'font/ttf', format: 'truetype' },
      ],
    },
    {
      family: 'Baloo Da 2',
      weight: '400 800',
      files: [{ name: 'BalooDa2.ttf', mime: 'font/ttf', format: 'truetype' }],
    },
    {
      family: 'Mina',
      weight: '400 700',
      files: [{ name: 'Mina-Bold.ttf', mime: 'font/ttf', format: 'truetype' }],
    },
    {
      family: 'Charukola Unicode',
      weight: '700',
      files: [{ name: 'Charukola-Bold.ttf', mime: 'font/ttf', format: 'truetype' }],
    },
    {
      family: 'Ador Noakhali',
      weight: '700',
      files: [{ name: 'AdorNoakhali-Bold.ttf', mime: 'font/ttf', format: 'truetype' }],
    },
    {
      family: 'Kalpurush',
      files: [{ name: 'Kalpurush.ttf', mime: 'font/ttf', format: 'truetype' }],
    },
    {
      family: 'Poppins',
      weight: '700',
      files: [{ name: 'Poppins-Bold.ttf', mime: 'font/ttf', format: 'truetype' }],
    },
    // Ensure Bengali fallback aliases resolve cleanly offline in Linux containers
    {
      family: 'Anek Bangla',
      weight: '400 800',
      tryLocalFirst: true,
      files: [{ name: 'BalooDa2.ttf', mime: 'font/ttf', format: 'truetype' }],
    },
    {
      family: 'Hind Siliguri',
      weight: '400 700',
      tryLocalFirst: true,
      files: [{ name: 'Kalpurush.ttf', mime: 'font/ttf', format: 'truetype' }],
    },
    {
      family: 'Noto Sans Bengali',
      weight: '400 800',
      tryLocalFirst: true,
      files: [{ name: 'Kalpurush.ttf', mime: 'font/ttf', format: 'truetype' }],
    },
    {
      family: 'Noto Serif Bengali',
      weight: '400 700',
      tryLocalFirst: true,
      files: [{ name: 'Kalpurush.ttf', mime: 'font/ttf', format: 'truetype' }],
    },
    {
      family: 'Tiro Bangla',
      tryLocalFirst: true,
      files: [{ name: 'Kalpurush.ttf', mime: 'font/ttf', format: 'truetype' }],
    },
    {
      family: 'Galada',
      tryLocalFirst: true,
      files: [{ name: 'SweetShreyam.ttf', mime: 'font/ttf', format: 'truetype' }],
    },
  ];

  const rules: string[] = [];
  for (const entry of fontEntries) {
    const srcParts: string[] = [];
    if (entry.tryLocalFirst) {
      srcParts.push(`local('${entry.family}')`);
    }
    for (const f of entry.files) {
      const dataUri = readAssetAsDataUri('fonts', f.name, f.mime);
      if (dataUri) {
        srcParts.push(`url('${dataUri}') format('${f.format}')`);
      }
    }
    if (srcParts.length > 0) {
      rules.push(
        `@font-face { font-family: '${entry.family}'; src: ${srcParts.join(', ')}; font-weight: ${
          entry.weight || 'normal'
        }; font-style: normal; font-display: block; }`
      );
    }
  }

  cachedFontFacesCss = rules.join('\n');
  return cachedFontFacesCss;
}

function resolveIconDataUri(iconId?: string): string {
  const safeId = sanitizeExplainerIconId(iconId || 'svg_neural_net');
  const def = EXPLAINER_ICON_MAP.get(safeId);
  if (def?.format === 'svg' || safeId.startsWith('svg_')) {
    const svgUri = readAssetAsDataUri('explainer-svg', `${safeId}.svg`, 'image/svg+xml');
    if (svgUri) return svgUri;
  }
  const pngUri = readAssetAsDataUri('explainer-icons', `${safeId}.png`, 'image/png');
  if (pngUri) return pngUri;

  return (
    readAssetAsDataUri('explainer-svg', 'svg_neural_net.svg', 'image/svg+xml') ||
    readAssetAsDataUri('explainer-icons', 'ai_badge.png', 'image/png') ||
    ''
  );
}

function inlineLocalPublicAssetsInHtml(html: string): string {
  return html.replace(
    /\/(explainer-svg|explainer-icons)\/([A-Za-z0-9._-]+\.(?:svg|png))/gi,
    (full, dir, file) => {
      const ext = file.toLowerCase().endsWith('.svg') ? 'image/svg+xml' : 'image/png';
      const uri = readAssetAsDataUri(dir, file, ext);
      return uri || full;
    }
  );
}

async function loadPlaywrightChromium(): Promise<typeof import('playwright-core')['chromium'] | null> {
  try {
    const pw = await import('playwright-core');
    return pw?.chromium || null;
  } catch {
    return null;
  }
}

export async function detectChromiumExecutable(): Promise<string | null> {
  const envCandidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.CHROMIUM_PATH,
    process.env.GOOGLE_CHROME_BIN,
  ].filter((v): v is string => Boolean(v && v.trim()));

  for (const p of envCandidates) {
    if (fs.existsSync(p)) return p;
  }

  const systemCandidates = [
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/snap/bin/chromium',
  ];
  for (const p of systemCandidates) {
    if (fs.existsSync(p)) return p;
  }

  try {
    const chromium = await loadPlaywrightChromium();
    const pwExec = chromium?.executablePath();
    if (pwExec && fs.existsSync(pwExec)) return pwExec;
  } catch {
    // Playwright browser not downloaded
  }
  return null;
}

function buildSlotBindingsForScene(scene: MotionExplainerScene): CodedSlotImageBinding[] {
  const slots = Array.isArray(scene.slots) ? scene.slots : [];
  return slots.map((sl, idx) => ({
    index: idx,
    src:
      typeof sl.customImageDataUrl === 'string' && sl.customImageDataUrl.startsWith('data:image/')
        ? sl.customImageDataUrl
        : undefined,
    fallbackIconUrl: resolveIconDataUri(sl.iconId),
    label: sl.label,
  }));
}

async function encodePngStreamToAlphaMov(params: {
  outMovPath: string;
  fps: number;
  targetWidth?: number;
  targetHeight?: number;
  renderFrames: (writePng: (buf: Buffer) => Promise<void>) => Promise<void>;
}): Promise<boolean> {
  const { outMovPath, fps, targetWidth, targetHeight, renderFrames } = params;

  const ffArgs = [
    '-y',
    '-nostats',
    '-loglevel',
    'error',
    '-f',
    'image2pipe',
    '-vcodec',
    'png',
    '-framerate',
    String(fps),
    '-i',
    '-',
  ];

  if (targetWidth && targetHeight) {
    ffArgs.push('-vf', `scale=${targetWidth}:${targetHeight}:flags=lanczos`);
  }

  ffArgs.push('-c:v', 'png', '-pix_fmt', 'rgba', outMovPath);

  const ff = spawn('ffmpeg', ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });

  let stderrText = '';
  ff.stderr?.on('data', (chunk: Buffer) => {
    if (stderrText.length < 2000) stderrText += chunk.toString('utf8');
  });

  const writePng = (buf: Buffer): Promise<void> =>
    new Promise((resolve, reject) => {
      if (!ff.stdin || ff.stdin.destroyed) {
        return reject(new Error('FFmpeg stdin closed unexpectedly'));
      }
      const ok = ff.stdin.write(buf, (err) => {
        if (err) reject(err);
      });
      if (ok) {
        resolve();
      } else {
        ff.stdin.once('drain', resolve);
      }
    });

  const exitPromise = new Promise<number | null>((resolve, reject) => {
    ff.on('error', reject);
    ff.on('close', (code) => resolve(code));
  });

  try {
    await renderFrames(writePng);
    ff.stdin?.end();
    const exitCode = await exitPromise;
    if (exitCode !== 0) {
      console.warn('[CodedMotionRenderer] FFmpeg alpha pipe exited with code', exitCode, stderrText);
      return false;
    }
    return fs.existsSync(outMovPath) && fs.statSync(outMovPath).size > 0;
  } catch (err) {
    try {
      ff.kill('SIGKILL');
    } catch {}
    throw err;
  }
}

export async function prepareCodedMotionOverlays(params: {
  plan: MotionExplainerPlan;
  box?: MotionExplainerBox;
  videoWidth: number;
  videoHeight: number;
  videoDuration: number;
  tempPaths: string[];
  renderId: string;
  directorConfig?: Partial<MotionExplainerAutoDirectorConfig> | null;
  useGreenScreen?: boolean;
  behindPresenter?: boolean;
}): Promise<CodedMotionRenderResult> {
  const {
    plan,
    box,
    videoWidth,
    videoHeight,
    videoDuration,
    tempPaths,
    renderId,
    directorConfig,
    useGreenScreen,
    behindPresenter,
  } = params;

  const renderedSceneIds = new Set<string>();
  const overlays: PreparedCodedMotionOverlay[] = [];

  const director = resolveExplainerDirectorConfig(directorConfig, useGreenScreen);
  if (director.claudeCodedMotion === false) {
    return { overlays, renderedSceneIds, chromiumAvailable: false };
  }

  const codedScenes = (plan.scenes || []).filter(
    (sc) => sc.sceneKind !== 'kinetic_caption' && Boolean(sc.codedSceneHtml?.trim())
  );
  if (codedScenes.length === 0) {
    return { overlays, renderedSceneIds, chromiumAvailable: false };
  }

  const chromium = await loadPlaywrightChromium();
  const executablePath = await detectChromiumExecutable();
  if (!chromium || !executablePath) {
    console.warn(
      '[CodedMotionRenderer] Chromium binary or playwright-core not found on server; falling back to structured ASS + icon renderer.'
    );
    return { overlays, renderedSceneIds, chromiumAvailable: false };
  }

  const aspectRatio = inferAspectRatioFromDimensions(videoWidth, videoHeight);
  const canonical = getCanonicalCanvasSize(aspectRatio);
  const scaleX = videoWidth / canonical.w;
  const scaleY = videoHeight / canonical.h;
  const maxDur =
    videoDuration && videoDuration > 0.5
      ? videoDuration
      : Math.max(3, ...plan.scenes.map((s) => Number(s.end) || 0));

  const embeddedFontCss = getEmbeddedServerFontFacesCss();
  const FPS = 24;
  let browser: Browser | null = null;

  try {
    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu-sandbox',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
      ],
    });

    const context = await browser.newContext({
      viewport: { width: Math.max(32, Math.round(videoWidth)), height: Math.max(32, Math.round(videoHeight)) },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    // Strict offline sandbox: abort all network requests except local data: and about: URLs
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith('data:') || url.startsWith('about:')) {
        return route.continue();
      }
      return route.abort();
    });

    for (let sIdx = 0; sIdx < codedScenes.length; sIdx++) {
      const scene = codedScenes[sIdx];
      const startSec = Math.max(0, Math.min(maxDur - 0.15, Number(scene.start) || 0));
      const endSec = Math.min(maxDur, Math.max(startSec + 0.3, Number(scene.end) || startSec + 2.5));
      const spanSec = Math.max(0.25, endSec - startSec);

      const frame = resolveSceneDirectorFrame({
        scene,
        fallbackBox: box,
        director,
        useGreenScreen,
        behindPresenter,
        canvasW: canonical.w,
        canvasH: canonical.h,
      });
      const boxRect = computeBoxRect(frame.box, canonical.w, canonical.h);

      const x = Math.max(0, Math.min(videoWidth - 32, Math.round(boxRect.x * scaleX)));
      const y = Math.max(0, Math.min(videoHeight - 32, Math.round(boxRect.y * scaleY)));
      const wPx = Math.max(
        32,
        Math.min(videoWidth - x, Math.round((boxRect.w * scaleX) / 2) * 2)
      );
      const hPx = Math.max(
        32,
        Math.min(videoHeight - y, Math.round((boxRect.h * scaleY) / 2) * 2)
      );

      // Fast CPU capture: scale capture buffer to max 720p width while preserving aspect, then FFmpeg lanczos scales to target wPx/hPx
      const maxCapW = 720;
      const maxCapH = 1280;
      const capScale = Math.min(1, maxCapW / wPx, maxCapH / hPx);
      const capW = Math.max(32, Math.round((wPx * capScale) / 2) * 2);
      const capH = Math.max(32, Math.round((hPx * capScale) / 2) * 2);

      const rawDoc = buildCodedSceneDocumentHtml({
        codedSceneHtml: scene.codedSceneHtml || '',
        scene,
        width: boxRect.w,
        height: boxRect.h,
        slotImages: buildSlotBindingsForScene(scene),
        embeddedFontFacesCss: embeddedFontCss,
        isServerRender: true,
      });

      // Inline any remaining /explainer-svg or /explainer-icons relative paths and scale #coded-motion-root to capture pixels
      const rootScaleX = capW / Math.max(1, boxRect.w);
      const rootScaleY = capH / Math.max(1, boxRect.h);
      const scaleInjection = `<style>html, body { width: ${capW}px !important; height: ${capH}px !important; } #coded-motion-root { transform: scale(${rootScaleX.toFixed(5)}, ${rootScaleY.toFixed(5)}); transform-origin: top left; border-radius: ${Math.round(boxRect.r * capScale)}px; }</style></head>`;
      const docHtml = inlineLocalPublicAssetsInHtml(rawDoc).replace('</head>', scaleInjection);

      const outMovPath = path.join(os.tmpdir(), `coded_scene_${renderId}_${sIdx}.mov`);
      tempPaths.push(outMovPath);

      try {
        await page.setViewportSize({ width: capW, height: capH });
        await page.setContent(docHtml, { waitUntil: 'load' });
        await page.evaluate(async () => {
          if (typeof (window as any).__codedMotionReady === 'function') {
            await (window as any).__codedMotionReady();
          }
        });

        const totalFrames = Math.max(1, Math.ceil(spanSec * FPS));
        console.log(
          `[CodedMotionRenderer] Rendering scene #${sIdx + 1}/${codedScenes.length} (${totalFrames} frames @ ${FPS}fps, ${capW}x${capH}px)...`
        );
        const ok = await encodePngStreamToAlphaMov({
          outMovPath,
          fps: FPS,
          targetWidth: wPx,
          targetHeight: hPx,
          renderFrames: async (writePng) => {
            for (let f = 0; f < totalFrames; f++) {
              const tRel = f / FPS;
              await page.evaluate((t) => {
                if (typeof (window as any).__syncCodedMotion === 'function') {
                  (window as any).__syncCodedMotion(t, false);
                }
              }, tRel);
              const pngBuf = await page.screenshot({ type: 'png', omitBackground: true });
              await writePng(pngBuf);
            }
          },
        });

        if (ok) {
          renderedSceneIds.add(scene.id);
          overlays.push({
            sceneId: scene.id,
            filePath: outMovPath,
            x,
            y,
            widthPx: wPx,
            heightPx: hPx,
            start: startSec,
            end: endSec,
          });
        }
      } catch (sceneErr) {
        console.warn(`[CodedMotionRenderer] Failed rendering scene ${scene.id}, falling back to ASS:`, sceneErr);
      }
    }
  } catch (err) {
    console.warn('[CodedMotionRenderer] Chromium launch/render failed, using ASS fallback:', err);
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }

  return {
    overlays,
    renderedSceneIds,
    chromiumAvailable: true,
  };
}
