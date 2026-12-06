/**
 * Centralized customer-facing error sanitizer.
 * Technical, server, FFmpeg, network, API, and internal runtime errors are
 * always masked as "Something error" in the customer UI, while full diagnostic
 * details continue to be logged to the console and Admin Panel history.
 */

export const GENERIC_USER_ERROR = 'Something error';

const TECHNICAL_ERROR_PATTERN =
  /\b(ffmpeg|ffprobe|maxbuffer|stderr|stdout|enoent|econn|etimedout|err_|http\s*\d{3}|\b5\d\d\b|\b404\b|\b401\b|\b403\b|groq|cartesia|fal[_\s-]|firebase|oauth|cloudflare|r2\b|api\s*key|secret|token|syntaxerror|typeerror|referenceerror|networkerror|failed to fetch|stack|internal server|bad gateway|proxy|socket|blob|canvas|filereader|arraybuffer|buffer|stream|exit code|killed|sigkill|sigterm|cdn|json|parse)\b/i;

/**
 * Returns the original message ONLY if it matches an explicitly allowed
 * non-technical user-action notice (e.g. file size / duration / credit limit)
 * and contains no technical/internal details. Otherwise returns "Something error".
 */
export function toUserError(
  rawMessage?: unknown,
  allowPatterns?: RegExp[]
): string {
  if (typeof rawMessage !== 'string') {
    return GENERIC_USER_ERROR;
  }
  const trimmed = rawMessage.trim();
  if (!trimmed || TECHNICAL_ERROR_PATTERN.test(trimmed)) {
    return GENERIC_USER_ERROR;
  }
  if (allowPatterns && allowPatterns.some((pattern) => pattern.test(trimmed))) {
    return trimmed;
  }
  return GENERIC_USER_ERROR;
}
