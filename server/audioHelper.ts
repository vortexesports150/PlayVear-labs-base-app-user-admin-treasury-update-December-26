/**
 * Converts 16-bit linear PCM audio buffer to standard WAV format.
 */
export function pcmToWav(
  pcmBuffer: Buffer,
  sampleRate = 24000,
  numChannels = 1,
  bitDepth = 16
): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * numChannels * (bitDepth / 8);
  const blockAlign = numChannels * (bitDepth / 8);
  const dataSize = pcmBuffer.length;

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // Subchunk1Size
  header.writeUInt16LE(1, 20); // AudioFormat 1 = PCM
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitDepth, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

let cachedMp3EncoderClass: any = null;

async function getMp3EncoderClass() {
  if (!cachedMp3EncoderClass) {
    const lame = await import('@breezystack/lamejs');
    cachedMp3EncoderClass = lame.Mp3Encoder || (lame as any).default?.Mp3Encoder;
  }
  return cachedMp3EncoderClass;
}

/**
 * Converts 16-bit linear PCM audio buffer to standard MP3 format.
 */
export async function pcmToMp3(
  pcmBuffer: Buffer,
  sampleRate = 24000,
  channels = 1,
  kbps = 128
): Promise<{ buffer: Buffer; format: 'mp3' | 'wav'; mimeType: string }> {
  try {
    const Mp3Encoder = await getMp3EncoderClass();
    if (!Mp3Encoder) {
      throw new Error('Mp3Encoder is not available');
    }

    const mp3encoder = new Mp3Encoder(channels, sampleRate, kbps);
    const sampleCount = Math.floor(pcmBuffer.length / 2);
    const samples = new Int16Array(sampleCount);

    for (let i = 0; i < sampleCount; i++) {
      samples[i] = pcmBuffer.readInt16LE(i * 2);
    }

    const mp3Chunks: Buffer[] = [];
    const chunkSize = 1152;

    for (let i = 0; i < samples.length; i += chunkSize) {
      const chunk = samples.subarray(i, i + chunkSize);
      const mp3buf = mp3encoder.encodeBuffer(chunk);
      if (mp3buf && mp3buf.length > 0) {
        mp3Chunks.push(Buffer.from(mp3buf));
      }
    }

    const mp3End = mp3encoder.flush();
    if (mp3End && mp3End.length > 0) {
      mp3Chunks.push(Buffer.from(mp3End));
    }

    if (mp3Chunks.length === 0) {
      const wavBuf = pcmToWav(pcmBuffer, sampleRate, channels, 16);
      return { buffer: wavBuf, format: 'wav', mimeType: 'audio/wav' };
    }

    const mp3Buffer = Buffer.concat(mp3Chunks);
    return { buffer: mp3Buffer, format: 'mp3', mimeType: 'audio/mpeg' };
  } catch (err) {
    console.error('Error during MP3 encoding, falling back to valid WAV:', err);
    const wavBuf = pcmToWav(pcmBuffer, sampleRate, channels, 16);
    return { buffer: wavBuf, format: 'wav', mimeType: 'audio/wav' };
  }
}

/**
 * Inspects magic bytes and normalizes ANY TTS audio output (RIFF/streaming WAV,
 * MP3, OGG/Opus, WebM, FLAC, AAC, or headerless linear PCM) into a valid,
 * universally playable MP3 (audio/mpeg) with accurate duration metadata.
 */
export async function normalizeVoiceAudioToMp3(
  rawBuffer: Buffer,
  mimeType: string = 'audio/wav',
  sampleRateHint: number = 24000
): Promise<{ audioBase64: string; mimeType: string; format: 'mp3' | 'wav'; duration?: number }> {
  const { execFile } = await import('child_process');
  const { promisify } = await import('util');
  const fs = await import('fs');
  const os = await import('os');
  const path = await import('path');
  const crypto = await import('crypto');
  const execFileAsync = promisify(execFile);

  if (!rawBuffer || rawBuffer.length === 0) {
    throw new Error('Empty audio buffer received from TTS engine.');
  }

  const isWav =
    rawBuffer.length >= 12 &&
    rawBuffer[0] === 0x52 &&
    rawBuffer[1] === 0x49 &&
    rawBuffer[2] === 0x46 &&
    rawBuffer[3] === 0x46 &&
    rawBuffer[8] === 0x57 &&
    rawBuffer[9] === 0x41 &&
    rawBuffer[10] === 0x56 &&
    rawBuffer[11] === 0x45;

  const isMp3 =
    rawBuffer.length >= 4 &&
    ((rawBuffer[0] === 0x49 && rawBuffer[1] === 0x44 && rawBuffer[2] === 0x33) ||
      (rawBuffer[0] === 0xff && (rawBuffer[1] & 0xe0) === 0xe0));

  const isOgg =
    rawBuffer.length >= 4 &&
    rawBuffer[0] === 0x4f &&
    rawBuffer[1] === 0x67 &&
    rawBuffer[2] === 0x67 &&
    rawBuffer[3] === 0x53;

  const isFlac =
    rawBuffer.length >= 4 &&
    rawBuffer[0] === 0x66 &&
    rawBuffer[1] === 0x4c &&
    rawBuffer[2] === 0x61 &&
    rawBuffer[3] === 0x43;

  const isWebm =
    rawBuffer.length >= 4 &&
    rawBuffer[0] === 0x1a &&
    rawBuffer[1] === 0x45 &&
    rawBuffer[2] === 0xdf &&
    rawBuffer[3] === 0xa3;

  const isMp4 =
    rawBuffer.length >= 8 &&
    rawBuffer[4] === 0x66 &&
    rawBuffer[5] === 0x74 &&
    rawBuffer[6] === 0x79 &&
    rawBuffer[7] === 0x70;

  const lowerMime = (mimeType || '').toLowerCase();
  const hasKnownContainer = isWav || isMp3 || isOgg || isFlac || isWebm || isMp4;

  // Parse sample rate from mimeType if present
  let sampleRate = sampleRateHint || 24000;
  const rateMatch = lowerMime.match(/rate=(\d+)/i);
  if (rateMatch && rateMatch[1]) {
    const parsedRate = parseInt(rateMatch[1], 10);
    if (parsedRate >= 8000 && parsedRate <= 96000) {
      sampleRate = parsedRate;
    }
  } else if (lowerMime.includes('44100')) {
    sampleRate = 44100;
  } else if (lowerMime.includes('48000')) {
    sampleRate = 48000;
  } else if (lowerMime.includes('16000')) {
    sampleRate = 16000;
  }

  const tmpDir = os.tmpdir();
  const uid = crypto.randomBytes(8).toString('hex');
  const inExt = isWav
    ? '.wav'
    : isMp3
    ? '.mp3'
    : isOgg
    ? '.ogg'
    : isFlac
    ? '.flac'
    : isWebm
    ? '.webm'
    : isMp4
    ? '.m4a'
    : '.pcm';
  const inPath = path.join(tmpDir, `pv_tts_in_${uid}${inExt}`);
  const outPath = path.join(tmpDir, `pv_tts_out_${uid}.mp3`);

  try {
    await fs.promises.writeFile(inPath, rawBuffer);

    const ffArgs: string[] = ['-y', '-nostats', '-loglevel', 'error'];
    if (!hasKnownContainer) {
      // Raw linear PCM input: detect signed endianness from MIME if specified
      const isBigEndian = lowerMime.includes('endianness=big') || lowerMime.includes('pcm_s16be');
      ffArgs.push(
        '-f',
        isBigEndian ? 's16be' : 's16le',
        '-ar',
        String(sampleRate),
        '-ac',
        '1'
      );
    }
    ffArgs.push(
      '-i',
      inPath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      '44100',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '192k',
      '-write_xing',
      '1',
      outPath
    );

    await execFileAsync('ffmpeg', ffArgs, { timeout: 30000 });

    if (fs.existsSync(outPath)) {
      const mp3Buf = await fs.promises.readFile(outPath);
      if (mp3Buf.length > 256) {
        let probedDuration: number | undefined;
        try {
          const { stdout } = await execFileAsync(
            'ffprobe',
            ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', outPath],
            { timeout: 10000 }
          );
          const parsedDur = parseFloat(String(stdout || '').trim());
          if (Number.isFinite(parsedDur) && parsedDur > 0) {
            probedDuration = parsedDur;
          }
        } catch {
          // Ignore probe error
        }
        console.log(
          `[AudioHelper] Normalized voice (${inExt}, ${rawBuffer.length}B) -> MP3 (${mp3Buf.length}B, ${probedDuration ? probedDuration.toFixed(2) + 's' : 'dur=unknown'})`
        );
        return {
          audioBase64: mp3Buf.toString('base64'),
          mimeType: 'audio/mpeg',
          format: 'mp3',
          duration: probedDuration,
        };
      }
    }
  } catch (ffErr) {
    console.warn('[AudioHelper] FFmpeg MP3 normalization fallback:', (ffErr as any)?.message || ffErr);
  } finally {
    fs.promises.unlink(inPath).catch(() => {});
    fs.promises.unlink(outPath).catch(() => {});
  }

  // Fallback if FFmpeg fails
  if (isWav) {
    return { audioBase64: rawBuffer.toString('base64'), mimeType: 'audio/wav', format: 'wav' };
  }
  if (isMp3) {
    return { audioBase64: rawBuffer.toString('base64'), mimeType: 'audio/mpeg', format: 'mp3' };
  }
  const encoded = await pcmToMp3(rawBuffer, sampleRate, 1, 192);
  return {
    audioBase64: encoded.buffer.toString('base64'),
    mimeType: encoded.mimeType,
    format: encoded.format,
  };
}

