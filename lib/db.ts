import { mkdirSync } from 'node:fs';
import { SUPABASE_CA } from './supabase-ca.ts';

export type Row = Record<string, any>;
export type Query = (sql: string, params?: unknown[]) => Promise<Row[]>;

type Engine = { tx<T>(fn: (q: Query) => Promise<T>): Promise<T>; exec(sql: string): Promise<void> };

export const SCHEMA = `
create table users (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null unique,
  password_hash text not null,
  opening_balance_cents bigint not null default 0,
  whatsapp_phone text unique,
  link_code text unique,
  link_code_expires timestamptz,
  created_at timestamptz not null default now()
);
create table sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null
);
create table login_attempts (key text not null, at timestamptz not null default now());
create index on login_attempts (key, at);

create table attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  mime text not null,
  name text not null,
  data bytea not null,
  created_at timestamptz not null default now()
);
create table transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('entrada','saida','a_receber','a_pagar')),
  status text generated always as (case kind
    when 'entrada' then 'Recebido' when 'saida' then 'Pago'
    when 'a_receber' then 'A Receber' else 'A Pagar' end) stored,
  amount_cents bigint not null check (amount_cents > 0),
  counterparty text,
  category text not null default 'Outros',
  payment_method text check (payment_method in
    ('Pix','Cartão de Crédito','Cartão de Débito','Transferência Bancária','Boleto')),
  fact_date date not null,
  due_date date,
  attachment_id uuid references attachments(id),
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
create index on transactions (user_id, kind, fact_date);
create table events (
  id bigserial primary key,
  user_id uuid not null references users(id) on delete cascade,
  transaction_id uuid not null references transactions(id) on delete cascade,
  type text not null,
  source text not null,
  original_text text,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default clock_timestamp()
);
create index on events (user_id, transaction_id, id);
create table messages (
  id bigserial primary key,
  user_id uuid not null references users(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  source text not null,
  text text not null,
  attachment_id uuid references attachments(id),
  external_id text unique,
  payload jsonb,
  created_at timestamptz not null default clock_timestamp()
);
create index on messages (user_id, id);
create table drafts (
  user_id uuid primary key references users(id) on delete cascade,
  items jsonb not null
);

-- Isolamento no banco: as consultas do app rodam com este papel, que só enxerga linhas do usuário da transação.
do $$ begin
  if not exists (select from pg_roles where rolname = 'profit_app') then create role profit_app nologin; end if;
end $$;
do $$ begin execute format('grant profit_app to %I', current_user); exception when others then
  if not pg_has_role(current_user, 'profit_app', 'member') then raise; end if;
end $$;
grant usage on schema public to profit_app;
do $$ declare t text; begin
  foreach t in array array['attachments','transactions','events','messages','drafts'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy own_rows on %I to profit_app
      using (user_id = nullif(current_setting(''app.user_id'', true), '''')::uuid)
      with check (user_id = nullif(current_setting(''app.user_id'', true), '''')::uuid)', t);
    execute format('grant select, insert, update, delete on %I to profit_app', t);
  end loop;
end $$;
grant usage on all sequences in schema public to profit_app;
`;

/** Segunda versão: conta criada pelo WhatsApp (sem e-mail), link de acesso e tabelas fechadas para a API pública do Supabase. */
export const UPGRADE = `
alter table users alter column email drop not null;
alter table users alter column password_hash drop not null;
create table login_links (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null
);
do $$ declare t text; r text; begin
  foreach t in array array['users','sessions','login_attempts','login_links'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
  foreach r in array array['anon','authenticated'] loop
    if exists (select from pg_roles where rolname = r) then
      execute format('revoke all on all tables in schema public from %I', r);
      execute format('revoke all on all sequences in schema public from %I', r);
    end if;
  end loop;
end $$;
`;

/** Terceira versão: avisos automáticos. `notices` registra o que já foi enviado. */
export const NOTICES = `
create table notice_prefs (
  user_id uuid primary key references users(id) on delete cascade,
  due boolean not null default false,
  week boolean not null default false
);
create table notices (
  user_id uuid not null references users(id) on delete cascade,
  key text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, key)
);
alter table notice_prefs enable row level security;
alter table notices enable row level security;
create policy own_rows on notice_prefs to profit_app
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  with check (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
grant select, insert, update, delete on notice_prefs to profit_app;
do $$ declare r text; begin
  foreach r in array array['anon','authenticated'] loop
    if exists (select from pg_roles where rolname = r) then
      execute format('revoke all on notice_prefs, notices from %I', r);
    end if;
  end loop;
end $$;
`;

/** O certificado do Supabase não está na lista padrão do Node. O sslmode da URL anularia a opção ssl, por isso sai. */
export function pgConfig(raw: string) {
  const url = new URL(raw);
  if (!/\.supabase\.(co|com)$/.test(url.hostname)) return { connectionString: raw };
  url.searchParams.delete('sslmode');
  return { connectionString: url.href, ssl: { ca: SUPABASE_CA, rejectUnauthorized: true } };
}

async function open(): Promise<Engine> {
  let engine: Engine;
  // PROFIT_DATA_DIR vence: demonstração e testes nunca podem cair no banco de produção do .env.local.
  if (process.env.DATABASE_URL && !process.env.PROFIT_DATA_DIR) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ ...pgConfig(process.env.DATABASE_URL), max: 5 });
    engine = {
      async exec(sql) { await pool.query(sql); },
      async tx(fn) {
        const c = await pool.connect();
        let failed: Error | undefined;
        try {
          await c.query('begin');
          const out = await fn(async (sql, params) => (await c.query(sql, params)).rows);
          await c.query('commit');
          return out;
        } catch (e) {
          await c.query('rollback').catch((r) => { failed = r; });
          throw e;
        } finally {
          c.release(failed);
        }
      },
    };
  } else {
    if (process.env.VERCEL) throw new Error('Defina DATABASE_URL: o banco local não persiste na nuvem.');
    const { PGlite } = await import('@electric-sql/pglite');
    const dir = process.env.PROFIT_DATA_DIR ?? '.data/pg';
    if (!dir.startsWith('memory://')) mkdirSync(dir, { recursive: true });
    const lite = await PGlite.create(dir);
    engine = {
      async exec(sql) { await lite.exec(sql); },
      tx: (fn) => lite.transaction((t) => fn(async (sql, params) => (await t.query<Row>(sql, params)).rows)),
    };
  }
  // Cada versão é reconhecida pela última tabela que ela cria.
  for (const [table, sql] of [['drafts', SCHEMA], ['login_links', UPGRADE], ['notices', NOTICES]]) {
    const exists = async () => (await engine.tx((q) => q('select to_regclass($1) is not null as ok', [`public.${table}`])))[0].ok;
    if (await exists()) continue;
    // O bloco roda inteiro ou nada; se outra instância criou antes, o erro é inofensivo.
    try { await engine.exec(`begin; ${sql} commit;`); }
    catch (e) {
      await engine.exec('rollback').catch(() => {});
      if (!(await exists())) throw e;
    }
  }
  return engine;
}

const g = globalThis as typeof globalThis & { __profitDb?: Promise<Engine> };
function engine() {
  g.__profitDb ??= open().catch((e) => { g.__profitDb = undefined; throw e; });
  return g.__profitDb;
}

/** Acesso de sistema: só para contas, sessões e vínculo do WhatsApp. */
export async function system<T>(fn: (q: Query) => Promise<T>) {
  return (await engine()).tx(fn);
}

/** Tudo que é dado financeiro passa por aqui, com as políticas de linha ativas. */
export async function withUser<T>(userId: string, fn: (q: Query) => Promise<T>) {
  return (await engine()).tx(async (q) => {
    await q(`select set_config('app.user_id', $1, true)`, [userId]);
    await q('set local role profit_app');
    return fn(q);
  });
}
