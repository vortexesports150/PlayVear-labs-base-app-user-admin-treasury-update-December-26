/**
 * Generates and downloads an SRT subtitle file from Bengali script text and audio duration.
 * Provides precise word-by-word time-to-time timestamps matching spoken speech rhythm.
 */
export function generateSrtContent(scriptText: string = '', totalDuration: number = 5): string {
  if (!scriptText || !scriptText.trim()) {
    return '1\n00:00:00,000 --> 00:00:05,000\n[Bangla Audio]\n';
  }

  // Extract all words while preserving Bengali & English characters and punctuation
  const words = scriptText.trim().split(/\s+/).filter((w) => w.length > 0);
  if (words.length === 0) {
    return '1\n00:00:00,000 --> 00:00:05,000\n[Bangla Audio]\n';
  }

  const duration = totalDuration > 0 ? totalDuration : Math.max(1, words.length * 0.45);

  // Calculate weighted word duration based on character count and natural pauses
  const wordWeights = words.map((word) => {
    let weight = Math.max(1, word.length);
    // Add extra pause weight for punctuation endings
    if (/[।!?]$/.test(word)) {
      weight += 2.2;
    } else if (/[,;]$/.test(word)) {
      weight += 1.0;
    }
    return weight;
  });

  const totalWeight = wordWeights.reduce((sum, w) => sum + w, 0);

  let currentTime = 0;
  let srtOutput = '';

  words.forEach((word, index) => {
    const weight = wordWeights[index];
    const rawWordDuration = (weight / totalWeight) * duration;
    
    // Ensure smooth minimum display time (at least 150ms)
    const wordDuration = Math.max(0.15, rawWordDuration);
    const startTime = currentTime;
    let endTime = startTime + wordDuration;

    // Boundary check: last word should finish at or slightly before total duration
    if (index === words.length - 1) {
      endTime = Math.max(startTime + 0.2, duration);
    } else if (endTime > duration) {
      endTime = duration;
    }

    srtOutput += `${index + 1}\n`;
    srtOutput += `${formatSrtTimestamp(startTime)} --> ${formatSrtTimestamp(endTime)}\n`;
    srtOutput += `${word}\n\n`;

    currentTime = endTime;
  });

  return srtOutput;
}

export interface TimedWordInput {
  id?: string;
  word: string;
  start: number;
  end: number;
}

/**
 * Generates an exact SRT subtitle string directly from spoken word-level timestamps (e.g. Cartesia V4).
 */
export function generateSrtFromWordTimestamps(wordTimestamps: TimedWordInput[] = []): string {
  const validWords = (wordTimestamps || [])
    .map((w) => ({
      word: String(w.word || '').trim(),
      start: Math.max(0, Number(w.start) || 0),
      end: Math.max(0, Number(w.end) || 0),
    }))
    .filter((w) => w.word.length > 0);

  if (validWords.length === 0) {
    return '1\n00:00:00,000 --> 00:00:05,000\n[Bangla Audio]\n';
  }

  let srtOutput = '';
  let prevEnd = 0;

  validWords.forEach((item, index) => {
    const startTime = Math.max(prevEnd, item.start);
    const endTime = Math.max(startTime + 0.08, item.end);
    prevEnd = endTime;

    srtOutput += `${index + 1}\n`;
    srtOutput += `${formatSrtTimestamp(startTime)} --> ${formatSrtTimestamp(endTime)}\n`;
    srtOutput += `${item.word}\n\n`;
  });

  return srtOutput;
}

function formatSrtTimestamp(seconds: number): string {
  const safe = Math.max(0, Number(seconds) || 0);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const millis = Math.min(999, Math.round((safe % 1) * 1000));

  const pad = (num: number, size: number = 2) => String(num).padStart(size, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)},${pad(millis, 3)}`;
}

export function downloadSrtFile(
  scriptText?: string,
  duration?: number,
  filename: string = 'subtitle.srt',
  rawSrtContent?: string
): void {
  const content =
    rawSrtContent && rawSrtContent.trim()
      ? rawSrtContent
      : generateSrtContent(scriptText, duration);
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const cleanFilename = (filename || 'subtitle').replace(/[^a-zA-Z0-9_\u0980-\u09FF.-]/g, '_');
  a.download = cleanFilename.endsWith('.srt') ? cleanFilename : `${cleanFilename}.srt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface ParsedSrtSegment {
  index: number;
  startTime: number; // in seconds
  endTime: number;   // in seconds
  text: string;
}

/**
 * Parses raw SRT string into array of timed segments.
 */
export function parseSrtContent(srtText: string): ParsedSrtSegment[] {
  if (!srtText || typeof srtText !== 'string') return [];

  const normalized = srtText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const blocks = normalized.split(/\n\s*\n/);
  const segments: ParsedSrtSegment[] = [];

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) continue;

    let index = 0;
    let timeLine = '';
    let textLines: string[] = [];

    // Format: Line 1 = index or time, Line 2 = time or text
    if (lines[0].includes('-->')) {
      timeLine = lines[0];
      textLines = lines.slice(1);
    } else if (lines.length >= 2 && lines[1].includes('-->')) {
      index = parseInt(lines[0], 10) || 0;
      timeLine = lines[1];
      textLines = lines.slice(2);
    }

    if (!timeLine) continue;

    const [startStr, endStr] = timeLine.split('-->').map((s) => s.trim());
    if (!startStr || !endStr) continue;

    const startTime = parseSrtTimestampToSeconds(startStr);
    const endTime = parseSrtTimestampToSeconds(endStr);
    const text = textLines.join(' ');

    if (!isNaN(startTime) && !isNaN(endTime) && endTime > startTime) {
      segments.push({
        index: index || segments.length + 1,
        startTime,
        endTime,
        text,
      });
    }
  }

  return segments;
}

function parseSrtTimestampToSeconds(timestamp: string): number {
  const clean = timestamp.trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length === 3) {
    const hrs = parseFloat(parts[0]) || 0;
    const mins = parseFloat(parts[1]) || 0;
    const secs = parseFloat(parts[2]) || 0;
    return hrs * 3600 + mins * 60 + secs;
  } else if (parts.length === 2) {
    const mins = parseFloat(parts[0]) || 0;
    const secs = parseFloat(parts[1]) || 0;
    return mins * 60 + secs;
  }
  return parseFloat(clean) || 0;
}

/**
 * Converts a stored SRT string back into word-level timestamps so History items can bypass Whisper transcription.
 */
export function parseSrtToWordTimestamps(srtText: string): TimedWordInput[] {
  const segments = parseSrtContent(srtText);
  if (segments.length === 0) return [];

  const result: TimedWordInput[] = [];
  for (const seg of segments) {
    const words = seg.text.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;

    if (words.length === 1) {
      result.push({
        id: `srt_${result.length}`,
        word: words[0],
        start: seg.startTime,
        end: Math.max(seg.startTime + 0.08, seg.endTime),
      });
      continue;
    }

    const totalDur = Math.max(0.15, seg.endTime - seg.startTime);
    const weights = words.map((w) => Math.max(1, w.length));
    const totalWeight = weights.reduce((sum, w) => sum + w, 0);
    let cursor = seg.startTime;

    words.forEach((word, idx) => {
      const dur = idx === words.length - 1
        ? Math.max(0.06, seg.endTime - cursor)
        : (weights[idx] / totalWeight) * totalDur;
      const start = cursor;
      const end = idx === words.length - 1 ? Math.max(start + 0.06, seg.endTime) : start + dur;
      result.push({
        id: `srt_${result.length}`,
        word,
        start,
        end,
      });
      cursor = end;
    });
  }

  return result;
}

