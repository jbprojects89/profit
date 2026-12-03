import { aiReady, readFile, type Reading } from './ai.ts';
import { system, withUser, type Query } from './db.ts';
import { createTransaction, describe, getTransaction, listTransactions, settle, summarize, undoLast } from './finance.ts';
import { addDays, money, normalize, shortDate, todayISO } from './format.ts';
import { AFTER_SAVE, docOption, documentRequest, MENU, mainMenu, parseDocId, submenu } from './menu.ts';
import { allowAttempt } from './limits.ts';
import { prefsMenu, readPrefs, savePrefs } from './notices.ts';
import { parseLocal, parseMovement } from './parser.ts';
import { answer, isQuestion } from './questions.ts';
import { STATUS, type DocSpec, type Draft, type Intent, type Kind, type Option, type Reply, type Source, type Transaction } from './types.ts';

export type Incoming = {
  text: string;
  source: Source;
  /** Botão ou linha de menu escolhida; `text` traz o título dela. */
  option?: string;
  file?: { mime: string; name: string; data: Buffer } | null;
  /** O que o ditado do navegador entendeu; só vale se a IA não ouvir. */
  heard?: string;
  externalId?: string;
};

type Ctx = {
  q: Query; userId: string; name: string; opening: number; today: string;
  origin: { source: Source; text: string }; attachmentId: string | null;
  /** Veio por voz: o que for entendido é mostrado antes de gravar. */
  audio: boolean;
};

const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';

const readDrafts = async (q: Query, userId: string): Promise<Draft[]> =>
  (await q('select items from drafts where user_id=$1', [userId]))[0]?.items ?? [];

const writeDrafts = (q: Query, userId: string, items: Draft[]) =>
  items.length
    ? q(`insert into drafts (user_id, items) values ($1, $2::jsonb)
         on conflict (user_id) do update set items = excluded.items`, [userId, JSON.stringify(items)])
    : q('delete from drafts where user_id=$1', [userId]);

const blank = (over: Partial<Draft>): Draft => ({
  direction: null, settled: null, amountCents: null, counterparty: null, category: null,
  paymentMethod: null, factDate: null, dueDate: null, ...over,
});
/** Começo de lançamento vindo do menu ou de um anexo, ainda sem nada escrito. */
const isTemplate = (d?: Draft) => Boolean(d && !d.originalText);

const kindOf = (d: Draft): Kind | null =>
  d.direction === null || d.settled === null ? null
    : d.direction === 'in' ? (d.settled ? 'entrada' : 'a_receber') : d.settled ? 'saida' : 'a_pagar';

/** O nome dito agora aponta para esta pendência? "Luz" casa com "Conta de luz". */
function sameParty(d: Draft, t: Transaction) {
  if (!d.counterparty || !t.counterparty) return false;
  const a = normalize(d.counterparty), b = normalize(t.counterparty);
  return a === b || ` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `);
}

const CANCEL: Option = { id: 'cmd:cancelar', title: 'Cancelar' };

function question(d: Draft): Reply | null {
  const who = d.counterparty ? ` (${d.counterparty})` : '';
  if (d.amountCents === null) {
    const text = !isTemplate(d) ? `Qual foi o valor${who}?`
      : d.direction === null ? 'Recebi o arquivo. Escreva o valor e se foi pago ou recebido.'
        : d.settled ? `Quanto foi e ${d.direction === 'out' ? 'para quem' : 'de quem'}? Exemplo: "120 no Pix ${d.direction === 'out' ? 'para o João' : 'da Ana'}".`
          : 'Qual o valor, de quem é e para quando? Exemplo: "350 da Enel dia 20".';
    return { text, options: [CANCEL] };
  }
  const v = money(d.amountCents) + who;
  if (d.direction === null && d.settled === null)
    return { text: `${v}: o que aconteceu?`, options: [
      { id: 'a:out:1', title: 'Paguei' }, { id: 'a:in:1', title: 'Recebi' },
      { id: 'a:out:0', title: 'Tenho a pagar' }, { id: 'a:in:0', title: 'Tenho a receber' }, CANCEL] };
  if (d.direction === null)
    return { text: `${v}: esse dinheiro entra ou sai?`, options: [
      { id: 'a:in:', title: 'Entra' }, { id: 'a:out:', title: 'Sai' }, CANCEL] };
  if (d.settled === null)
    return { text: d.direction === 'out' ? `${v}: já foi pago ou ainda está pendente?` : `${v}: já recebeu ou ainda vai receber?`,
      options: [{ id: 'a::1', title: d.direction === 'out' ? 'Já paguei' : 'Já recebi' }, { id: 'a::0', title: 'Está pendente' }, CANCEL] };
  return null;
}

/** Processa uma mensagem e devolve a resposta; null se ela já tinha sido processada. */
export async function handleMessage(userId: string, input: Incoming): Promise<Reply | null> {
  const [u] = await system((q) => q('select name, opening_balance_cents::float8 as opening from users where id=$1', [userId]));
  // Voz gravada, ou só ditada no navegador.
  const isAudio = input.file ? input.file.mime.startsWith('audio/') : input.source === 'audio';
  // A leitura demora alguns segundos, por isso acontece fora da transação.
  let reading: Reading | null = null;
  if (input.file && aiReady()) {
    const seen = input.externalId && (await withUser(userId, (q) => q('select 1 from messages where external_id=$1', [input.externalId]))).length;
    if (seen) return null;
    reading = await allowAttempt(`ia:${userId}`, 30)
      ? await readFile(input.file, input.text, u.name, todayISO())
      : { text: '', movements: [], problem: 'Guardei o arquivo. Foram muitos em pouco tempo; aguarde 15 minutos para eu ler os próximos, ou escreva o valor.' };
  }
  if (isAudio) input = { ...input, text: [input.text, reading?.text || input.heard].filter(Boolean).join('\n').slice(0, 2000) };

  return withUser(userId, async (q) => {
    await q('select pg_advisory_xact_lock(hashtext($1))', [userId]);
    if (input.externalId && (await q('select 1 from messages where external_id=$1', [input.externalId])).length) return null;

    let attachmentId: string | null = null;
    if (input.file) {
      const [a] = await q('insert into attachments (user_id, mime, name, data) values ($1,$2,$3,$4) returning id',
        [userId, input.file.mime, input.file.name, input.file.data]);
      attachmentId = a.id;
    }
    await q(`insert into messages (user_id, role, source, text, attachment_id, external_id) values ($1,'user',$2,$3,$4,$5)`,
      [userId, input.source, input.text, attachmentId, input.externalId ?? null]);

    const ctx: Ctx = {
      q, userId, name: u.name.split(' ')[0], opening: u.opening, today: todayISO(),
      origin: { source: input.source, text: input.text }, attachmentId, audio: isAudio,
    };
    let reply: Reply;
    const pending = await readDrafts(q, userId);
    // Resposta falada a uma pergunta em aberto, como "120": segue como texto.
    const answering = isAudio && pending.length > 0 && !pending[0].review && reading?.movements.length === 1 && reading.movements[0].direction === null;
    if (reading?.movements.length && !answering) {
      reply = await propose(ctx, reading.movements.map((m) => ({
        ...m, attachmentId, source: input.source, originalText: input.text || `Lido do arquivo ${input.file!.name}`, review: isAudio ? 'audio' : 'arquivo',
      })), pending);
    } else if (input.file && !input.text) {
      await writeDrafts(q, userId, [blank({ attachmentId, source: input.source }), ...(await readDrafts(q, userId)).filter((d) => !isTemplate(d))]);
      reply = { text: reading?.problem ?? (isAudio
        ? 'O áudio ficou guardado, mas ainda não consigo transcrever. Escreva o valor e se foi pago ou recebido, e eu junto os dois.'
        : 'Arquivo guardado. Escreva o valor e se foi pago ou recebido, e eu junto os dois.'), options: [CANCEL] };
    } else {
      reply = input.option ? await onOption(ctx, input.option) : await onText(ctx, input.text);
    }
    await q(`insert into messages (user_id, role, source, text, attachment_id, payload) values ($1,'assistant',$2,$3,$4,$5::jsonb)`,
      [userId, input.source, reply.text, reply.fileId ?? null, JSON.stringify({ options: reply.options ?? [], doc: reply.doc ?? null })]);
    return isAudio && reading ? { ...reply, heardByAi: !reading.failed } : reply;
  });
}

const load = async (c: Ctx) => {
  const all = await listTransactions(c.q, c.userId);
  return { all, s: summarize(all, c.opening, c.today) };
};

const sendDoc = (doc: DocSpec): Reply => ({ text: 'Aqui está o seu documento.', doc, options: [MENU, { id: 'm:documentos', title: 'Outro documento' }] });

async function onOption(c: Ctx, id: string): Promise<Reply> {
  if (id === 'menu') return mainMenu(c.name);
  if (id === 'm:avisos') return prefsMenu(await readPrefs(c.q, c.userId));
  const notice = id.match(/^n:(due|week):([01])$/);
  if (notice) {
    const prefs = { ...(await readPrefs(c.q, c.userId)), [notice[1]]: notice[2] === '1' };
    await savePrefs(c.q, c.userId, prefs);
    return prefsMenu(prefs, 'Pronto. Os avisos chegam pelo WhatsApp vinculado à sua conta, por volta das 8h.');
  }
  const sub = submenu(id, c.today);
  if (sub) return sub;
  const doc = parseDocId(id);
  if (doc) {
    if (doc.kind === 'lancamento' && !(new RegExp(`^${UUID}$`).test(doc.ref) && await getTransaction(c.q, c.userId, doc.ref)))
      return { text: 'Esse lançamento não existe mais.', options: [MENU] };
    return sendDoc(doc);
  }
  if (id.startsWith('q:')) return onText(c, id.slice(2));
  const cmd = id.match(/^cmd:(resumo|pagar|receber|ultimos|comprovantes|desfazer|cancelar|sim|nao|planejar)$/)?.[1];
  if (cmd) return command(c, cmd);

  if (id === 'v:ok' || id === 'v:no') return decide(c, id === 'v:ok');
  const r = id.match(/^(r|a):(in|out)?:([01])?$/);
  if (r) {
    const chosen = { direction: (r[2] ?? null) as Draft['direction'], settled: r[3] === undefined ? null : r[3] === '1' };
    const drafts = await readDrafts(c.q, c.userId);
    if (r[1] === 'r') {
      const start = blank({ ...chosen, source: c.origin.source });
      await writeDrafts(c.q, c.userId, [start, ...drafts.filter((d) => !isTemplate(d))]);
      return question(start)!;
    }
    if (!drafts.length) return { text: 'Essa pergunta já foi encerrada.', options: [MENU] };
    const [head, ...rest] = drafts;
    return register(c, [{ ...head, direction: head.direction ?? chosen.direction, settled: head.settled ?? chosen.settled }, ...rest]);
  }
  const pay = id.match(new RegExp(`^pay:(${UUID})$`))?.[1];
  if (pay) {
    const t = await getTransaction(c.q, c.userId, pay);
    if (!t || (t.kind !== 'a_pagar' && t.kind !== 'a_receber')) return { text: 'Essa pendência já foi resolvida.', options: [MENU] };
    return closing(c, [settledLine(await settle(c.q, c.userId, t, c.origin))], await readDrafts(c.q, c.userId));
  }
  const file = id.match(new RegExp(`^file:(${UUID})$`))?.[1];
  if (file) {
    const [a] = await c.q('select id from attachments where user_id=$1 and id=$2', [c.userId, file]);
    return a ? { text: 'Aqui está o arquivo que você guardou.', fileId: a.id, options: [MENU] } : { text: 'Esse arquivo não existe mais.', options: [MENU] };
  }
  return mainMenu();
}

async function command(c: Ctx, cmd: string): Promise<Reply> {
  const { all, s } = await load(c);
  switch (cmd) {
    case 'resumo':
      return { text: [
        `Saldo atual: ${money(s.balance)}`,
        `No mês: entraram ${money(s.monthIn)} e saíram ${money(s.monthOut)}`,
        `A receber: ${money(s.receivable)}`, `A pagar: ${money(s.payable)}`, `Saldo projetado: ${money(s.projected)}`,
        ...s.signals.slice(0, 3).map((x) => `${x.tone === 'atencao' ? 'Atenção' : 'Bom sinal'}: ${x.text}`),
      ].join('\n'), options: [MENU, docOption({ kind: 'resumo', format: 'pdf', ref: '' }, 'Receber em PDF'), docOption({ kind: 'resumo', format: 'png', ref: '' }, 'Receber em imagem')] };
    case 'pagar':
    case 'receber': {
      const items = all.filter((t) => t.kind === `a_${cmd}`).sort((a, b) => (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'));
      if (!items.length) return { text: `Você não tem nada a ${cmd}.`, options: [MENU] };
      return {
        text: [`Total a ${cmd}: ${money(cmd === 'pagar' ? s.payable : s.receivable)}`,
          ...items.slice(0, 15).map((t) => `${t.dueDate ? shortDate(t.dueDate, c.today) : 'Sem data'}: ${describe(t)}`),
          ...(items.length > 15 ? [`E mais ${items.length - 15} no app.`] : []),
          'Para dar baixa, escolha um item na lista.'].join('\n'),
        options: [
          ...items.slice(0, 8).map((t) => ({
            id: `pay:${t.id}`, title: `Baixa: ${t.counterparty ?? t.category}`.slice(0, 24),
            hint: `${money(t.amountCents)}, marcar como ${cmd === 'pagar' ? 'pago' : 'recebido'}`,
          })),
          docOption({ kind: cmd, format: 'pdf', ref: '' }, 'Receber lista em PDF'), MENU],
      };
    }
    case 'ultimos': {
      const items = all.slice(0, 8);
      if (!items.length) return { text: 'Você ainda não tem lançamentos.', options: [MENU] };
      return {
        text: ['Últimos lançamentos:', ...items.map((t) => `${shortDate(t.factDate, c.today)}: ${t.status}, ${describe(t)}`), 'Escolha um para receber o registro em PDF.'].join('\n'),
        options: [...items.map((t) => docOption({ kind: 'lancamento', format: 'pdf', ref: t.id }, (t.counterparty ?? t.category).slice(0, 24), `${t.status}, ${money(t.amountCents)}`)), MENU],
      };
    }
    case 'comprovantes': {
      const rows = await c.q(`select id, name, mime, created_at from attachments where user_id=$1 and mime not like 'audio/%' order by created_at desc limit 9`, [c.userId]);
      if (!rows.length) return { text: 'Você ainda não guardou comprovantes. Mande uma foto ou PDF com o valor na legenda.', options: [MENU] };
      return { text: 'Qual comprovante você quer receber?', options: [
        ...rows.map((a) => {
          const t = all.find((x) => x.attachmentId === a.id);
          return { id: `file:${a.id}`, title: (t?.counterparty ?? t?.category ?? a.name).slice(0, 24),
            hint: `${t ? `${money(t.amountCents)}, ` : ''}${shortDate(todayISO(new Date(a.created_at)), c.today)}` };
        }), MENU] };
    }
    case 'planejar': {
      const end = addDays(c.today, 6);
      const within = (kind: string) => all.filter((t) => t.kind === kind && t.dueDate && t.dueDate <= end).reduce((n, t) => n + t.amountCents, 0);
      const bills = within('a_pagar'), expected = within('a_receber');
      const free = s.balance - bills;
      const usual = Math.round(all.filter((t) => t.kind === 'saida' && t.factDate > addDays(c.today, -28)).reduce((n, t) => n + t.amountCents, 0) / 4);
      return { text: [
        `Plano até ${shortDate(end, c.today)}`,
        `Saldo atual: ${money(s.balance)}`,
        `Contas até lá, com as atrasadas: ${money(bills)}`,
        free > 0 ? `Sobram ${money(free)}, ou ${money(Math.floor(free / 7))} por dia.` : `Faltam ${money(-free)} para cobrir as contas. Evite gastos novos até entrar dinheiro.`,
        ...(expected ? [`Se entrarem os ${money(expected)} previstos, o total livre vai a ${money(free + expected)}.`] : []),
        ...(usual ? [`Sua média das últimas 4 semanas foi ${money(usual)} por semana, contando as contas pagas.`] : []),
      ].join('\n'), options: [MENU, { id: 'cmd:pagar', title: 'Tenho a pagar' }, { id: 'm:registrar', title: 'Registrar' }] };
    }
    case 'desfazer':
      return { text: (await undoLast(c.q, c.userId, c.origin)) ?? 'Não há lançamento recente para desfazer. Você pode editar ou excluir no app.', options: [MENU] };
    case 'cancelar': {
      const had = (await readDrafts(c.q, c.userId)).length;
      await writeDrafts(c.q, c.userId, []);
      return { text: had ? 'Certo, descartei o lançamento incompleto.' : 'Não há lançamento em andamento. Para reverter o último, escreva "desfazer".', options: [MENU] };
    }
  }
  // "sim" ou "não" sobre uma pendência parecida
  const [head, ...rest] = await readDrafts(c.q, c.userId);
  if (head?.review) return decide(c, cmd === 'sim');
  if (!head?.candidateId) return (head && question(head)) ?? { text: 'Não há pergunta em aberto.', options: [MENU] };
  if (cmd === 'sim') {
    const t = await getTransaction(c.q, c.userId, head.candidateId);
    if (t && (t.kind === 'a_pagar' || t.kind === 'a_receber')) {
      await writeDrafts(c.q, c.userId, rest);
      const done = await settle(c.q, c.userId, t, { source: head.source ?? c.origin.source, text: head.originalText }, settleExtra(head, t));
      return closing(c, [settledLine(done)], rest);
    }
  }
  return register(c, [{ ...head, candidateId: null, candidateRejected: true }, ...rest]);
}

const COMMANDS: Partial<Record<Intent, string>> = {
  resumo: 'resumo', listar_a_pagar: 'pagar', listar_a_receber: 'receber', cancelar: 'cancelar', desfazer: 'desfazer', sim: 'sim', nao: 'nao',
};

async function onText(c: Ctx, text: string): Promise<Reply> {
  const n = normalize(text);
  if (/^(?:(?:parar?|desligar|cancelar|nao quero(?: mais)?)(?: (?:os|de receber))?) avisos$|^parar$/.test(n)) {
    await savePrefs(c.q, c.userId, { due: false, week: false });
    return { text: 'Pronto, desliguei todos os avisos.', options: [{ id: 'm:avisos', title: 'Avisos' }, MENU] };
  }
  if (/^(?:(?:ligar|ativar|quero(?: receber)?|ver|meus|configurar) )?(?:os )?avisos$/.test(n)) return prefsMenu(await readPrefs(c.q, c.userId));
  if (/\bplanej(?:ar|e|o|amento)\b/.test(n) && !/\d/.test(n)) return command(c, 'planejar');
  const parsed = parseLocal(text, c.today);
  if (parsed.intent === 'menu') return mainMenu(c.name);
  const cmd = COMMANDS[parsed.intent];
  if (cmd) return command(c, cmd);

  if (!c.attachmentId || c.audio) {
    const d = documentRequest(text, c.today);
    if (d === 'comprovantes') return command(c, 'comprovantes');
    if (d) return 'doc' in d && d.doc && !('text' in d) ? sendDoc(d.doc) : (d as Reply);
    if (isQuestion(text)) {
      const { all, s } = await load(c);
      const a = answer(text, all, s);
      if (a) return { text: a, options: [MENU, { id: 'm:perguntas', title: 'Outra pergunta' }] };
      return { text: 'Essa pergunta eu ainda não sei responder. Posso ajudar com estas:', options: submenu('m:perguntas', c.today)!.options };
    }
  }

  const drafts = await readDrafts(c.q, c.userId);
  const [head, ...rest] = drafts;
  if (head?.review) {
    if (/^(?:confirm(?:a|ar|o|ado)|certo|esta certo|correto|pode (?:salvar|gravar|confirmar))$/.test(n)) return decide(c, true);
    if (/^(?:descart(?:a|ar|e)|errado|esta errado)$/.test(n)) return decide(c, false);
    const m = parseMovement(text, c.today);
    const separate = m.amountCents !== null && kindOf(m) !== null;
    const changes = Object.fromEntries(Object.entries(m).filter(([, v]) => v !== null));
    if (!separate && !rest[0]?.review && Object.keys(changes).length) return propose(c, [{ ...head, ...changes }], rest);
    if (!separate) return propose(c, [], drafts);
  }
  const template = isTemplate(head);
  const movements = template && parsed.movements.length <= 1
    ? [parseMovement(text, c.today, head)].filter((m) => m.amountCents !== null || m.counterparty)
    : parsed.movements;
  if (!movements.length) {
    if (c.attachmentId && !c.audio) {
      const d = blank({ attachmentId: c.attachmentId, source: c.origin.source });
      await writeDrafts(c.q, c.userId, [d, ...drafts.filter((x) => !isTemplate(x))]);
      return question(d)!;
    }
    return (head && question(head)) ?? { ...mainMenu(), text: 'Não identifiquei um lançamento. Escreva, por exemplo, "paguei 85 no Pix para a padaria", ou escolha uma opção.' };
  }
  const fresh = movements.map((m): Draft => ({ ...m, originalText: text, source: c.origin.source, attachmentId: c.attachmentId }));
  const first = fresh[0];
  // Um anexo solto à espera de explicação também conta como começo: o primeiro item fica com ele.
  if (c.audio && (!head || (template && head.direction === null)))
    return propose(c, fresh.map((d, i) => ({ ...d, attachmentId: (i === 0 && head?.attachmentId) || d.attachmentId, review: 'audio' as const })), rest);
  if (template) return register(c, [{ ...first, attachmentId: first.attachmentId ?? head.attachmentId }, ...fresh.slice(1), ...rest]);
  const standsAlone = first.amountCents !== null && kindOf(first) !== null && Boolean(first.counterparty || head?.amountCents);
  return register(c, head && !head.candidateId && !head.review && fresh.length === 1 && !standsAlone
    ? [merge(head, first), ...rest] : [...fresh, ...drafts]);
}

/** Mostra o que a IA entendeu e espera o "sim". */
async function propose(c: Ctx, items: Draft[], queue: Draft[]): Promise<Reply> {
  const drafts = [...items, ...queue.filter((d) => !isTemplate(d))];
  await writeDrafts(c.q, c.userId, drafts);
  const review = drafts.filter((d) => d.review);
  const all = await listTransactions(c.q, c.userId);
  const lines = review.map((d, i) => {
    const kind = kindOf(d);
    const what = kind ? STATUS[kind] : d.direction === 'in' ? 'Entrada' : d.direction === 'out' ? 'Saída' : 'Sem dizer se entrou ou saiu';
    const date = d.settled === false ? (d.dueDate ? `para ${shortDate(d.dueDate, c.today)}` : 'sem data') : `em ${shortDate(d.factDate ?? c.today, c.today)}`;
    const same = all.some((t) => t.amountCents === d.amountCents && t.kind === kind && t.factDate === (d.factDate ?? c.today)
      && (!d.counterparty || !t.counterparty || sameParty(d, t)));
    return `${review.length > 1 ? `${i + 1}. ` : ''}${what}: ${[d.amountCents === null ? 'valor não informado' : money(d.amountCents), d.counterparty, d.paymentMethod, d.category].filter(Boolean).join(', ')}, ${date}`
      + (same ? '\nAtenção: já existe um lançamento parecido com este.' : '');
  });
  return {
    text: [`Entendi ${review[0]?.review === 'audio' ? 'no áudio' : 'no arquivo'}:`, ...lines,
      review.length === 1 && review[0].amountCents === null ? 'Faltou o valor. Quanto foi? Escreva só o número, como "45".'
        : review.length > 1 ? 'Posso registrar todos? Depois dá para editar cada um no app.' : 'Está certo? Para corrigir, escreva só o que muda, como "90" ou "para o João".'].join('\n'),
    options: [...(review.some((d) => d.amountCents !== null) ? [{ id: 'v:ok', title: 'Confirmar' }] : []), { id: 'v:no', title: 'Descartar' }],
  };
}

async function decide(c: Ctx, ok: boolean): Promise<Reply> {
  const drafts = await readDrafts(c.q, c.userId);
  const review = drafts.filter((d) => d.review), rest = drafts.filter((d) => !d.review);
  if (!review.length) return { text: 'Não há nada esperando confirmação.', options: [MENU] };
  if (ok) return register(c, [...review.map(({ review: _, ...d }) => d), ...rest]);
  await writeDrafts(c.q, c.userId, rest);
  return closing(c, ['Descartei. Nada foi registrado.'], rest, false);
}

/** Registra o que está completo, dá baixa em pendências e guarda o que falta para perguntar. */
async function register(c: Ctx, queue: Draft[]): Promise<Reply> {
  const { q, userId, today, origin } = c;
  const lines: string[] = [];
  const left: Draft[] = [];
  for (const d of queue) {
    if (d.candidateId || d.review || isTemplate(d)) { left.push(d); continue; }
    const o = { source: d.source ?? origin.source, text: d.originalText };
    if (d.settled && d.direction && !d.candidateRejected) {
      const open = (await listTransactions(q, userId)).filter((t) => t.kind === (d.direction === 'in' ? 'a_receber' : 'a_pagar'));
      const named = open.filter((t) => sameParty(d, t));
      const exact = named.filter((t) => d.amountCents === null || t.amountCents === d.amountCents);
      if (exact.length === 1) {
        lines.push(settledLine(await settle(q, userId, exact[0], o, settleExtra(d, exact[0]))));
        continue;
      }
      const maybe = exact[0] ?? open.find((t) => t.amountCents === d.amountCents && (!d.counterparty || !t.counterparty));
      if (maybe && d.amountCents !== null) { left.push({ ...d, candidateId: maybe.id }); continue; }
    }
    const kind = kindOf(d);
    if (!kind || d.amountCents === null) { left.push(d); continue; }
    const t = await createTransaction(q, userId, {
      kind, amountCents: d.amountCents, counterparty: d.counterparty, category: d.category ?? 'Outros',
      paymentMethod: d.paymentMethod, factDate: d.settled ? d.factDate ?? today : today,
      dueDate: d.settled ? null : d.dueDate, attachmentId: d.attachmentId ?? null,
    }, o);
    const when = t.dueDate ? `, para ${shortDate(t.dueDate, today)}` : d.settled ? '' : ', sem data definida';
    lines.push(`Registrado: ${t.status}, ${describe(t)}${t.paymentMethod ? ` via ${t.paymentMethod}` : ''}${when}.`);
  }
  await writeDrafts(q, userId, left);
  return closing(c, lines, left);
}

const settledLine = (t: Transaction) => `Baixa feita: ${describe(t)} agora está como "${t.status}".`;

async function closing(c: Ctx, lines: string[], left: Draft[], totals = true): Promise<Reply> {
  const out = [...lines];
  if (lines.length && totals) {
    const { s } = await load(c);
    out.push(`Saldo atual: ${money(s.balance)}. Projetado: ${money(s.projected)} (a receber ${money(s.receivable)}, a pagar ${money(s.payable)}).`);
  }
  const next = left[0];
  if (!next) return { text: out.join('\n'), options: AFTER_SAVE };
  if (next.review) {
    const again = await propose(c, [], left);
    return { ...again, text: [...out, again.text].join('\n') };
  }
  const t = next.candidateId ? await getTransaction(c.q, c.userId, next.candidateId) : null;
  const ask: Reply = t
    ? { text: `Você tem ${describe(t)} a ${t.kind === 'a_pagar' ? 'pagar' : 'receber'}${t.dueDate ? ` em ${shortDate(t.dueDate, c.today)}` : ''}. É a mesma coisa?`,
      options: [{ id: 'cmd:sim', title: 'Sim, é essa' }, { id: 'cmd:nao', title: 'Não, é outra' }, CANCEL] }
    : question(next) ?? { text: 'Pode repetir esse lançamento?', options: [CANCEL] };
  return { text: [...out, ask.text].join('\n'), options: ask.options };
}

const settleExtra = (d: Draft, t: Transaction) => ({
  factDate: d.factDate ?? todayISO(),
  paymentMethod: d.paymentMethod ?? t.paymentMethod,
  attachmentId: d.attachmentId ?? t.attachmentId,
});

function merge(a: Draft, b: Draft): Draft {
  const settled = a.settled ?? b.settled;
  const date = b.dueDate ?? b.factDate;
  return {
    ...a,
    direction: a.direction ?? b.direction,
    settled,
    amountCents: a.amountCents ?? b.amountCents,
    counterparty: a.counterparty ?? b.counterparty,
    category: a.category ?? b.category,
    paymentMethod: a.paymentMethod ?? b.paymentMethod,
    factDate: a.factDate ?? (settled ? date : null),
    dueDate: a.dueDate ?? (settled ? null : date),
    attachmentId: b.attachmentId ?? a.attachmentId,
    originalText: [a.originalText, b.originalText].filter(Boolean).join('\n'),
  };
}
