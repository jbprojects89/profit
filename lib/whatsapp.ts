// Conversa com a WhatsApp Cloud API (Meta): recebe texto, botões e arquivos; envia menus e documentos.
import { receiveFrom, type Channel } from './channel.ts';
import type { BuiltFile } from './documents.ts';
import { acceptedMime, MAX_FILE } from './files.ts';
import type { Option } from './types.ts';

const graph = () => `https://graph.facebook.com/${process.env.WHATSAPP_GRAPH_VERSION || 'v23.0'}`;
const phone = () => `${graph()}/${process.env.WHATSAPP_PHONE_NUMBER_ID}`;
const bearer = () => ({ authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}` });

export const whatsappReady = () => Boolean(
  process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_APP_SECRET);

type WaMedia = { id: string; mime_type: string; caption?: string; filename?: string };
type WaChoice = { id: string; title: string };
export type WaMessage = {
  id: string; from: string; type: string;
  text?: { body: string }; audio?: WaMedia; image?: WaMedia; document?: WaMedia;
  interactive?: { button_reply?: WaChoice; list_reply?: WaChoice };
};

export async function receive(m: WaMessage) {
  const choice = m.interactive?.button_reply ?? m.interactive?.list_reply;
  const media = m.audio ?? m.image ?? m.document;
  await receiveFrom(channel, {
    id: m.id, from: m.from, option: choice?.id,
    text: choice?.title ?? m.text?.body ?? m.image?.caption ?? m.document?.caption ?? '',
    media: media && (() => download(media)),
  });
}

const channel: Channel = {
  signup: false,
  text: (to, body) => post(to, { type: 'text', text: { body } }),
  menu: (to, body, options) => post(to, interactive(body, options, fitsButtons(options))),
  file: sendFile,
};
async function download(media: WaMedia) {
  const mime = acceptedMime(media.mime_type);
  if (!mime) return 'Esse tipo de arquivo não é aceito. Mande áudio, JPG, PNG, WebP ou PDF.';
  const meta = await fetch(`${graph()}/${encodeURIComponent(media.id)}`, { headers: bearer(), signal: AbortSignal.timeout(10_000) });
  if (!meta.ok) throw new Error(`mídia ${meta.status}`);
  const { url, file_size } = await meta.json();
  if (file_size > MAX_FILE) return 'O arquivo passou de 4 MB. Mande um menor.';
  const res = await fetch(url, { headers: bearer(), signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`download ${res.status}`);
  return { mime, name: media.filename?.slice(0, 120) ?? 'whatsapp', data: Buffer.from(await res.arrayBuffer()) };
}

const fitsButtons = (o: Option[]) => o.length <= 3 && o.every((x) => x.title.length <= 20);

const interactive = (text: string, options: Option[], buttons: boolean) => ({
  type: 'interactive',
  interactive: buttons
    ? { type: 'button', body: { text }, action: { buttons: options.map((o) => ({ type: 'reply', reply: { id: o.id, title: o.title } })) } }
    : { type: 'list', body: { text }, action: { button: 'Ver opções', sections: [{ rows: options.slice(0, 10).map((o) => ({
        id: o.id, title: o.title.slice(0, 24), ...(o.hint ? { description: o.hint.slice(0, 72) } : {}),
      })) }] } },
});

async function sendFile(to: string, file: BuiltFile) {
  const form = new FormData();
  form.set('messaging_product', 'whatsapp');
  form.set('type', file.mime);
  form.set('file', new File([new Uint8Array(file.data)], file.name, { type: file.mime }));
  const up = await fetch(`${phone()}/media`, { method: 'POST', headers: bearer(), body: form, signal: AbortSignal.timeout(30_000) });
  if (!up.ok) throw new Error(`upload ${up.status}`);
  const { id } = await up.json();
  // WebP só é aceito como figurinha, então segue como documento.
  const asImage = file.mime === 'image/png' || file.mime === 'image/jpeg';
  const ok = await post(to, asImage ? { type: 'image', image: { id } } : { type: 'document', document: { id, filename: file.name } });
  if (!ok) throw new Error('envio recusado');
}

async function post(to: string, message: object) {
  const res = await fetch(`${phone()}/messages`, {
    method: 'POST',
    headers: { ...bearer(), 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, ...message }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) console.error('WhatsApp recusou o envio:', res.status);
  return res.ok;
}
