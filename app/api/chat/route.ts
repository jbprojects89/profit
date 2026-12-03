import { aiWorks } from '../../../lib/ai.ts';
import { handleMessage } from '../../../lib/assistant.ts';
import { currentUser, fail } from '../../../lib/auth.ts';
import { acceptedMime, MAX_FILE } from '../../../lib/files.ts';

export const maxDuration = 150;

export async function POST(req: Request) {
  const userId = await currentUser();
  if (!userId) return fail('Entre na sua conta.', 401);
  const form = await req.formData().catch(() => null);
  if (!form) return fail('Mensagem inválida.');
  const text = String(form.get('text') ?? '').trim();
  if (text.length > 2000) return fail('A mensagem passou de 2.000 caracteres.');
  const option = String(form.get('option') ?? '').slice(0, 200) || undefined;
  const heard = String(form.get('heard') ?? '').trim().slice(0, 2000) || undefined;
  const upload = form.get('file');
  let file = null;
  if (upload instanceof File && upload.size > 0) {
    const mime = acceptedMime(upload.type);
    if (!mime) return fail('Envie áudio, JPG, PNG, WebP ou PDF.');
    if (upload.size > MAX_FILE) return fail('O arquivo passou de 4 MB.', 413);
    file = { mime, name: upload.name.slice(0, 120), data: Buffer.from(await upload.arrayBuffer()) };
  }
  if (!text && !file) return fail('Escreva ou grave um lançamento.');
  // Ditado do navegador, sem gravação: confere em paralelo se a IA já pode assumir as próximas.
  const spoken = !file && text !== '' && form.get('voice') === '1';
  const check = spoken ? aiWorks() : null;
  const reply = await handleMessage(userId, { text, file, option, heard, source: spoken || file?.mime.startsWith('audio/') ? 'audio' : 'texto' });
  return Response.json(check ? { ...reply, heardByAi: await check } : reply);
}
