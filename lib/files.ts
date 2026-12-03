// Limite abaixo do teto de 4,5 MB por requisição da Vercel.
export const MAX_FILE = 4 * 1024 * 1024;

const ALLOWED = new Set([
  'audio/wav', 'audio/mpeg', 'audio/ogg', 'audio/aac', 'audio/flac',
  'image/jpeg', 'image/png', 'image/webp', 'application/pdf',
]);

/** "audio/ogg; codecs=opus" -> "audio/ogg"; null se o tipo não é aceito. */
export function acceptedMime(raw: string) {
  const mime = raw.split(';')[0].trim().toLowerCase();
  return ALLOWED.has(mime) ? mime : null;
}
