export const ENGLISH_CAPTION_FONT = 'Poppins';

export interface ScriptSegment {
  text: string;
  isEnglish: boolean;
}

export function hasLatinLetters(text: string): boolean {
  return /[A-Za-z]/.test(text);
}

export function hasBengaliLetters(text: string): boolean {
  return /[\u0980-\u09FF]/.test(text);
}

/**
 * Splits a caption word/token into Bengali vs English/Latin segments so English words
 * (and hyphenated hybrids like "YouTube-এ" or "AI-এর") render with the dedicated
 * English display font while Bengali characters keep the selected Bengali font.
 */
export function splitDualScriptTokens(text: string): ScriptSegment[] {
  if (!text) return [];
  if (!hasLatinLetters(text)) {
    return [{ text, isEnglish: false }];
  }
  if (!hasBengaliLetters(text)) {
    return [{ text, isEnglish: true }];
  }

  const segments: ScriptSegment[] = [];
  const latinRe = /[A-Za-z0-9]+(?:['’._+-][A-Za-z0-9]+)*/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = latinRe.exec(text)) !== null) {
    if (match.index > lastIdx) {
      segments.push({ text: text.slice(lastIdx, match.index), isEnglish: false });
    }
    segments.push({ text: match[0], isEnglish: true });
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < text.length) {
    segments.push({ text: text.slice(lastIdx), isEnglish: false });
  }

  return segments.length > 0 ? segments : [{ text, isEnglish: false }];
}

/**
 * Formats an ASS subtitle token so English/Latin runs automatically switch to
 * ENGLISH_CAPTION_FONT (\fnPoppins) and restore bengaliFontFamily immediately afterward.
 */
export function formatAssWordWithEnglishFont(
  word: string,
  bengaliFontFamily: string,
  escapeFn: (s: string) => string,
  englishFont: string = ENGLISH_CAPTION_FONT
): string {
  const segments = splitDualScriptTokens(word);
  if (segments.length === 0) return '';
  if (!segments.some((s) => s.isEnglish)) {
    return escapeFn(word);
  }

  return segments
    .map((seg) => {
      const escaped = escapeFn(seg.text);
      if (!seg.isEnglish) return escaped;
      return `{\\fn${englishFont}}${escaped}{\\fn${bengaliFontFamily}}`;
    })
    .join('');
}

/**
 * Measures a word width on HTML5 Canvas using ENGLISH_CAPTION_FONT for Latin runs
 * and bengaliFont for Bengali runs.
 */
export function measureDualScriptCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  fontWeightPrefix: string,
  fontSizePx: number,
  bengaliFont: string,
  englishFont: string = ENGLISH_CAPTION_FONT
): number {
  const segments = splitDualScriptTokens(text);
  if (segments.length === 0) return 0;
  let total = 0;
  const prevFont = ctx.font;
  for (const seg of segments) {
    const fam = seg.isEnglish ? englishFont : bengaliFont;
    ctx.font = `${fontWeightPrefix} ${fontSizePx}px "${fam}", sans-serif`;
    total += ctx.measureText(seg.text).width;
  }
  ctx.font = prevFont;
  return total;
}

/**
 * Draws a word on HTML5 Canvas starting at left X, switching seamlessly between
 * ENGLISH_CAPTION_FONT and bengaliFont.
 */
export function drawDualScriptCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  startX: number,
  y: number,
  fontWeightPrefix: string,
  fontSizePx: number,
  bengaliFont: string,
  drawStroke: boolean,
  drawFill = true,
  englishFont: string = ENGLISH_CAPTION_FONT
): void {
  const segments = splitDualScriptTokens(text);
  if (segments.length === 0) return;

  const prevFont = ctx.font;
  const prevAlign = ctx.textAlign;
  ctx.textAlign = 'left';

  let cursorX = startX;
  for (const seg of segments) {
    const fam = seg.isEnglish ? englishFont : bengaliFont;
    ctx.font = `${fontWeightPrefix} ${fontSizePx}px "${fam}", sans-serif`;
    if (drawStroke) ctx.strokeText(seg.text, cursorX, y);
    if (drawFill) ctx.fillText(seg.text, cursorX, y);
    cursorX += ctx.measureText(seg.text).width;
  }

  ctx.font = prevFont;
  ctx.textAlign = prevAlign;
}
