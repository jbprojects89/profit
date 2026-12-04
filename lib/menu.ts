// Menus da conversa. Os mesmos botões aparecem no app e no WhatsApp.
import { monthName, normalize } from './format.ts';
import { parseMonth, shiftMonth, SUGGESTED } from './questions.ts';
import type { DocSpec, Option, Reply } from './types.ts';

// Limites do WhatsApp: título com até 24 caracteres na lista (20 em botão), descrição com até 72 e 10 linhas.
export const MENU: Option = { id: 'menu', title: 'Menu' };
const UNDO: Option = { id: 'cmd:desfazer', title: 'Desfazer' };
export const AFTER_SAVE: Option[] = [MENU, { id: 'cmd:resumo', title: 'Resumo' }, UNDO];

export const docOption = (d: DocSpec, title: string, hint?: string): Option => ({ id: `doc:${d.kind}:${d.format}:${d.ref}`, title, hint });

export function parseDocId(id: string): DocSpec | null {
  const m = id.match(/^doc:(extrato|resumo|pagar|receber|lancamento|relatorio):(pdf|png|xlsx):([0-9a-f_-]{0,36})$/);
  return m ? { kind: m[1], format: m[2], ref: m[3] } as DocSpec : null;
}

export const mainMenu = (name?: string): Reply => ({
  text: `${name ? `Olá, ${name}. ` : ''}O que você quer fazer? Você também pode só escrever, como "paguei 85 no Pix para a padaria".`,
  options: [
    { id: 'm:registrar', title: 'Registrar', hint: 'Pagamento, recebimento ou conta' },
    { id: 'm:consultar', title: 'Consultar', hint: 'Saldo, contas e últimos lançamentos' },
    { id: 'm:documentos', title: 'Documentos', hint: 'Extrato, relatórios e comprovantes' },
    { id: 'm:perguntas', title: 'Perguntas', hint: 'Dúvidas sobre o seu dinheiro' },
    { id: 'm:avisos', title: 'Avisos', hint: 'Contas a vencer e resumo da semana' },
  ],
});

export function submenu(id: string, today: string): Reply | null {
  const month = today.slice(0, 7);
  const last = shiftMonth(month, -1);
  switch (id) {
    case 'm:registrar':
      return { text: 'O que aconteceu?', options: [
        { id: 'r:out:1', title: 'Paguei' }, { id: 'r:in:1', title: 'Recebi' },
        { id: 'r:out:0', title: 'Tenho a pagar' }, { id: 'r:in:0', title: 'Tenho a receber' }, MENU,
      ] };
    case 'm:consultar':
      return { text: 'O que você quer ver?', options: [
        { id: 'cmd:resumo', title: 'Resumo', hint: 'Saldo atual, projetado e alertas' },
        { id: 'cmd:pagar', title: 'Tenho a pagar', hint: 'Ver e dar baixa' },
        { id: 'cmd:receber', title: 'Tenho a receber', hint: 'Ver e dar baixa' },
        { id: 'cmd:ultimos', title: 'Últimos lançamentos', hint: 'Com registro em PDF de cada um' },
        { id: 'cmd:planejar', title: 'Planejar a semana', hint: 'Quanto dá para gastar por dia' },
        { id: 'q:O que vence esta semana?', title: 'Vence esta semana' }, MENU,
      ] };
    case 'm:documentos':
      return { text: 'Qual documento você quer receber?', options: [
        { id: `f:${month}`, title: 'Extrato deste mês', hint: 'PDF, imagem ou planilha' },
        { id: `f:${last}`, title: 'Extrato do mês passado', hint: monthName(last) },
        docOption({ kind: 'relatorio', format: 'xlsx', ref: '' }, 'Planilha completa', 'Todo o histórico, por mês e categoria'),
        docOption({ kind: 'relatorio', format: 'pdf', ref: '' }, 'Relatório completo', 'Todo o histórico explicado, em PDF'),
        docOption({ kind: 'resumo', format: 'png', ref: '' }, 'Resumo em imagem'),
        docOption({ kind: 'resumo', format: 'pdf', ref: '' }, 'Resumo em PDF'),
        docOption({ kind: 'pagar', format: 'pdf', ref: '' }, 'Contas a pagar em PDF'),
        docOption({ kind: 'receber', format: 'pdf', ref: '' }, 'A receber em PDF'),
        { id: 'cmd:comprovantes', title: 'Meus comprovantes', hint: 'Arquivos que você enviou' }, MENU,
      ] };
    case 'm:perguntas':
      return { text: 'Escolha uma pergunta ou escreva a sua, como "quanto gastei com mercado em novembro?".',
        options: [...SUGGESTED.map((q) => ({ id: `q:${q}`, title: q.slice(0, 24) })), MENU] };
  }
  const f = id.match(/^f:(\d{4}-\d{2})$/);
  return f ? askFormat(f[1]) : null;
}

const askFormat = (ref: string): Reply => ({
  text: `Extrato de ${monthName(ref)}. Em qual formato?`,
  options: [
    docOption({ kind: 'extrato', format: 'pdf', ref }, 'PDF'),
    docOption({ kind: 'extrato', format: 'png', ref }, 'Imagem'),
    docOption({ kind: 'extrato', format: 'xlsx', ref }, 'Planilha'),
  ],
});

/** "Quero um extrato de novembro em PDF" */
export function documentRequest(text: string, today: string): Reply | { doc: DocSpec } | 'comprovantes' | null {
  const n = normalize(text);
  if (/^(?:(?:quero|ver|me (?:manda|envia|mande|envie)|manda|envia|mostra|preciso)\b.*)?(?:meus |os |dos |de )*comprovantes\b/.test(n)) return 'comprovantes';
  const format = /\bpdf\b/.test(n) ? 'pdf' : /\b(imagem|foto|png)\b/.test(n) ? 'png' : /\b(planilha|excel|xlsx)\b/.test(n) ? 'xlsx' : null;
  if (!format && /\b(paguei|recebi|gastei|comprei)\b/.test(n)) return null;
  if (/\b(historico|planilha completa|relatorio completo|tudo)\b/.test(n) && (format || /\b(planilha|relatorio)\b/.test(n)))
    return { doc: { kind: 'relatorio', format: format ?? 'xlsx', ref: '' } };
  if (/\bextrato\b/.test(n)) {
    const ref = parseMonth(n, today) ?? today.slice(0, 7);
    return format ? { doc: { kind: 'extrato', format, ref } } : askFormat(ref);
  }
  if (/\b(relatorio|documentos?)\b/.test(n) || (format && /\b(resumo|pagar|receber)\b/.test(n))) {
    const kind = /\breceber\b/.test(n) ? 'receber' : /\bpagar\b/.test(n) ? 'pagar' : /\bresumo\b/.test(n) ? 'resumo' : null;
    return kind ? { doc: { kind, format: format ?? 'pdf', ref: '' } } : submenu('m:documentos', today);
  }
  return null;
}
