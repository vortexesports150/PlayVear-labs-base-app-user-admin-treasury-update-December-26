import { MotionExplainerScene, MotionExplainerTheme } from '../types';

export interface CodedSlotImageBinding {
  index: number;
  src?: string;
  fallbackIconUrl?: string;
  label?: string;
}

const MAX_CODED_HTML_LEN = 48_000;

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;

export function isSafeMediaUri(rawUri: string, originPrefix = ''): boolean {
  const clean = (rawUri || '').trim();
  if (!clean) return false;
  if (clean.startsWith('#')) return true;
  if (SAFE_DATA_IMAGE_RE.test(clean)) return true;
  if (/^\/(?:explainer-svg|explainer-icons|fonts)\/[A-Za-z0-9._/-]+$/i.test(clean)) {
    return true;
  }
  if (originPrefix) {
    const escapedOrigin = originPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const originRe = new RegExp(
      `^${escapedOrigin}\\/(?:explainer-svg|explainer-icons|fonts)\\/[A-Za-z0-9._/-]+$`,
      'i'
    );
    if (originRe.test(clean)) return true;
  }
  return false;
}

function resolveSlotTokenUri(
  slotIdx: number,
  slots: CodedSlotImageBinding[],
  originPrefix = ''
): string {
  const binding = slots.find((s) => s.index === slotIdx);
  if (binding?.src && isSafeMediaUri(binding.src, originPrefix)) {
    return binding.src;
  }
  if (binding?.fallbackIconUrl && isSafeMediaUri(binding.fallbackIconUrl, originPrefix)) {
    return binding.fallbackIconUrl;
  }
  const baseIcon = '/explainer-svg/svg_neural_net.svg';
  return originPrefix ? `${originPrefix}${baseIcon}` : baseIcon;
}

const SLOT_TOKEN_RE = /^\{\{?\s*SLOT_(\d+)_IMG\s*\}?\}$/i;

function sanitizeCssText(
  cssRaw: string,
  originPrefix = '',
  preserveSlotTokens = false
): string {
  let css = (cssRaw || '').slice(0, MAX_CODED_HTML_LEN);
  // Remove CSS comments that might mask @import / expression
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  // Strip any closing style tags embedded inside CSS
  css = css.replace(/<\s*\/\s*style/gi, '');
  // Strip @import rules, behavior, -moz-binding, expression()
  css = css.replace(/@import\b[^;]*(?:;|$)/gi, '');
  css = css.replace(/expression\s*\([^)]*\)/gi, 'none');
  css = css.replace(/(?:-moz-binding|behavior)\s*:[^;]*(?:;|$)/gi, '');
  css = css.replace(/javascript\s*:|vbscript\s*:/gi, '');

  // Strictly whitelist url(...) values in CSS
  css = css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (_m, _q, rawUrl) => {
    const u = String(rawUrl || '').trim();
    const slotMatch = u.match(SLOT_TOKEN_RE);
    if (slotMatch) {
      if (preserveSlotTokens) {
        return `url("{{SLOT_${Number(slotMatch[1])}_IMG}}")`;
      }
      const resolved = resolveSlotTokenUri(Number(slotMatch[1]), [], originPrefix);
      return `url("${resolved}")`;
    }
    if (isSafeMediaUri(u, originPrefix)) {
      return `url("${u}")`;
    }
    return 'none';
  });

  return css;
}

/**
 * Strips all active/executable HTML constructs, event handlers, and external URLs
 * from Claude-generated HTML/CSS/SVG fragments, while binding {{SLOT_i_IMG}} safely.
 */
export function sanitizeCodedSceneHtml(
  rawHtml: string,
  slotImages: CodedSlotImageBinding[] = [],
  originPrefix = '',
  options?: { preserveSlotTokens?: boolean }
): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  let html = rawHtml.slice(0, MAX_CODED_HTML_LEN).trim();
  if (!html) return '';
  const preserveSlotTokens = Boolean(options?.preserveSlotTokens);

  // Remove HTML comments
  html = html.replace(/<!--[\s\S]*?-->/g, '');

  // Remove forbidden active or external tags completely (including content for script/object/iframe/foreignObject)
  const blockWithContentTags =
    'script|noscript|iframe|frame|frameset|object|embed|applet|form|textarea|select|button|audio|video|foreignObject|portal|template';
  html = html.replace(
    new RegExp(`<\\s*(?:${blockWithContentTags})\\b[^>]*>[\\s\\S]*?<\\s*\\/\\s*(?:${blockWithContentTags})\\s*>`, 'gi'),
    ''
  );
  // Also strip dangling opening or closing forbidden tags
  const singleForbiddenTags =
    'script|noscript|iframe|frame|frameset|object|embed|applet|link|meta|base|form|input|button|textarea|select|audio|video|source|track|foreignObject|portal|template|html|head|body';
  html = html.replace(new RegExp(`<\\s*\\/?\\s*(?:${singleForbiddenTags})\\b[^>]*>`, 'gi'), '');

  // Bind {{SLOT_i_IMG}} / {SLOT_i_IMG} placeholders BEFORE attribute URL validation (unless preserving tokens for plan storage)
  if (preserveSlotTokens) {
    html = html.replace(/\{\{?\s*SLOT_(\d+)_IMG\s*\}?\}/gi, (_m, idxStr) => `{{SLOT_${Number(idxStr)}_IMG}}`);
  } else {
    html = html.replace(/\{\{?\s*SLOT_(\d+)_IMG\s*\}?\}/gi, (_m, idxStr) => {
      const idx = Number(idxStr);
      return resolveSlotTokenUri(idx, slotImages, originPrefix);
    });
  }

  // Sanitize inline <style> blocks carefully
  html = html.replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_m, cssBody) => {
    const cleanCss = sanitizeCssText(cssBody, originPrefix, preserveSlotTokens);
    return `<style>${cleanCss}</style>`;
  });

  // Strip ALL inline on* event handlers (quoted and unquoted) & dangerous attribute names
  html = html.replace(
    /\s+(?:on[a-z0-9_-]+|srcdoc|formaction|ping|autofocus)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
    ''
  );

  // Sanitize style="..." attributes
  html = html.replace(/\s+style\s*=\s*("([^"]*)"|'([^']*)')/gi, (_m, _q, dq, sq) => {
    const clean = sanitizeCssText(dq ?? sq ?? '', originPrefix, preserveSlotTokens).replace(/"/g, "'");
    return ` style="${clean}"`;
  });

  // Strictly validate src, href, xlink:href, poster attributes
  html = html.replace(
    /\s+(src|href|xlink:href|poster)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (_full, attrName, _rawVal, dq, sq, uq) => {
      const val = String(dq ?? sq ?? uq ?? '').trim();
      if (!val) return '';
      if (preserveSlotTokens && SLOT_TOKEN_RE.test(val)) {
        return ` ${attrName}="${val}"`;
      }
      if (isSafeMediaUri(val, originPrefix)) {
        return ` ${attrName}="${val}"`;
      }
      // If relative /explainer-svg or /explainer-icons without originPrefix when originPrefix is set
      if (
        originPrefix &&
        /^\/(?:explainer-svg|explainer-icons)\/[A-Za-z0-9._/-]+$/i.test(val)
      ) {
        return ` ${attrName}="${originPrefix}${val}"`;
      }
      // If external URL or unsafe scheme appeared on <img> / <image>, swap safely to slot 0 fallback
      if (attrName.toLowerCase() === 'src') {
        if (preserveSlotTokens) {
          return ` ${attrName}="{{SLOT_0_IMG}}"`;
        }
        const fb = resolveSlotTokenUri(0, slotImages, originPrefix);
        return ` ${attrName}="${fb}"`;
      }
      return '';
    }
  );

  // Neutralize any leftover javascript: or vbscript: string literals in attributes
  html = html.replace(/(?:javascript|vbscript)\s*:/gi, 'blocked:');

  // Bind data-slot-img="N" helpers cleanly on <img> elements
  if (!preserveSlotTokens) {
    html = html.replace(
      /<img\b([^>]*?)data-slot-img\s*=\s*["']?(\d+)["']?([^>]*)>/gi,
      (_full, before, idxStr, after) => {
        const resolved = resolveSlotTokenUri(Number(idxStr), slotImages, originPrefix);
        const combined = `${before} data-slot-img="${idxStr}" ${after}`;
        if (/\bsrc\s*=/i.test(combined)) {
          return `<img${combined.replace(/\bsrc\s*=\s*(?:"[^"]*"|'[^']*')/i, `src="${resolved}"`)}>`;
        }
        return `<img src="${resolved}"${combined}>`;
      }
    );
  }

  return html;
}

export function buildLocalClientFontFacesCss(originPrefix: string): string {
  const prefix = originPrefix ? originPrefix.replace(/\/+$/, '') : '';
  return `
@font-face { font-family: 'Li Sweet Shreyam Unicode'; src: url('${prefix}/fonts/SweetShreyam.woff2') format('woff2'), url('${prefix}/fonts/SweetShreyam.ttf') format('truetype'); font-weight: normal; font-style: normal; font-display: block; }
@font-face { font-family: 'Li Alinur Subas Unicode'; src: url('${prefix}/fonts/AlinurSubas.woff2') format('woff2'), url('${prefix}/fonts/AlinurSubas.ttf') format('truetype'); font-weight: normal; font-style: normal; font-display: block; }
@font-face { font-family: 'Baloo Da 2'; src: url('${prefix}/fonts/BalooDa2.ttf') format('truetype'); font-weight: 400 800; font-style: normal; font-display: block; }
@font-face { font-family: 'Mina'; src: url('${prefix}/fonts/Mina-Bold.ttf') format('truetype'); font-weight: 400 700; font-style: normal; font-display: block; }
@font-face { font-family: 'Charukola Unicode'; src: url('${prefix}/fonts/Charukola-Bold.ttf') format('truetype'); font-weight: 700; font-style: normal; font-display: block; }
@font-face { font-family: 'Ador Noakhali'; src: url('${prefix}/fonts/AdorNoakhali-Bold.ttf') format('truetype'); font-weight: 700; font-style: normal; font-display: block; }
@font-face { font-family: 'Kalpurush'; src: url('${prefix}/fonts/Kalpurush.ttf') format('truetype'); font-weight: normal; font-style: normal; font-display: block; }
@font-face { font-family: 'Poppins'; src: url('${prefix}/fonts/Poppins-Bold.ttf') format('truetype'); font-weight: 700; font-style: normal; font-display: block; }
`;
}

export function buildCodedSceneDocumentHtml(params: {
  codedSceneHtml: string;
  scene: MotionExplainerScene;
  width: number;
  height: number;
  theme?: MotionExplainerTheme;
  slotImages?: CodedSlotImageBinding[];
  originPrefix?: string;
  embeddedFontFacesCss?: string;
  isServerRender?: boolean;
}): string {
  const {
    codedSceneHtml,
    scene,
    width,
    height,
    slotImages = [],
    originPrefix = '',
    embeddedFontFacesCss,
    isServerRender = false,
  } = params;

  const safeOrigin = originPrefix ? originPrefix.replace(/\/+$/, '') : '';
  const cleanFragment = sanitizeCodedSceneHtml(codedSceneHtml, slotImages, safeOrigin);
  const durSec = Math.max(0.4, (Number(scene.end) || 2) - (Number(scene.start) || 0));

  const accent = scene.accentColor || '#00f5d4';
  const important = scene.importantColor || '#ffe600';
  const titleColor = scene.titleColor || '#ffffff';
  const bodyColor = scene.bodyColor || '#e2e8f0';
  const cardBg = scene.cardBgColor || '#0f172a';
  const borderColor = scene.borderColor || '#38bdf8';
  const bg1 = scene.bgColor1 || '#080e1c';
  const bg2 = scene.bgColor2 || '#101624';
  const bnFont = (scene.fontFamily || 'Anek Bangla').replace(/"/g, "'");
  const enFont = (scene.englishFontFamily || 'Poppins').replace(/"/g, "'");

  const fontFaces = embeddedFontFacesCss || buildLocalClientFontFacesCss(safeOrigin);

  const cspContent = isServerRender
    ? "default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:; script-src 'unsafe-inline';"
    : `default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src ${safeOrigin || "'self'"} https://fonts.gstatic.com data:; img-src ${safeOrigin || "'self'"} data:; script-src 'unsafe-inline';`;

  const googleFontsLink = !isServerRender
    ? `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Anek+Bangla:wght@400;600;700;800&family=Baloo+Da+2:wght@600;700;800&family=Galada&family=Hind+Siliguri:wght@400;500;600;700&family=Mina:wght@400;700&family=Noto+Sans+Bengali:wght@400;500;600;700;800&family=Noto+Serif+Bengali:wght@600;700&family=Tiro+Bangla:ital@0;1&family=JetBrains+Mono:wght@400;500;700&family=Noto+Sans+Display:wght@600;700;800&family=Poppins:wght@500;600;700;800&display=swap" />`
    : '';

  return `<!doctype html>
<html lang="bn">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=${Math.round(width)}, height=${Math.round(height)}, initial-scale=1.0" />
<meta http-equiv="Content-Security-Policy" content="${cspContent}" />
${googleFontsLink}
<style>
${fontFaces}
:root {
  --accent: ${accent};
  --important: ${important};
  --title: ${titleColor};
  --body: ${bodyColor};
  --card-bg: ${cardBg};
  --border: ${borderColor};
  --bg1: ${bg1};
  --bg2: ${bg2};
  --font-bn: "${bnFont}", "Hind Siliguri", "Noto Sans Bengali", sans-serif;
  --font-en: "${enFont}", "Poppins", sans-serif;
  --scene-dur: ${durSec.toFixed(3)}s;
  --t: 0;
}
*, *::before, *::after { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  width: ${Math.round(width)}px;
  height: ${Math.round(height)}px;
  overflow: hidden;
  background: transparent !important;
  font-family: var(--font-bn);
  color: var(--body);
  -webkit-font-smoothing: antialiased;
  user-select: none;
}
#coded-motion-root {
  position: relative;
  width: ${Math.round(width)}px;
  height: ${Math.round(height)}px;
  overflow: hidden;
  background: transparent;
  font-family: var(--font-bn);
}
#coded-motion-root img {
  max-width: 100%;
  display: block;
}
</style>
</head>
<body>
<div id="coded-motion-root">${cleanFragment}</div>
<script>
(function () {
  var lastSyncPlaying = null;
  function syncAnimations(tSec, isPlaying) {
    var safeT = Math.max(0, Number(tSec) || 0);
    document.documentElement.style.setProperty('--t', safeT.toFixed(3));
    var ms = safeT * 1000;
    if (typeof document.getAnimations === 'function') {
      var anims = document.getAnimations();
      for (var i = 0; i < anims.length; i++) {
        var a = anims[i];
        try {
          if (isPlaying) {
            if (a.playState !== 'running') a.play();
            var cur = Number(a.currentTime || 0);
            if (!Number.isFinite(cur) || Math.abs(cur - ms) > 130) {
              a.currentTime = ms;
            }
          } else {
            a.pause();
            a.currentTime = ms;
          }
        } catch (e) {}
      }
    }
    var svgs = document.querySelectorAll('svg');
    for (var j = 0; j < svgs.length; j++) {
      var s = svgs[j];
      try {
        if (typeof s.setCurrentTime === 'function') {
          s.setCurrentTime(safeT);
        }
        if (!isPlaying && typeof s.pauseAnimations === 'function') {
          s.pauseAnimations();
        } else if (isPlaying && typeof s.unpauseAnimations === 'function') {
          s.unpauseAnimations();
        }
      } catch (e) {}
    }
    lastSyncPlaying = isPlaying;
  }

  window.__syncCodedMotion = syncAnimations;
  window.__codedMotionReady = function () {
    return document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  };

  syncAnimations(0, ${isServerRender ? 'false' : 'true'});

  window.addEventListener('message', function (ev) {
    var data = ev && ev.data;
    if (!data || data.type !== 'coded_motion_sync') return;
    syncAnimations(data.t, Boolean(data.isPlaying));
  });
})();
</script>
</body>
</html>`;
}
