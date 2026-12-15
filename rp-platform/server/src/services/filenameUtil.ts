/**
 * Fixes Multer/Busboy UTF-8 filenames that were decoded as Latin-1 (causing mojibake like `ç‹ ç¥žæŠš`).
 * Safe on ASCII and already-valid UTF-8 strings.
 */
export function decodeUploadFilename(rawName: string): string {
  if (!rawName) return rawName;
  // If it already contains CJK characters, it's already properly decoded UTF-8
  if (/[\u4e00-\u9fff]/.test(rawName)) return rawName;
  try {
    const decoded = Buffer.from(rawName, 'latin1').toString('utf8');
    // Accept decoded string only if it contains no replacement characters and differs
    if (decoded && !decoded.includes('\uFFFD') && decoded !== rawName) {
      return decoded;
    }
  } catch {
    // ignore
  }
  return rawName;
}
