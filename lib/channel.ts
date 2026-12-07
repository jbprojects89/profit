// Conversa pelo WhatsApp, igual para a Uazapi e para a API oficial da Meta.
import { handleMessage, type Incoming } from './assistant.ts';
import { system, withUser } from './db.ts';
import { buildDocument, type BuiltFile } from './documents.ts';
import { allowAttempt } from './limits.ts';
import { createLoginLink } from './links.ts';
import type { Option, Reply } from './types.ts';

export type Channel = {
  /** Cria a conta na primeira mensagem de um número desconhecido. */
  signup: boolean;
  text(to: string, body: string): Promise<boolean>;
  menu(to: string, body: string, options: Option[]): Promise<boolean>;
  file(to: string, file: BuiltFile): Promise<void>;
};
export type Inbound = {
  id: string; from: string; name?: string; text: string; option?: string;
  /** Baixa o anexo, ou devolve o motivo da recusa. */
  media?: () => Promise<NonNullable<Incoming['file']> | string>;
};

const OPEN_MENU: Option = { id: 'menu', title: 'Abrir menu' };
const WEB: Option = { id: 'web', title: 'Abrir no navegador', hint: 'Link de acesso ao app' };
const WEB_TEXT = /^(?:(?:entrar|acessar|abrir)(?: n?o)? (?:app|site|profit|navegador)|login|link de acesso)$/i;

export async function receiveFrom(ch: Channel, m: Inbound) {
  const text = m.text.trim().slice(0, 2000);
  const code = text.match(/^vincular\s+(\d{8})$/i)?.[1];
  if (code) {
    if (!(await allowAttempt(`wa:${m.from}`))) return;
    return send(ch, m.from, null, (await link(code, m.from))
      ? { text: 'Pronto, este número está vinculado ao FinançasPro. Mande um lançamento ou abra o menu.', options: [OPEN_MENU] }
      : { text: 'Código inválido ou vencido. Gere outro no app, em Perfil.' });
  }

  let userId = await findUser(m.from);
  if (!userId) {
    if (!ch.signup) return send(ch, m.from, null, { text: 'Este número ainda não está vinculado. No app FinançasPro, abra Perfil e toque em Conectar WhatsApp.' });
    const name = m.name?.trim().slice(0, 80) || 'Cliente';
    const [created] = await system((q) => q(
      'insert into users (name, whatsapp_phone) values ($1,$2) on conflict (whatsapp_phone) do nothing returning id', [name, m.from]));
    userId = created?.id ?? await findUser(m.from);
    if (created) await ch.text(m.from, [
      `Olá, ${name.split(' ')[0]}. Sou o FinançasPro, seu assistente financeiro, e criei uma conta para este número.`,
      'Guardo aqui os lançamentos e arquivos que você me mandar. Áudios e comprovantes são lidos por IA externa. Se algo sair errado, escreva "desfazer". Para ver no navegador, escreva "abrir o app".',
      'Já tem conta com e-mail? No app, abra Perfil, toque em Conectar WhatsApp e me mande o código.',
    ].join('\n'));
  }
  if (!userId) return;
  // Freio contra conversa de robô com robô: acima de 30 mensagens por minuto, silêncio.
  const [{ n }] = await withUser(userId, (q) => q(
    `select count(*)::int as n from messages where user_id=$1 and role='user' and source='whatsapp' and created_at > now() - interval '1 minute'`, [userId]));
  if (n >= 30) return;

  if (m.option === WEB.id || WEB_TEXT.test(text)) {
    if (!(await allowAttempt(`link:${m.from}`))) return send(ch, m.from, null, { text: 'Muitos pedidos de link. Aguarde 15 minutos.' });
    const url = await createLoginLink(userId);
    return send(ch, m.from, null, { text: url
      ? `Seu link de acesso, válido por 10 minutos e para um uso:\n${url}\nNão encaminhe: quem abrir entra na sua conta.`
      : 'O endereço do app ainda não foi configurado neste servidor.' });
  }

  const file = m.media ? await m.media() : null;
  if (typeof file === 'string') return send(ch, m.from, null, { text: file });
  if (!text && !file && !m.option) return send(ch, m.from, null, { text: 'Mande texto, áudio, foto ou PDF do comprovante.', options: [OPEN_MENU] });
  const option = m.option ?? (file ? undefined : await typedOption(userId, text));
  const reply = await handleMessage(userId, { text: text || (option ? 'Opção escolhida' : ''), file, option, source: 'whatsapp', externalId: m.id });
  if (!reply) return;
  if (reply.options?.[0]?.id === 'm:registrar') reply.options = [...reply.options, WEB];
  await send(ch, m.from, userId, reply);
}

const findUser = async (phone: string): Promise<string | null> =>
  (await system((q) => q('select id from users where whatsapp_phone=$1', [phone])))[0]?.id ?? null;

/** Liga o número à conta do código. Se ele já tinha conta automática, os dados dela vão junto. */
const link = (code: string, phone: string) => system(async (q) => {
  const [u] = await q('select id from users where link_code=$1 and link_code_expires > now() for update', [code]);
  if (!u) return false;
  const [old] = await q('select id, password_hash, opening_balance_cents from users where whatsapp_phone=$1 and id<>$2 for update', [phone, u.id]);
  if (old && !old.password_hash) {
    for (const table of ['attachments', 'transactions', 'events', 'messages'])
      await q(`update ${table} set user_id=$2 where user_id=$1`, [old.id, u.id]);
    await q(`insert into notice_prefs (user_id, due, week) select $2, due, week from notice_prefs where user_id=$1 on conflict (user_id) do nothing`, [old.id, u.id]);
    await q('update users set opening_balance_cents = opening_balance_cents + $2 where id=$1', [u.id, old.opening_balance_cents]);
    await q('delete from users where id=$1', [old.id]);
  } else if (old) {
    await q('update users set whatsapp_phone=null where id=$1', [old.id]);
  }
  await q('update users set whatsapp_phone=$2, link_code=null where id=$1', [u.id, phone]);
  return true;
});

/** Alguns aparelhos não mostram botões: escrever o título de uma opção da última resposta também vale. */
async function typedOption(userId: string, text: string) {
  const [last] = await withUser(userId, (q) => q(
    `select payload from messages where user_id=$1 and role='assistant' order by id desc limit 1`, [userId]));
  const same = ((last?.payload?.options ?? []) as Option[]).filter((o) => o.title.toLowerCase() === text.toLowerCase());
  return same.length === 1 ? same[0].id : undefined;
}

async function send(ch: Channel, to: string, userId: string | null, r: Reply) {
  if (userId && (r.doc || r.fileId)) {
    try {
      const file = r.doc ? await buildDocument(userId, r.doc) : await stored(userId, r.fileId!);
      if (!file) throw new Error('documento inexistente');
      await ch.file(to, file);
    } catch (e) {
      console.error('Falha ao enviar documento:', e instanceof Error ? e.message : e);
      return void await ch.text(to, 'Não consegui enviar o documento agora. Tente de novo ou baixe pelo app.');
    }
  }
  const options = r.options ?? [];
  if (!options.length) return void await ch.text(to, r.text.slice(0, 4096));
  // O corpo de uma mensagem com botões aceita só 1.024 caracteres.
  const long = r.text.length > 1024;
  if (long) await ch.text(to, r.text.slice(0, 4096));
  await ch.menu(to, long ? 'O que você quer fazer agora?' : r.text, options);
}

async function stored(userId: string, id: string): Promise<BuiltFile | null> {
  const [a] = await withUser(userId, (q) => q('select mime, name, data from attachments where user_id=$1 and id=$2', [userId, id]));
  return a ? { mime: a.mime, name: a.name, data: Buffer.from(a.data) } : null;
}
