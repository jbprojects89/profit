import { currentUser, fail } from '../../../lib/auth.ts';
import { system, withUser } from '../../../lib/db.ts';
import { listTransactions, summarize } from '../../../lib/finance.ts';
import { listFiles } from '../../../lib/months.ts';
import { aiBy, aiReady } from '../../../lib/ai.ts';
import { baseUrl } from '../../../lib/links.ts';
import { readPrefs } from '../../../lib/notices.ts';
import { openToAll, uazapiReady } from '../../../lib/uazapi.ts';
import { whatsappReady } from '../../../lib/whatsapp.ts';
import type { AppState } from '../../../lib/types.ts';

export async function GET() {
  const userId = await currentUser();
  if (!userId) return fail('Entre na sua conta.', 401);
  const [u] = await system((q) => q(
    'select name, whatsapp_phone, opening_balance_cents::float8 as opening from users where id=$1', [userId]));
  const { transactions, files, messages, prefs } = await withUser(userId, async (q) => {
    const transactions = await listTransactions(q, userId);
    return {
      prefs: await readPrefs(q, userId),
      transactions,
      files: await listFiles(q, userId, transactions),
      messages: await q(
        `select m.id::text as id, m.role, m.source, m.text, m.attachment_id, m.payload, a.mime, a.name, m.created_at
         from messages m left join attachments a on a.id = m.attachment_id
         where m.user_id=$1 order by m.id desc limit 80`, [userId]),
    };
  });
  const state: AppState = {
    user: { name: u.name, whatsapp: u.whatsapp_phone, openingBalance: u.opening },
    appUrl: baseUrl(),
    whatsappReady: whatsappReady() || uazapiReady(),
    whatsappPersonal: uazapiReady() && !openToAll() && !whatsappReady(),
    ai: aiReady(),
    aiBy: aiBy(),
    notices: uazapiReady() ? prefs : null,
    summary: summarize(transactions, u.opening),
    transactions,
    files,
    messages: messages.reverse().map((m) => ({
      id: m.id, role: m.role, source: m.source, text: m.text,
      attachmentId: m.attachment_id, attachmentMime: m.mime, attachmentName: m.name, options: m.payload?.options ?? [], doc: m.payload?.doc ?? null, createdAt: new Date(m.created_at).toISOString(),
    })),
  };
  return Response.json(state, { headers: { 'cache-control': 'no-store' } });
}
