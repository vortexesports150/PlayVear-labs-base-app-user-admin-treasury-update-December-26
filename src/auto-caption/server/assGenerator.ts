import { WordItem, SubtitleStyle } from '../types';
import {
  splitWordsIntoLines,
  groupTopHeadlineWords,
  splitTopHeadlineIntoLines,
  groupGreenScreenWords,
} from '../utils/wordSplitter';
import { paginateWordsIntoParagraphs, estimateWordVisualWidth } from '../utils/paragraphLayout';
import { formatAssWordWithEnglishFont } from '../utils/englishFontHelper';

/**
 * Converts Hex color (#00f5d4) to ASS subtitle format (BBGGRR)
 */
export function hexToAssColor(hex: string): string {
  const clean = hex.replace('#', '').trim();
  let r = 'FF', g = 'FF', b = 'FF';
  if (clean.length === 6) {
    r = clean.slice(0, 2); g = clean.slice(2, 4); b = clean.slice(4, 6);
  } else if (clean.length === 3) {
    r = clean[0] + clean[0]; g = clean[1] + clean[1]; b = clean[2] + clean[2];
  }
  return `${b.toUpperCase()}${g.toUpperCase()}${r.toUpperCase()}`;
}

/**
 * Formats seconds into ASS timestamp: H:MM:SS.CC
 */
export function formatAssTime(seconds: number): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const hrs = Math.floor(totalMs / 3600000);
  const mins = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const centis = Math.floor((totalMs % 1000) / 10);
  return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

function escapeAssText(text: string): string {
  return (text || '')
    .replace(/\uFFFD/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .trim();
}

/**
 * Wraps a list of WordItems so no visual line overflows the horizontal PlayResX canvas
 * when \pos(x,y) is active.
 */
function wrapWordsForCanvas(words: WordItem[], maxCharsPerLine: number): WordItem[][] {
  if (!words || words.length === 0) return [];
  const initialLines = splitWordsIntoLines(words);
  const wrapped: WordItem[][] = [];

  for (const line of initialLines) {
    let currentLine: WordItem[] = [];
    let currentChars = 0;

    for (const w of line) {
      const len = (w.word || '').trim().length;
      if (currentLine.length > 0 && currentChars + 1 + len > maxCharsPerLine) {
        wrapped.push(currentLine);
        currentLine = [w];
        currentChars = len;
      } else {
        currentLine.push(w);
        currentChars += (currentLine.length > 1 ? 1 : 0) + len;
      }
    }
    if (currentLine.length > 0) {
      wrapped.push(currentLine);
    }
  }

  return wrapped;
}

/**
 * Generates ASS content matching the Studio Neon Glow & Animation:
 * - Strict non-overlapping discrete events across the entire video duration
 * - Clamped inside [0, videoDuration] so tail subtitles are never dropped past EOF
 * - Safe canvas-aware line wrapping so long Bengali words never clip off-screen
 */
export function generateAssSubtitles(
  words: WordItem[],
  style: SubtitleStyle,
  videoWidth = 1080,
  videoHeight = 1920,
  videoDuration?: number,
  overlays?: Array<{ start: number; end: number }>
): string {
  const primaryBGR = hexToAssColor(style.baseColor || '#FFFFFF');
  const activeBGR = hexToAssColor(style.activeColor || '#00F5D4');
  const outlineBGR = '05070D';
  const useMarker = Boolean(style.highlighterMarker);
  const markerHighlightBGR = hexToAssColor(
    (style.activeColor || '#00F5D4').toLowerCase() === '#ffe600' ? '#FFE600' : '#00F5D4'
  );

  const isLandscape = videoWidth > videoHeight;
  // Scale consistently relative to 1080p short-side so slider changes (18..72px) match Studio Preview 1:1
  const shortSideScale = Math.min(videoWidth, videoHeight) / 1080;
  const fontSize = Math.max(24, Math.round((Number(style.fontSize) || 42) * shortSideScale * 2.35));

  // Deduplicate accidental adjacent identical tokens within 0.3s
  const deduplicated: WordItem[] = [];
  for (let i = 0; i < words.length; i++) {
    const cur = words[i];
    const cleanWord = (cur.word || '').replace(/\uFFFD/g, '').trim();
    if (!cleanWord) continue;
    const prev = deduplicated[deduplicated.length - 1];
    if (prev && prev.word.trim() === cleanWord && Math.abs(cur.start - prev.start) < 0.3) {
      prev.end = Math.max(prev.end, cur.end);
    } else {
      deduplicated.push({ ...cur, word: cleanWord });
    }
  }

  // Sort chronologically and clamp strictly within video duration
  const maxDur = videoDuration && videoDuration > 0.5 ? videoDuration : 0;
  const normalizedWords = deduplicated
    .map((w) => {
      let s = Math.max(0, Number(w.start) || 0);
      let e = Math.max(s + 0.12, Number(w.end) || s + 0.35);
      if (maxDur > 0) {
        if (s >= maxDur - 0.08) s = Math.max(0, maxDur - 0.18);
        e = Math.min(maxDur, Math.max(s + 0.08, e));
      }
      return { ...w, start: s, end: e };
    })
    .sort((a, b) => a.start - b.start);

  for (let i = 0; i < normalizedWords.length - 1; i++) {
    if (normalizedWords[i].end > normalizedWords[i + 1].start) {
      normalizedWords[i].end = Math.max(
        normalizedWords[i].start + 0.05,
        normalizedWords[i + 1].start
      );
    }
  }

  // Strictly 3 to 4 words per line/screen for mobile punchiness
  const wordsPerScreen = Math.max(1, Math.min(4, style.wordsPerScreen || 3));
  const groups: Array<WordItem[]> = [];
  for (let i = 0; i < normalizedWords.length; i += wordsPerScreen) {
    groups.push(normalizedWords.slice(i, i + wordsPerScreen));
  }

  const posX = Math.round(videoWidth / 2);
  let defaultPosY = Math.round(videoHeight * (isLandscape ? 0.86 : 0.84));
  if (style.position === 'center') {
    // Presenter safe zone: Lower-mid (0.68) sits safely below presenter's face/mouth
    defaultPosY = Math.round(videoHeight * (isLandscape ? 0.70 : 0.68));
  } else if (style.position === 'top') {
    defaultPosY = Math.round(videoHeight * (isLandscape ? 0.14 : 0.14));
  }

  const defaultAlignment = style.position === 'top' ? 8 : 2;
  // Dynamically fit line width to the user's chosen fontSize so larger fonts wrap cleanly inside 90% of videoWidth
  const maxCharsPerLine = Math.max(6, Math.floor((videoWidth * 0.86) / Math.max(20, fontSize * 0.56)));

  const glowMode = style.glowEffect || 'neon';
  const activeScale = style.highlightStyle === 'pop' ? '112' : style.highlightStyle === 'pill' ? '106' : '100';

  let events = '';

  groups.forEach((group, gIdx) => {
    if (group.length === 0) return;
    const lines = wrapWordsForCanvas(group, maxCharsPerLine);

    group.forEach((currentActiveWord, wIdx) => {
      const startSec = currentActiveWord.start;
      let endSec: number;

      if (wIdx < group.length - 1) {
        // Stay active cleanly until the next word in this screen group begins (capped for very long pauses)
        const nextWordStart = group[wIdx + 1].start;
        endSec = Math.max(currentActiveWord.end, Math.min(nextWordStart, currentActiveWord.end + 1.2));
        if (nextWordStart > endSec && nextWordStart - endSec < 0.8) {
          endSec = nextWordStart;
        }
      } else {
        const nextGroupStart = groups[gIdx + 1]?.[0]?.start;
        const holdEnd = currentActiveWord.end + 0.4;
        if (nextGroupStart !== undefined && nextGroupStart < holdEnd) {
          endSec = nextGroupStart;
        } else {
          endSec = holdEnd;
        }
      }

      if (maxDur > 0) {
        endSec = Math.min(maxDur, endSec);
      }
      if (endSec <= startSec) {
        endSec = maxDur > 0 ? Math.min(maxDur, startSec + 0.1) : startSec + 0.12;
      }
      if (endSec <= startSec) return;

      const start = formatAssTime(startSec);
      const end = formatAssTime(endSec);

      // Presenter & Overlay docking check:
      // If an overlay is active during this phrase, dock firmly to bottom_safe and keep font clean
      const hasActiveOverlay = Array.isArray(overlays) && overlays.some(
        (ov) => startSec < ov.end && endSec > ov.start
      );
      const curPosY = hasActiveOverlay
        ? Math.round(videoHeight * (isLandscape ? 0.88 : 0.86))
        : defaultPosY;
      const curAlignment = hasActiveOverlay ? 2 : defaultAlignment;
      const curPosTag = `{\\an${curAlignment}\\pos(${posX},${curPosY})}`;
      const curFontSize = hasActiveOverlay ? Math.round(fontSize * 0.82) : fontSize;

      const dialogueLine = lines
        .map((lw) =>
          lw
            .map((w) => {
              const cleanText = formatAssWordWithEnglishFont(w.word, style.fontFamily, escapeAssText);
              if (w.id === currentActiveWord.id) {
                if (useMarker) {
                  const markerScale = style.highlightStyle === 'pop' ? '114' : '108';
                  return `{\\fs${curFontSize}\\1c&H${activeBGR}&\\3c&H${outlineBGR}&\\4c&H${markerHighlightBGR}&\\bord7\\shad5\\xshad0\\yshad2\\blur3\\fscx${markerScale}\\fscy${markerScale}}${cleanText}{\\rDefault}`;
                }
                if (glowMode === 'neon') {
                  return `{\\fs${curFontSize}\\1c&H${activeBGR}&\\3c&H${outlineBGR}&\\bord6\\4c&H${activeBGR}&\\shad3\\xshad0\\yshad0\\blur8\\fscx${activeScale}\\fscy${activeScale}}${cleanText}{\\rDefault}`;
                } else if (glowMode === 'stroke') {
                  return `{\\fs${curFontSize}\\1c&H${activeBGR}&\\3c&H${outlineBGR}&\\bord7\\shad0\\fscx${activeScale}\\fscy${activeScale}}${cleanText}{\\rDefault}`;
                } else if (glowMode === 'shadow') {
                  return `{\\fs${curFontSize}\\1c&H${activeBGR}&\\3c&H${outlineBGR}&\\bord4\\shad5\\fscx${activeScale}\\fscy${activeScale}}${cleanText}{\\rDefault}`;
                }
                return `{\\fs${curFontSize}\\1c&H${activeBGR}&\\3c&H${outlineBGR}&\\bord3\\shad1\\fscx${activeScale}\\fscy${activeScale}}${cleanText}{\\rDefault}`;
              } else {
                const inactiveBord = glowMode === 'clean' ? 3 : glowMode === 'stroke' ? 7 : 5;
                const inactiveShad = glowMode === 'stroke' ? 0 : glowMode === 'shadow' ? 4 : 2;
                return `{\\fs${curFontSize}\\1c&H${primaryBGR}&\\3c&H${outlineBGR}&\\bord${inactiveBord}\\shad${inactiveShad}\\fscx100\\fscy100}${cleanText}`;
              }
            })
            .join(' ')
        )
        .join('\\N');

      events += `Dialogue: 0,${start},${end},Default,,0,0,0,,${curPosTag}${dialogueLine}\n`;
    });
  });

  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${videoWidth}
PlayResY: ${videoHeight}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${style.fontFamily},${fontSize},&H00${primaryBGR},&H00${activeBGR},&H00${outlineBGR},&H90000000,1,0,0,0,100,100,0,0,1,5,2,${defaultAlignment},40,40,40,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events}`;
}

/**
 * Generates ASS subtitles for Paragraph / Typewriter Flow mode:
 * - Renders inside the bottom 30% text zone across 9:16, 16:9, and 1:1
 * - Words appear sequentially by timestamp, wrapping line-by-line top-down
 * - Automatically erases & resets to Line 1 when the bottom-30% box fills up
 * - Supports full Font, Active/Base Color, Glow/Outline, Font Size, Fade vs Typewriter, and Left vs Center alignment
 */
export function generateParagraphAssSubtitles(
  words: WordItem[],
  style: SubtitleStyle,
  videoWidth = 1080,
  videoHeight = 1920,
  videoDuration?: number
): string {
  const primaryBGR = hexToAssColor(style.baseColor || '#FFFFFF');
  const activeBGR = hexToAssColor(style.activeColor || '#00F5D4');
  const outlineBGR = '05070D';

  const { geom, pages } = paginateWordsIntoParagraphs(
    words,
    videoWidth,
    videoHeight,
    style.fontSize,
    videoDuration
  );
  const fontSize = geom.fontSize;
  const glowMode = style.glowEffect || 'neon';
  const revealStyle = style.paragraphReveal || 'fade';
  const align = style.paragraphAlign === 'left' ? 'left' : 'center';
  const useBackdrop = Boolean(style.paragraphBackdrop);

  const alignment = align === 'center' ? 8 : 7;
  const anchorX = align === 'center' ? Math.round(videoWidth / 2) : geom.boxX;
  const anchorY = geom.boxY;
  const posTag = `{\\an${alignment}\\pos(${anchorX},${anchorY})}`;

  const inactiveBord = glowMode === 'clean' ? 2 : glowMode === 'stroke' ? 6 : 4;
  const inactiveShad = glowMode === 'stroke' ? 0 : glowMode === 'shadow' ? 4 : 2;
  const maxDur = videoDuration && videoDuration > 0.5 ? videoDuration : 0;

  let events = '';

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const page = pages[pIdx];
    if (page.flatWords.length === 0) continue;

    // Optional soft dark backdrop spanning the bottom 30% zone behind this paragraph page
    if (useBackdrop) {
      const pStart = formatAssTime(page.start);
      const pEnd = formatAssTime(page.end);
      const topY = Math.max(0, geom.zoneTopY);
      events += `Dialogue: 0,${pStart},${pEnd},ParaBox,,0,0,0,,{\\an7\\pos(0,0)\\1c&H140B07&\\1a&H58&\\bord0\\shad0\\fad(80,110)\\p1}m 0 ${topY} l ${videoWidth} ${topY} l ${videoWidth} ${videoHeight} l 0 ${videoHeight}{\\p0}\n`;
    }

    // Build global word-index lookup inside this page
    const idToPageIdx = new Map<string, number>();
    page.flatWords.forEach((w, idx) => idToPageIdx.set(w.id, idx));

    for (let stepIdx = 0; stepIdx < page.flatWords.length; stepIdx++) {
      const curWord = page.flatWords[stepIdx];
      const isLastOnPage = stepIdx === page.flatWords.length - 1;
      const startSec = curWord.start;
      let endSec = isLastOnPage
        ? page.end
        : page.flatWords[stepIdx + 1].start;

      if (!isLastOnPage && endSec <= startSec) {
        endSec = startSec + 0.08;
      }
      if (maxDur > 0) {
        endSec = Math.min(maxDur, endSec);
      }
      if (endSec <= startSec) continue;

      const start = formatAssTime(startSec);
      const end = formatAssTime(endSec);
      const fadeMs = Math.max(70, Math.min(180, Math.round((endSec - startSec) * 650)));
      const fadeEndTag = isLastOnPage ? `{\\fad(0,110)}` : '';

      // Keep lines visible once at least one word in that line has appeared;
      // in Fade + Center mode keep future words on already-visible lines invisible so alignment never jitters.
      const keepFixedCenterWidth = align === 'center' && revealStyle === 'fade';
      const visibleLines = page.lines.filter((line) =>
        line.some((w) => (idToPageIdx.get(w.id) ?? 9999) <= stepIdx)
      );

      const lineStrings = visibleLines.map((line) => {
        const parts: string[] = [];
        for (const w of line) {
          const wPageIdx = idToPageIdx.get(w.id) ?? 9999;
          const cleanText = formatAssWordWithEnglishFont(w.word, style.fontFamily, escapeAssText);

          if (wPageIdx < stepIdx) {
            // Already spoken word on this paragraph page
            parts.push(
              `{\\fs${fontSize}\\1c&H${primaryBGR}&\\3c&H${outlineBGR}&\\1a&H00&\\3a&H00&\\4a&H00&\\bord${inactiveBord}\\shad${inactiveShad}\\blur0}${cleanText}`
            );
          } else if (wPageIdx === stepIdx) {
            // Currently active word being written/faded in
            let activeStyleTag = `\\fs${fontSize}\\1c&H${activeBGR}&\\3c&H${outlineBGR}&\\bord3\\shad1`;
            if (glowMode === 'neon') {
              activeStyleTag = `\\fs${fontSize}\\1c&H${activeBGR}&\\3c&H${outlineBGR}&\\bord5\\4c&H${activeBGR}&\\shad3\\xshad0\\yshad0\\blur8`;
            } else if (glowMode === 'stroke') {
              activeStyleTag = `\\fs${fontSize}\\1c&H${activeBGR}&\\3c&H${outlineBGR}&\\bord6\\shad0`;
            } else if (glowMode === 'shadow') {
              activeStyleTag = `\\fs${fontSize}\\1c&H${activeBGR}&\\3c&H${outlineBGR}&\\bord4\\shad5`;
            }

            if (revealStyle === 'fade') {
              parts.push(
                `{${activeStyleTag}\\1a&HFF&\\3a&HFF&\\4a&HFF&\\t(0,${fadeMs},\\1a&H00&\\3a&H00&\\4a&H00&)}${cleanText}`
              );
            } else {
              parts.push(
                `{${activeStyleTag}\\1a&H00&\\3a&H00&\\4a&H00&}${cleanText}{\\fs${fontSize}\\1c&H${activeBGR}&\\bord1\\shad0\\blur0}|`
              );
            }
          } else if (keepFixedCenterWidth) {
            // Invisible placeholder for un-spoken future word on this line to lock Center alignment
            parts.push(
              `{\\fs${fontSize}\\1a&HFF&\\3a&HFF&\\4a&HFF&\\bord${inactiveBord}\\shad${inactiveShad}}${cleanText}`
            );
          }
        }
        return parts.join(' ');
      });

      const dialogueText = lineStrings.filter(Boolean).join('\\N');
      if (!dialogueText) continue;

      events += `Dialogue: 1,${start},${end},ParaText,,0,0,0,,${posTag}${fadeEndTag}${dialogueText}\n`;
    }
  }

  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${videoWidth}
PlayResY: ${videoHeight}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: ParaText,${style.fontFamily},${fontSize},&H00${primaryBGR},&H00${activeBGR},&H00${outlineBGR},&H90000000,1,0,0,0,100,100,0,0,1,${inactiveBord},${inactiveShad},${alignment},40,40,40,1
Style: ParaBox,Arial,20,&H00000000,&H00000000,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events}`;
}

function darkenHexFor3d(hex: string, factor: number): string {
  const clean = (hex || '#ffffff').replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0').slice(0, 6);
  const r = Math.max(0, Math.min(255, Math.round(parseInt(full.slice(0, 2), 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(full.slice(2, 4), 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(full.slice(4, 6), 16) * factor)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function get3dExtrudeColorsBGR(hex: string, shadeFactor: number): string {
  const clean = (hex.replace('#', '') + '000000').slice(0, 6);
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  const isDark = r < 40 && g < 40 && b < 40;
  if (isDark) {
    const lift = Math.max(0.18, Math.min(0.85, shadeFactor));
    return hexToAssColor(darkenHexFor3d('#7A889B', lift));
  }
  return hexToAssColor(darkenHexFor3d(hex, shadeFactor));
}

/**
 * Generates ASS subtitles for Top Headline mode (1 Month Access Pass):
 * - Positioned firmly at the top of the screen across 9:16, 16:9, and 1:1
 * - Default logical fontSize 60 (bold headline scale) with horizontal fit safety
 * - Guarantees minimum 3 words per horizontal line (merges short trailing fragments)
 * - Supports independent Text Color, Outline Color/Width (px), Glow Color/Size (px), and optional PowerPoint 3D View extrusion
 */
export function generateTopHeadlineAssSubtitles(
  words: WordItem[],
  style: SubtitleStyle,
  videoWidth = 1080,
  videoHeight = 1920,
  videoDuration?: number
): string {
  const textHex = style.baseColor || '#FFFFFF';
  const textBGR = hexToAssColor(textHex);
  const outlineBGR = hexToAssColor(style.outlineColor || '#05070D');
  const glowBGR = hexToAssColor(style.glowColor || '#00F5D4');

  const isLandscape = videoWidth > videoHeight;
  const shortSideScale = Math.min(videoWidth, videoHeight) / 1080;
  const sliderSize = Math.max(18, Math.min(88, Number(style.fontSize) || 60));
  const baseFontSize = Math.max(28, Math.round(sliderSize * shortSideScale * 2.45));

  const outlinePx = Math.max(0, Math.min(20, Number(style.outlineWidth ?? 5)));
  const glowPx = Math.max(0, Math.min(40, Number(style.glowSize ?? 14)));
  const is3d = Boolean(style.topHeadline3d);

  const deduplicated: WordItem[] = [];
  for (let i = 0; i < words.length; i++) {
    const cur = words[i];
    const cleanWord = (cur.word || '').replace(/\uFFFD/g, '').trim();
    if (!cleanWord) continue;
    const prev = deduplicated[deduplicated.length - 1];
    if (prev && prev.word.trim() === cleanWord && Math.abs(cur.start - prev.start) < 0.3) {
      prev.end = Math.max(prev.end, cur.end);
    } else {
      deduplicated.push({ ...cur, word: cleanWord });
    }
  }

  const maxDur = videoDuration && videoDuration > 0.5 ? videoDuration : 0;
  const normalizedWords = deduplicated
    .map((w) => {
      let s = Math.max(0, Number(w.start) || 0);
      let e = Math.max(s + 0.12, Number(w.end) || s + 0.35);
      if (maxDur > 0) {
        if (s >= maxDur - 0.08) s = Math.max(0, maxDur - 0.18);
        e = Math.min(maxDur, Math.max(s + 0.08, e));
      }
      return { ...w, start: s, end: e };
    })
    .sort((a, b) => a.start - b.start);

  for (let i = 0; i < normalizedWords.length - 1; i++) {
    if (normalizedWords[i].end > normalizedWords[i + 1].start) {
      normalizedWords[i].end = Math.max(
        normalizedWords[i].start + 0.05,
        normalizedWords[i + 1].start
      );
    }
  }

  const wordsPerScreen = Math.max(3, Math.min(6, Math.round(style.wordsPerScreen || 3)));
  const groups = groupTopHeadlineWords(normalizedWords, wordsPerScreen);

  const posX = Math.round(videoWidth / 2);
  const posY = Math.round(videoHeight * (isLandscape ? 0.08 : 0.075));
  const tiltTag = is3d ? `\\org(${posX},${posY})\\frx14\\fry-6` : '';
  const posTag = `{\\an8\\pos(${posX},${posY})${tiltTag}}`;

  const strokeWidth = outlinePx === 0 ? 0 : Math.max(1, Math.round(outlinePx * 1.35 * shortSideScale));
  const textShadow = outlinePx === 0 || is3d ? 0 : 2;
  const glowBorder = glowPx === 0 ? 0 : Math.max(2, Math.round((outlinePx * 1.2 + glowPx * 0.8) * shortSideScale));
  const glowBlurBase = glowPx === 0 ? 0 : Math.max(2, Math.round(glowPx * 0.9 * shortSideScale));

  let events = '';

  groups.forEach((group, gIdx) => {
    if (group.length === 0) return;
    const lines = splitTopHeadlineIntoLines(group);

    // Ensure every 3+ word line fits cleanly inside 90% width without orphan wrapping
    let maxEstWidth = 0;
    for (const lw of lines) {
      const spaceW = baseFontSize * 0.32 * Math.max(0, lw.length - 1);
      const lineW = lw.reduce((acc, w) => acc + estimateWordVisualWidth(w.word, baseFontSize), 0) + spaceW;
      if (lineW > maxEstWidth) maxEstWidth = lineW;
    }
    const maxAllowedW = videoWidth * 0.90;
    const lineFontSize =
      maxEstWidth > maxAllowedW && maxEstWidth > 0
        ? Math.max(24, Math.round(baseFontSize * (maxAllowedW / maxEstWidth)))
        : baseFontSize;

    const maxExtrudeDx = is3d ? Math.max(7, Math.round(lineFontSize * 0.105)) : 0;
    const maxExtrudeDy = is3d ? Math.max(9, Math.round(lineFontSize * 0.13)) : 0;
    const extrudeSlices = is3d
      ? Math.max(6, Math.min(12, Math.round(Math.max(maxExtrudeDx, maxExtrudeDy) / 1.75)))
      : 0;
    const extrudeSliceBord = strokeWidth > 0 ? Math.max(1, Math.round(strokeWidth * 0.94)) : 0;
    const extrudeBackBord = strokeWidth + Math.max(2, Math.round(2.5 * shortSideScale));

    group.forEach((currentActiveWord, wIdx) => {
      const startSec = currentActiveWord.start;
      let endSec: number;

      if (wIdx < group.length - 1) {
        const nextWordStart = group[wIdx + 1].start;
        endSec = Math.max(currentActiveWord.end, Math.min(nextWordStart, currentActiveWord.end + 1.2));
        if (nextWordStart > endSec && nextWordStart - endSec < 0.8) {
          endSec = nextWordStart;
        }
      } else {
        const nextGroupStart = groups[gIdx + 1]?.[0]?.start;
        const holdEnd = currentActiveWord.end + 0.4;
        if (nextGroupStart !== undefined && nextGroupStart < holdEnd) {
          endSec = nextGroupStart;
        } else {
          endSec = holdEnd;
        }
      }

      if (maxDur > 0) endSec = Math.min(maxDur, endSec);
      if (endSec <= startSec) {
        endSec = maxDur > 0 ? Math.min(maxDur, startSec + 0.1) : startSec + 0.12;
      }
      if (endSec <= startSec) return;

      const start = formatAssTime(startSec);
      const end = formatAssTime(endSec);

      // Layer 0: Soft glowing halo in user's chosen Glow Color & Glow Size (when glowPx > 0)
      if (glowPx > 0) {
        const glowOffsetX = is3d ? maxExtrudeDx : 0;
        const glowOffsetY = is3d ? maxExtrudeDy : 0;
        const glowPosTag = `{\\an8\\pos(${posX + glowOffsetX},${posY + glowOffsetY})${tiltTag}}`;
        const glowLine = lines
          .map((lw) =>
            lw
              .map((w) => {
                const cleanText = formatAssWordWithEnglishFont(w.word, style.fontFamily, escapeAssText);
                const isAct = w.id === currentActiveWord.id;
                const scale = isAct ? '106' : '100';
                const gAlpha = isAct ? '38' : '6E';
                const gBlur = isAct ? Math.round(glowBlurBase * 1.25) : glowBlurBase;
                const gBord = isAct ? glowBorder + Math.max(2, Math.round(glowPx * 0.22)) : glowBorder;
                return `{\\fs${lineFontSize}\\1c&H${glowBGR}&\\3c&H${glowBGR}&\\4c&H${glowBGR}&\\1a&HB4&\\3a&H${gAlpha}&\\4a&H${gAlpha}&\\bord${gBord}\\shad0\\blur${gBlur}\\fscx${scale}\\fscy${scale}}${cleanText}`;
              })
              .join(' ')
          )
          .join('\\N');
        events += `Dialogue: 0,${start},${end},HeadlineGlow,,0,0,0,,${glowPosTag}${glowLine}\n`;
      }

      // Layers 1..(extrudeSlices+1): Dense shaded 3D depth extrusion + dark outer back contour
      if (is3d) {
        const backRimDx = maxExtrudeDx + Math.max(2, Math.round(2.5 * shortSideScale));
        const backRimDy = maxExtrudeDy + Math.max(2, Math.round(3.0 * shortSideScale));
        const backRimPosTag = `{\\an8\\pos(${posX + backRimDx},${posY + backRimDy})${tiltTag}}`;
        const backRimLine = lines
          .map((lw) =>
            lw
              .map((w) => {
                const cleanText = formatAssWordWithEnglishFont(w.word, style.fontFamily, escapeAssText);
                const isAct = w.id === currentActiveWord.id;
                const scale = isAct ? '106' : '100';
                return `{\\fs${lineFontSize}\\1c&H${outlineBGR}&\\3c&H${outlineBGR}&\\4c&H${outlineBGR}&\\1a&H00&\\3a&H00&\\4a&H00&\\bord${extrudeBackBord}\\shad0\\blur1\\fscx${scale}\\fscy${scale}}${cleanText}`;
              })
              .join(' ')
          )
          .join('\\N');
        events += `Dialogue: 1,${start},${end},HeadlineText,,0,0,0,,${backRimPosTag}${backRimLine}\n`;

        for (let step = extrudeSlices; step >= 1; step--) {
          const t = step / extrudeSlices;
          const dx = Math.max(1, Math.round(t * maxExtrudeDx));
          const dy = Math.max(1, Math.round(t * maxExtrudeDy));
          const layerNum = 2 + (extrudeSlices - step);
          const shadeFactor = 0.72 - t * 0.48;
          const depthFillBGR = get3dExtrudeColorsBGR(textHex, shadeFactor);
          const extrudePosTag = `{\\an8\\pos(${posX + dx},${posY + dy})${tiltTag}}`;
          const extrudeLine = lines
            .map((lw) =>
              lw
                .map((w) => {
                  const cleanText = formatAssWordWithEnglishFont(w.word, style.fontFamily, escapeAssText);
                  const isAct = w.id === currentActiveWord.id;
                  const scale = isAct ? '106' : '100';
                  return `{\\fs${lineFontSize}\\1c&H${depthFillBGR}&\\3c&H${depthFillBGR}&\\4c&H${outlineBGR}&\\1a&H00&\\3a&H00&\\4a&H00&\\bord${extrudeSliceBord}\\shad0\\blur0\\fscx${scale}\\fscy${scale}}${cleanText}`;
                })
                .join(' ')
            )
            .join('\\N');
          events += `Dialogue: ${layerNum},${start},${end},HeadlineText,,0,0,0,,${extrudePosTag}${extrudeLine}\n`;
        }
      }

      // Front Face: Crisp solid Text Color with user Outline
      const frontLayer = is3d ? 2 + extrudeSlices : 1;
      const textLine = lines
        .map((lw) =>
          lw
            .map((w) => {
              const cleanText = formatAssWordWithEnglishFont(w.word, style.fontFamily, escapeAssText);
              const isAct = w.id === currentActiveWord.id;
              const scale = isAct ? '106' : '100';
              return `{\\fs${lineFontSize}\\1c&H${textBGR}&\\3c&H${outlineBGR}&\\4c&H${outlineBGR}&\\1a&H00&\\3a&H00&\\4a&H40&\\bord${strokeWidth}\\shad${textShadow}\\xshad0\\yshad${textShadow}\\blur0\\fscx${scale}\\fscy${scale}}${cleanText}`;
            })
            .join(' ')
        )
        .join('\\N');

      events += `Dialogue: ${frontLayer},${start},${end},HeadlineText,,0,0,0,,${posTag}${textLine}\n`;
    });
  });

  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${videoWidth}
PlayResY: ${videoHeight}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: HeadlineText,${style.fontFamily},${baseFontSize},&H00${textBGR},&H00${textBGR},&H00${outlineBGR},&H80${outlineBGR},1,0,0,0,100,100,0,0,1,${strokeWidth},${textShadow},8,40,40,40,1
Style: HeadlineGlow,${style.fontFamily},${baseFontSize},&H80${glowBGR},&H80${glowBGR},&H60${glowBGR},&H80${glowBGR},1,0,0,0,100,100,0,0,1,${glowBorder},0,8,40,40,40,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events}`;
}

function gsToAssAlphaHex(alphaByte: number): string {
  const clamped = Math.max(0, Math.min(255, Math.round(alphaByte)));
  return clamped.toString(16).toUpperCase().padStart(2, '0');
}

function gsLerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

function gsBuildWavePulseTags(
  durationMs: number,
  halfPeriodMs: number,
  phaseOffsetMs: number,
  formatAtWave: (wave01: number) => string
): string {
  const hp = Math.max(120, Math.round(halfPeriodMs));
  const fullPeriod = hp * 2;
  const evalWave = (absMs: number): number => {
    const pos = ((absMs % fullPeriod) + fullPeriod) % fullPeriod;
    return pos <= hp ? pos / hp : 2 - pos / hp;
  };

  let tags = formatAtWave(evalWave(phaseOffsetMs));
  const dur = Math.max(60, Math.round(durationMs));
  let curRel = 0;

  while (curRel < dur) {
    const curAbs = phaseOffsetMs + curRel;
    const nextBoundaryAbs = (Math.floor(curAbs / hp) + 1) * hp;
    let nextRel = Math.min(dur, nextBoundaryAbs - phaseOffsetMs);
    if (nextRel <= curRel) {
      nextRel = Math.min(dur, curRel + hp);
    }
    const targetWave = evalWave(phaseOffsetMs + nextRel);
    tags += `\\t(${curRel},${nextRel},${formatAtWave(targetWave)})`;
    curRel = nextRel;
  }

  return tags;
}

/**
 * Generates ASS subtitles for Green Screen Behind-Person 3D Mode:
 * - Drawn onto the custom studio backdrop BEFORE chroma-keyed presenter overlay
 * - Big words -> 2 words/screen; Short words -> 3 words/screen
 * - Minimum 80px bold heavy typography with 4-layer 3D perspective extrusion
 * - Professional volumetric breathing halo & electric rim lighting animation
 */
export function generateGreenScreenAssSubtitles(
  words: WordItem[],
  style: SubtitleStyle,
  videoWidth = 1080,
  videoHeight = 1920,
  videoDuration?: number
): string {
  const textHex = style.baseColor || '#FFFFFF';
  const activeHex = style.activeColor || '#FFE600';
  const outlineHex = style.outlineColor || '#05070D';
  const glowHex = style.glowColor || '#00F5D4';

  const textBGR = hexToAssColor(textHex);
  const activeBGR = hexToAssColor(activeHex);
  const outlineBGR = hexToAssColor(outlineHex);
  const glowBGR = hexToAssColor(glowHex);

  const shortSideScale = Math.min(videoWidth, videoHeight) / 1080;
  const sliderSize = Math.max(80, Math.min(130, Number(style.fontSize) || 88));
  const baseFontSize = Math.max(80, Math.round(sliderSize * shortSideScale * 2.15));

  const outlinePx = Math.max(2, Math.min(18, Number(style.outlineWidth ?? 6)));
  const glowPx = Math.max(6, Math.min(36, Number(style.glowSize ?? 18)));
  const strokeWidth = Math.max(3, Math.round(outlinePx * 1.35 * shortSideScale));

  const deduplicated: WordItem[] = [];
  for (let i = 0; i < words.length; i++) {
    const cur = words[i];
    const cleanWord = (cur.word || '').replace(/\uFFFD/g, '').trim();
    if (!cleanWord) continue;
    const prev = deduplicated[deduplicated.length - 1];
    if (prev && prev.word.trim() === cleanWord && Math.abs(cur.start - prev.start) < 0.3) {
      prev.end = Math.max(prev.end, cur.end);
    } else {
      deduplicated.push({ ...cur, word: cleanWord });
    }
  }

  const maxDur = videoDuration && videoDuration > 0.5 ? videoDuration : 0;
  const normalizedWords = deduplicated
    .map((w) => {
      let s = Math.max(0, Number(w.start) || 0);
      let e = Math.max(s + 0.12, Number(w.end) || s + 0.35);
      if (maxDur > 0) {
        if (s >= maxDur - 0.08) s = Math.max(0, maxDur - 0.18);
        e = Math.min(maxDur, Math.max(s + 0.08, e));
      }
      return { ...w, start: s, end: e };
    })
    .sort((a, b) => a.start - b.start);

  for (let i = 0; i < normalizedWords.length - 1; i++) {
    if (normalizedWords[i].end > normalizedWords[i + 1].start) {
      normalizedWords[i].end = Math.max(
        normalizedWords[i].start + 0.05,
        normalizedWords[i + 1].start
      );
    }
  }

  const groups = groupGreenScreenWords(normalizedWords);
  const defaultYPct = style.animationMode === 'text_3d' ? 68 : 36;
  const yPct = Math.max(14, Math.min(86, Number(style.greenScreenYPercent ?? defaultYPct)));
  const xPct = Math.max(10, Math.min(90, Number(style.greenScreenTextXPercent ?? 50)));
  const posX = Math.round(videoWidth * (xPct / 100));
  const posY = Math.round(videoHeight * (yPct / 100));
  const tiltTag = `\\org(${posX},${posY})\\frx14\\fry-7`;

  const wideBordMin = strokeWidth + Math.max(6, Math.round(glowPx * 0.5 * shortSideScale));
  const wideBordMax = wideBordMin + Math.max(4, Math.round(glowPx * 0.35 * shortSideScale));
  const wideBlurMin = Math.max(7, Math.round(glowPx * 0.68 * shortSideScale));
  const wideBlurMax = wideBlurMin + Math.max(5, Math.round(glowPx * 0.42 * shortSideScale));

  const tightBordMin = strokeWidth + Math.max(2, Math.round(glowPx * 0.24 * shortSideScale));
  const tightBordMax = tightBordMin + Math.max(2, Math.round(glowPx * 0.18 * shortSideScale));
  const tightBlurMin = Math.max(3, Math.round(glowPx * 0.34 * shortSideScale));
  const tightBlurMax = tightBlurMin + Math.max(2, Math.round(glowPx * 0.2 * shortSideScale));

  let events = '';

  groups.forEach((group, gIdx) => {
    if (group.length === 0) return;

    const maxAllowedW = videoWidth * 0.92;
    const singleSpaceW = baseFontSize * 0.3 * Math.max(0, group.length - 1);
    const singleLineEstW =
      group.reduce((acc, w) => acc + estimateWordVisualWidth(w.word, baseFontSize), 0) +
      singleSpaceW;

    const lines: WordItem[][] =
      group.length >= 2 && singleLineEstW > maxAllowedW
        ? group.length === 2
          ? [[group[0]], [group[1]]]
          : [group.slice(0, 2), group.slice(2)]
        : [group];

    let maxEstWidth = 0;
    for (const lw of lines) {
      const spaceW = baseFontSize * 0.3 * Math.max(0, lw.length - 1);
      const lineW =
        lw.reduce((acc, w) => acc + estimateWordVisualWidth(w.word, baseFontSize), 0) + spaceW;
      if (lineW > maxEstWidth) maxEstWidth = lineW;
    }

    const lineFontSize =
      maxEstWidth > maxAllowedW && maxEstWidth > 0
        ? Math.max(Math.round(72 * shortSideScale), Math.round(baseFontSize * (maxAllowedW / maxEstWidth)))
        : baseFontSize;

    const maxExtrudeDx = Math.max(9, Math.round(lineFontSize * 0.105));
    const maxExtrudeDy = Math.max(11, Math.round(lineFontSize * 0.13));
    const extrudeSlices = Math.max(7, Math.min(13, Math.round(Math.max(maxExtrudeDx, maxExtrudeDy) / 1.75)));
    const extrudeSliceBord = Math.max(2, Math.round(strokeWidth * 0.94));
    const extrudeBackBord = strokeWidth + Math.max(2, Math.round(2.8 * shortSideScale));

    const groupStartSec = group[0].start;

    group.forEach((currentActiveWord, wIdx) => {
      const startSec = currentActiveWord.start;
      let endSec: number;

      if (wIdx < group.length - 1) {
        const nextWordStart = group[wIdx + 1].start;
        endSec = Math.max(currentActiveWord.end, Math.min(nextWordStart, currentActiveWord.end + 1.2));
        if (nextWordStart > endSec && nextWordStart - endSec < 0.8) {
          endSec = nextWordStart;
        }
      } else {
        const nextGroupStart = groups[gIdx + 1]?.[0]?.start;
        const holdEnd = currentActiveWord.end + 0.42;
        if (nextGroupStart !== undefined && nextGroupStart < holdEnd) {
          endSec = nextGroupStart;
        } else {
          endSec = holdEnd;
        }
      }

      if (maxDur > 0) endSec = Math.min(maxDur, endSec);
      if (endSec <= startSec) {
        endSec = maxDur > 0 ? Math.min(maxDur, startSec + 0.1) : startSec + 0.12;
      }
      if (endSec <= startSec) return;

      const start = formatAssTime(startSec);
      const end = formatAssTime(endSec);
      const sliceDurMs = Math.max(80, Math.round((endSec - startSec) * 1000));
      const slicePhaseMs = Math.max(0, Math.round((startSec - groupStartSec) * 1000));
      const isInSlice = wIdx === 0;
      const isOutSlice = wIdx === group.length - 1;

      const inMs = Math.min(180, Math.max(80, Math.round(sliceDurMs * 0.45)));
      const inHalfMs = Math.max(45, Math.round(inMs * 0.55));
      const popInTag = isInSlice
        ? `\\fscx76\\fscy76\\t(0,${inHalfMs},\\fscx108\\fscy108)\\t(${inHalfMs},${inMs},\\fscx100\\fscy100)`
        : '';
      const fadIn = isInSlice ? Math.min(75, Math.round(sliceDurMs * 0.22)) : 0;
      const fadOut = isOutSlice ? Math.min(60, Math.round(sliceDurMs * 0.2)) : 0;
      const fadeTag = fadIn > 0 || fadOut > 0 ? `\\fad(${fadIn},${fadOut})` : '';

      const widePulseTags = gsBuildWavePulseTags(sliceDurMs, 340, slicePhaseMs, (w) => {
        const a = gsToAssAlphaHex(gsLerpNum(0xA4, 0x42, w));
        const b = Math.round(gsLerpNum(wideBordMin, wideBordMax, w));
        const bl = Math.round(gsLerpNum(wideBlurMin, wideBlurMax, w));
        return `\\3a&H${a}&\\bord${b}\\blur${bl}`;
      });
      const tightPulseTags = gsBuildWavePulseTags(sliceDurMs, 340, slicePhaseMs + 60, (w) => {
        const a = gsToAssAlphaHex(gsLerpNum(0x7C, 0x24, w));
        const b = Math.round(gsLerpNum(tightBordMin, tightBordMax, w));
        const bl = Math.round(gsLerpNum(tightBlurMin, tightBlurMax, w));
        return `\\3a&H${a}&\\bord${b}\\blur${bl}`;
      });

      // Layer 0 & Layer 1: Volumetric Breathing & Electric Rim Animated Lighting
      const buildLightingStr = (pulseTags: string, isOuter: boolean) => {
        const innerTextAlpha = isOuter ? 'C4' : '96';
        return lines
          .map((lw) =>
            lw
              .map((w) => {
                const cleanText = formatAssWordWithEnglishFont(w.word, style.fontFamily, escapeAssText);
                const isAct = w.id === currentActiveWord.id;
                const wordGlow = isAct ? activeBGR : glowBGR;
                const scaleTag = !isInSlice ? (isAct ? '\\fscx106\\fscy106' : '\\fscx100\\fscy100') : '';
                return `{\\fs${lineFontSize}\\1c&H${wordGlow}&\\3c&H${wordGlow}&\\4c&H${wordGlow}&\\1a&H${innerTextAlpha}&\\4a&H88&\\shad0${pulseTags}${scaleTag}}${cleanText}`;
              })
              .join(' ')
          )
          .join('\\N');
      };

      events += `Dialogue: 0,${start},${end},GsGlow,,0,0,0,,{\\an5\\pos(${posX + maxExtrudeDx},${posY + maxExtrudeDy})${tiltTag}${fadeTag}${popInTag}}${buildLightingStr(widePulseTags, true)}\n`;
      events += `Dialogue: 1,${start},${end},GsGlow,,0,0,0,,{\\an5\\pos(${posX},${posY})${tiltTag}${fadeTag}${popInTag}}${buildLightingStr(tightPulseTags, false)}\n`;

      // Layer 2: Crisp dark back rim framing the deepest edge of the 3D extrusion block
      const backRimDx = maxExtrudeDx + Math.max(2, Math.round(2.5 * shortSideScale));
      const backRimDy = maxExtrudeDy + Math.max(2, Math.round(3.0 * shortSideScale));
      const backRimPosTag = `{\\an5\\pos(${posX + backRimDx},${posY + backRimDy})${tiltTag}${fadeTag}${popInTag}}`;
      const backRimLine = lines
        .map((lw) =>
          lw
            .map((w) => {
              const cleanText = formatAssWordWithEnglishFont(w.word, style.fontFamily, escapeAssText);
              const isAct = w.id === currentActiveWord.id;
              const scaleTag = !isInSlice ? (isAct ? '\\fscx106\\fscy106' : '\\fscx100\\fscy100') : '';
              return `{\\fs${lineFontSize}\\1c&H${outlineBGR}&\\3c&H${outlineBGR}&\\4c&H${outlineBGR}&\\1a&H00&\\3a&H00&\\4a&H00&\\bord${extrudeBackBord}\\shad0\\blur1${scaleTag}}${cleanText}`;
            })
            .join(' ')
        )
        .join('\\N');
      events += `Dialogue: 2,${start},${end},GsText,,0,0,0,,${backRimPosTag}${backRimLine}\n`;

      // Layers 3..(2+extrudeSlices): Dense smooth shaded 3D extrusion stack
      for (let step = extrudeSlices; step >= 1; step--) {
        const t = step / extrudeSlices;
        const dx = Math.max(1, Math.round(t * maxExtrudeDx));
        const dy = Math.max(1, Math.round(t * maxExtrudeDy));
        const layerNum = 3 + (extrudeSlices - step);
        const shadeFactor = 0.72 - t * 0.48;
        const extrudePosTag = `{\\an5\\pos(${posX + dx},${posY + dy})${tiltTag}${fadeTag}${popInTag}}`;
        const extrudeLine = lines
          .map((lw) =>
            lw
              .map((w) => {
                const cleanText = formatAssWordWithEnglishFont(w.word, style.fontFamily, escapeAssText);
                const isAct = w.id === currentActiveWord.id;
                const faceSourceHex = isAct ? activeHex : textHex;
                const depthFillBGR = get3dExtrudeColorsBGR(faceSourceHex, shadeFactor);
                const scaleTag = !isInSlice ? (isAct ? '\\fscx106\\fscy106' : '\\fscx100\\fscy100') : '';
                return `{\\fs${lineFontSize}\\1c&H${depthFillBGR}&\\3c&H${depthFillBGR}&\\4c&H${outlineBGR}&\\1a&H00&\\3a&H00&\\4a&H00&\\bord${extrudeSliceBord}\\shad0\\blur0${scaleTag}}${cleanText}`;
              })
              .join(' ')
          )
          .join('\\N');
        events += `Dialogue: ${layerNum},${start},${end},GsText,,0,0,0,,${extrudePosTag}${extrudeLine}\n`;
      }

      // Top Layer: Front Bold 3D Face + Active Spoken Word Highlight
      const frontLayer = 3 + extrudeSlices;
      const frontPosTag = `{\\an5\\pos(${posX},${posY})${tiltTag}${fadeTag}${popInTag}}`;
      const frontLine = lines
        .map((lw) =>
          lw
            .map((w) => {
              const cleanText = formatAssWordWithEnglishFont(w.word, style.fontFamily, escapeAssText);
              const isAct = w.id === currentActiveWord.id;
              const faceColorBGR = isAct ? activeBGR : textBGR;
              const scaleTag = !isInSlice ? (isAct ? '\\fscx106\\fscy106' : '\\fscx100\\fscy100') : '';
              return `{\\fs${lineFontSize}\\1c&H${faceColorBGR}&\\3c&H${outlineBGR}&\\4c&H${outlineBGR}&\\1a&H00&\\3a&H00&\\4a&H38&\\bord${strokeWidth}\\shad0\\blur0${scaleTag}}${cleanText}`;
            })
            .join(' ')
        )
        .join('\\N');
      events += `Dialogue: ${frontLayer},${start},${end},GsText,,0,0,0,,${frontPosTag}${frontLine}\n`;
    });
  });

  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${videoWidth}
PlayResY: ${videoHeight}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: GsText,${style.fontFamily},${baseFontSize},&H00${textBGR},&H00${activeBGR},&H00${outlineBGR},&H80${outlineBGR},1,0,0,0,100,100,0,0,1,${strokeWidth},0,5,40,40,40,1
Style: GsGlow,${style.fontFamily},${baseFontSize},&H80${glowBGR},&H80${glowBGR},&H40${glowBGR},&H80${glowBGR},1,0,0,0,100,100,0,0,1,${wideBordMin},0,5,40,40,40,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events}`;
}
