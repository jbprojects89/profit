// Conversa com a Uazapi (uazapiGO v2). Contrato em https://docs.uazapi.com
import { receiveFrom, type Channel, type Inbound } from './channel.ts';
import { acceptedMime, MAX_FILE } from './files.ts';
import { runNotices } from './notices.ts';
import { whatsappReady } from './whatsapp.ts';

const base = () => (process.env.UAZAPI_URL ?? '').replace(/\/+$/, '');
export const uazapiReady = () => Boolean(base() && process.env.UAZAPI_TOKEN);

/** Sem UAZAPI_MODE=publico, só responde na conversa do dono consigo mesmo. É o que protege um número pessoal. */
export const openToAll = () => process.env.UAZAPI_MODE === 'publico';
/** Número que pode aparecer no site, só com dígitos; vazio no modo pessoal. */
export const publicNumber = () => (openToAll() || whatsappReady() ? (process.env.WHATSAPP_PUBLIC_NUMBER ?? '').replace(/\D/g, '') : '');

export async function uazapi(path: string, body?: object, timeout = 15_000) {
  return fetch(`${base()}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { token: process.env.UAZAPI_TOKEN ?? '', 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
}

export type UazapiMessage = {
  id?: string; messageid?: string; chatid?: string; sender?: string; sender_pn?: string; sender_lid?: string; senderName?: string;
  fromMe?: boolean; wasSentByApi?: boolean; isGroup?: boolean;
  messageType?: string; text?: string; buttonOrListid?: string; track_source?: string;
};

/** Marca o que o FinançasPro envia, para nunca responder a si mesmo. */
const TRACK = 'profit';
const digits = (jid?: string) => jid?.match(/^(\d{8,15})(?::\d+)?@s\.whatsapp\.net$/)?.[1];

const bare = (jid?: string) => jid?.replace(/:\d+(?=@)/, '');

/** A conversa do dono consigo mesmo. Em chat @lid, o telefone do remetente é o do dono em qualquer conversa, por isso só o lid vale. */
function selfChat(m: UazapiMessage, owner: string) {
  if (!m.fromMe) return false;
  if (m.chatid?.endsWith('@lid')) return bare(m.chatid) === bare(m.sender_lid) || bare(m.chatid) === bare(m.sender);
  return Boolean(owner) && digits(m.chatid) === owner;
}

/** Grupos, canais, status e as respostas do próprio FinançasPro ficam sempre de fora. */
export function toInbound(m: UazapiMessage, owner = ''): Inbound | null {
  if (m.wasSentByApi || m.track_source === TRACK || m.isGroup || !/@(s\.whatsapp\.net|lid)$/.test(m.chatid ?? '')) return null;
  if (openToAll() ? m.fromMe : !selfChat(m, owner)) return null;
  const from = openToAll() ? digits(m.chatid) ?? digits(m.sender_pn) ?? digits(m.sender) : owner;
  const id = m.messageid ?? m.id;
  const type = m.messageType ?? '';
  if (!from || !id || /reaction|protocol|poll|call/i.test(type)) return null;
  return {
    id, from, name: m.senderName, text: m.text ?? '', option: m.buttonOrListid || undefined,
    media: /image|audio|ptt|document|video|ptv|sticker/i.test(type) ? () => download(m.id ?? id) : undefined,
  };
}

export async function receiveUazapi(m: UazapiMessage, owner = '') {
  const inbound = toInbound(m, owner.replace(/\D/g, ''));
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
  // No modo pessoal, o único número que chega aqui é o do dono.
  signup: !openToAll() || process.env.UAZAPI_AUTO_SIGNUP !== 'off',
  text: (to, body) => post('/send/text', { number: to, text: plain(body) }),
  async menu(to, body, options) {
    const written = () => post('/send/text', { number: to, text: plain(`${body}\n\nResponda com uma opção:\n${options.map((o) => `- ${o.title}`).join('\n')}`) });
    // Botões costumam não funcionar na conversa consigo mesmo.
    if (!openToAll()) return written();
    const buttons = options.length <= 3 && options.every((o) => o.title.length <= 20);
    const sent = await post('/send/menu', buttons
      ? { number: to, type: 'button', text: plain(body), choices: options.map((o) => `${field(o.title)}|${field(o.id)}`) }
      : { number: to, type: 'list', text: plain(body), listButton: 'Ver opções',
          choices: options.slice(0, 10).map((o) => [o.title.slice(0, 24), o.id, o.hint?.slice(0, 72) ?? ''].map(field).join('|')) });
    // Recusa clara da API: segue em texto, e a pessoa responde com o título da opção.
    return sent || written();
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
  const res = await uazapi(path, { ...body, track_source: TRACK }, timeout);
  if (!res.ok) console.error(`Uazapi recusou ${path}:`, res.status);
  return res.ok;
}

/** Envia os avisos do dia. No modo pessoal, só o dono do número conectado pode receber. */
export async function sendNotices() {
  if (!uazapiReady()) return { people: 0, sent: 0, failed: 0 };
  let only: string | null = null;
  if (!openToAll()) {
    const res = await uazapi('/instance/status');
    if (!res.ok) throw new Error(`Uazapi respondeu ${res.status}`);
    const owner = String((await res.json()).instance?.owner ?? '').replace(/\D/g, '');
    if (!owner) throw new Error('WhatsApp desconectado na Uazapi');
    only = owner;
  }
  const ch = channel();
  return runNotices(async (to, r) => {
    const long = r.text.length > 1024;
    if (long && !(await ch.text(to, r.text.slice(0, 4096)))) return false;
    return ch.menu(to, long ? 'O que você quer fazer agora?' : r.text, r.options ?? []);
  }, only);
}
