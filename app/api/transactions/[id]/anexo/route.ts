import { currentUser, fail, isUuid } from '../../../../../lib/auth.ts';
import { withUser } from '../../../../../lib/db.ts';
import { acceptedMime, MAX_FILE } from '../../../../../lib/files.ts';
import { getTransaction, updateTransaction } from '../../../../../lib/finance.ts';

/** Anexa (ou troca) o comprovante de um lançamento que já existe. Só guarda o arquivo: não passa pela IA. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await currentUser();
  const { id } = await params;
  if (!userId || !isUuid(id)) return fail('Lançamento não encontrado.', 404);
  const form = await req.formData().catch(() => null);
  const upload = form?.get('file');
  if (!(upload instanceof File) || !upload.size) return fail('Escolha uma foto ou PDF.');
  const mime = acceptedMime(upload.type);
  if (!mime || mime.startsWith('audio/')) return fail('Envie JPG, PNG, WebP ou PDF.');
  if (upload.size > MAX_FILE) return fail('O arquivo passou de 4 MB.', 413);
  const data = Buffer.from(await upload.arrayBuffer());
  return withUser(userId, async (q) => {
    await q('select pg_advisory_xact_lock(hashtext($1))', [userId]);
    const t = await getTransaction(q, userId, id);
    if (!t) return fail('Lançamento não encontrado.', 404);
    const [a] = await q('insert into attachments (user_id, mime, name, data) values ($1,$2,$3,$4) returning id',
      [userId, mime, upload.name.slice(0, 120) || 'comprovante', data]);
    const tx = await updateTransaction(q, userId, t, { attachmentId: a.id }, { source: 'app', text: `Comprovante: ${upload.name.slice(0, 120)}` }, 'anexado');
    return Response.json(tx);
  });
}
