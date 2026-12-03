// Webhook da WhatsApp Cloud API (Meta).
import { createHmac, timingSafeEqual } from 'node:crypto';
import { after } from 'next/server';
import { receive, type WaMessage } from '../../../lib/whatsapp.ts';

export const maxDuration = 150;

export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const expected = process.env.WHATSAPP_VERIFY_TOKEN;
  if (expected && p.get('hub.mode') === 'subscribe' && p.get('hub.verify_token') === expected)
    return new Response(p.get('hub.challenge') ?? '', { headers: { 'content-type': 'text/plain' } });
  return new Response('Proibido', { status: 403 });
}

function signed(raw: string, header: string | null) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret || !header) return false;
  const want = Buffer.from(`sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`);
  const got = Buffer.from(header);
  return want.length === got.length && timingSafeEqual(want, got);
}

export async function POST(req: Request) {
  const raw = await req.text();
  if (!signed(raw, req.headers.get('x-hub-signature-256'))) return new Response('Assinatura inválida', { status: 401 });
  const body = JSON.parse(raw);
  const messages: WaMessage[] = (body.entry ?? []).flatMap((e: any) => e.changes ?? []).flatMap((c: any) => c.value?.messages ?? []);
  // A Meta espera resposta rápida; o processamento segue depois do 200.
  after(async () => {
    for (const m of messages) {
      try { await receive(m); } catch (e) { console.error('Falha ao processar WhatsApp:', e instanceof Error ? e.message : e); }
    }
  });
  return Response.json({ ok: true });
}
