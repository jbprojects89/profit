// Limite abaixo do teto de 4,5 MB por requisição da Vercel.
export const MAX_FILE = 4 * 1024 * 1024;

const ALLOWED = new Set([
  'audio/wav', 'audio/mpeg', 'audio/ogg', 'audio/aac', 'audio/flac', 'audio/mp4',
  'image/jpeg', 'image/png', 'image/webp', 'application/pdf',
]);

/** "audio/ogg; codecs=opus" -> "audio/ogg"; null se o tipo não é aceito. */
const SAME: Record<string, string> = { 'audio/x-m4a': 'audio/mp4', 'audio/m4a': 'audio/mp4', 'audio/x-wav': 'audio/wav', 'audio/mp3': 'audio/mpeg' };
export function acceptedMime(raw: string) {
  const plain = raw.split(';')[0].trim().toLowerCase();
  const mime = SAME[plain] ?? plain;
  return ALLOWED.has(mime) ? mime : null;
}
