import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

process.env.PROFIT_DATA_DIR = 'memory://';
delete process.env.DATABASE_URL;

const { parseLocal, parseMovement } = await import('../lib/parser.ts');
const { CATEGORIES, KINDS } = await import('../lib/types.ts');
const { buildDocument } = await import('../lib/documents.ts');
const { receive } = await import('../lib/whatsapp.ts');
const { system, withUser } = await import('../lib/db.ts');
const { handleMessage } = await import('../lib/assistant.ts');
const { listTransactions, summarize } = await import('../lib/finance.ts');
const { parseBRL, addDays, todayISO } = await import('../lib/format.ts');

const T = '2026-12-02'; // quarta-feira
const pick = (s: string) => {
  const m = parseMovement(s, T);
  return [m.direction, m.settled, m.amountCents, m.counterparty, m.paymentMethod, m.factDate ?? m.dueDate];
};

test('frases da especificação', () => {
  assert.deepEqual(pick('Ah, paguei 120 agora para o João'), ['out', true, 12000, 'João', null, T]);
  assert.deepEqual(pick('Paguei 85 no Pix para a padaria'), ['out', true, 8500, 'Padaria', 'Pix', null]);
  assert.deepEqual(pick('Recebi 1.800 hoje'), ['in', true, 180000, null, null, T]);
  assert.deepEqual(pick('Tenho 600 para receber semana que vem'), ['in', false, 60000, null, null, '2026-12-09']);
  assert.deepEqual(pick('Tenho uma conta de 350 para pagar dia 20'), ['out', false, 35000, null, null, '2026-12-20']);
});

test('CEAGESP e CEASA têm categoria própria', () => {
  for (const s of ['paguei 300 na Ceagesp', 'gastei 150 na feira da Ceasa', 'comprei 80 de fruta no CeasaMinas', 'paguei 90 no seagesp'])
    assert.equal(parseMovement(s, T).category, 'CEAGESP / CEASA', s);
  assert.equal(parseMovement('gastei 40 na feira', T).category, 'Alimentação');
});

test('Combustível é separado de Transporte', () => {
  for (const s of ['paguei 200 de gasolina', 'abasteci 150 no posto', 'gastei 90 de etanol', 'paguei 300 de diesel'])
    assert.equal(parseMovement(s, T).category, 'Combustível', s);
  assert.deepEqual(pick('abasteci 150 no posto').slice(0, 3), ['out', true, 15000]);
  assert.equal(parseMovement('paguei 30 de uber', T).category, 'Transporte');
  assert.equal(parseMovement('paguei 50 no posto de saude', T).category, 'Saúde');
});

test('toda categoria tem ícone próprio', () => {
  const ui = readFileSync(new URL('../components/ui.tsx', import.meta.url), 'utf8');
  const files = [...CATEGORIES, ...KINDS].map((c) => ui.match(new RegExp(`(?:^|[\\s,{])'?${c}'?: '([a-z-]+)'`, 'm'))?.[1]);
  files.forEach((f, i) => assert.ok(f && existsSync(new URL(`../public/img/cat/${f}.svg`, import.meta.url)), `sem ícone: ${[...CATEGORIES, ...KINDS][i]}`));
  assert.equal(new Set(files).size, files.length);
});

test('variações do dia a dia', () => {
  assert.deepEqual(pick('Maria me deve 200'), ['in', false, 20000, 'Maria', null, null]);
  assert.deepEqual(pick('gastei R$ 1.234,56 no mercado no cartão de crédito'), ['out', true, 123456, 'Mercado', 'Cartão de Crédito', null]);
  assert.deepEqual(pick('recebi 2 mil do cliente Silva ontem'), ['in', true, 200000, 'Cliente Silva', null, '2026-12-01']);
  assert.deepEqual(pick('Tenho 600 para receber da Ana semana que vem'), ['in', false, 60000, 'Ana', null, '2026-12-09']);
  assert.equal(parseMovement('tenho 100 pra pagar dia 1', T).dueDate, '2027-01-01');
  assert.equal(parseMovement('paguei 100 dia 20', T).factDate, '2026-11-20');
  assert.equal(parseLocal('paguei 50 no mercado e recebi 300 da Ana', T).movements.length, 2);
  assert.equal(parseLocal('o que tenho a pagar?', T).intent, 'listar_a_pagar');
  assert.equal(parseLocal('bom dia', T).intent, 'menu');
  assert.equal(parseBRL('1800.50'), 180050);
});

const newUser = async (email: string) =>
  (await system((q) => q(`insert into users (name,email,password_hash) values ('T',$1,'x') returning id`, [email])))[0].id as string;
const say = async (u: string, text: string, externalId?: string) =>
  (await handleMessage(u, { text, source: 'texto', externalId }))?.text ?? null;
const tap = (u: string, option: string) => handleMessage(u, { text: 'x', option, source: 'texto' });
const all = (u: string) => withUser(u, (q) => listTransactions(q, u));

test('a pagar vira pago sem duplicar, e dá para desfazer', async () => {
  const u = await newUser('a@t');
  await say(u, 'recebi 1000');
  await say(u, 'tenho 350 para pagar para a Enel dia 20');
  assert.equal(summarize(await all(u), 0).projected, 65000);
  assert.match((await say(u, 'paguei 350 para a Enel'))!, /Baixa feita/);
  let s = summarize(await all(u), 0);
  assert.deepEqual([(await all(u)).length, s.balance, s.payable], [2, 65000, 0]);
  await say(u, 'desfazer');
  s = summarize(await all(u), 0);
  assert.deepEqual([s.balance, s.payable], [100000, 35000]);
});

test('pergunta o que falta e completa com a resposta', async () => {
  const u = await newUser('b@t');
  assert.match((await say(u, 'conta de luz 200'))!, /já foi pago/);
  assert.equal((await all(u)).length, 0);
  await say(u, 'já paguei');
  const [t] = await all(u);
  assert.deepEqual([t.kind, t.amountCents, t.category], ['saida', 20000, 'Contas da casa']);
  assert.match((await say(u, 'paguei o João'))!, /valor/);
  await say(u, '120');
  assert.equal((await all(u)).length, 2);
});

test('valor igual sem nome pede confirmação', async () => {
  const u = await newUser('c@t');
  await say(u, 'tenho uma conta de 350 para pagar dia 20');
  assert.match((await say(u, 'paguei 350 no mercado'))!, /mesma coisa/);
  await say(u, 'não');
  assert.deepEqual((await all(u)).map((t) => t.kind).sort(), ['a_pagar', 'saida']);
  assert.match((await say(u, 'paguei 350'))!, /mesma coisa/);
  await say(u, 'sim');
  assert.deepEqual((await all(u)).map((t) => t.kind), ['saida', 'saida']);
});

test('comprovante sem leitura fica ligado ao texto seguinte', async () => {
  const u = await newUser('g@t');
  await handleMessage(u, { text: '', source: 'texto', file: { mime: 'image/png', name: 'c.png', data: Buffer.from('x') } });
  await say(u, 'paguei 85 no Pix para a padaria');
  const list = await all(u);
  assert.equal(list.length, 1);
  assert.ok(list[0].attachmentId);
  assert.match((await say(u, 'recebi 10'))!, /Registrado/);
});

test('mensagem repetida do WhatsApp não duplica', async () => {
  const u = await newUser('d@t');
  await say(u, 'recebi 10', 'wamid.1');
  assert.equal(await say(u, 'recebi 10', 'wamid.1'), null);
  assert.equal((await all(u)).length, 1);
});

test('o banco isola usuários mesmo sem filtro na consulta', async () => {
  const a = await newUser('e@t'), b = await newUser('f@t');
  await say(a, 'recebi 999');
  for (const table of ['transactions', 'events', 'messages'])
    assert.equal((await withUser(b, (q) => q(`select * from ${table}`))).length, 0);
  await assert.rejects(withUser(b, (q) => q(`insert into messages (user_id,role,source,text) values ($1,'user','texto','x')`, [a])));
  await assert.rejects(withUser(b, (q) => q('select * from users')));
});

test('previsão e alertas', () => {
  const today = todayISO();
  const base = { id: '1', status: '', counterparty: null, category: 'Outros', paymentMethod: null, attachmentId: null, factDate: today };
  const s = summarize([{ ...base, kind: 'a_pagar', amountCents: 5000, dueDate: addDays(today, 3) }], 1000, today);
  assert.equal(s.forecast[2].balance, 1000);
  assert.equal(s.forecast[3].balance, -4000);
  assert.ok(s.signals.some((x) => x.text.includes('fica negativo')));
});

test('menu, registro guiado e baixa por botão', async () => {
  const u = await newUser('m@t');
  assert.equal((await handleMessage(u, { text: 'oi', source: 'texto' }))!.options!.length, 5);
  await tap(u, 'm:registrar');
  await tap(u, 'r:out:0');
  assert.match((await say(u, '350 da Enel dia 20'))!, /Registrado: A Pagar/);
  const [t] = await all(u);
  assert.deepEqual([t.kind, t.counterparty, t.dueDate?.slice(8)], ['a_pagar', 'Enel', '20']);
  const lista = (await tap(u, 'cmd:pagar'))!;
  assert.equal(lista.options![0].id, `pay:${t.id}`);
  await tap(u, `pay:${t.id}`);
  assert.equal((await all(u))[0].kind, 'saida');
  const other = await newUser('n@t');
  assert.match((await tap(other, `pay:${t.id}`))!.text, /já foi resolvida/);
});

test('responde perguntas pelos registros', async () => {
  const u = await newUser('p@t');
  await say(u, 'recebi 1000');
  await say(u, 'paguei 85 no Pix para a padaria');
  await say(u, 'paguei 40 no uber');
  assert.match((await say(u, 'quanto gastei este mês?'))!, /125,00/);
  assert.match((await say(u, 'quanto gastei com padaria?'))!, /85,00.*Padaria/);
  assert.match((await say(u, 'onde gastei mais?'))!, /Alimentação.*68%/);
  assert.match((await say(u, 'posso gastar 200?'))!, /675,00/);
  assert.match((await say(u, 'qual a cor do céu?'))!, /ainda não sei/);
  assert.equal((await all(u)).length, 3);
});

test('gera documentos com o conteúdo certo', async () => {
  const u = await newUser('q@t');
  await say(u, 'recebi 1000 da Ana 😀');
  const month = todayISO().slice(0, 7);
  const r = (await handleMessage(u, { text: 'quero um extrato em PDF', source: 'texto' }))!;
  assert.deepEqual(r.doc, { kind: 'extrato', format: 'pdf', ref: month });
  assert.equal((await handleMessage(u, { text: 'quero um extrato', source: 'texto' }))!.options!.length, 3);
  const make = async (kind: any, format: any, ref = '') => (await buildDocument(u, { kind, format, ref }))!.data;
  assert.equal((await make('extrato', 'pdf', month)).subarray(0, 5).toString(), '%PDF-');
  assert.equal((await make('extrato', 'png', month)).subarray(1, 4).toString(), 'PNG');
  const { unzipSync, strFromU8 } = await import('fflate');
  assert.match(strFromU8(unzipSync(new Uint8Array(await make('extrato', 'xlsx', month)))['xl/worksheets/sheet1.xml']), /<v>1000<\/v>/);
  for (const k of ['resumo', 'pagar', 'receber']) assert.ok((await make(k, 'pdf')).length > 500);
  // Toda planilha traz o histórico completo depois da aba do documento escolhido.
  for (const k of ['resumo', 'pagar', 'receber', 'relatorio']) {
    const book = strFromU8(unzipSync(new Uint8Array(await make(k, 'xlsx')))['xl/workbook.xml']);
    assert.match(book, /Lançamentos.*Em aberto/);
  }
  const full = unzipSync(new Uint8Array(await make('relatorio', 'xlsx')));
  assert.match(strFromU8(full['xl/worksheets/sheet7.xml']), /Ana.*<v>1000<\/v>/);
  assert.match(strFromU8(full['xl/worksheets/sheet4.xml']), /SUMIFS\(&#39;|SUMIFS\('Lançamentos'/);
  assert.ok((await make('relatorio', 'pdf', `${month}_${month}`)).length > 500);
  const [t] = await all(u);
  assert.ok((await make('lancamento', 'pdf', t.id)).length > 500);
  assert.equal(await buildDocument(await newUser('r@t'), { kind: 'lancamento', format: 'pdf', ref: t.id }), null);
});

test('WhatsApp: vincula, mostra menu, entrega PDF e respeita limites da Meta', async () => {
  const u = await newUser('w@t');
  await system((q) => q(`update users set link_code='12345678', link_code_expires=now()+interval '5 minutes' where id=$1`, [u]));
  const real = globalThis.fetch;
  const sent: any[] = [];
  let uploaded: any = null;
  globalThis.fetch = (async (url: any, init: any) => {
    if (String(url).endsWith('/media')) { uploaded = init.body.get('file'); return Response.json({ id: 'MID' }); }
    if (!String(url).startsWith('https://graph.facebook.com')) return real(url, init);
    sent.push(JSON.parse(init.body));
    return Response.json({});
  }) as typeof fetch;
  let n = 0;
  const text = (body: string) => receive({ id: `w${n++}`, from: '5511', type: 'text', text: { body } });
  const pick = (id: string) => receive({ id: `w${n++}`, from: '5511', type: 'interactive', interactive: { list_reply: { id, title: 't' } } });
  try {
    await text('recebi 5');
    assert.match(sent.at(-1).text.body, /não está vinculado/);
    await text('vincular 12345678');
    await text('oi');
    assert.equal(sent.at(-1).interactive.type, 'list');
    for (let i = 0; i < 9; i++) await text(`tenho ${100 + i} para pagar para Fornecedor Muito Comprido ${'abc'[i % 3]} dia 20`);
    for (const id of ['m:registrar', 'm:consultar', 'm:documentos', 'm:perguntas', `f:${todayISO().slice(0, 7)}`, 'cmd:pagar', 'cmd:ultimos', 'cmd:resumo']) await pick(id);
    await text('quero um extrato em PDF');
    assert.equal(uploaded.type, 'application/pdf');
    assert.ok(sent.some((m) => m.type === 'document' && m.document.id === 'MID' && m.document.filename.endsWith('.pdf')));
    await text('resumo em imagem');
    assert.ok(sent.some((m) => m.type === 'image'));
    for (const { interactive: i } of sent.filter((m) => m.interactive)) {
      assert.ok(i.body.text.length <= 1024);
      const rows = i.type === 'list' ? i.action.sections[0].rows : i.action.buttons.map((b: any) => b.reply);
      assert.ok(rows.length <= (i.type === 'list' ? 10 : 3));
      assert.equal(new Set(rows.map((r: any) => r.id)).size, rows.length);
      for (const r of rows) assert.ok(r.title.length <= (i.type === 'list' ? 24 : 20) && r.id.length <= 200 && (r.description ?? '').length <= 72, r.title);
    }
  } finally { globalThis.fetch = real; }
});

test('Uazapi: cria conta, conversa, entrega PDF, dá acesso e junta com a conta vinculada', async () => {
  const { receiveUazapi, toInbound } = await import('../lib/uazapi.ts');
  const { useLoginLink } = await import('../lib/links.ts');
  Object.assign(process.env, { UAZAPI_URL: 'https://teste.uazapi.com/', UAZAPI_TOKEN: 'tk', UAZAPI_MODE: 'publico', APP_URL: 'https://app.test' });
  const real = globalThis.fetch;
  const sent: { path: string; body: any }[] = [];
  let menuOk = true;
  globalThis.fetch = (async (url: any, init: any) => {
    const s = String(url);
    if (s === 'https://arquivos.test/a.jpg') return new Response('foto');
    if (!s.startsWith('https://teste.uazapi.com/')) return real(url, init);
    assert.equal(init.headers.token, 'tk');
    const path = s.slice('https://teste.uazapi.com'.length);
    if (path === '/message/download') return Response.json({ fileURL: 'https://arquivos.test/a.jpg', mimetype: 'image/jpeg' });
    sent.push({ path, body: JSON.parse(init.body) });
    return new Response('{}', { status: path === '/send/menu' && !menuOk ? 500 : 200 });
  }) as typeof fetch;
  const jid = '5521988887777@s.whatsapp.net';
  let n = 0;
  const msg = (text: string, over = {}) => ({ messageid: `u${n++}`, chatid: jid, sender: jid, senderName: 'Bia Lima', fromMe: false, isGroup: false, messageType: 'Conversation', text, ...over });
  const say = (text: string, over = {}) => receiveUazapi(msg(text, over));
  const owner = async () => (await system((q) => q(`select id, name, email from users where whatsapp_phone='5521988887777'`)))[0];
  try {
    for (const over of [{ fromMe: true }, { isGroup: true }, { chatid: '1@g.us' }, { chatid: 'status@broadcast' }, { wasSentByApi: true }])
      assert.equal(toInbound(msg('oi', over)), null);
    assert.equal(toInbound(msg('oi', { chatid: '99@lid', sender: '99@lid', sender_pn: jid }))!.from, '5521988887777');

    await say('paguei 85 no Pix para a padaria');
    const auto = await owner();
    assert.deepEqual([auto.name, auto.email], ['Bia Lima', null]);
    assert.match(sent[0].body.text, /criei uma conta/);
    assert.equal((await all(auto.id)).length, 1);

    await say('oi');
    assert.equal(sent.at(-1)!.body.type, 'list');
    assert.ok(sent.at(-1)!.body.choices.some((c: string) => c.startsWith('Abrir no navegador|web|')));
    await say('Registrar', { buttonOrListid: 'm:registrar' });
    await say('Paguei');
    assert.match(sent.at(-1)!.body.text, /Quanto foi/);
    await say('cancelar');
    await say('quero um extrato em PDF');
    const pdf = sent.find((x) => x.path === '/send/media')!.body;
    assert.equal(pdf.type, 'document');
    assert.equal(Buffer.from(pdf.file, 'base64').subarray(0, 5).toString(), '%PDF-');
    await say('paguei 30 no mercado', { messageType: 'ImageMessage', id: 'x' });
    assert.ok((await all(auto.id)).some((t) => t.attachmentId));
    menuOk = false;
    await say('oi');
    assert.match(sent.at(-1)!.body.text, /Responda com uma opção/);
    menuOk = true;

    await say('abrir o app');
    const token = sent.at(-1)!.body.text.match(/entrar\?t=(\S+)/)![1];
    assert.equal(await useLoginLink(token), auto.id);
    assert.equal(await useLoginLink(token), null);

    const main = await newUser('bia@t');
    await system((q) => q(`update users set link_code='87654321', link_code_expires=now()+interval '5 minutes' where id=$1`, [main]));
    await say('vincular 87654321');
    assert.equal((await owner()).id, main);
    assert.equal((await all(main)).length, 2);
    assert.equal((await system((q) => q('select 1 from users where id=$1', [auto.id]))).length, 0);
  } finally { globalThis.fetch = real; }
});

test('Uazapi em número pessoal: só a conversa consigo mesmo, sem responder a si', async () => {
  const { publicNumber, receiveUazapi, toInbound } = await import('../lib/uazapi.ts');
  Object.assign(process.env, { UAZAPI_URL: 'https://teste.uazapi.com', UAZAPI_TOKEN: 'tk', WHATSAPP_PUBLIC_NUMBER: '5521977776666' });
  delete process.env.UAZAPI_MODE;
  assert.equal(publicNumber(), '');
  const me = '5521977776666', mine = `${me}@s.whatsapp.net`, friend = '5521911112222@s.whatsapp.net';
  const base = { messageid: 'p', chatid: mine, sender: mine, sender_pn: mine, senderName: 'Eu', fromMe: true, messageType: 'Conversation', text: 'oi' };
  assert.equal(toInbound(base, me)!.from, me);
  assert.ok(toInbound({ ...base, chatid: '77@lid', sender_lid: '77:3@lid' }, me));
  for (const over of [
    { chatid: friend, sender: friend, sender_pn: friend, fromMe: false }, { chatid: friend }, { chatid: '88@lid', sender_lid: '77@lid' },
    { chatid: mine, fromMe: false }, { wasSentByApi: true }, { track_source: 'profit' }, { isGroup: true }, { chatid: '1@g.us' },
  ]) assert.equal(toInbound({ ...base, ...over }, me), null, JSON.stringify(over));
  assert.equal(toInbound(base, ''), null);

  const real = globalThis.fetch;
  const sent: any[] = [];
  globalThis.fetch = (async (_url: any, init: any) => { sent.push(JSON.parse(init.body)); return new Response('{}'); }) as typeof fetch;
  try {
    await receiveUazapi({ ...base, messageid: 'p0' }, me);
    assert.ok(sent.every((b) => b.number === me && b.track_source === 'profit' && !b.choices));
    await receiveUazapi({ ...base, messageid: 'p1', text: 'Registrar' }, me);
    assert.match(sent.at(-1).text, /O que aconteceu/);
    for (let i = 2; i < 60; i++) await receiveUazapi({ ...base, messageid: `p${i}` }, me);
    assert.ok(sent.length < 35, `o freio deveria parar: ${sent.length}`);
  } finally { globalThis.fetch = real; }
});

test('conexão com o Supabase confere o certificado', async () => {
  const { pgConfig } = await import('../lib/db.ts');
  const c = pgConfig('postgresql://postgres.abc:s%40enha@aws-0-sa-east-1.pooler.supabase.com:6543/postgres?sslmode=require') as any;
  assert.ok(c.ssl.rejectUnauthorized && c.ssl.ca.includes('BEGIN CERTIFICATE') && !c.connectionString.includes('sslmode'));
  assert.equal((pgConfig('postgresql://localhost/x') as any).ssl, undefined);
});

test('avisos: só para quem ligou, uma vez cada, e só para o dono no modo pessoal', async () => {
  const { dueNotice, runNotices, weekNotice, readPrefs } = await import('../lib/notices.ts');
  const { createTransaction } = await import('../lib/finance.ts');
  const day = '2026-12-07'; // segunda-feira
  const bill = (u: string, counterparty: string, dueDate: string) => withUser(u, (q) => createTransaction(q, u, {
    kind: 'a_pagar', amountCents: 10000, counterparty, category: 'Outros', paymentMethod: null, factDate: '2026-11-01', dueDate, attachmentId: null }, { source: 'app' }));
  const person = async (email: string, phone: string) => {
    const u = await newUser(email);
    await system((q) => q('update users set whatsapp_phone=$2 where id=$1', [u, phone]));
    return u;
  };
  const a = await person('av1@t', '5511900000001'), b = await person('av2@t', '5511900000002'), off = await person('av3@t', '5511900000003');
  for (const u of [a, b, off]) await bill(u, 'Enel', addDays(day, 1));
  await bill(a, 'Vence hoje', day);
  await bill(a, 'Atraso um', addDays(day, -1));
  await bill(a, 'Atraso tres', addDays(day, -3));
  await bill(a, 'Atraso sete', addDays(day, -7));
  await bill(a, 'Longe', addDays(day, 5));
  const text = dueNotice(await all(a), day)!.text;
  for (const name of ['Enel', 'Vence hoje', 'Atraso um', 'Atraso sete']) assert.ok(text.includes(name), name);
  for (const name of ['Atraso tres', 'Longe']) assert.ok(!text.includes(name), name);
  assert.equal(dueNotice([], day), null);
  assert.match(weekNotice(await all(a), 0, day)!.text, /de 30\/11 a 06\/12/);

  await tap(a, 'n:due:1');
  await tap(a, 'n:week:1');
  await say(b, 'ligar avisos');
  await tap(b, 'n:due:1');
  const sent: [string, any][] = [];
  const send = async (to: string, r: any) => { sent.push([to, r]); return true; };
  await runNotices(send, '5511900000001', day, 0);
  assert.deepEqual(sent.map(([to]) => to), ['5511900000001', '5511900000001']);
  await runNotices(send, null, day, 0);
  await runNotices(send, null, day, 0);
  assert.deepEqual(sent.map(([to]) => to), ['5511900000001', '5511900000001', '5511900000002']);
  for (const [, r] of sent) {
    assert.ok(r.text.length <= 1024 && r.options.length <= 10 && r.options.every((o: any) => o.title.length <= 24));
  }
  // A baixa pelo botão do aviso funciona.
  const pay = sent.at(-1)![1].options.find((o: any) => o.id.startsWith('pay:')).id;
  await tap(b, pay);
  assert.equal((await all(b))[0].kind, 'saida');

  await say(a, 'parar avisos');
  assert.deepEqual(await withUser(a, (q) => readPrefs(q, a)), { due: false, week: false });
  await runNotices(send, null, addDays(day, 7), 0);
  assert.equal(sent.length, 3);
  await assert.rejects(withUser(a, (q) => q('select * from notices')));
  assert.equal((await withUser(b, (q) => q('select * from notice_prefs'))).length, 1);
});

test('agendamento diário usa o banco mesmo com a Uazapi fora do ar', async () => {
  const { POST } = await import('../app/api/avisos/route.ts');
  const call = (at?: string) => POST(new Request('http://x/api/avisos', { method: 'POST', headers: at ? { 'ce-vssscheduledat': at } : {} }));
  const real = globalThis.fetch, saved = { url: process.env.UAZAPI_URL, token: process.env.UAZAPI_TOKEN };
  Object.assign(process.env, { UAZAPI_URL: 'https://uazapi.test', UAZAPI_TOKEN: 't' });
  let status = 0;
  globalThis.fetch = (async () => { status++; return new Response('', { status: 401 }); }) as typeof fetch;
  try {
    assert.equal((await call()).status, 400);
    assert.equal(status, 0);
    await assert.rejects(call(new Date().toISOString()), /Uazapi respondeu 401/);
    await system((q) => q('alter table users rename to users_fora'));
    // Com o banco indisponível, o erro é o do banco: prova de que ele é consultado antes da Uazapi.
    await assert.rejects(call(new Date().toISOString()), /users/);
    assert.equal(status, 1);
  } finally {
    await system((q) => q('alter table if exists users_fora rename to users'));
    globalThis.fetch = real;
    for (const [k, v] of [['UAZAPI_URL', saved.url], ['UAZAPI_TOKEN', saved.token]] as const) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

test('banco local escolhido vence a DATABASE_URL', async () => {
  const { execFileSync } = await import('node:child_process');
  const out = execFileSync(process.execPath, ['-e', `import('./lib/db.ts').then(async ({ system }) => { console.log((await system((q) => q('select 7 as n')))[0].n); process.exit(0); })`],
    { env: { ...process.env, PROFIT_DATA_DIR: 'memory://', DATABASE_URL: 'postgresql://x:y@127.0.0.1:1/nada' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  assert.equal(out.trim(), '7');
});

test('IA: áudio e comprovante são lidos e gravados direto, com desfazer por mensagem', async () => {
  const { toDrafts } = await import('../lib/ai.ts');
  const real = globalThis.fetch;
  const calls: { url: string; headers: any; body: any }[] = [];
  let heard = '', found: any = [], down: RegExp | null = null;
  process.env.AI_GATEWAY_API_KEY = 'k';
  globalThis.fetch = (async (url: any, init: any) => {
    if (!String(url).startsWith('https://ai-gateway.vercel.sh')) return real(url, init);
    const body = JSON.parse(init.body);
    calls.push({ url: String(url), headers: init.headers, body });
    if (down?.test(String(url) + (init.headers['ai-model-id'] ?? ''))) return new Response('x', { status: 429 });
    return String(url).includes('transcription') ? Response.json({ text: heard })
      : Response.json({ choices: [{ message: { content: JSON.stringify({ movements: found }) } }] });
  }) as typeof fetch;
  const today = todayISO();
  const item = (o: object) => ({ direction: 'out', settled: true, amount: 85, counterparty: 'Padaria', category: 'Alimentação', method: 'Pix', date: today, ...o });
  const send = (u: string, mime: string, text = '') => handleMessage(u, { text, source: mime.startsWith('audio/') ? 'audio' : 'texto', file: { mime, name: 'x', data: Buffer.from('x') } });
  try {
    const u = await newUser('ia@t');
    heard = 'gastei 85 na padaria e recebi 200 do João';
    found = [item({}), item({ direction: 'in', amount: 200, counterparty: 'João', category: null, method: null })];
    let r = (await send(u, 'audio/wav'))!;
    assert.match(r.text, /Registrado: Pago, R\$\s85,00 \(Padaria\) via Pix\.\nRegistrado: Recebido, R\$\s200,00 \(João\)/);
    assert.ok(!r.options!.some((o) => /Confirmar|Descartar/.test(o.title)));
    assert.ok(calls.every((c) => c.body.providerOptions.gateway.disallowPromptTraining));
    let saved = await all(u);
    assert.equal(saved.length, 2);
    assert.ok(saved.every((t) => t.attachmentId));
    const [m] = await withUser(u, (q) => q(`select text from messages where user_id=$1 and role='user' order by id limit 1`, [u]));
    assert.equal(m.text, heard);

    // Desfazer reverte a mensagem inteira, e só ela.
    await say(u, 'recebi 10');
    await send(u, 'audio/wav');
    assert.equal((await all(u)).length, 5);
    assert.match((await say(u, 'desfazer'))!, /João.*Padaria/);
    assert.equal((await all(u)).length, 3);
    assert.match((await say(u, 'desfazer'))!, /Não há lançamento recente/);

    // Comprovante repetido é gravado com aviso; PDF segue como arquivo.
    found = [item({})];
    assert.match((await send(u, 'application/pdf'))!.text, /já havia um lançamento igual/);
    assert.equal(calls.at(-1)!.body.messages[1].content[1].type, 'file');
    await say(u, 'desfazer');
    assert.equal((await all(u)).length, 3);

    // Comprovante de uma conta em aberto dá baixa, sem duplicar, e o desfazer reabre a conta.
    await say(u, 'tenho 350 para pagar para a Enel dia 20');
    found = [item({ amount: 350, counterparty: 'Enel' })];
    assert.match((await send(u, 'image/png'))!.text, /Baixa feita/);
    assert.match((await say(u, 'desfazer'))!, /voltou para "A Pagar"/);

    // Pergunta falada é respondida; sem saber se entrou ou saiu, ele pergunta em vez de gravar.
    heard = 'quanto gastei este mês?';
    assert.match((await send(u, 'audio/wav'))!.text, /Você gastou/);
    saved = await all(u);
    heard = 'trinta reais'; found = [item({ direction: null, settled: null, amount: 30, counterparty: null })];
    assert.match((await send(u, 'audio/wav'))!.text, /o que aconteceu/);
    assert.equal((await all(u)).length, saved.length);
    await say(u, 'cancelar');

    // Falhas: segundo modelo de voz, IA fora do ar e imagem sem valor.
    down = /mai-transcribe/; heard = 'paguei 12 no café'; found = [item({ amount: 12, counterparty: 'Café' })];
    assert.match((await send(u, 'audio/wav'))!.text, /Registrado: Pago, R\$\s12,00/);
    const before = (await all(u)).length;
    down = /chat\/completions/;
    assert.match((await send(u, 'audio/wav'))!.text, /Registrado: Pago, R\$\s12,00/);
    down = /./;
    assert.match((await send(u, 'image/jpeg'))!.text, /não consegui ler agora/);
    assert.match((await say(u, 'paguei 40 no mercado'))!, /Registrado/);
    down = null; found = [];
    assert.match((await send(u, 'image/jpeg'))!.text, /não encontrei um valor/);
    assert.equal((await all(u)).length, before + 2);
    assert.match((await say(u, 'planejar a semana'))!, /Plano até/);

    // Ditado do navegador: reserva quando a IA não ouve, ignorado quando ela ouve, e também pede confirmação.
    const voice = (dictated: string) => handleMessage(u, { text: '', heard: dictated, source: 'audio', file: { mime: 'audio/wav', name: 'x', data: Buffer.from('x') } });
    const total = (await all(u)).length;
    down = /./;
    r = (await voice('paguei 15 no lanche e recebi 20 da Ana'))!;
    assert.equal(r.heardByAi, false);
    assert.match(r.text, /Registrado[\s\S]*15,00[\s\S]*20,00 \(Ana\)/);
    assert.equal((await all(u)).length, total + 2);
    assert.match((await voice(''))!.text, /não consegui ler agora/);
    await say(u, 'cancelar');
    down = null; heard = 'paguei 33 no bar'; found = [item({ amount: 33, counterparty: 'Bar' })];
    r = (await voice('paguei 99 no mar'))!;
    assert.equal(r.heardByAi, true);
    assert.match(r.text, /33,00/);
    assert.ok(!/99/.test(r.text));
    assert.deepEqual(toDrafts({ movements: [{ amount: -1 }, { amount: 'x' }, { amount: 10, category: 'Inventada', method: 'Cheque', date: '2026-99-01', direction: 'up' }] }, today).map((d) => [d.amountCents, d.category, d.paymentMethod, d.factDate, d.direction]), [[1000, null, null, null, null]]);
  } finally { globalThis.fetch = real; delete process.env.AI_GATEWAY_API_KEY; }
});

test('fala vira lançamento: valor por extenso, "anota aí" e ditado sem gravação', async () => {
  const { spokenToText } = await import('../lib/spoken.ts');
  for (const [said, want] of [
    ['gastei quarenta e cinco reais na padaria', 'gastei 45 reais na padaria'],
    ['recebi dois mil e trezentos do João', 'recebi 2300 do João'],
    ['paguei vinte reais e cinquenta centavos', 'paguei 20,50 reais'],
    ['comprei dois lanches por 30', 'comprei dois lanches por 30'],
    ['paguei um lanche', 'paguei um lanche'],
    ['gastei 45 na padaria. Anota aí', 'gastei 45 na padaria.'],
    ['paguei a Semíramis', 'paguei a Semíramis'],
  ]) assert.equal(spokenToText(said), want);
  const u = await newUser('fala@t');
  const speak = (text: string) => handleMessage(u, { text, source: 'audio' });
  const r = (await speak('Gastei R$45 aqui na padaria. Anota aí.'))!;
  assert.match(r.text, /Registrado: Pago[\s\S]*Saldo atual: -R\$\s45,00/);
  assert.equal(summarize(await all(u), 0).balance, -4500);
  assert.match((await speak('paguei a padaria'))!.text, /Qual foi o valor/);
  assert.match((await speak('trinta'))!.text, /Registrado: Pago, R\$\s30,00 \(Padaria\)/);
  assert.equal(summarize(await all(u), 0).balance, -7500);
  assert.match((await speak('quanto gastei este mês?'))!.text, /75,00/);
});

test('vários valores na mesma frase, sem repetir o verbo', () => {
  const D = '2026-12-04';
  const read = (s: string) => parseLocal(s, D).movements.map((m) => [m.direction, m.settled, m.amountCents, m.counterparty, m.paymentMethod, m.factDate ?? m.dueDate]);
  assert.deepEqual(read('paguei R$ 45 de cabelo para o João e 10 de conta de internet'), [['out', true, 4500, 'João', null, null], ['out', true, 1000, null, null, null]]);
  assert.deepEqual(read('gastei 45 na padaria, 30 na farmácia e mais 20 de uber').map((m) => [m[2], m[3]]), [[4500, 'Padaria'], [3000, 'Farmácia'], [2000, 'Uber']]);
  assert.deepEqual(read('gastei quarenta e cinco na padaria e trinta reais na farmácia').map((m) => m[2]), [4500, 3000]);
  assert.deepEqual(read('recebi 200 do João e 100 da Ana').map((m) => [m[0], m[2], m[3]]), [['in', 20000, 'João'], ['in', 10000, 'Ana']]);
  assert.deepEqual(read('ontem paguei 50 no mercado e 20 na padaria').map((m) => m[5]), ['2026-12-03', '2026-12-03']);
  assert.deepEqual(read('tenho 350 para pagar dia 20 e 100 dia 25').map((m) => [m[1], m[2], m[5]]), [[false, 35000, '2026-12-20'], [false, 10000, '2026-12-25']]);
  assert.deepEqual(read('paguei 30 no pix e 40 no cartão de crédito').map((m) => m[4]), ['Pix', 'Cartão de Crédito']);
  // O que não pode ser dividido.
  for (const [s, cents] of [['paguei 2 mil e 500 de aluguel', 250000], ['paguei R$ 1.234,56 no mercado', 123456], ['paguei 45,50 na padaria', 4550], ['gastei 20 reais e 50 centavos no lanche', 2050]] as const)
    assert.deepEqual(read(s).map((m) => m[2]), [cents], s);
});

test('análises por período: meses, categorias, saldo diário e ditado sem repetição', async () => {
  const { byMonth, byCategory, dailyBalance, parsePeriod, monthsOf } = await import('../lib/report.ts');
  const { parseDocId } = await import('../lib/menu.ts');
  const { merge } = await import('../components/dictation.ts');
  const tx = (kind: any, amountCents: number, counterparty: string | null, category: string, factDate: string) =>
    ({ id: factDate + amountCents, kind, status: '', amountCents, counterparty, category, paymentMethod: null, factDate, dueDate: null, attachmentId: null });
  const all = [tx('saida', 3000, 'Padaria', 'Alimentação', '2026-11-03'), tx('saida', 4500, 'Padaria', 'Alimentação', '2026-10-06'),
    tx('saida', 32000, 'Mercado', 'Alimentação', '2026-10-10'), tx('entrada', 500000, null, 'Trabalho', '2026-10-05')];
  const p = parsePeriod('2026-10_2026-11', all, '2026-12-04');
  assert.deepEqual(monthsOf(p), ['2026-10', '2026-11']);
  assert.deepEqual(parsePeriod('', all, '2026-12-04'), { from: '2026-10', to: '2026-12' });
  const rows = byMonth(all, 10000, monthsOf(p));
  assert.deepEqual(rows.map((r) => [r.income, r.spent, r.end]), [[500000, 36500, 473500], [0, 3000, 470500]]);
  const [food] = byCategory(all, monthsOf(p));
  assert.deepEqual(food.items.map((g) => [g.name, g.value, g.count]), [['Mercado', 32000, 1], ['Padaria', 7500, 2]]);
  const days = dailyBalance(all, 10000, '2026-10-04', '2026-10-06');
  assert.deepEqual(days.map((d) => d.value), [10000, 510000, 505500]);
  assert.deepEqual(parseDocId('doc:relatorio:xlsx:2026-10_2026-12'), { kind: 'relatorio', format: 'xlsx', ref: '2026-10_2026-12' });
  assert.equal(merge('paguei 50 no mercado', 'no mercado e 20 na padaria'), 'paguei 50 no mercado e 20 na padaria');
  assert.equal(merge('recebi 200', 'da Ana'), 'recebi 200 da Ana');
});

test('IA pelo Gemini: com GEMINI_API_KEY, áudio e comprovante vão para o Google', async () => {
  const real = globalThis.fetch;
  const calls: { url: string; headers: any; body: any }[] = [];
  let reply = '', failSchema = false;
  process.env.GEMINI_API_KEY = 'g';
  globalThis.fetch = (async (url: any, init: any) => {
    if (!String(url).startsWith('https://generativelanguage.googleapis.com')) return real(url, init);
    const body = JSON.parse(init.body);
    calls.push({ url: String(url), headers: init.headers, body });
    if (failSchema && body.generationConfig.responseJsonSchema) return new Response('schema', { status: 400 });
    const audio = body.contents[0].parts.some((p: any) => p.inlineData?.mimeType?.startsWith('audio/'));
    return Response.json({ candidates: [{ content: { parts: [{ text: audio ? 'paguei 20 no café' : reply }] } }] });
  }) as typeof fetch;
  const today = todayISO();
  const send = (u: string, mime: string) => handleMessage(u, { text: '', source: mime.startsWith('audio/') ? 'audio' : 'texto', file: { mime, name: 'x', data: Buffer.from('x') } });
  try {
    const u = await newUser('gemini@t');
    reply = JSON.stringify({ movements: [{ direction: 'out', settled: true, amount: 20, counterparty: 'Café', category: null, method: 'Pix', date: today }] });
    assert.match((await send(u, 'audio/ogg; codecs=opus'))!.text, /Registrado: Pago, R\$\s20,00 \(Café\) via Pix/);
    assert.equal(calls[0].headers['x-goog-api-key'], 'g');
    assert.match(calls[0].url, /gemini-flash-latest:generateContent$/);
    assert.equal(calls[0].body.contents[0].parts[0].inlineData.mimeType, 'audio/ogg');
    assert.ok(calls.every((c) => !c.url.includes('ai-gateway')));

    // PDF vai como arquivo; resposta em bloco de código e modelo que recusa o esquema também funcionam.
    failSchema = true;
    reply = '```json\n' + JSON.stringify({ movements: [{ direction: 'out', settled: true, amount: 75.5, counterparty: 'Farmácia', category: null, method: null, date: today }] }) + '\n```';
    assert.match((await send(u, 'application/pdf'))!.text, /75,50 \(Farmácia\)/);
    assert.equal(calls.at(-1)!.body.contents[0].parts[1].inlineData.mimeType, 'application/pdf');
    reply = '{"movements":[]}';
    assert.match((await send(u, 'image/png'))!.text, /não encontrei um valor/);
  } finally { globalThis.fetch = real; delete process.env.GEMINI_API_KEY; }
});

test('extrato separa lançamentos, contas e comprovantes por mês', async () => {
  const { archiveMonths, monthView, listFiles, monthOfTx } = await import('../lib/months.ts');
  const tx = (id: string, kind: string, amountCents: number, factDate: string, dueDate: string | null = null, extra = {}) =>
    ({ id, kind, status: '', amountCents, counterparty: null, category: 'Outros', paymentMethod: null, factDate, dueDate, attachmentId: null, ...extra }) as any;
  const all = [
    tx('a', 'entrada', 100000, '2026-10-05'),
    tx('b', 'saida', 8550, '2026-12-01', null, { counterparty: 'Padaria Pão Quente', category: 'Alimentação' }),
    tx('c', 'saida', 2000, '2026-12-01'),
    tx('d', 'a_pagar', 35000, '2026-12-01', '2027-02-10', { counterparty: 'Enel' }),
    tx('e', 'a_receber', 60000, '2026-12-02', '2026-12-20'),
  ];
  assert.equal(monthOfTx(all[3]), '2027-02');
  const files = [{ id: 'f', name: 'nota.pdf', mime: 'application/pdf', createdAt: '2026-11-03T12:00:00Z', transactionId: null, month: '2026-11' }];
  assert.deepEqual(archiveMonths(all, files, '2026-12-17'), ['2026-10', '2026-11', '2026-12', '2027-01', '2027-02']);

  const dec = monthView(all, files, '2026-12');
  assert.deepEqual([dec.income, dec.spent, dec.result, dec.receivable, dec.payable], [0, 10550, -10550, 60000, 0]);
  assert.deepEqual(dec.days.map((d) => [d.date, d.items.length, d.net]), [['2026-12-01', 2, -10550]]);
  assert.deepEqual(dec.bills.map((t) => t.id), ['e']);
  assert.deepEqual(monthView(all, files, '2026-12', 'tudo', 'padaria').days[0].items.map((t) => t.id), ['b']);
  assert.deepEqual(monthView(all, files, '2026-12', 'tudo', '85,50').days[0].items.map((t) => t.id), ['b']);
  assert.equal(monthView(all, files, '2026-12', 'entradas').days.length, 0);
  assert.deepEqual(monthView(all, files, '2026-11').files.map((f) => f.id), ['f']);
  assert.equal(monthView(all, files, '2026-11', 'saidas').files.length, 0);

  // Comprovante ligado a um lançamento vai para o mês do lançamento, não o do envio.
  const u = await newUser('meses@t');
  await withUser(u, async (q) => {
    const [a] = await q(`insert into attachments (user_id, mime, name, data) values ($1,'image/png','r.png','\\x00') returning id`, [u]);
    await q(`insert into attachments (user_id, mime, name, data) values ($1,'audio/ogg','v.ogg','\\x00')`, [u]);
    const { createTransaction } = await import('../lib/finance.ts');
    const t = await createTransaction(q, u, { kind: 'saida', amountCents: 500, counterparty: null, category: 'Outros', paymentMethod: null, factDate: '2026-09-15', dueDate: null, attachmentId: a.id }, { source: 'app' });
    const list = await listFiles(q, u, [t]);
    assert.deepEqual(list.map((f) => [f.name, f.month, f.transactionId]), [['r.png', '2026-09', t.id]]);
  });
});

test('quantidade não vira valor: o preço é o número certo da frase', () => {
  const value = (s: string) => parseLocal(s, T).movements.map((m) => m.amountCents);
  const cases: [string, (number | null)[]][] = [
    ['paguei 2 pizzas por 80', [8000]], ['comprei 3 camisas por 150', [15000]], ['vendi 3 bolos 45', [4500]],
    ['paguei o iPhone 15 por 4000', [400000]], ['paguei a parcela 3 de 10 do carro 500', [50000]],
    ['paguei 1 mês de academia 90', [9000]], ['comprei 2 pizzas e 3 sucos por 80', [8000]],
    ['comprei 2 pizzas por 1,5 mil', [150000]], ['comprei duas pizzas por oitenta', [8000]],
    // O valor vem antes, e o "por" fala do que foi comprado.
    ['paguei 50 por 2 pizzas', [5000]], ['paguei 90 por 1 pizza', [9000]], ['paguei 100 por 3 dias de hotel', [10000]],
    // Número pequeno que é mesmo o preço.
    ['paguei 5 ônibus', [500]], ['paguei 15 gás', [1500]], ['paguei 12 nas compras', [1200]], ['gastei 20 compras', [2000]],
    ['paguei 99 de uber', [9900]], ['paguei 45 de cabelo e 10 de internet', [4500, 1000]],
    // Sem preço, o assistente pergunta em vez de gravar R$ 2,00.
    ['comprei 2 pizzas', [null]],
  ];
  for (const [text, want] of cases) assert.deepEqual(value(text), want, text);
  assert.equal(parseMovement('comprei 2kg de carne por 70', T).counterparty, 'Carne');
});

test('conta paga com outro valor avisa que a pendência continua', async () => {
  const u = await newUser('outro-valor@x.com');
  await say(u, 'tenho 120 de luz para pagar dia 28');
  assert.match((await say(u, 'paguei 125 de luz'))!, /continua em aberto/);
  assert.equal((await all(u)).length, 2);
  await say(u, 'desfazer');
  assert.doesNotMatch((await say(u, 'paguei 120 de luz'))!, /continua em aberto/);
  assert.deepEqual((await all(u)).map((t) => t.kind), ['saida']);
});

test('lançamento já pago ou recebido não aceita data futura', async () => {
  const { readInput } = await import('../lib/input.ts');
  const today = todayISO();
  const body = (kind: string, factDate: string, dueDate: string | null = null) =>
    readInput({ kind, category: 'Outros', amountCents: 100, factDate, dueDate });
  assert.equal(typeof body('saida', addDays(today, 1)), 'string');
  assert.equal(typeof body('entrada', addDays(today, 1)), 'string');
  assert.equal(typeof body('saida', today), 'object');
  assert.equal(typeof body('a_pagar', today, addDays(today, 30)), 'object');
});
