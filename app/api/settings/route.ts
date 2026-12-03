import { randomInt } from 'node:crypto';
import { currentUser, fail } from '../../../lib/auth.ts';
import { system } from '../../../lib/db.ts';
import { openToAll, publicNumber, uazapiReady } from '../../../lib/uazapi.ts';
import { whatsappReady } from '../../../lib/whatsapp.ts';

export async function POST(req: Request) {
  const userId = await currentUser();
  if (!userId) return fail('Entre na sua conta.', 401);
  const b = await req.json().catch(() => ({}));
  if (b.action === 'saldo-inicial') {
    if (!Number.isSafeInteger(b.cents) || Math.abs(b.cents) > 1e11) return fail('Informe um valor válido.');
    await system((q) => q('update users set opening_balance_cents=$2 where id=$1', [userId, b.cents]));
    return Response.json({ ok: true });
  }
  if (b.action === 'codigo-whatsapp') {
    const code = String(randomInt(1e7, 1e8));
    await system((q) => q(
      `update users set link_code=$2, link_code_expires=now() + interval '10 minutes' where id=$1`, [userId, code]));
    // Só dígitos, com DDI: é o número que o usuário abre no WhatsApp.
    const number = publicNumber();
    return Response.json({ code, self: uazapiReady() && !openToAll() && !whatsappReady(), link: number ? `https://wa.me/${number}?text=vincular%20${code}` : null });
  }
  if (b.action === 'desvincular-whatsapp') {
    // Conta criada pelo WhatsApp não tem senha: sem o número, ninguém mais entraria nela.
    const done = await system((q) => q('update users set whatsapp_phone=null where id=$1 and password_hash is not null returning id', [userId]));
    if (!done.length) return fail('Esta conta só é acessada pelo WhatsApp. Crie uma conta com e-mail e vincule este número a ela.');
    return Response.json({ ok: true });
  }
  return fail('Ação desconhecida.');
}
