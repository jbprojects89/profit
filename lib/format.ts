const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export const money = (cents: number) => brl.format(cents / 100);

/** 2026-12-20 -> 20/12 (com ano quando não é o ano de referência). */
export function shortDate(iso: string, ref?: string) {
  const [y, m, d] = iso.split('-');
  return ref && ref.slice(0, 4) !== y ? `${d}/${m}/${y}` : `${d}/${m}`;
}

/** 2026-12 -> "dezembro de 2026" */
export const monthName = (month: string) =>
  new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-15T12:00:00Z`));

export function todayISO(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

export function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function isISODate(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export const normalize = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Lê "1.800", "1.800,50", "85", "1800.50". Devolve centavos. */
export function parseBRL(raw: string): number | null {
  const s = raw.replace(/[R$\s]/gi, '');
  if (!/^-?\d[\d.,]*$/.test(s)) return null;
  const plain = s.includes(',')
    ? s.replace(/\./g, '').replace(',', '.')
    : /^-?\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s;
  const n = Number(plain);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}
