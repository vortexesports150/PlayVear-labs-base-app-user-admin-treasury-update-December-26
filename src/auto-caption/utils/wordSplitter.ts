import { WordItem } from '../types';

/**
 * Normalizes words array so every item contains EXACTLY ONE single word.
 * If an item contains space-separated words (e.g. "সোয়াপ, ব্যাকগ্রাউন্ড চেঞ্জ"),
 * it splits them into individual single-word items with interpolated timestamps.
 */
export function flattenToSingleWords(words: WordItem[]): WordItem[] {
  const result: WordItem[] = [];
  words.forEach((item) => {
    const rawWord = (item.word || '').replace(/\uFFFD/g, '').trim();
    if (!rawWord) return;
    const parts = rawWord.split(/\s+/).filter(Boolean);
    if (parts.length <= 1) {
      result.push({
        ...item,
        word: rawWord,
      });
    } else {
      const duration = Math.max(0.1, item.end - item.start);
      const step = duration / parts.length;
      parts.forEach((p, idx) => {
        const s = item.start + idx * step;
        const e = item.start + (idx + 1) * step;
        result.push({
          id: `${item.id}_sub_${idx}_${Date.now()}`,
          word: p,
          start: Math.round(s * 100) / 100,
          end: Math.round(e * 100) / 100,
        });
      });
    }
  });
  return result;
}

/**
 * Utility to split subtitle screen words into balanced multi-line structures
 * (e.g. 3 words -> 2 words on top line, 1 word on bottom line; 4 words -> 2 top, 2 bottom)
 */
export function splitWordsIntoLines<T>(words: T[]): T[][] {
  if (!words || words.length <= 2) {
    return [words];
  }

  if (words.length === 3) {
    // 2 words top layer, 1 word bottom layer
    return [words.slice(0, 2), words.slice(2)];
  }

  if (words.length === 4) {
    // 2 words top layer, 2 words bottom layer
    return [words.slice(0, 2), words.slice(2)];
  }

  // 5 or more words: balanced split
  const mid = Math.ceil(words.length / 2);
  return [words.slice(0, mid), words.slice(mid)];
}

/**
 * Groups words for Top Headline mode with at least 3 words per screen/line
 * (merging any trailing 1- or 2-word orphan chunk into the previous group).
 */
export function groupTopHeadlineWords<T>(words: T[], wordsPerScreen = 3): T[][] {
  if (!words || words.length === 0) return [];
  const perGroup = Math.max(3, Math.min(6, Math.round(wordsPerScreen || 3)));
  const groups: T[][] = [];
  for (let i = 0; i < words.length; i += perGroup) {
    groups.push(words.slice(i, i + perGroup));
  }
  if (groups.length > 1 && groups[groups.length - 1].length < 3) {
    const tail = groups.pop()!;
    groups[groups.length - 1] = [...groups[groups.length - 1], ...tail];
  }
  return groups;
}

/**
 * Splits a Top Headline chunk into horizontal lines while ensuring EVERY line
 * contains a minimum of 3 words (unless total words < 3).
 */
export function splitTopHeadlineIntoLines<T>(words: T[]): T[][] {
  if (!words || words.length <= 5) {
    return [words];
  }
  const mid = Math.ceil(words.length / 2);
  const tailCount = words.length - mid;
  if (tailCount < 3) {
    return [words];
  }
  return [words.slice(0, mid), words.slice(mid)];
}

/**
 * Counts effective base visual characters (ignoring Bengali combining vowel marks/hasanta)
 * to decide whether words are short or big/long for Green Screen Behind-Person 3D mode:
 * - Big/long words -> 2 words per screen
 * - Short words -> 3 words per screen
 */
function countEffectiveWordChars(text: string): number {
  const cleaned = (text || '')
    .replace(/[\u0981-\u0983\u09BC\u09BE-\u09C4\u09C7-\u09CC\u09CD\u09E2\u09E3\u200C\u200D.,!?।;:'"()\-]/g, '')
    .trim();
  return Math.max(1, cleaned.length || (text || '').trim().length);
}

export function groupGreenScreenWords<T extends { word: string }>(words: T[]): T[][] {
  if (!words || words.length === 0) return [];
  const groups: T[][] = [];
  let i = 0;

  while (i < words.length) {
    const remaining = words.length - i;
    if (remaining <= 2) {
      groups.push(words.slice(i));
      break;
    }

    const w0 = countEffectiveWordChars(words[i].word);
    const w1 = countEffectiveWordChars(words[i + 1].word);
    const w2 = countEffectiveWordChars(words[i + 2].word);
    const pairLen = w0 + w1;
    const tripleLen = pairLen + w2;

    // If any of the 3 words is big (>= 6 base chars) or combined triple exceeds 15 base chars -> 2 big words
    const isShortTriple = w0 <= 5 && w1 <= 5 && w2 <= 5 && tripleLen <= 15;
    if (isShortTriple && remaining !== 4) {
      // If remaining is 4 short words, 2 + 2 avoids leaving a 1-word orphan
      groups.push(words.slice(i, i + 3));
      i += 3;
    } else {
      // Avoid 1-word orphan on final 3 short words
      if (remaining === 3 && w0 <= 6 && w1 <= 6 && w2 <= 6 && tripleLen <= 17) {
        groups.push(words.slice(i, i + 3));
        i += 3;
      } else {
        groups.push(words.slice(i, i + 2));
        i += 2;
      }
    }
  }

  return groups;
}

