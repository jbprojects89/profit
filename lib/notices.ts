// Avisos automáticos pelo WhatsApp. Só para quem ligou, e cada aviso sai uma única vez.
import { system, withUser, type Query } from './db.ts';
import { describe, listTransactions, summarize } from './finance.ts';
import { addDays, money, shortDate, todayISO } from './format.ts';
import { MENU } from './menu.ts';
import type { NoticePrefs, Option, Reply, Transaction } from './types.ts';

export const readPrefs = async (q: Query, userId: string): Promise<NoticePrefs> => {
  const [p] = await q('select due, week from notice_prefs where user_id=$1', [userId]);
  return { due: p?.due ?? false, week: p?.week ?? false };
};

export const savePrefs = (q: Query, userId: string, p: NoticePrefs) =>
  q(`insert into notice_prefs (user_id, due, week) values ($1,$2,$3)
     on conflict (user_id) do update set due = excluded.due, week = excluded.week`, [userId, p.due, p.week]);

export function prefsMenu(p: NoticePrefs, lead = 'Escolha o que você quer receber pelo WhatsApp, por volta das 8h.'): Reply {
  return {
    text: `${lead}\nContas a vencer e atrasadas: ${p.due ? 'ligado' : 'desligado'}.\nResumo da semana, às segundas: ${p.week ? 'ligado' : 'desligado'}.`,
    options: [
      { id: `n:due:${p.due ? 0 : 1}`, title: p.due ? 'Desligar contas' : 'Ligar contas' },
      { id: `n:week:${p.week ? 0 : 1}`, title: p.week ? 'Desligar resumo' : 'Ligar resumo' }, MENU],
  };
}

const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** Vence amanhã, vence hoje, ou atrasou: no primeiro dia e depois a cada sete, para não virar insistência. */
export function dueNotice(all: Transaction[], today: string): Reply | null {
  const open = all.filter((t) => t.kind === 'a_pagar' && t.dueDate).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));
  const on = (date: string) => open.filter((t) => t.dueDate === date);
  const late = open.filter((t) => { const n = days(t.dueDate!, today); return n === 1 || (n > 0 && n % 7 === 0); });
  const groups: [string, Transaction[]][] = [['Atrasadas', late], ['Vencem hoje', on(today)], ['Vencem amanhã', on(addDays(today, 1))]];
  const items = groups.flatMap(([, g]) => g);
  if (!items.length) return null;
  const pay = items.slice(0, 7).map((t): Option => ({ id: `pay:${t.id}`, title: `Baixa: ${t.counterparty ?? t.category}`.slice(0, 24), hint: `${money(t.amountCents)}, marcar como pago` }));
  return {
    text: [`Contas para ficar de olho: ${money(items.reduce((n, t) => n + t.amountCents, 0))}`,
      ...groups.filter(([, g]) => g.length).map(([name, g]) =>
        `${name}:\n${g.slice(0, 10).map((t) => `${shortDate(t.dueDate!, today)}: ${describe(t)}`).join('\n')}${g.length > 10 ? `\nE mais ${g.length - 10} no app.` : ''}`),
      'Para parar, escreva "avisos".'].join('\n\n'),
    options: [...pay, { id: 'm:avisos', title: 'Avisos' }, MENU],
  };
}

/** Às segundas, os sete dias anteriores e o que vem pela frente. */
export function weekNotice(all: Transaction[], opening: number, today: string): Reply | null {
  if (!all.length) return null;
  const from = addDays(today, -7), to = addDays(today, -1);
  const sum = (f: (t: Transaction) => boolean) => all.filter(f).reduce((n, t) => n + t.amountCents, 0);
  const past = (kind: string) => sum((t) => t.kind === kind && t.factDate >= from && t.factDate <= to);
  const next = (kind: string) => sum((t) => t.kind === kind && Boolean(t.dueDate) && t.dueDate! >= today && t.dueDate! <= addDays(today, 6));
  const s = summarize(all, opening, today);
  return {
    text: [`Resumo da semana, de ${shortDate(from, today)} a ${shortDate(to, today)}`,
      `Entraram ${money(past('entrada'))} e saíram ${money(past('saida'))}.`,
      `Saldo atual: ${money(s.balance)}. Projetado: ${money(s.projected)}.`,
      `Nos próximos 7 dias: ${money(next('a_pagar'))} a pagar e ${money(next('a_receber'))} a receber.`,
      'Para parar, escreva "avisos".'].join('\n'),
    options: [MENU, { id: 'cmd:resumo', title: 'Resumo' }, { id: 'm:avisos', title: 'Avisos' }],
  };
}

type Sender = (to: string, reply: Reply) => Promise<boolean>;

/** `only`: no modo pessoal, o único número que pode receber. */
export async function runNotices(send: Sender, only: string | null, today = todayISO(), pause = 1000) {
  const monday = new Date(`${today}T12:00:00Z`).getUTCDay() === 1;
  const people = await system((q) => q(
    `select u.id, u.whatsapp_phone as phone, u.opening_balance_cents::float8 as opening, p.due, p.week
     from users u join notice_prefs p on p.user_id = u.id
     where u.whatsapp_phone is not null and (p.due or p.week) and ($1::text is null or u.whatsapp_phone = $1) order by u.created_at`, [only]));
  let sent = 0, failed = 0;
  for (const u of people) {
    try {
      const all = await withUser(u.id, (q) => listTransactions(q, u.id));
      const notices: [string, Reply | null][] = [
        [`due:${today}`, u.due ? dueNotice(all, today) : null],
        [`week:${today}`, u.week && monday ? weekNotice(all, u.opening, today) : null],
      ];
      for (const [key, reply] of notices) {
        if (!reply) continue;
        // Reserva antes de enviar: se a execução se repetir, ou o resultado for incerto, o aviso não sai duas vezes.
        const mine = await system((q) => q('insert into notices (user_id, key) values ($1,$2) on conflict do nothing returning key', [u.id, key]));
        if (!mine.length) continue;
        // Gravado antes do envio, para "Baixa: Enel" já ser entendido quando a pessoa responder.
        const [m] = await withUser(u.id, (q) => q(
          `insert into messages (user_id, role, source, text, payload) values ($1,'assistant','whatsapp',$2,$3::jsonb) returning id`,
          [u.id, reply.text, JSON.stringify({ options: reply.options ?? [], doc: null })]));
        if (await send(u.phone, reply)) sent++;
        else {
          failed++;
          await withUser(u.id, (q) => q('delete from messages where id=$1', [m.id]));
        }
        await new Promise((r) => setTimeout(r, pause));
      }
    } catch (e) {
      failed++;
      console.error('Falha em um aviso:', e instanceof Error ? e.message : e);
    }
  }
  return { people: people.length, sent, failed };
}
