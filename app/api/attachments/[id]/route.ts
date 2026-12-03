import { currentUser, fail, isUuid } from '../../../../lib/auth.ts';
import { withUser } from '../../../../lib/db.ts';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await currentUser();
  const { id } = await params;
  if (!userId || !isUuid(id)) return fail('Arquivo não encontrado.', 404);
  const [a] = await withUser(userId, (q) => q('select mime, data from attachments where user_id=$1 and id=$2', [userId, id]));
  if (!a) return fail('Arquivo não encontrado.', 404);
  return new Response(new Uint8Array(a.data), {
    headers: { 'content-type': a.mime, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' },
  });
}
