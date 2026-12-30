/**
 * Computes a fast, stable fingerprint for a PDF file without hashing gigabytes.
 * Reads the first 64 KB, last 64 KB, and exact byte length.
 */
export async function computePdfFingerprint(file: Blob): Promise<string> {
  const CHUNK = 64 * 1024;
  const size = file.size;
  const headSlice = file.slice(0, Math.min(CHUNK, size));
  const tailStart = Math.max(0, size - CHUNK);
  const tailSlice = size > CHUNK ? file.slice(tailStart, size) : new Blob([]);

  const [headBuf, tailBuf] = await Promise.all([headSlice.arrayBuffer(), tailSlice.arrayBuffer()]);
  const sizeBytes = new TextEncoder().encode(`len:${size}:`);
  const combined = new Uint8Array(sizeBytes.length + headBuf.byteLength + tailBuf.byteLength);
  combined.set(sizeBytes, 0);
  combined.set(new Uint8Array(headBuf), sizeBytes.length);
  combined.set(new Uint8Array(tailBuf), sizeBytes.length + headBuf.byteLength);

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hashBuffer = await crypto.subtle.digest('SHA-256', combined);
    const bytes = new Uint8Array(hashBuffer);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    return `v1_${size}_${hex.slice(0, 32)}`;
  }

  // Deterministic lightweight fallback if Web Crypto is unavailable
  let acc = 2166136261;
  for (let i = 0; i < combined.length; i++) {
    acc ^= combined[i];
    acc = Math.imul(acc, 16777619);
  }
  return `v1_${size}_${(acc >>> 0).toString(16)}`;
}
