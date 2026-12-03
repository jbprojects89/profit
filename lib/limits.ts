import { system } from './db.ts';

/** Até 10 tentativas por chave a cada 15 minutos. */
export async function allowAttempt(key: string) {
  return system(async (q) => {
    await q(`delete from login_attempts where at < now() - interval '15 minutes'`);
    const [r] = await q('select count(*)::int as n from login_attempts where key=$1', [key]);
    if (r.n >= 10) return false;
    await q('insert into login_attempts (key) values ($1)', [key]);
    return true;
  });
}
