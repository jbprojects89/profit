// Recria a conta de demonstração em .data/demo. Nunca usa o banco principal.
import { rmSync } from 'node:fs';
import type { CATEGORIES, Kind, METHODS } from '../lib/types.ts';

const DIR = '.data/demo';
const EMAIL = 'demo@profit.test';
const PASSWORD = 'demonstracao';

delete process.env.DATABASE_URL;
process.env.PROFIT_DATA_DIR = DIR;
rmSync(DIR, { recursive: true, force: true });

const { system, withUser } = await import('../lib/db.ts');
const { hashPassword } = await import('../lib/auth.ts');
const { createTransaction } = await import('../lib/finance.ts');
const { handleMessage } = await import('../lib/assistant.ts');
const { addDays, todayISO } = await import('../lib/format.ts');

const hash = await hashPassword(PASSWORD);
const [user] = await system((q) => q(
  'insert into users (name,email,password_hash,opening_balance_cents,whatsapp_phone) values ($1,$2,$3,$4,$5) returning id',
  // Número inexistente, só para a tela de avisos aparecer.
  ['Marina Duarte', EMAIL, hash, 180000, '5500900000000']));

// Dias em relação a hoje: negativo já aconteceu, positivo está previsto. Pessoas e empresas são inventadas.
const items: [number, Kind, number, string, (typeof CATEGORIES)[number], (typeof METHODS)[number] | null][] = [
  [-65, 'entrada', 480000, 'Estúdio Aurora', 'Trabalho', 'Pix'],
  [-63, 'saida', 145000, 'Imobiliária Jardim', 'Moradia', 'Boleto'],
  [-58, 'saida', 41280, 'Mercado Vila Verde', 'Alimentação', 'Cartão de Débito'],
  [-52, 'saida', 18990, 'Loja Trama', 'Compras', 'Cartão de Crédito'],
  [-47, 'saida', 12000, 'Clínica Bem Viver', 'Saúde', 'Pix'],
  [-35, 'entrada', 480000, 'Estúdio Aurora', 'Trabalho', 'Pix'],
  [-33, 'saida', 145000, 'Imobiliária Jardim', 'Moradia', 'Boleto'],
  [-29, 'saida', 38750, 'Mercado Vila Verde', 'Alimentação', 'Cartão de Débito'],
  [-24, 'saida', 16000, 'Posto Horizonte', 'Combustível', 'Cartão de Crédito'],
  [-19, 'entrada', 95000, 'Rafael Nunes', 'Vendas', 'Pix'],
  [-14, 'saida', 9800, 'Cinema Central', 'Lazer', 'Cartão de Crédito'],
  [-6, 'saida', 6450, 'Padaria do Largo', 'Alimentação', 'Pix'],
  [-5, 'saida', 14200, 'Posto Horizonte', 'Combustível', 'Cartão de Crédito'],
  [-4, 'saida', 8900, 'Farmácia Esquina', 'Saúde', 'Pix'],
  [-2, 'saida', 18500, 'Box do Seu Nélio', 'CEAGESP / CEASA', 'Pix'],
  [-3, 'saida', 23790, 'Mercado Vila Verde', 'Alimentação', 'Cartão de Débito'],
  [-2, 'saida', 12990, 'Loja Trama', 'Compras', 'Cartão de Crédito'],
  [-1, 'saida', 7200, 'Bar do Porto', 'Lazer', 'Pix'],
  [0, 'entrada', 480000, 'Estúdio Aurora', 'Trabalho', 'Pix'],
  [0, 'saida', 5680, 'Padaria do Largo', 'Alimentação', 'Pix'],
  [0, 'saida', 2890, 'Corridas Já', 'Transporte', 'Cartão de Crédito'],
  [-1, 'a_pagar', 8990, 'Curso Horizonte', 'Educação', null],
  [2, 'a_pagar', 145000, 'Imobiliária Jardim', 'Moradia', null],
  [5, 'a_pagar', 18940, 'Energia do Vale', 'Contas da casa', null],
  [9, 'a_pagar', 11990, 'Internet Clara', 'Contas da casa', null],
  [10, 'a_pagar', 7690, 'Guia do MEI', 'Impostos', null],
  [12, 'a_pagar', 25000, 'Clínica Bem Viver', 'Saúde', null],
  [7, 'a_receber', 120000, 'Rafael Nunes', 'Vendas', null],
  [18, 'a_receber', 65000, 'Ana Prado', 'Trabalho', null],
];
const today = todayISO();
await withUser(user.id, async (q) => {
  for (const [days, kind, amountCents, counterparty, category, paymentMethod] of items) {
    const date = addDays(today, days);
    const open = kind === 'a_pagar' || kind === 'a_receber';
    await createTransaction(q, user.id, {
      kind, amountCents, counterparty, category, paymentMethod, attachmentId: null,
      factDate: open ? today : date, dueDate: open ? date : null,
    }, { source: 'app' });
  }
});
for (const text of ['paguei 85 no Pix para a padaria', 'quem me deve?', 'quero meu extrato em PDF'])
  await handleMessage(user.id, { text, source: 'texto' });

console.log(`Demonstração pronta. E-mail: ${EMAIL}  Senha: ${PASSWORD}`);
process.exit(0);
