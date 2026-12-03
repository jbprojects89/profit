import { currentUser, fail, isUuid } from '../../../../lib/auth.ts';
import { withUser } from '../../../../lib/db.ts';
import { deleteTransaction, getTransaction, settle, updateTransaction } from '../../../../lib/finance.ts';
import { readInput } from '../../../../lib/input.ts';

type Ctx = { params: Promise<{ id: string }> };
const APP = { source: 'app' as const };

async function open(ctx: Ctx) {
  const [userId, { id }] = [await currentUser(), await ctx.params];
  return userId && isUuid(id) ? { userId, id } : null;
}

/** Trilha cronológica do lançamento. */
export async function GET(_: Request, ctx: Ctx) {
  const c = await open(ctx);
  if (!c) return fail('Lançamento não encontrado.', 404);
  const rows = await withUser(c.userId, (q) => q(
    `select id::text as id, type, source, original_text as text, before, after, created_at as at
     from events where user_id=$1 and transaction_id=$2 order by events.id`, [c.userId, c.id]));
  return Response.json(rows);
}

export async function PATCH(req: Request, ctx: Ctx) {
  const c = await open(ctx);
  if (!c) return fail('Lançamento não encontrado.', 404);
  const b = await req.json().catch(() => null);
  return withUser(c.userId, async (q) => {
    await q('select pg_advisory_xact_lock(hashtext($1))', [c.userId]);
    const t = await getTransaction(q, c.userId, c.id);
    if (!t) return fail('Lançamento não encontrado.', 404);
    if (b?.action === 'quitar') {
      if (t.kind !== 'a_pagar' && t.kind !== 'a_receber') return fail('Esse lançamento já foi quitado.', 409);
      return Response.json(await settle(q, c.userId, t, APP));
    }
    const input = readInput(b);
    if (typeof input === 'string') return fail(input);
    return Response.json(await updateTransaction(q, c.userId, t, input, APP));
  });
}

export async function DELETE(_: Request, ctx: Ctx) {
  const c = await open(ctx);
  if (!c) return fail('Lançamento não encontrado.', 404);
  return withUser(c.userId, async (q) => {
    const t = await getTransaction(q, c.userId, c.id);
    if (!t) return fail('Lançamento não encontrado.', 404);
    await deleteTransaction(q, c.userId, t, APP);
    return Response.json({ ok: true });
  });
}
