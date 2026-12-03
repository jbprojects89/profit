import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { cookies } from 'next/headers.js';
import { system } from './db.ts';

const derive = promisify(scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
const COOKIE = 'profit_session';
const DAYS = 30;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt, 64)).toString('hex')}`;
}

// Usado quando o e-mail não existe, para o tempo de resposta não revelar isso.
const DUMMY = `${'00'.repeat(16)}:${'00'.repeat(64)}`;

export async function checkPassword(password: string, stored: string | null | undefined) {
  const [salt, hash] = (stored ?? DUMMY).split(':');
  const got = await derive(password, Buffer.from(salt, 'hex'), 64);
  return timingSafeEqual(got, Buffer.from(hash, 'hex')) && Boolean(stored);
}

export async function startSession(userId: string) {
  const token = randomBytes(32).toString('base64url');
  await system(async (q) => {
    await q('delete from sessions where expires_at < now()');
    await q(`insert into sessions (token_hash, user_id, expires_at) values ($1,$2, now() + make_interval(days => $3::int))`,
      [sha(token), userId, DAYS]);
  });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: DAYS * 86400,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await system((q) => q('delete from sessions where token_hash=$1', [sha(token)]));
  jar.delete(COOKIE);
}

export async function currentUser(): Promise<string | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [r] = await system((q) => q('select user_id from sessions where token_hash=$1 and expires_at > now()', [sha(token)]));
  return r?.user_id ?? null;
}


export const fail = (error: string, status = 400) => Response.json({ error }, { status });
export const isUuid = (s: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
