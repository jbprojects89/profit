import { checkPassword, endSession, fail, hashPassword, startSession } from '../../../../lib/auth.ts';
import { system } from '../../../../lib/db.ts';
import { allowAttempt } from '../../../../lib/limits.ts';

export async function POST(req: Request, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  if (action === 'sair') {
    await endSession();
    return Response.json({ ok: true });
  }
  if (action !== 'entrar' && action !== 'criar') return fail('Ação desconhecida.', 404);

  const body = await req.json().catch(() => ({}));
  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 200) return fail('Informe um e-mail válido.');
  if (password.length > 200) return fail('A senha é longa demais.');
  if (!(await allowAttempt(email))) return fail('Muitas tentativas. Aguarde 15 minutos.', 429);

  if (action === 'criar') {
    const name = String(body.name ?? '').trim().slice(0, 80);
    if (!name) return fail('Informe seu nome.');
    if (password.length < 8) return fail('Use uma senha com pelo menos 8 caracteres.');
    const hash = await hashPassword(password);
    const [u] = await system((q) => q(
      'insert into users (name,email,password_hash) values ($1,$2,$3) on conflict (email) do nothing returning id',
      [name, email, hash]));
    if (!u) return fail('Já existe uma conta com esse e-mail. Entre com sua senha.', 409);
    await startSession(u.id);
  } else {
    const [u] = await system((q) => q('select id, password_hash from users where email=$1', [email]));
    if (!(await checkPassword(password, u?.password_hash))) return fail('E-mail ou senha incorretos. Se ainda não tem conta, toque em Criar uma conta nova.', 401);
    await startSession(u.id);
  }
  return Response.json({ ok: true });
}
