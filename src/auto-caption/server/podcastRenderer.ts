import { PodcastTurn, SubtitleStyle, WordItem } from '../types';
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

function makeAssRoundedBox(w: number, h: number, r: number): string {
  return `m ${r} 0 l ${w - r} 0 b ${w} 0 ${w} ${r} ${w} ${r} l ${w} ${h - r} b ${w} ${h} ${w - r} ${h} ${w - r} ${h} l ${r} ${h} b 0 ${h} 0 ${h - r} 0 ${h - r} l 0 ${r} b 0 0 ${r} 0 ${r} 0`;
}

export function generatePodcastAssSubtitles(
  words: WordItem[],
  style: SubtitleStyle,
  turns: PodcastTurn[],
  videoWidth = 1080,
  videoHeight = 1920,
  videoDuration?: number,
  overlays?: Array<{ start: number; end: number }>
): string {
  const shortSide = Math.min(videoWidth, videoHeight);
  const scaleFactor = shortSide / 1080;
  const fontSize = Math.round((style.fontSize || 42) * scaleFactor * 2.2);

  const sp1Name = (style.podcastSpeaker1Name || 'Host').trim() || 'Host';
  const sp2Name = (style.podcastSpeaker2Name || 'Guest').trim() || 'Guest';
  const sp1Hex = style.podcastSpeaker1Color || '#00f5d4';
  const sp2Hex = style.podcastSpeaker2Color || '#f72585';
  const sp1BGR = hexToAssColor(sp1Hex);
  const sp2BGR = hexToAssColor(sp2Hex);
  const baseBGR = hexToAssColor(style.baseColor || '#ffffff');
  const outlineBGR = '05070D';
  const useMarker = Boolean(style.highlighterMarker);
  const maxDur = videoDuration && videoDuration > 0.5 ? videoDuration : 0;
  const activeOverlays = Array.isArray(overlays) ? overlays : [];

  const isOverlayActive = (s: number, e: number) =>
    activeOverlays.some((ov) => s < ov.end - 0.04 && e > ov.start + 0.04);

  const effectiveTurns: PodcastTurn[] =
    turns && turns.length > 0
      ? turns
      : [
          {
            id: 'turn_1',
            speaker: 1,
            wordIds: words.map((w) => w.id),
            words,
            start: words[0]?.start || 0,
            end: words[words.length - 1]?.end || 5,
          },
        ];

  let events = '';

  const wordsPerScreen = Math.max(2, Math.min(4, style.wordsPerScreen || 3));
  const pillFs = Math.max(22, Math.round(28 * scaleFactor));
  const pillH = Math.round(44 * scaleFactor);
  const pillBoxDefaultW = Math.round(170 * scaleFactor);
  const pillRounded = makeAssRoundedBox(pillBoxDefaultW, pillH, Math.round(14 * scaleFactor));

  const baseY =
    style.position === 'top'
      ? Math.round(videoHeight * 0.20)
      : style.position === 'center'
      ? Math.round(videoHeight * 0.50)
      : Math.round(videoHeight * 0.80);

  effectiveTurns.forEach((turn, tIdx) => {
    const isSpeaker1 = turn.speaker === 1;
    const accentBGR = isSpeaker1 ? sp1BGR : sp2BGR;
    const spkLabel = escapeAssText(isSpeaker1 ? sp1Name : sp2Name).toUpperCase();
    const nextTurn = tIdx + 1 < effectiveTurns.length ? effectiveTurns[tIdx + 1] : null;

    // Speaker 1 aligns left-center, Speaker 2 aligns right-center
    const spkX = isSpeaker1
      ? Math.round(videoWidth * 0.40)
      : Math.round(videoWidth * 0.60);

    const turnWords = turn.words || [];
    if (turnWords.length === 0) return;

    const groups: WordItem[][] = [];
    for (let i = 0; i < turnWords.length; i += wordsPerScreen) {
      groups.push(turnWords.slice(i, i + wordsPerScreen));
    }

    groups.forEach((group, gIdx) => {
      const nextGroup = gIdx + 1 < groups.length ? groups[gIdx + 1] : null;
      const isOneLine = group.length <= 2;

      group.forEach((curWord, wIdx) => {
        const nextWordInGroup = wIdx + 1 < group.length ? group[wIdx + 1] : null;
        const startSec = Math.max(0, Number(curWord.start) || 0);
        let endSec = nextWordInGroup
          ? Number(nextWordInGroup.start)
          : nextGroup
          ? Math.min(Number(nextGroup[0].start), (Number(curWord.end) || startSec + 0.4) + 0.4)
          : nextTurn
          ? Math.min(Number(nextTurn.start), (Number(curWord.end) || startSec + 0.4) + 0.45)
          : (Number(curWord.end) || startSec + 0.4) + 0.55;

        if (maxDur > 0) endSec = Math.min(maxDur, endSec);
        if (endSec <= startSec) return;

        const startStr = formatAssTime(startSec);
        const endStr = formatAssTime(endSec);
        const hasOv = isOverlayActive(startSec, endSec);
        const curX = hasOv ? Math.round(videoWidth / 2) : spkX;
        const curY = hasOv ? Math.round(videoHeight * 0.89) : baseY;
        const curFs = hasOv ? Math.round(fontSize * 0.84) : fontSize;

        // Speaker Pill Badge above phrase
        if (!hasOv) {
          const pillX = curX - Math.round(pillBoxDefaultW / 2);
          const pillY = curY - Math.round(curFs * 1.15) - pillH;
          events += `Dialogue: 1,${startStr},${endStr},PodBadgeBg,,0,0,0,,{\\pos(${pillX},${pillY})\\1c&H${accentBGR}&\\3c&H${outlineBGR}&\\bord2\\shad3\\p1}${pillRounded}{\\p0}\n`;
          events += `Dialogue: 2,${startStr},${endStr},PodBadgeText,,0,0,0,,{\\an5\\pos(${curX},${pillY + Math.round(pillH / 2)})\\fnPoppins\\fs${pillFs}\\1c&H050811&\\bord0\\shad0}${spkLabel}\n`;
        }

        const lines = isOneLine ? [group] : splitWordsIntoLines(group);
        const phraseText = lines
          .map((ln) =>
            ln
              .map((w) => {
                const cleanTxt = formatAssWordWithEnglishFont(w.word, style.fontFamily, escapeAssText);
                if (w.id === curWord.id) {
                  if (useMarker) {
                    return `{\\fs${curFs}\\1c&H${accentBGR}&\\3c&H${outlineBGR}&\\4c&H${accentBGR}&\\bord7\\shad4\\fscx110\\fscy110}${cleanTxt}{\\rDefault}`;
                  }
                  return `{\\fs${curFs}\\1c&H${accentBGR}&\\3c&H${outlineBGR}&\\bord6\\4c&H${accentBGR}&\\shad3\\blur6\\fscx110\\fscy110}${cleanTxt}{\\rDefault}`;
                }
                return `{\\fs${curFs}\\1c&H${baseBGR}&\\3c&H${outlineBGR}&\\bord5\\shad2\\fscx100\\fscy100}${cleanTxt}`;
              })
              .join(' ')
          )
          .join('\\N');

        events += `Dialogue: 2,${startStr},${endStr},Default,,0,0,0,,{\\an5\\pos(${curX},${curY})}${phraseText}\n`;
      });
    });
  });

  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${videoWidth}
PlayResY: ${videoHeight}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${style.fontFamily},${fontSize},&H00${baseBGR},&H00${sp1BGR},&H00${outlineBGR},&H90000000,1,0,0,0,100,100,0,0,1,5,2,5,40,40,40,1
Style: PodBadgeBg,Arial,20,&H00000000,&H00000000,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1
Style: PodBadgeText,Poppins,${pillFs},&H00050811,&H00050811,&H00000000,&H00000000,1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events}`;
}
