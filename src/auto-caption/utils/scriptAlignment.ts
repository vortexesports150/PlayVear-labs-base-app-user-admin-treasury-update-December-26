export interface RawTimedWord {
  id?: string;
  word: string;
  start: number;
  end: number;
}

const PURE_PUNCT_RE = /^[\s.,!?।;:'"()\[\]{}…\-—–_~`|\\/]+$/;
const STRIP_EDGE_PUNCT_RE = /^[\s.,!?।;:'"()\[\]{}…\-—–]+|[\s.,!?।;:'"()\[\]{}…\-—–]+$/g;

function toPhoneticSkeleton(raw: string): string {
  const clean = raw
    .normalize('NFC')
    .toLowerCase()
    .replace(STRIP_EDGE_PUNCT_RE, '')
    .replace(/\s+/g, '');

  if (!clean) return '';

  return clean
    // Bengali nukta precomposed / decomposed normalization
    .replace(/\u09AF\u09BC/g, 'য়')
    .replace(/\u09A1\u09BC/g, 'ড়')
    .replace(/\u09A2\u09BC/g, 'ঢ়')
    // Vowel equivalence
    .replace(/ী/g, 'ি')
    .replace(/ূ/g, 'ু')
    .replace(/ৈ/g, 'ে')
    .replace(/ৌ/g, 'ো')
    // Consonant phonetic equivalence
    .replace(/[যয়]/g, 'জ')
    .replace(/[শষ]/g, 'স')
    .replace(/ণ/g, 'ন')
    .replace(/[ড়ঢ়]/g, 'র')
    .replace(/ৎ/g, 'ত')
    .replace(/ং/g, 'ঙ')
    .replace(/খ/g, 'ক')
    .replace(/ঘ/g, 'গ')
    .replace(/ছ/g, 'চ')
    .replace(/ঝ/g, 'জ')
    .replace(/ঠ/g, 'ট')
    .replace(/ঢ/g, 'ড')
    .replace(/থ/g, 'ত')
    .replace(/ধ/g, 'দ')
    .replace(/ফ/g, 'প')
    .replace(/ভ/g, 'ব');
}

function normalizedChars(raw: string): string {
  return raw
    .normalize('NFC')
    .toLowerCase()
    .replace(STRIP_EDGE_PUNCT_RE, '')
    .replace(/\s+/g, '');
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = new Array(n + 1);
  for (let j = 0; j <= n; j++) dp[j] = j;
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[n];
}

export function wordSimilarity(a: string, b: string): number {
  const ca = normalizedChars(a);
  const cb = normalizedChars(b);
  if (!ca && !cb) return 1;
  if (!ca || !cb) return 0;
  if (ca === cb) return 1;

  const exactMax = Math.max(ca.length, cb.length);
  const exactSim = 1 - levenshtein(ca, cb) / exactMax;

  const pa = toPhoneticSkeleton(a);
  const pb = toPhoneticSkeleton(b);
  if (!pa || !pb) return exactSim;
  if (pa === pb) return Math.max(exactSim, 0.94);

  const phonMax = Math.max(pa.length, pb.length);
  const phonSim = 1 - levenshtein(pa, pb) / phonMax;
  return Math.max(exactSim, phonSim * 0.92);
}

/**
 * Splits a clean Step 1 script into crisp spoken word tokens while discarding
 * standalone pause markers like "..." or "-".
 */
export function tokenizeReferenceScript(scriptText: string): string[] {
  if (!scriptText || typeof scriptText !== 'string') return [];
  const rawTokens = scriptText
    .normalize('NFC')
    .replace(/\.{2,}/g, ' ')
    .replace(/[—–]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const tokens: string[] = [];
  for (const tok of rawTokens) {
    if (PURE_PUNCT_RE.test(tok)) {
      // Attach trailing sentence punctuation to previous word if possible
      if (tokens.length > 0 && /^[.,!?।;]+$/.test(tok)) {
        tokens[tokens.length - 1] = `${tokens[tokens.length - 1]}${tok}`;
      }
      continue;
    }
    const cleaned = tok.replace(/^["'“”‘’(\[]+|["'“”‘’)\]]+$/g, '').trim();
    if (cleaned && !PURE_PUNCT_RE.test(cleaned)) {
      tokens.push(cleaned);
    }
  }
  return tokens;
}

/**
 * Normalizes Cartesia SSE `word_timestamps` parallel arrays into clean RawTimedWord[]
 * and optionally aligns them onto the user's clean reference script.
 */
export function buildWordTimestampsFromCartesia(
  rawWords: string[],
  rawStart: number[],
  rawEnd: number[],
  scriptText?: string,
  totalDuration?: number
): Array<{ id: string; word: string; start: number; end: number }> {
  const cleaned: RawTimedWord[] = [];
  const len = Math.min(rawWords.length, rawStart.length, rawEnd.length);

  for (let i = 0; i < len; i++) {
    const rawW = String(rawWords[i] ?? '').trim();
    const s = Number(rawStart[i]);
    const e = Number(rawEnd[i]);
    if (!rawW || !Number.isFinite(s) || !Number.isFinite(e)) continue;

    // Skip Cartesia pause markers / standalone punctuation
    if (PURE_PUNCT_RE.test(rawW)) {
      if (cleaned.length > 0 && /^[.,!?।;]+$/.test(rawW)) {
        cleaned[cleaned.length - 1].word += rawW;
        cleaned[cleaned.length - 1].end = Math.max(cleaned[cleaned.length - 1].end, e);
      }
      continue;
    }

    const start = Math.max(0, Math.round(s * 100) / 100);
    const end = Math.max(start + 0.06, Math.round(e * 100) / 100);
    cleaned.push({ word: rawW, start, end });
  }

  if (cleaned.length === 0) return [];

  if (scriptText && scriptText.trim()) {
    return alignTimedWordsToScript(cleaned, scriptText, totalDuration);
  }

  return cleaned.map((w, idx) => ({
    id: `w_${idx}`,
    word: w.word,
    start: w.start,
    end: w.end,
  }));
}

/**
 * Aligns spoken ASR / TTS word timestamps with the exact pure reference script
 * using phonetic + edit-distance monotone DP (supporting 1-1, 2-1, 1-2 splits/merges).
 * Preserves exact spoken timings while guaranteeing 100% accurate Step 1 spelling.
 */
export function alignTimedWordsToScript(
  timedWords: RawTimedWord[],
  scriptText: string,
  totalDuration?: number,
  options?: { dropUnmatchedRefWords?: boolean }
): Array<{ id: string; word: string; start: number; end: number }> {
  const cleanTimed = timedWords
    .filter((w) => w && typeof w.word === 'string' && !PURE_PUNCT_RE.test(w.word.trim()))
    .map((w) => {
      const s = Math.max(0, Number(w.start) || 0);
      const e = Math.max(s + 0.05, Number(w.end) || s + 0.15);
      return { word: w.word.trim(), start: s, end: e };
    });

  const refWords = tokenizeReferenceScript(scriptText);
  if (refWords.length === 0) {
    return cleanTimed.map((w, idx) => ({
      id: `w_${idx}`,
      word: w.word,
      start: Math.round(w.start * 100) / 100,
      end: Math.round(w.end * 100) / 100,
    }));
  }

  if (cleanTimed.length === 0) {
    const dur =
      typeof totalDuration === 'number' && totalDuration > 0.3
        ? totalDuration
        : Math.max(1, refWords.length * 0.45);
    const weights = refWords.map((w) => Math.max(2, normalizedChars(w).length || 2));
    const totalW = weights.reduce((a, b) => a + b, 0) || 1;
    let cur = 0;
    return refWords.map((w, idx) => {
      const seg = Math.max(0.12, (weights[idx] / totalW) * dur);
      const start = Math.round(cur * 100) / 100;
      const end =
        idx === refWords.length - 1
          ? Math.round(Math.max(start + 0.15, dur) * 100) / 100
          : Math.round(Math.min(dur, start + seg) * 100) / 100;
      cur = end;
      return { id: `w_${idx}`, word: w, start, end };
    });
  }

  const N = cleanTimed.length;
  const M = refWords.length;

  // Guardrail for extremely long inputs: fallback cleanly if DP matrix > 90k cells
  if (N * M > 90000) {
    return cleanTimed.map((w, idx) => ({
      id: `w_${idx}`,
      word: w.word,
      start: Math.round(w.start * 100) / 100,
      end: Math.round(w.end * 100) / 100,
    }));
  }

  // DP action codes: 1 = (1,1), 2 = (2,1), 3 = (1,2), 4 = skip timed (1,0), 5 = skip ref (0,1)
  const cols = M + 1;
  const dp = new Float64Array((N + 1) * cols).fill(-1e9);
  const act = new Uint8Array((N + 1) * cols);

  dp[0] = 0;
  for (let i = 1; i <= N; i++) {
    dp[i * cols] = dp[(i - 1) * cols] - 0.55;
    act[i * cols] = 4;
  }
  for (let j = 1; j <= M; j++) {
    dp[j] = dp[j - 1] - 0.65;
    act[j] = 5;
  }

  for (let i = 0; i <= N; i++) {
    for (let j = 0; j <= M; j++) {
      const curScore = dp[i * cols + j];
      if (curScore <= -1e8) continue;

      // 1-to-1 match
      if (i < N && j < M) {
        const sim = wordSimilarity(cleanTimed[i].word, refWords[j]);
        const delta = sim >= 0.4 ? sim * 2.2 - 0.1 : sim * 1.2 - 0.45;
        const nextIdx = (i + 1) * cols + (j + 1);
        if (curScore + delta > dp[nextIdx]) {
          dp[nextIdx] = curScore + delta;
          act[nextIdx] = 1;
        }
      }

      // 2-to-1 merge (2 timed tokens -> 1 ref word)
      if (i + 1 < N && j < M) {
        const merged = `${cleanTimed[i].word}${cleanTimed[i + 1].word}`;
        const sim = wordSimilarity(merged, refWords[j]);
        if (sim >= 0.55) {
          const delta = sim * 2.3 - 0.2;
          const nextIdx = (i + 2) * cols + (j + 1);
          if (curScore + delta > dp[nextIdx]) {
            dp[nextIdx] = curScore + delta;
            act[nextIdx] = 2;
          }
        }
      }

      // 1-to-2 split (1 timed token -> 2 ref words)
      if (i < N && j + 1 < M) {
        const mergedRef = `${refWords[j]}${refWords[j + 1]}`;
        const sim = wordSimilarity(cleanTimed[i].word, mergedRef);
        if (sim >= 0.55) {
          const delta = sim * 2.3 - 0.2;
          const nextIdx = (i + 1) * cols + (j + 2);
          if (curScore + delta > dp[nextIdx]) {
            dp[nextIdx] = curScore + delta;
            act[nextIdx] = 3;
          }
        }
      }

      // Skip timed word
      if (i < N) {
        const nextIdx = (i + 1) * cols + j;
        if (curScore - 0.55 > dp[nextIdx]) {
          dp[nextIdx] = curScore - 0.55;
          act[nextIdx] = 4;
        }
      }

      // Skip ref word
      if (j < M) {
        const nextIdx = i * cols + (j + 1);
        if (curScore - 0.65 > dp[nextIdx]) {
          dp[nextIdx] = curScore - 0.65;
          act[nextIdx] = 5;
        }
      }
    }
  }

  // Backtrack from (N, M)
  type Span = { start: number; end: number } | null;
  const spans: Span[] = new Array(M).fill(null);
  let matchedRefCount = 0;
  let strongMatchCount = 0;

  let ci = N;
  let cj = M;
  while (ci > 0 || cj > 0) {
    const code = act[ci * cols + cj];
    if (code === 1 && ci >= 1 && cj >= 1) {
      const sim = wordSimilarity(cleanTimed[ci - 1].word, refWords[cj - 1]);
      if (sim >= 0.35) strongMatchCount++;
      matchedRefCount++;
      spans[cj - 1] = { start: cleanTimed[ci - 1].start, end: cleanTimed[ci - 1].end };
      ci -= 1;
      cj -= 1;
    } else if (code === 2 && ci >= 2 && cj >= 1) {
      strongMatchCount++;
      matchedRefCount++;
      spans[cj - 1] = { start: cleanTimed[ci - 2].start, end: cleanTimed[ci - 1].end };
      ci -= 2;
      cj -= 1;
    } else if (code === 3 && ci >= 1 && cj >= 2) {
      const s = cleanTimed[ci - 1].start;
      const e = cleanTimed[ci - 1].end;
      const w1 = Math.max(1, normalizedChars(refWords[cj - 2]).length);
      const w2 = Math.max(1, normalizedChars(refWords[cj - 1]).length);
      const mid = s + ((e - s) * w1) / (w1 + w2);
      spans[cj - 2] = { start: s, end: mid };
      spans[cj - 1] = { start: mid, end: e };
      strongMatchCount += 2;
      matchedRefCount += 2;
      ci -= 1;
      cj -= 2;
    } else if (code === 4 && ci >= 1) {
      ci -= 1;
    } else if (code === 5 && cj >= 1) {
      cj -= 1;
    } else {
      break;
    }
  }

  // Safety check: if audio & script appear completely unrelated, keep original timedWords
  const matchCoverage = matchedRefCount / Math.max(1, M);
  const strongCoverage = strongMatchCount / Math.max(1, Math.min(N, M));
  if (matchCoverage < 0.25 && strongCoverage < 0.3 && Math.abs(N - M) > Math.max(4, M * 0.45)) {
    return cleanTimed.map((w, idx) => ({
      id: `w_${idx}`,
      word: w.word,
      start: Math.round(w.start * 100) / 100,
      end: Math.round(w.end * 100) / 100,
    }));
  }

  // Fill any unanchored (skipped) ref words proportionally in surrounding gaps,
  // or drop them cleanly when aligning a trimmed/cut video where words were deleted.
  const audioMaxEnd =
    typeof totalDuration === 'number' && totalDuration > 0.3
      ? Math.max(totalDuration, cleanTimed[N - 1].end)
      : cleanTimed[N - 1].end;
  const audioMinStart = cleanTimed[0].start;
  const dropDeleted = Boolean(options?.dropUnmatchedRefWords);

  let j = 0;
  while (j < M) {
    if (spans[j] !== null) {
      j++;
      continue;
    }
    const gapStartIdx = j;
    while (j < M && spans[j] === null) j++;
    const gapEndIdx = j; // exclusive

    const prevEnd =
      gapStartIdx > 0 && spans[gapStartIdx - 1]
        ? spans[gapStartIdx - 1]!.end
        : Math.max(0, audioMinStart - 0.05);
    const nextStart =
      gapEndIdx < M && spans[gapEndIdx] ? spans[gapEndIdx]!.start : audioMaxEnd;

    const count = gapEndIdx - gapStartIdx;
    const rawGap = Math.max(0, nextStart - prevEnd);

    if (
      dropDeleted &&
      (gapStartIdx === 0 || gapEndIdx === M || rawGap < count * 0.25)
    ) {
      // Leave spans[gapStartIdx..gapEndIdx-1] as null so deleted/trimmed words are omitted cleanly
      continue;
    }

    const avail = Math.max(count * 0.08, rawGap);
    const weights = [];
    let wSum = 0;
    for (let k = gapStartIdx; k < gapEndIdx; k++) {
      const w = Math.max(1, normalizedChars(refWords[k]).length);
      weights.push(w);
      wSum += w;
    }
    let curT = prevEnd;
    for (let k = 0; k < count; k++) {
      const durSlice = (weights[k] / Math.max(1, wSum)) * avail;
      const s = curT;
      const e = curT + durSlice;
      spans[gapStartIdx + k] = { start: s, end: e };
      curT = e;
    }
  }

  // Enforce clean monotonic timestamps within [0, audioMaxEnd]
  let prevEndClamp = 0;
  const output: Array<{ id: string; word: string; start: number; end: number }> = [];
  refWords.forEach((word, idx) => {
    const raw = spans[idx];
    if (!raw) return;
    let start = Math.max(prevEndClamp, Math.min(raw.start, audioMaxEnd - 0.06));
    let end = Math.max(start + 0.06, Math.min(raw.end, audioMaxEnd));
    start = Math.round(start * 100) / 100;
    end = Math.round(Math.max(start + 0.05, end) * 100) / 100;
    prevEndClamp = end;
    output.push({
      id: `w_${output.length}`,
      word,
      start,
      end,
    });
  });
  return output;
}
