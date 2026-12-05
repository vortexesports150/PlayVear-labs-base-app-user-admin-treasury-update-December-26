import { EcommerceCardTheme, OfferCardCue, SubtitleStyle, WordItem } from '../types';
import { splitWordsIntoLines } from '../utils/wordSplitter';
import { formatAssWordWithEnglishFont } from '../utils/englishFontHelper';
import { formatAssTime, hexToAssColor } from './assGenerator';

function escapeAssText(text: string): string {
  return (text || '')
    .replace(/\uFFFD/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .trim();
}

const CARD_THEMES_BGR: Record<
  EcommerceCardTheme,
  { bgBGR: string; badgeBGR: string; borderBGR: string; textBGR: string; badgeTextBGR: string }
> = {
  ruby: {
    bgBGR: '18142E',     // Deep Crimson/Dark Velvet (#2E1418)
    badgeBGR: '3F24F4',  // Vivid Rose-Red (#F4243F)
    borderBGR: '4F86FF', // Warm Gold-Coral rim
    textBGR: 'FFFFFF',
    badgeTextBGR: 'FFFFFF',
  },
  gold: {
    bgBGR: '0B1622',     // Luxury Obsidian (#22160B)
    badgeBGR: '00D7FF',  // Bright Gold (#FFD700)
    borderBGR: '38E6FF', // Warm Amber Gold
    textBGR: 'FFFFFF',
    badgeTextBGR: '080D16',
  },
  emerald: {
    bgBGR: '16240D',     // Rich Emerald Dark (#0D2416)
    badgeBGR: '81B910',  // Emerald Green (#10B981)
    borderBGR: 'D4F500', // Neon Cyan-Mint rim
    textBGR: 'FFFFFF',
    badgeTextBGR: '05120A',
  },
};

function makeAssRoundedBox(w: number, h: number, r: number): string {
  return `m ${r} 0 l ${w - r} 0 b ${w} 0 ${w} ${r} ${w} ${r} l ${w} ${h - r} b ${w} ${h} ${w - r} ${h} ${w - r} ${h} l ${r} ${h} b 0 ${h} 0 ${h - r} 0 ${h - r} l 0 ${r} b 0 0 ${r} 0 ${r} 0`;
}

export function generateEcommerceAssSubtitles(
  words: WordItem[],
  style: SubtitleStyle,
  offerCues: OfferCardCue[],
  videoWidth = 1080,
  videoHeight = 1920,
  videoDuration?: number,
  overlays?: Array<{ start: number; end: number }>
): string {
  const shortSide = Math.min(videoWidth, videoHeight);
  const scaleFactor = shortSide / 1080;
  const fontSize = Math.round((style.fontSize || 42) * scaleFactor * 2.3);

  const primaryBGR = hexToAssColor(style.baseColor || '#ffffff');
  const activeBGR = hexToAssColor(style.activeColor || '#00f5d4');
  const outlineBGR = '05070D';
  const markerHighlightBGR = hexToAssColor(
    (style.activeColor || '#00f5d4').toLowerCase() === '#ffe600' ? '#ffe600' : '#00f5d4'
  );
  const useMarker = Boolean(style.highlighterMarker);

  const maxDur = videoDuration && videoDuration > 0.5 ? videoDuration : 0;
  const activeOverlays = Array.isArray(overlays) ? overlays : [];
  const themeKey: EcommerceCardTheme = style.offerCardTheme || 'ruby';
  const theme = CARD_THEMES_BGR[themeKey] || CARD_THEMES_BGR.ruby;

  const isOverlayActive = (s: number, e: number) =>
    activeOverlays.some((ov) => s < ov.end - 0.04 && e > ov.start + 0.04);

  let events = '';

  // 1. Standard crisp lower-third subtitles
  const wordsPerScreen = Math.max(1, Math.min(4, style.wordsPerScreen || 3));
  const groups: WordItem[][] = [];
  for (let i = 0; i < words.length; i += wordsPerScreen) {
    groups.push(words.slice(i, i + wordsPerScreen));
  }

  const posX = Math.round(videoWidth / 2);
  const defaultPosY =
    style.position === 'top'
      ? Math.round(videoHeight * 0.17)
      : style.position === 'center'
      ? Math.round(videoHeight * 0.5)
      : Math.round(videoHeight * 0.84);
  const overlaySafeY = Math.round(videoHeight * 0.90);

  groups.forEach((group, groupIdx) => {
    const nextGroup = groupIdx + 1 < groups.length ? groups[groupIdx + 1] : null;
    const isOneLine = group.length <= 2 || wordsPerScreen <= 2;

    group.forEach((curWord, wIdx) => {
      const nextWordInGroup = wIdx + 1 < group.length ? group[wIdx + 1] : null;
      const startSec = Math.max(0, Number(curWord.start) || 0);
      let endSec = nextWordInGroup
        ? Number(nextWordInGroup.start)
        : nextGroup
        ? Math.min(Number(nextGroup[0].start), (Number(curWord.end) || startSec + 0.4) + 0.45)
        : (Number(curWord.end) || startSec + 0.4) + 0.55;

      if (maxDur > 0) endSec = Math.min(maxDur, endSec);
      if (endSec <= startSec) return;

      const startStr = formatAssTime(startSec);
      const endStr = formatAssTime(endSec);
      const hasOv = isOverlayActive(startSec, endSec);
      const curPosY = hasOv ? overlaySafeY : defaultPosY;
      const curFs = hasOv ? Math.round(fontSize * 0.84) : fontSize;

      const lines = isOneLine ? [group] : splitWordsIntoLines(group);
      const renderedText = lines
        .map((ln) =>
          ln
            .map((w) => {
              const cleanTxt = formatAssWordWithEnglishFont(w.word, style.fontFamily, escapeAssText);
              if (w.id === curWord.id) {
                if (useMarker) {
                  return `{\\fs${curFs}\\1c&H${activeBGR}&\\3c&H${outlineBGR}&\\4c&H${markerHighlightBGR}&\\bord7\\shad4\\fscx110\\fscy110}${cleanTxt}{\\rDefault}`;
                }
                return `{\\fs${curFs}\\1c&H${activeBGR}&\\3c&H${outlineBGR}&\\bord6\\4c&H${activeBGR}&\\shad3\\blur6\\fscx110\\fscy110}${cleanTxt}{\\rDefault}`;
              }
              return `{\\fs${curFs}\\1c&H${primaryBGR}&\\3c&H${outlineBGR}&\\bord5\\shad2\\fscx100\\fscy100}${cleanTxt}`;
            })
            .join(' ')
        )
        .join('\\N');

      events += `Dialogue: 0,${startStr},${endStr},Default,,0,0,0,,{\\an5\\pos(${posX},${curPosY})}${renderedText}\n`;
    });
  });

  // 2. Floating F-Commerce Price & Promo Cards (Layer 2)
  const cardW = Math.round(Math.min(videoWidth * 0.72, 680 * scaleFactor));
  const cardH = Math.round(Math.max(118 * scaleFactor, shortSide * 0.115));
  const cardX = Math.round((videoWidth - cardW) / 2);
  const cardYDefault =
    style.position === 'top'
      ? Math.round(videoHeight * 0.68)
      : Math.round(videoHeight * 0.14);
  const cardBox = makeAssRoundedBox(cardW, cardH, Math.round(22 * scaleFactor));
  const badgeW = Math.round(Math.min(cardW * 0.34, 175 * scaleFactor));
  const badgeH = Math.round(Math.max(38 * scaleFactor, cardH * 0.34));
  const badgeBox = makeAssRoundedBox(badgeW, badgeH, Math.round(12 * scaleFactor));

  const tagFs = Math.max(22, Math.round(28 * scaleFactor));
  const headFs = Math.max(34, Math.round(48 * scaleFactor));

  for (const cue of offerCues || []) {
    const s = Math.max(0, Number(cue.start) || 0);
    let e = Math.max(s + 0.5, Number(cue.end) || s + 1.5);
    if (maxDur > 0) e = Math.min(maxDur, e);
    if (e <= s) continue;

    // Skip overlay collisions if possible so image/video overlays stay unobstructed
    if (isOverlayActive(s, e)) continue;

    const sStr = formatAssTime(s);
    const eStr = formatAssTime(e);
    const durMs = Math.max(120, Math.round((e - s) * 1000));
    const popMs = Math.min(180, Math.round(durMs * 0.25));
    const slideFromY = cardYDefault - Math.round(24 * scaleFactor);

    events += `Dialogue: 2,${sStr},${eStr},OfferBg,,0,0,0,,{\\move(${cardX},${slideFromY},${cardX},${cardYDefault},0,${popMs})\\1c&H${theme.bgBGR}&\\1a&H14&\\3c&H${theme.borderBGR}&\\bord3\\shad6\\fad(100,130)\\p1}${cardBox}{\\p0}\n`;

    const bX = cardX + Math.round((cardW - badgeW) / 2);
    const bY = cardYDefault - Math.round(badgeH * 0.45);
    events += `Dialogue: 3,${sStr},${eStr},OfferBg,,0,0,0,,{\\move(${bX},${bY - Math.round(20 * scaleFactor)},${bX},${bY},0,${popMs})\\1c&H${theme.badgeBGR}&\\3c&H${theme.borderBGR}&\\bord2\\shad2\\fad(100,130)\\p1}${badgeBox}{\\p0}\n`;

    events += `Dialogue: 4,${sStr},${eStr},OfferTag,,0,0,0,,{\\an5\\move(${Math.round(cardX + cardW / 2)},${Math.round(bY + badgeH / 2 - 18 * scaleFactor)},${Math.round(cardX + cardW / 2)},${Math.round(bY + badgeH / 2)},0,${popMs})\\fnPoppins\\fs${tagFs}\\1c&H${theme.badgeTextBGR}&\\bord0\\shad0\\fad(100,130)}${escapeAssText(cue.tag)}\n`;

    const formattedHeadline = formatAssWordWithEnglishFont(
      cue.headline,
      style.fontFamily,
      escapeAssText
    );
    const headCenterY = Math.round(cardYDefault + cardH * 0.56);
    events += `Dialogue: 4,${sStr},${eStr},OfferHead,,0,0,0,,{\\an5\\move(${Math.round(cardX + cardW / 2)},${headCenterY - Math.round(20 * scaleFactor)},${Math.round(cardX + cardW / 2)},${headCenterY},0,${popMs})\\fs${headFs}\\1c&H${theme.textBGR}&\\3c&H05070D&\\bord3\\shad2\\fad(100,130)}${formattedHeadline}\n`;
  }

  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${videoWidth}
PlayResY: ${videoHeight}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${style.fontFamily},${fontSize},&H00${primaryBGR},&H00${activeBGR},&H00${outlineBGR},&H90000000,1,0,0,0,100,100,0,0,1,5,2,5,40,40,40,1
Style: OfferBg,Arial,20,&H00000000,&H00000000,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1
Style: OfferTag,Poppins,${tagFs},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1
Style: OfferHead,${style.fontFamily},${headFs},&H00FFFFFF,&H00FFFFFF,&H0005070D,&H80000000,1,0,0,0,100,100,0,0,1,3,2,5,20,20,20,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events}`;
}
