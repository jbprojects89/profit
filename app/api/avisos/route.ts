// Executado pelo agendador da Vercel (vercel.json). Na Vercel esta função não tem endereço público.
// Mesmo chamada à toa, ela não repete avisos: cada um sai uma única vez, só para quem ligou.
import { system } from '../../../lib/db.ts';
import { sendNotices } from '../../../lib/uazapi.ts';

export const maxDuration = 300;

export async function POST(req: Request) {
  const at = Date.parse(req.headers.get('ce-vssscheduledat') ?? '');
  if (Number.isNaN(at)) return Response.json({ error: 'Chamada fora do agendador.' }, { status: 400 });
  // Uso diário do banco: no plano grátis, o Supabase pausa projetos parados, e o app inteiro sai do ar.
  // Vem antes dos avisos porque uma falha da Uazapi interrompe o resto.
  await system((q) => q('select count(*) from users'));
  // Depois de uma pane, execuções antigas podem chegar juntas; aviso velho não interessa.
  if (Date.now() - at < 6 * 3_600_000) console.log('Avisos:', JSON.stringify(await sendNotices()));
  return new Response(null, { status: 200 });
}
