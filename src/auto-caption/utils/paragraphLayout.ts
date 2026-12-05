import { WordItem } from '../types';

export interface ParagraphBoxGeometry {
  videoWidth: number;
  videoHeight: number;
  zoneTopY: number;     // Top of the bottom 30% screen zone (0.70 * H)
  boxX: number;         // Left edge of text box
  boxY: number;         // Top anchor of text lines
  boxW: number;         // Usable width inside box
  boxH: number;         // Usable height inside box
  fontSize: number;     // Scaled pixel/ASS font size
  lineHeight: number;   // Vertical line spacing
  maxLines: number;     // Max wrapped lines before page clears & resets
}

export interface ParagraphPage {
  pageIndex: number;
  lines: WordItem[][];
  flatWords: WordItem[];
  start: number;
  end: number;
}

/**
 * Estimates horizontal visual advance width of a Bengali / Latin word at a given pixel fontSize.
 * Combining vowel signs (matras) add less horizontal advance than full consonants,
 * and Virama (্) has zero advance because it forms conjunct ligatures.
 */
export function estimateWordVisualWidth(word: string, fontSize: number): number {
  const clean = (word || '').trim();
  if (!clean) return 0;
  let units = 0;
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    if (code === 0x09cd || code === 0x200c || code === 0x200d) {
      // Virama / ZWNJ / ZWJ: joins adjacent consonants
      units += 0.04;
    } else if (
      (code >= 0x09be && code <= 0x09cc) ||
      code === 0x09bc ||
      code === 0x09d7 ||
      code === 0x09e2 ||
      code === 0x09e3 ||
      code === 0x0981 ||
      code === 0x0982 ||
      code === 0x0983
    ) {
      // Bengali dependent vowel matras & diacritics
      units += 0.28;
    } else if (code >= 0x0980 && code <= 0x09ff) {
      // Bengali full letters & digits
      units += 0.56;
    } else {
      // English / numbers / punctuation
      units += 0.50;
    }
  }
  return Math.max(fontSize * 0.45, units * fontSize);
}

/**
 * Computes deterministic bottom-30% paragraph box geometry for any aspect ratio (9:16, 16:9, 1:1).
 */
export function getParagraphBoxGeometry(
  videoWidth = 1080,
  videoHeight = 1920,
  sliderFontSize = 36
): ParagraphBoxGeometry {
  const shortSideScale = Math.min(videoWidth, videoHeight) / 1080;
  const fontSize = Math.max(24, Math.round((Number(sliderFontSize) || 36) * shortSideScale * 1.85));
  const isLandscape = videoWidth > videoHeight;

  // Bottom 30% zone of screen height (y = 70% to 100%)
  const zoneTopY = Math.round(videoHeight * 0.70);
  const padX = Math.round(videoWidth * (isLandscape ? 0.055 : 0.075));
  const topInset = Math.round(videoHeight * (isLandscape ? 0.025 : 0.024));
  const bottomMargin = Math.round(videoHeight * (isLandscape ? 0.038 : 0.048));

  const boxX = padX;
  const boxY = zoneTopY + topInset;
  const boxW = Math.max(320, videoWidth - padX * 2);
  const boxH = Math.max(120, videoHeight - boxY - bottomMargin);

  const lineHeight = Math.round(fontSize * 1.24);
  const rawMaxLines = Math.floor(boxH / Math.max(24, lineHeight));
  const maxLines = Math.max(1, Math.min(isLandscape ? 4 : 5, rawMaxLines));

  return {
    videoWidth,
    videoHeight,
    zoneTopY,
    boxX,
    boxY,
    boxW,
    boxH,
    fontSize,
    lineHeight,
    maxLines,
  };
}

/**
 * Cleans, sorts, and clamps words strictly inside [0, videoDuration] with zero overlap.
 */
export function normalizeParagraphWords(
  words: WordItem[],
  videoDuration?: number
): WordItem[] {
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
  const normalized = deduplicated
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

  for (let i = 0; i < normalized.length - 1; i++) {
    if (normalized[i].end > normalized[i + 1].start) {
      normalized[i].end = Math.max(
        normalized[i].start + 0.05,
        normalized[i + 1].start
      );
    }
  }

  return normalized;
}

/**
 * Splits normalized words into auto-wrapping Paragraph Pages sized cleanly inside the bottom-30% box.
 * When a page reaches `maxLines`, the next word cleanly clears the box and begins a fresh page on Line 1.
 */
export function paginateWordsIntoParagraphs(
  words: WordItem[],
  videoWidth = 1080,
  videoHeight = 1920,
  sliderFontSize = 36,
  videoDuration?: number
): { geom: ParagraphBoxGeometry; pages: ParagraphPage[] } {
  const geom = getParagraphBoxGeometry(videoWidth, videoHeight, sliderFontSize);
  const normalized = normalizeParagraphWords(words, videoDuration);
  if (normalized.length === 0) return { geom, pages: [] };

  const spaceW = geom.fontSize * 0.32;
  const maxLineW = geom.boxW * 0.94;

  const pages: ParagraphPage[] = [];
  let curLines: WordItem[][] = [[]];
  let curLineW = 0;

  for (const w of normalized) {
    const wordW = estimateWordVisualWidth(w.word, geom.fontSize);
    const activeLine = curLines[curLines.length - 1];
    const neededW = activeLine.length === 0 ? wordW : curLineW + spaceW + wordW;

    if (activeLine.length === 0 || neededW <= maxLineW) {
      activeLine.push(w);
      curLineW = neededW;
    } else if (curLines.length < geom.maxLines) {
      // Wrap onto next line in the same paragraph page
      curLines.push([w]);
      curLineW = wordW;
    } else {
      // Paragraph box is full -> finalize this page & start a fresh page cleanly on Line 1
      const flatWords = curLines.flat();
      pages.push({
        pageIndex: pages.length,
        lines: curLines,
        flatWords,
        start: flatWords[0].start,
        end: flatWords[flatWords.length - 1].end,
      });
      curLines = [[w]];
      curLineW = wordW;
    }
  }

  const lastFlat = curLines.flat();
  if (lastFlat.length > 0) {
    pages.push({
      pageIndex: pages.length,
      lines: curLines,
      flatWords: lastFlat,
      start: lastFlat[0].start,
      end: lastFlat[lastFlat.length - 1].end,
    });
  }

  // Compute each page's visible hold end (holds briefly up to next page start or +0.55s)
  const maxDur = videoDuration && videoDuration > 0.5 ? videoDuration : 0;
  for (let p = 0; p < pages.length; p++) {
    const curPage = pages[p];
    const nextPage = pages[p + 1];
    let pageEnd = curPage.end + 0.45;
    if (nextPage) {
      pageEnd = Math.min(nextPage.start, curPage.end + 0.55);
      if (nextPage.start > pageEnd && nextPage.start - pageEnd < 0.7) {
        pageEnd = nextPage.start;
      }
    }
    if (maxDur > 0) pageEnd = Math.min(maxDur, pageEnd);
    curPage.end = Math.max(curPage.end, pageEnd);
  }

  return { geom, pages };
}
