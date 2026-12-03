// Webhook da Uazapi. O evento traz o token da instância, que serve de credencial.
import { createHash, timingSafeEqual } from 'node:crypto';
import { after } from 'next/server';
import { receiveUazapi } from '../../../lib/uazapi.ts';

export const maxDuration = 150;

const sha = (s: string) => createHash('sha256').update(s).digest();

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const token = process.env.UAZAPI_TOKEN;
  if (!token || typeof body?.token !== 'string' || !timingSafeEqual(sha(body.token), sha(token)))
    return new Response('Proibido', { status: 401 });
  // A Uazapi espera resposta rápida; o processamento segue depois do 200.
  if (body.EventType === 'messages' && body.message) after(async () => {
    try { await receiveUazapi(body.message, String(body.owner ?? '')); } catch (e) { console.error('Falha ao processar Uazapi:', e instanceof Error ? e.message : e); }
  });
  return Response.json({ ok: true });
}
