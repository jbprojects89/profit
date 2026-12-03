import { currentUser, fail, isUuid } from '../../../lib/auth.ts';
import { buildDocument } from '../../../lib/documents.ts';
import { parseDocId } from '../../../lib/menu.ts';

export async function GET(req: Request) {
  const userId = await currentUser();
  if (!userId) return fail('Entre na sua conta.', 401);
  const p = new URL(req.url).searchParams;
  const spec = parseDocId(`doc:${p.get('kind')}:${p.get('format')}:${p.get('ref') ?? ''}`);
  if (!spec || (spec.kind === 'lancamento' && !isUuid(spec.ref))) return fail('Documento desconhecido.', 404);
  const file = await buildDocument(userId, spec);
  if (!file) return fail('Esse lançamento não existe mais.', 404);
  return new Response(new Uint8Array(file.data), { headers: {
    'content-type': file.mime, 'content-disposition': `${p.has('ver') ? 'inline' : 'attachment'}; filename="${file.name}"`,
    'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
  } });
}
