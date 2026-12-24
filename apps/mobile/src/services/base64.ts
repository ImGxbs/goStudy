/**
 * Minimal base64 decoder (no atob dependency: Hermes availability
 * varies). Used by the legacy file-read fallback for import and by
 * the embedded question seed (~5 MB of base64 decoded on the JS
 * thread), so it decodes through a lookup table into a preallocated
 * buffer instead of regex-cleaning + indexOf per character.
 */
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < B64.length; i++) LOOKUP[B64.charCodeAt(i)] = i;

export function decodeBase64(text: string): Uint8Array {
  let valid = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 128 && LOOKUP[code]! >= 0) valid += 1;
  }
  const bytes = new Uint8Array(Math.floor((valid * 3) / 4) + 3);
  let written = 0;
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 128) continue;
    const value = LOOKUP[code]!;
    if (value < 0) continue;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[written] = (buffer >> bits) & 0xff;
      written += 1;
    }
  }
  return bytes.subarray(0, written);
}
