/**
 * Formats file names for downloaded audio (.mp3, .wav) and subtitle (.srt) files.
 * Format: [Script_First_1_or_2_Words]_[Date_Time]_PlayVear.[extension]
 * Example: Hello_Friends_2026-11-02_14-50_PlayVear.mp3
 */
export function generatePlayVearFileName(
  scriptText?: string,
  extension: string = 'mp3',
  customDate?: Date | string | number
): string {
  // 1. Extract first 1 or 2 words from script
  let prefix = 'Voice';
  if (scriptText && typeof scriptText === 'string' && scriptText.trim()) {
    // Preserve Unicode letters (\p{L}), marks/vowel signs (\p{M}), numbers (\p{N})
    const clean = scriptText
      .replace(/[^\p{L}\p{M}\p{N}\s]/gu, '')
      .trim();
    const words = clean.split(/\s+/).filter(Boolean);
    if (words.length > 0) {
      prefix = words.slice(0, 2).join('_');
    }
  }

  // Clean illegal file system characters and constrain prefix length
  prefix = prefix.replace(/[/\\?%*:|"<>]/g, '_').substring(0, 40);

  // 2. Format Date and Time: DD + MMM (short) + HHmm (e.g., 02NOV_1450)
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const dateObj = customDate ? new Date(customDate) : new Date();
  const validDate = isNaN(dateObj.getTime()) ? new Date() : dateObj;
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = pad(validDate.getDate());
  const monthStr = MONTHS[validDate.getMonth()] || 'NOV';
  const hours = pad(validDate.getHours());
  const minutes = pad(validDate.getMinutes());
  const timestamp = `${day}${monthStr}_${hours}${minutes}`;

  // 3. PlayVear Brand Name and Extension
  const ext = extension.replace(/^\./, '').trim() || 'mp3';
  return `${prefix}_${timestamp}_PlayVear.${ext}`;
}
