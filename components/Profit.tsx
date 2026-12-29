'use client';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { addDays, money, parseBRL, shortDate } from '../lib/format.ts';
import type { AppState, Kind, Transaction } from '../lib/types.ts';
import Chat from './Chat.tsx';
import Insights from './Insights.tsx';
import Install from './Install.tsx';
import Months from './Months.tsx';
import { Detail, NewEntry } from './Sheets.tsx';
import { Art, api, Count, Hidden, Icon, json, Money, Parallax, Row, Screen, systemCalm, useHidden, useMotion, type Run } from './ui.tsx';

type Tab = 'inicio' | 'extrato' | 'contas' | 'chat' | 'analises' | 'perfil';
const TABS: [Tab, string][] = [['inicio', 'Início'], ['extrato', 'Extrato'], ['chat', 'Assistente'], ['contas', 'Contas'], ['analises', 'Análises'], ['perfil', 'Perfil']];
/** O menu de baixo leva as cinco seções do dia a dia; o Perfil abre pelo avatar ou pelo menu lateral, como nos apps de banco. */
const BOTTOM = TABS.filter(([id]) => id !== 'perfil');
const WEEK = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

export default function Profit() {
  const motion = useMotion();
  const [hidden, setHidden] = useHidden();
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('inicio');
  // Atalhos do ícone instalado abrem direto numa aba: /?aba=chat
  useEffect(() => {
    const aba = new URLSearchParams(location.search).get('aba');
    if (TABS.some(([id]) => id === aba)) { setTab(aba as Tab); history.replaceState(null, '', '/'); }
  }, []);
  const [entry, setEntry] = useState<Kind | null>(null);
  const [open, setOpen] = useState<Transaction | null>(null);
  const [menu, setMenu] = useState(false);
  const talk = useRef(() => {});

  const refresh = useCallback(async () => {
    try { setState(await api('/api/state')); } catch (e) { setError((e as Error).message); }
  }, []);
  // Mensagens do WhatsApp chegam por fora; com a tela visível, o estado é relido a cada 8 s.
  useEffect(() => {
    refresh();
    const tick = () => { if (document.visibilityState === 'visible') refresh(); };
    const id = setInterval(tick, 8000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, [refresh]);

  const run: Run = async (fn) => {
    setError('');
    try { await fn(); await refresh(); return true; } catch (e) { setError((e as Error).message); return false; }
  };

  if (!state) return <main className="loading">{error || 'Carregando seu dinheiro…'}</main>;
  const onMenu = () => setMenu(true);
  const onTalk = () => { setTab('chat'); talk.current(); };
  const common = { state, run, onOpen: setOpen, onNew: setEntry, go: setTab, motion, onMenu, onTalk, hidden, setHidden };

  return (
    <Hidden.Provider value={hidden}>
    <div className="shell" data-tab={tab}>
      <nav className="nav" aria-label="Principal">
        {BOTTOM.map(([id, label]) => (
          <button key={id} aria-current={tab === id ? 'page' : undefined} className={id === 'chat' ? 'center' : ''} onClick={() => setTab(id)}>
            <span><Icon name={id} /></span>{label}
          </button>
        ))}
      </nav>
      {error && <p className="toast" role="alert">{error} <button className="link" onClick={() => setError('')}>Fechar</button></p>}
      <div className="stage">
        {(tab === 'inicio' || tab === 'chat') && <Home {...common} />}
        {tab === 'extrato' && <Months state={state} onOpen={setOpen} onMenu={onMenu} go={setTab} />}
        {tab === 'contas' && <Bills {...common} />}
        {tab === 'analises' && <Insights state={state} onMenu={onMenu} />}
        {tab === 'perfil' && <Profile {...common} />}
      </div>
      <Chat state={state} run={run} visible={tab === 'chat'} onMenu={onMenu} talk={talk} />
      {entry && <NewEntry kind={entry} today={state.summary.today} run={run} onClose={() => setEntry(null)} />}
      {open && <Detail t={open} today={state.summary.today} run={run} onClose={() => setOpen(null)} />}
      {menu && <Drawer state={state} tab={tab} go={(t) => { setTab(t); }} onClose={() => setMenu(false)} />}
    </div>
    </Hidden.Provider>
  );
}

type Common = {
  state: AppState; run: Run; onOpen: (t: Transaction) => void; onNew: (k: Kind) => void; go: (t: Tab) => void;
  motion: ReturnType<typeof useMotion>; onMenu: () => void; onTalk: () => void; hidden: boolean; setHidden: (v: boolean) => void;
};

const MenuButton = ({ onMenu }: { onMenu: () => void }) => (
  <button className="round menu-btn" aria-label="Abrir menu" onClick={onMenu}><Icon name="menu" /></button>
);

/** Menu lateral, como nos apps de banco: abre da esquerda e fecha deslizando. */
function Drawer({ state, tab, go, onClose }: { state: AppState; tab: Tab; go: (t: Tab) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal(); }, []);
  const close = (then?: () => void) => {
    const d = ref.current;
    if (!d || d.dataset.closing) return;
    d.dataset.closing = 'true';
    setTimeout(() => { d.close(); then?.(); }, systemCalm() && document.documentElement.dataset.motion !== 'on' ? 0 : 200);
  };
  const month = state.summary.today.slice(0, 7);
  const u = state.user;
  return (
    <dialog ref={ref} className="drawer" aria-label="Menu" onClose={onClose}
      onCancel={(e) => { e.preventDefault(); close(); }}
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="drawer-in">
        <header>
          <span className="avatar">{u.name[0].toUpperCase()}</span>
          <div><b>{u.name}</b><small>Saldo atual <Money cents={state.summary.balance} /></small></div>
          <button className="round" aria-label="Fechar menu" onClick={() => close()}><Icon name="fechar" /></button>
        </header>
        <nav aria-label="Seções">
          {TABS.map(([id, label]) => (
            <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => { go(id); close(); }}>
              <Icon name={id} />{label}
            </button>
          ))}
        </nav>
        <h2>Documentos</h2>
        <nav aria-label="Documentos" className="drawer-docs">
          <a href="/api/documents?kind=relatorio&format=xlsx&ref=" download onClick={() => close()}><Icon name="planilha" /><span>Planilha completa<small>Todo o histórico, para o Excel</small></span></a>
          <a href="/api/documents?kind=relatorio&format=pdf&ref=" download onClick={() => close()}><Icon name="doc" /><span>Relatório completo<small>Todo o histórico explicado, em PDF</small></span></a>
          <a href={`/api/documents?kind=extrato&format=pdf&ref=${month}`} download onClick={() => close()}><Icon name="doc" /><span>Extrato do mês<small>PDF</small></span></a>
          <button onClick={() => { go('extrato'); close(); }}><Icon name="extrato" /><span>Comprovantes por mês<small>Tudo separado mês a mês</small></span></button>
        </nav>
        <button className="drawer-out" onClick={async () => { await fetch('/api/auth/sair', { method: 'POST' }); location.reload(); }}><Icon name="sair" />Sair da conta</button>
      </div>
    </dialog>
  );
}

function Home({ state, onOpen, onNew, go, onMenu, onTalk, hidden, setHidden }: Common) {
  const { summary: s, transactions } = state;
  const [limit, setLimit] = useState(6);
  const done = transactions.filter((t) => t.kind === 'entrada' || t.kind === 'saida');
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(s.today, i - 6);
    return { date, value: done.filter((t) => t.kind === 'saida' && t.factDate === date).reduce((n, t) => n + t.amountCents, 0) };
  });
  const max = Math.max(...days.map((d) => d.value));
  const top = days.find((d) => d.value === max && max > 0);
  const [day, setDay] = useState<string | null>(null);
  const shown = days.find((d) => d.date === day) ?? top;

  return (
    <Screen>
      <header className="hello">
        <MenuButton onMenu={onMenu} />
        <button className="avatar" aria-label="Abrir perfil" onClick={() => go('perfil')}>{state.user.name[0].toUpperCase()}</button>
        <div><small>Que bom te ver</small><b>{state.user.name}</b></div>
        <button className="round eye" aria-pressed={hidden} aria-label={hidden ? 'Mostrar valores' : 'Esconder valores'} onClick={() => setHidden(!hidden)}><Icon name={hidden ? 'oculto' : 'olho'} /></button>
      </header>
      <Parallax className="balance">
        <i className="orb a" /><i className="orb b" /><i className="ring" />
        <div className="balance-in">
          <span className="label">Saldo atual</span>
          <span className="pill gold">{hidden ? <Money cents={0} /> : `${s.monthIn >= s.monthOut ? '+' : '−'}${money(Math.abs(s.monthIn - s.monthOut))}`} no mês</span>
          <strong className="hero"><Count cents={s.balance} /></strong>
          <p>Projetado: <b><Money cents={s.projected} /></b></p>
          <div className="balance-actions">
            <button className="primary" onClick={() => onNew('entrada')}><Icon name="mais" />Recebi</button>
            <button onClick={() => onNew('saida')}><Icon name="sai" />Paguei</button>
          </div>
        </div>
      </Parallax>
      <div className="quick">
        <button onClick={() => onNew('a_pagar')}><span><Icon name="sai" /></span>A pagar</button>
        <button onClick={() => onNew('a_receber')}><span><Icon name="entra" /></span>A receber</button>
        <button onClick={() => go('chat')} className="hot"><span><Icon name="chat" /></span>Assistente</button>
        <button onClick={onTalk} className="talk" aria-label="Falar um lançamento"><span><Icon name="mic" /></span>Falar</button>
        <button onClick={() => go('extrato')}><span><Icon name="extrato" /></span>Extrato</button>
      </div>
      {!transactions.length && (
        <section className="card start">
          <h2>Comece por aqui</h2>
          <p>Abra o Assistente e escreva como você fala. Por exemplo: <q>paguei 85 no Pix para a padaria</q>.</p>
          <button className="primary" onClick={() => go('chat')}><Icon name="chat" />Fazer o primeiro registro</button>
        </section>
      )}
      <section className="card week">
        <span className="label">Gastos do mês</span>
        <strong className="figure"><Count cents={s.monthOut} /></strong>
        <div className="bars">
          {days.map((d, i) => (
            <button key={d.date} aria-label={`${shortDate(d.date, s.today)}: ${money(d.value)}`} data-top={d === top}
              onPointerEnter={() => setDay(d.date)} onPointerLeave={() => setDay(null)} onFocus={() => setDay(d.date)} onBlur={() => setDay(null)}>
              <i style={{ height: `${max ? Math.max(4, (d.value / max) * 100) : 4}%`, '--i': i } as CSSProperties} />
              <span>{WEEK[new Date(`${d.date}T12:00:00Z`).getUTCDay()]}</span>
            </button>
          ))}
        </div>
        <p className="note">{shown ? `${shortDate(shown.date, s.today)}: ${money(shown.value)}${shown === top ? ', o dia de maior gasto na semana' : ''}` : 'Sem gastos nos últimos 7 dias.'}</p>
      </section>
      <header className="title"><h2>Atividade recente</h2>{done.length > limit ? <button className="link" onClick={() => setLimit(limit + 30)}>Ver mais</button> : done.length > 0 && <button className="link" onClick={() => go('extrato')}>Ver extrato</button>}</header>
      {done.length
        ? <ul className="card list">{done.slice(0, limit).map((t, i) => <Row key={t.id} t={t} i={i} today={s.today} onOpen={onOpen} />)}</ul>
        : <p className="card note">Toque em “Paguei” ou fale com o assistente para registrar o primeiro.</p>}
    </Screen>
  );
}

function Bills({ state, run, onOpen, onNew, onMenu }: Common) {
  const { summary: s, transactions } = state;
  const [kind, setKind] = useState<'a_pagar' | 'a_receber'>('a_pagar');
  const paying = kind === 'a_pagar';
  const items = transactions.filter((t) => t.kind === kind).sort((a, b) => (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'));
  const next = items.find((t) => t.dueDate && t.dueDate >= s.today);
  const total = paying ? s.payable : s.receivable;
  const cover = s.payable ? Math.max(0, Math.min(100, (s.balance / s.payable) * 100)) : 100;
  return (
    <Screen tone="dark">
      <header className="title"><MenuButton onMenu={onMenu} /><h1>Contas</h1><button className="primary pill-btn" onClick={() => onNew(kind)}><Icon name="mais" />Adicionar</button></header>
      <div className="switch" data-on={paying ? 0 : 1} role="group" aria-label="Tipo de conta">
        <button aria-pressed={paying} onClick={() => setKind('a_pagar')}><Art name="a_pagar" size={28} />A pagar</button>
        <button aria-pressed={!paying} onClick={() => setKind('a_receber')}><Art name="a_receber" size={28} />A receber</button>
      </div>
      <Parallax className="balance deep">
        <i className="orb a" /><i className="orb b" /><i className="ring" />
        <div className="balance-in">
          <span className="label">{paying ? 'Total a pagar' : 'Total a receber'}</span>
          <strong className="hero"><Count cents={total} /></strong>
          <p>{next ? `Próximo em ${shortDate(next.dueDate!, s.today)}: ${money(next.amountCents)}` : 'Nenhuma data próxima'}</p>
        </div>
      </Parallax>
      {paying && s.payable > 0 && (
        <section className="panel cover">
          <span className="label">Quanto o saldo atual cobre</span>
          <div className="meter"><i style={{ width: `${cover}%` }} /></div>
          <small>{Math.round(cover)}% do que está a pagar</small>
        </section>
      )}
      <h2>{paying ? 'Em aberto' : 'Previstos'}</h2>
      {items.length ? (
        <ul className="panel list" key={kind}>
          {items.map((t, i) => (
            <Row key={t.id} t={t} i={i} today={s.today} onOpen={onOpen}>
              <button className="done" aria-label={`Marcar ${t.counterparty ?? t.category} como ${paying ? 'pago' : 'recebido'}`}
                onClick={() => run(() => api(`/api/transactions/${t.id}`, json('PATCH', { action: 'quitar' })))}><Icon name="certo" /></button>
            </Row>
          ))}
        </ul>
      ) : <p className="panel note">Nada em aberto.</p>}
      <a className="btn wide" href={`/api/documents?kind=${paying ? 'pagar' : 'receber'}&format=pdf`} download><Icon name="doc" />Baixar lista em PDF</a>
    </Screen>
  );
}

/** Manda sempre o endereço público: os outros endereços da Vercel pedem login dela a quem é de fora. */
function Invite({ url }: { url: string }) {
  const [msg, setMsg] = useState('');
  async function share() {
    const link = url || location.origin;
    const text = 'Organize seu dinheiro com o Finn Pro. Abra o link e crie sua conta:';
    try {
      if (navigator.share) return await navigator.share({ title: 'Finn Pro', text, url: link });
      await navigator.clipboard.writeText(link);
      setMsg('Link copiado.');
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setMsg(`Copie este link: ${link}`);
    }
  }
  return (
    <section className="card start">
      <h2>Convidar outra pessoa</h2>
      <p>Cada pessoa cria a própria conta, e uma não vê os dados da outra.</p>
      <button className="primary" onClick={share}>Enviar o link do app</button>
      {msg && <p role="status">{msg}</p>}
    </section>
  );
}

function Profile({ state, run, motion: [motionOn, setMotion], onMenu }: Common) {
  const [link, setLink] = useState<{ code: string; link: string | null } | null>(null);
  const [msg, setMsg] = useState('');
  const month = state.summary.today.slice(0, 7);
  const u = state.user;
  return (
    <Screen>
      <header className="hello"><MenuButton onMenu={onMenu} /><span className="avatar">{u.name[0].toUpperCase()}</span><div><small>Sua conta</small><b>{u.name}</b></div></header>
      <Install />
      <Invite url={state.appUrl} />
      <section className="tip wa">
        <h2>Finn Pro no WhatsApp</h2>
        {u.whatsapp ? (
          <><p>Conectado a +{u.whatsapp}. Mande “menu” para começar.</p>
            <button onClick={() => run(() => api('/api/settings', json('POST', { action: 'desvincular-whatsapp' })))}>Desconectar</button></>
        ) : !state.whatsappReady ? (
          <p>A conversa pelo WhatsApp ainda não está disponível. Use o Assistente aqui no app.</p>
        ) : link ? (
          <><p>Envie <b>vincular {link.code}</b> {state.whatsappPersonal ? 'na sua conversa com você mesmo no WhatsApp' : 'para o número do Finn Pro'} em até 10 minutos.</p>
            {link.link && <a className="btn primary" href={link.link} target="_blank" rel="noreferrer">Abrir no WhatsApp</a>}</>
        ) : (
          <><p>{state.whatsappPersonal
            ? 'Por enquanto, o WhatsApp do Finn Pro atende só o dono do número conectado. Você pode usar o assistente aqui no app. Se o número for seu, conecte.'
            : 'Registre, pergunte e receba extratos pela conversa.'}</p>
            <button className="primary" onClick={() => run(async () => setLink(await api('/api/settings', json('POST', { action: 'codigo-whatsapp' }))))}>{state.whatsappPersonal ? 'O número é meu' : 'Conectar WhatsApp'}</button></>
        )}
      </section>
      {u.whatsapp && state.notices && (
        <section className="card notices">
          <h2>Avisos no WhatsApp</h2>
          <small>Chegam por volta das 8h. Para parar pela conversa, escreva “parar avisos”.</small>
          {([['due', 'Contas a vencer', 'Na véspera, no dia e quando atrasar'], ['week', 'Resumo da semana', 'Às segundas-feiras']] as const).map(([key, name, hint]) => (
            <div className="motion" key={key}>
              <div><b>{name}</b><small>{hint}</small></div>
              <button role="switch" aria-checked={state.notices![key]} aria-label={name} className={state.notices![key] ? 'primary' : ''}
                onClick={() => run(() => api('/api/settings', json('POST', { action: 'avisos', ...state.notices, [key]: !state.notices![key] })))}>{state.notices![key] ? 'Ligado' : 'Desligado'}</button>
            </div>
          ))}
        </section>
      )}
      <h2>Documentos</h2>
      <p className="note">Toda planilha vem completa, do primeiro lançamento até hoje: painel com indicadores e gráficos, balanço patrimonial, resultado mês a mês, fluxo de caixa, categorias, onde gastou e cada lançamento.</p>
      <ul className="card list docs">
        {([['Histórico completo', 'relatorio', ''], ['Extrato do mês', 'extrato', month], ['Resumo financeiro', 'resumo', ''], ['Contas a pagar', 'pagar', ''], ['Valores a receber', 'receber', '']] as const).map(([name, kind, ref]) => (
          <li key={kind}><b>{name}</b><span>
            {(kind === 'relatorio' ? ['pdf', 'xlsx'] : ['pdf', 'png', 'xlsx']).map((f) => (
              <a key={f} className="chip" download aria-label={`${name} em ${f}`} href={`/api/documents?kind=${kind}&format=${f}&ref=${ref}`}>{f === 'pdf' ? 'PDF' : f === 'png' ? 'Imagem' : 'Planilha'}</a>
            ))}
          </span></li>
        ))}
      </ul>
      {systemCalm() && (
        <section className="card motion">
          <div><b>Animações e paralaxe</b><small>Seu aparelho está configurado para reduzir movimento.</small></div>
          <button role="switch" aria-checked={motionOn} className={motionOn ? 'primary' : ''} onClick={() => setMotion(!motionOn)}>{motionOn ? 'Ligadas' : 'Desligadas'}</button>
        </section>
      )}
      <h2>Saldo inicial</h2>
      <form className="card fields" onSubmit={async (e) => {
        e.preventDefault();
        const cents = parseBRL(String(new FormData(e.currentTarget).get('v')));
        if (cents === null) return setMsg('Informe um valor, como 1.500,00.');
        if (await run(() => api('/api/settings', json('POST', { action: 'saldo-inicial', cents })))) setMsg('Saldo inicial salvo.');
      }}>
        <label>Quanto você já tinha antes do primeiro lançamento (R$)
          <input name="v" inputMode="decimal" defaultValue={(u.openingBalance / 100).toFixed(2).replace('.', ',')} /></label>
        {msg && <p role="status">{msg}</p>}
        <button className="primary">Salvar saldo inicial</button>
      </form>
      <button className="wide" onClick={async () => { await fetch('/api/auth/sair', { method: 'POST' }); location.reload(); }}>Sair da conta</button>
    </Screen>
  );
}
