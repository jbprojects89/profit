import { currentUser, fail } from '../../../lib/auth.ts';
import { withUser } from '../../../lib/db.ts';
import { createTransaction } from '../../../lib/finance.ts';
import { readInput } from '../../../lib/input.ts';

export async function POST(req: Request) {
  const userId = await currentUser();
  if (!userId) return fail('Entre na sua conta.', 401);
  const input = readInput(await req.json().catch(() => null));
  if (typeof input === 'string') return fail(input);
  return Response.json(await withUser(userId, (q) => createTransaction(q, userId, { ...input, attachmentId: null }, { source: 'app' })));
}
