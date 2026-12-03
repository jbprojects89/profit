// Conversa com a Uazapi (uazapiGO v2). Contrato em https://docs.uazapi.com
import { receiveFrom, type Channel, type Inbound } from './channel.ts';
import { acceptedMime, MAX_FILE } from './files.ts';

const base = () => (process.env.UAZAPI_URL ?? '').replace(/\/+$/, '');
export const uazapiReady = () => Boolean(base() && process.env.UAZAPI_TOKEN);

export async function uazapi(path: string, body?: object, timeout = 15_000) {
  return fetch(`${base()}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { token: process.env.UAZAPI_TOKEN ?? '', 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
}

export type UazapiMessage = {
  id?: string; messageid?: string; chatid?: string; sender?: string; sender_pn?: string; senderName?: string;
  fromMe?: boolean; wasSentByApi?: boolean; isGroup?: boolean;
  messageType?: string; text?: string; buttonOrListid?: string;
};

const digits = (jid?: string) => jid?.match(/^(\d{8,15})(?::\d+)?@s\.whatsapp\.net$/)?.[1];

/** Só conversas individuais recebidas. Grupos, canais, status e mensagens do próprio número ficam de fora. */
export function toInbound(m: UazapiMessage): Inbound | null {
  if (m.fromMe || m.wasSentByApi || m.isGroup || !/@(s\.whatsapp\.net|lid)$/.test(m.chatid ?? '')) return null;
  const from = digits(m.chatid) ?? digits(m.sender_pn) ?? digits(m.sender);
  const id = m.messageid ?? m.id;
  const type = m.messageType ?? '';
  if (!from || !id || /reaction|protocol|poll|call/i.test(type)) return null;
  return {
    id, from, name: m.senderName, text: m.text ?? '', option: m.buttonOrListid || undefined,
    media: /image|audio|ptt|document|video|ptv|sticker/i.test(type) ? () => download(m.id ?? id) : undefined,
  };
}

export async function receiveUazapi(m: UazapiMessage) {
  const inbound = toInbound(m);
  if (inbound) await receiveFrom(channel(), inbound);
}

async function download(id: string) {
  const res = await uazapi('/message/download', { id }, 25_000);
  if (!res.ok) throw new Error(`mídia ${res.status}`);
  const { fileURL, mimetype } = await res.json();
  const mime = acceptedMime(String(mimetype ?? ''));
  if (!mime) return 'Esse tipo de arquivo não é aceito. Mande áudio, JPG, PNG, WebP ou PDF.';
  if (!String(fileURL).startsWith('https://')) throw new Error('mídia sem endereço seguro');
  const file = await fetch(fileURL, { signal: AbortSignal.timeout(20_000) });
  if (!file.ok) throw new Error(`download ${file.status}`);
  const tooBig = 'O arquivo passou de 4 MB. Mande um menor.';
  if (Number(file.headers.get('content-length')) > MAX_FILE) return tooBig;
  const data = Buffer.from(await file.arrayBuffer());
  return data.length > MAX_FILE ? tooBig : { mime, name: 'whatsapp', data };
}

// A Uazapi separa os campos por "|" e quebra de linha, e "[" abre uma seção. "{{" seria trocado por dados do contato.
const field = (s: string) => s.replace(/[|\n]/g, ' ').replace(/^\[/, '(').replaceAll('{{', '{ {');
const plain = (s: string) => s.replaceAll('{{', '{ {');

const channel = (): Channel => ({
  signup: process.env.UAZAPI_AUTO_SIGNUP !== 'off',
  text: (to, body) => post('/send/text', { number: to, text: plain(body) }),
  async menu(to, body, options) {
    const buttons = options.length <= 3 && options.every((o) => o.title.length <= 20);
    const sent = await post('/send/menu', buttons
      ? { number: to, type: 'button', text: plain(body), choices: options.map((o) => `${field(o.title)}|${field(o.id)}`) }
      : { number: to, type: 'list', text: plain(body), listButton: 'Ver opções',
          choices: options.slice(0, 10).map((o) => [o.title.slice(0, 24), o.id, o.hint?.slice(0, 72) ?? ''].map(field).join('|')) });
    // Recusa clara da API: segue em texto, e a pessoa responde com o título da opção.
    return sent || post('/send/text', { number: to, text: plain(`${body}\n\nResponda com uma opção:\n${options.map((o) => `- ${o.title}`).join('\n')}`) });
  },
  async file(to, file) {
    const image = file.mime === 'image/png' || file.mime === 'image/jpeg';
    const ok = await post('/send/media', {
      number: to, type: image ? 'image' : 'document', file: file.data.toString('base64'), mimetype: file.mime,
      ...(image ? {} : { docName: file.name }),
    }, 30_000);
    if (!ok) throw new Error('envio recusado');
  },
});

async function post(path: string, body: object, timeout?: number) {
  const res = await uazapi(path, body, timeout);
  if (!res.ok) console.error(`Uazapi recusou ${path}:`, res.status);
  return res.ok;
}
