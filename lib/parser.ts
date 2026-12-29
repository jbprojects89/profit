// Leitor de frases em português, por regras. Roda no próprio servidor, sem serviço externo.
import { addDays, normalize, parseBRL } from './format.ts';
import { spokenToText } from './spoken.ts';
import type { Draft, Intent, Interpretation } from './types.ts';

const NUM = String.raw`\d+(?:[.,]\d+)*`;

const DATE_PHRASES = [
  /\b(?:no |ate |ate o )?dia \d{1,2}(?:\/\d{1,2}(?:\/\d{2,4})?)?\b/g,
  /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g,
  /\b(?:daqui a|em) \d+ dias?\b/g,
  /\b(?:na |no )?(?:semana|mes) que vem\b/g,
  /\b(?:na )?proxima semana\b|\b(?:no )?proximo mes\b/g,
  /\b(?:na |no )?(?:segunda|terca|quarta|quinta|sexta)(?:-feira| feira)?\b|\b(?:no )?(?:sabado|domingo)\b/g,
  /\b(?:anteontem|ontem|hoje|amanha|agora)\b/g,
];

const METHOD_PATTERNS: [RegExp, string][] = [
  [/\b(?:(?:no|via|por|pelo|com|de) )?pix\b/g, 'Pix'],
  [/\b(?:(?:no|com|de|pelo) )?(?:cartao (?:de |no )?)?credito\b/g, 'Cartão de Crédito'],
  [/\b(?:(?:no|com|de|pelo) )?(?:cartao (?:de |no )?)?debito\b/g, 'Cartão de Débito'],
  [/\b(?:(?:por|via|com) )?(?:transferencia(?: bancaria)?|ted|doc)\b/g, 'Transferência Bancária'],
  [/\b(?:(?:no|por|via|com) )?boleto\b/g, 'Boleto'],
];

const CATEGORY_WORDS: [RegExp, string][] = [
  // Antes de Alimentação: "feira da Ceasa" é Ceasa. O ditado às vezes escreve com S ou J.
  [/\b[cs]ea(?:sa|[gj]esp)[a-z]*\b/, 'CEAGESP / CEASA'],
  [/\b(padaria|mercado|supermercado|restaurante|lanche|almoco|jantar|ifood|pizza|acougue|feira|cafe)\b/, 'Alimentação'],
  [/\b(aluguel|condominio|iptu)\b/, 'Moradia'],
  [/\b(luz|energia|agua|internet|gas|telefone|celular)\b/, 'Contas da casa'],
  [/\b(gasolina|combustivel|etanol|diesel|gnv|abasteci|abastecer|abastecimento|posto(?! de saude))\b/, 'Combustível'],
  [/\b(uber|99|onibus|metro|estacionamento|oficina)\b/, 'Transporte'],
  [/\b(farmacia|medico|medica|dentista|remedio|plano de saude|exame|posto de saude)\b/, 'Saúde'],
  [/\b(escola|faculdade|curso|livro|mensalidade)\b/, 'Educação'],
  [/\b(cinema|netflix|spotify|bar|show|viagem)\b/, 'Lazer'],
  [/\b(roupa|sapato|loja|shopping|presente)\b/, 'Compras'],
  [/\b(salario|freela|freelance|servico|cliente)\b/, 'Trabalho'],
  [/\b(vendi|venda|vendas)\b/, 'Vendas'],
  [/\b(imposto|das|darf|ipva)\b/, 'Impostos'],
];

const WEEKDAYS = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];

function makeDate(y: number, m: number, d: number) {
  const base = new Date(Date.UTC(y, m - 1, 1, 12));
  const last = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
  base.setUTCDate(Math.min(d, last));
  return base.toISOString().slice(0, 10);
}

/** `past`: o fato já aconteceu, então "dia 20" é o último dia 20, não o próximo. */
export function parseDate(n: string, today: string, past: boolean): string | null {
  const [y, m] = today.split('-').map(Number);
  let r = n.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (r && +r[1] >= 1 && +r[1] <= 31 && +r[2] >= 1 && +r[2] <= 12) {
    if (r[3]) return makeDate(+r[3] < 100 ? 2000 + +r[3] : +r[3], +r[2], +r[1]);
    const same = makeDate(y, +r[2], +r[1]);
    if (past) return same > today ? makeDate(y - 1, +r[2], +r[1]) : same;
    return same < today ? makeDate(y + 1, +r[2], +r[1]) : same;
  }
  r = n.match(/\bdia (\d{1,2})\b/);
  if (r && +r[1] >= 1 && +r[1] <= 31) {
    const same = makeDate(y, m, +r[1]);
    if (past) return same > today ? makeDate(y, m - 1, +r[1]) : same;
    return same < today ? makeDate(y, m + 1, +r[1]) : same;
  }
  r = n.match(/\b(?:daqui a|em) (\d{1,3}) dias?\b/);
  if (r) return addDays(today, +r[1]);
  if (/\banteontem\b/.test(n)) return addDays(today, -2);
  if (/\bontem\b/.test(n)) return addDays(today, -1);
  if (/\bamanha\b/.test(n)) return addDays(today, 1);
  if (/\b(semana que vem|proxima semana)\b/.test(n)) return addDays(today, 7);
  if (/\b(mes que vem|proximo mes)\b/.test(n)) return makeDate(y, m + 1, +today.slice(8));
  if (/\b(hoje|agora)\b/.test(n)) return today;
  const wd = WEEKDAYS.findIndex((w) => new RegExp(`\\b${w}\\b`).test(n));
  if (wd >= 0) {
    const cur = new Date(`${today}T12:00:00Z`).getUTCDay();
    return past ? addDays(today, -((cur - wd + 7) % 7)) : addDays(today, (wd - cur + 7) % 7 || 7);
  }
  return null;
}

/** Quantidade, e não preço: número pequeno e inteiro colado em um plural ("2 pizzas", "3 camisas"). */
const QUANTITY = /(?<![\d.,$]\s?)\b(?:[1-9]|1\d|20)\s+(?!(?:reais|contos|pilas|mais|vezes|gas|onibus|tenis|lapis|correios|[dn]?[ao]s|aos)\b)[a-z]{2,}s\b/g;
const ONE_UNIT = /\b1\s+(?:mes|ano|semana|dia|litro|quilo|kg|caixa|pacote|unidade)\b/g;
const PRICE_AFTER = new RegExp(String.raw`\bpor\s+((?:r\$\s*)?${NUM}(?:\s*(?:mil|reais|real|contos?|pila))?)(?=\s*(?:$|[.,;!?]|(?:e|n[ao]s?|em|com|d[aeo]s?|para|pra|pro|ao|via|pix)\b))`);

/** Tira da frase os números que não são preço. Se não sobrar nenhum, vale a frase inteira. */
function priceText(n: string) {
  const s = n.replace(/\b\d+\s*x\b/g, ' ').replace(/\b\d{1,2}\s*(?:h|horas?)\b/g, ' ')
    .replace(/\bparcela\s+\d{1,3}(?:\s*(?:de|\/)\s*\d{1,3})?\b/g, ' ');
  // "iPhone 15 por 4000": o preço vem depois de "por". Em "50 por 2 pizzas", não.
  const price = s.match(PRICE_AFTER);
  if (price) return price[1];
  const left = s.replace(QUANTITY, ' ').replace(ONE_UNIT, ' ');
  // "Comprei 2 pizzas" não diz o preço: fica sem valor, e o assistente pergunta.
  return /\d/.test(left) || /\b(?:comprei|vendi)\b/.test(s) ? left : s;
}

function parseAmount(n: string): number | null {
  const s = priceText(n);
  const m =
    s.match(new RegExp(String.raw`r\$\s*(${NUM})(\s*mil\b)?`)) ??
    s.match(new RegExp(String.raw`\b(${NUM})(\s*mil\b)`)) ??
    s.match(new RegExp(String.raw`\b(${NUM})()\s*(?:reais|real|conto|contos|pila)\b`)) ??
    s.match(new RegExp(String.raw`\b(${NUM})()\b`));
  if (!m) return null;
  const cents = parseBRL(m[1]);
  if (cents === null) return null;
  const total = m[2]?.trim() ? cents * 1000 : cents;
  return total > 0 ? total : null;
}

function direction(n: string): Pick<Draft, 'direction' | 'settled'> {
  if (/\bnao (?:me pag\w+|recebi|caiu|entrou)\b/.test(n)) return { direction: 'in', settled: false };
  if (/\bnao paguei\b/.test(n)) return { direction: 'out', settled: false };
  if (/\b(recebi|recebemos|recebido|me pagou|me pagaram|caiu|entrou|ganhei|vendi)\b/.test(n))
    return { direction: 'in', settled: true };
  if (/\b(paguei|pagamos|gastei|gastamos|comprei|transferi|quitei|mandei|abasteci)\b|\b(?:ja|foi|esta|ta) pag[oa]\b|^pago$/.test(n))
    return { direction: 'out', settled: true };
  if (/\b(receber|me deve|me devem|me pagar|vai cair|vai entrar)\b/.test(n)) return { direction: 'in', settled: false };
  if (/\b(pagar|devo|vence|vencendo|vencimento)\b/.test(n)) return { direction: 'out', settled: false };
  const settled = /\b(pendente|ainda nao)\b/.test(n) ? false : null;
  if (/\b(conta|boleto|aluguel|fatura)\b/.test(n)) return { direction: 'out', settled };
  return { direction: null, settled };
}

const NOT_NAMES = new Set(
  ('pagar receber ser conta contas reais real mim hoje ontem amanha agora semana mes dia que vem ' +
   'ja me um uma o a os as eu ele ela vence vencendo vencer boleto fatura mil por').split(' '),
);

function counterparty(text: string): string | null {
  // NFC mantém um caractere por letra, então os índices batem com o texto sem acento.
  let t = text.normalize('NFC');
  const erase = (re: RegExp) => {
    const plain = [...t].map((c) => c.normalize('NFD')[0].toLowerCase()).join('');
    for (const m of plain.matchAll(re)) {
      t = t.slice(0, m.index) + '|'.repeat(m[0].length) + t.slice(m.index + m[0].length);
    }
  };
  DATE_PHRASES.forEach(erase);
  METHOD_PATTERNS.forEach(([re]) => erase(re));
  erase(new RegExp(String.raw`(?:r\$\s*)?\b${NUM}(?:\s*(?:mil|reais|real|contos?))?\b`, 'g'));

  const subject = t.match(/(?:^|[\s,|])(?:[oa]\s+)?(\p{L}+(?:\s\p{L}+)?)\s+(?:ainda\s+)?(?:me\s+(?:deve|pagou|pagar)|vai\s+me)/iu);
  if (subject && !NOT_NAMES.has(normalize(subject[1]))) return clean(subject[1]);

  const re = /(?<=^|[\s,|])(?:para|pra|pro|ao|à|na|no|da|do|de|com|em)\s+(?:(?:o|a|os|as)\s+)?(?!(?:pagar|receber)(?!\p{L}))(\p{L}[\p{L}'’&-]*(?:\s+(?!(?:para|pra|pro|por|no|na|com|em|que|vence|me)\s)\p{L}[\p{L}'’&-]*){0,3})/giu;
  // "45 de cabelo para o João": quem recebe vem depois de "para"; "de cabelo" é o motivo.
  const found = [...t.matchAll(re)];
  const to = (m: RegExpMatchArray) => /^(?:para|pra|pro|ao)\s/i.test(m[0]);
  for (const m of [...found.filter(to), ...found.filter((m) => !to(m))]) {
    const name = clean(m[1]);
    if (name) return name;
  }
  // "Paguei o João", "paguei a padaria": sem preposição, o nome vem logo depois do artigo.
  const object = t.match(/(?:^|[\s,|])paguei\s+(?:[oa]s?)\s+(\p{L}[\p{L}'’&-]*(?:\s+(?!(?:para|pra|pro|por|no|na|com|em|que|e)\s)\p{L}[\p{L}'’&-]*){0,2})/iu);
  return object ? clean(object[1]) : null;
}

function clean(raw: string): string | null {
  const words = raw.trim().split(/\s+/);
  if (NOT_NAMES.has(normalize(words[0]))) return null;
  const tail = new Set([...NOT_NAMES, 'de', 'da', 'do', 'e']);
  while (words.length && tail.has(normalize(words[words.length - 1]))) words.pop();
  if (!words.length) return null;
  const name = words.join(' ');
  return name[0].toUpperCase() + name.slice(1);
}

export const categoryOf = (n: string) => CATEGORY_WORDS.find(([re]) => re.test(n))?.[1] ?? null;

/** `hint`: o que já foi escolhido no menu, usado quando a frase não diz. */
export function parseMovement(text: string, today: string, hint?: Pick<Draft, 'direction' | 'settled'>): Draft {
  text = spokenToText(text);
  const n = normalize(text).replace(/\s+/g, ' ');
  const d = direction(n);
  if (hint && (d.direction === null || d.direction === hint.direction)) {
    d.direction ??= hint.direction;
    d.settled ??= hint.settled;
  }
  const date = parseDate(n, today, d.settled === true);
  const pending = d.settled === false || (d.settled === null && date !== null && date > today);
  const withoutDates = DATE_PHRASES.reduce((s, re) => s.replace(re, ' '), n);
  const category = categoryOf(withoutDates);
  return {
    ...d,
    settled: d.settled ?? (pending && d.direction ? false : null),
    amountCents: parseAmount(withoutDates),
    counterparty: counterparty(text),
    category,
    paymentMethod: METHOD_PATTERNS.find(([re]) => n.search(re) >= 0)?.[1] ?? null,
    factDate: d.settled === true && date && date <= today ? date : null,
    dueDate: pending ? date : null,
  };
}

export function parseCommand(text: string): Intent | null {
  const n = normalize(text).replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
  if (/^(menu|oi|ola|oie|opa|inicio|comecar|ajuda|bom dia|boa tarde|boa noite)$/.test(n)) return 'menu';
  if (/^(sim|s|isso|e essa|essa mesma|exato)$/.test(n)) return 'sim';
  if (/^(nao|n|outra|e outra)$/.test(n)) return 'nao';
  if (/^(cancelar|cancela|esquece|deixa pra la)$/.test(n)) return 'cancelar';
  if (/^(desfazer|desfaz)$/.test(n)) return 'desfazer';
  if (/\d/.test(n)) return null;
  if (/^(resumo|saldo|como estou|meu resumo|meu saldo|qual (e )?(o )?meu saldo)$/.test(n)) return 'resumo';
  if (/^(o que|quanto|quais)\b.*\bpagar\b/.test(n)) return 'listar_a_pagar';
  if (/^(o que|quanto|quais)\b.*\breceber\b/.test(n)) return 'listar_a_receber';
  return null;
}

export function parseLocal(text: string, today: string): Interpretation {
  const command = parseCommand(text);
  if (command) return { intent: command, movements: [] };
  const parts = spokenToText(text)
    .split(/\n+|;\s*|(?:,\s*|\s+e\s+|,\s*e\s+)(?=(?:tamb[eé]m\s+)?(?:paguei|recebi|gastei|comprei|tenho|devo|vendi)\b)/i)
    .map((s) => s.trim()).filter(Boolean);
  const movements: Draft[] = [];
  for (const part of parts) {
    // "Paguei 45 de cabelo e 10 de internet": o segundo herda o "paguei" e a data do primeiro.
    let prev: Draft | null = null;
    for (const piece of byAmount(part)) {
      const m = parseMovement(piece, today, prev ?? undefined);
      if (prev && !m.factDate && !m.dueDate) { m.factDate = prev.factDate; m.dueDate = prev.dueDate; }
      if (m.amountCents !== null || m.direction !== null || m.settled !== null) movements.push(m);
      prev = m;
    }
  }
  return { intent: movements.length ? 'registrar' : 'outro', movements };
}

/**
 * Corta onde começa outro valor: depois de "e", "mais", "e mais" ou vírgula com espaço.
 * Não corta "2 mil e 500", "dia 10 e 20" nem "45,50", e só separa se cada pedaço tiver o seu valor.
 */
function byAmount(part: string): string[] {
  const text = spokenToText(part);
  const cut = /(?<!\b(?:mil|dia|dias|de|x)),?\s+(?:e\s+)?(?:mais\s+)?(?=(?:r\$\s*)?\d)|,\s+(?=(?:r\$\s*)?\d)/giu;
  const pieces: string[] = [];
  let start = 0;
  for (const m of text.matchAll(cut)) {
    const before = text.slice(start, m.index);
    // Só corta depois de um valor e com uma palavra de ligação; "paguei 45" sozinho não se divide.
    if (!/\d/.test(before) || !/(?:,|\be\b|\bmais\b)/i.test(m[0])) continue;
    // "2 pizzas e 3 sucos por 80" é uma compra só: o preço está no fim.
    if (parseAmount(normalize(before)) === null && /\bpor\s+(?:r\$\s*)?\d/i.test(text.slice(m.index))) continue;
    pieces.push(before);
    start = m.index + m[0].length;
  }
  pieces.push(text.slice(start));
  return pieces.map((s) => s.trim()).filter(Boolean);
}
