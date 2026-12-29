// Link de acesso ao app, pedido pelo WhatsApp. Só o hash fica no banco.
import { createHash, randomBytes } from 'node:crypto';
import { system } from './db.ts';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/** Endereço público do app, o que se manda a outras pessoas; vazio fora da Vercel sem APP_URL. */
export function baseUrl() {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return (process.env.APP_URL || (host ? `https://${host}` : '')).replace(/\/+$/, '');
}

export async function createLoginLink(userId: string) {
  const base = baseUrl();
  if (!base) return null;
  const token = randomBytes(32).toString('base64url');
  await system(async (q) => {
    await q('delete from login_links where expires_at < now() or user_id=$1', [userId]);
    await q(`insert into login_links (token_hash, user_id, expires_at) values ($1,$2, now() + interval '10 minutes')`, [sha(token), userId]);
  });
  return `${base}/entrar?t=${token}`;
}

/** Consome o link e devolve a conta; null se venceu ou já foi usado. */
export async function useLoginLink(token: string): Promise<string | null> {
  const [r] = await system((q) => q('delete from login_links where token_hash=$1 and expires_at > now() returning user_id', [sha(token)]));
  return r?.user_id ?? null;
}
