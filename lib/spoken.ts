// Fala transcrita vira texto que o leitor de frases entende: "quarenta e cinco reais" -> "45 reais".
const UNITS: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, três: 3, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
  onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19,
  vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90,
  cem: 100, cento: 100, duzentos: 200, trezentos: 300, quatrocentos: 400, quinhentos: 500, seiscentos: 600, setecentos: 700, oitocentos: 800, novecentos: 900,
};
const WORD = `(?:${[...Object.keys(UNITS), 'mil'].join('|')})`;
const NUMBER = new RegExp(`(?<!\\p{L})${WORD}(?:\\s+(?:e\\s+)?${WORD})*(?!\\p{L})(?=(\\s+(?:reais|real|contos?|pilas?|centavos?)(?!\\p{L}))?)`, 'giu');

function value(words: string) {
  let total = 0, part = 0;
  for (const w of words.toLowerCase().split(/\s+/)) {
    if (w === 'mil') { total += (part || 1) * 1000; part = 0; } else part += UNITS[w] ?? 0;
  }
  return total + part;
}

/** Sem "reais" depois, só troca números a partir de 10 e em frase sem dígitos, para não confundir "dois lanches". */
export function spokenToText(text: string) {
  const digits = /\d/.test(text);
  return text.normalize('NFC')
    .replace(NUMBER, (m, currency) => (currency || (!digits && value(m) >= 10) ? String(value(m)) : m))
    .replace(/(?<![\d.,])(\d{1,3})\s+mil(?:\s+e)?\s+(\d{1,3})(?![\d.,]|\s*mil)/gi, (_, m, r) => String(Number(m) * 1000 + Number(r)))
    .replace(/(\d+)\s+(?:reais|real)\s+e\s+(\d{1,2})(?:\s+centavos?)?(?!\d)/gi, (_, r, c) => `${r},${c.padStart(2, '0')} reais`)
    .replace(/[,\s]*(?<!\p{L})(?:(?:anota|anote|registra|registre|marca|lan[çc]a)(?:r)?\s+(?:a[íi]|isso|para mim|pra mim)|por favor)(?!\p{L})/giu, ' ')
    .replace(/[ \t]+/g, ' ').trim();
}
