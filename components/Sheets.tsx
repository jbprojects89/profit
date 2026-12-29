'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { money, parseBRL, shortDate } from '../lib/format.ts';
import { CATEGORIES, KINDS, METHODS, STATUS, type Kind, type Transaction } from '../lib/types.ts';
import { api, Art, Badge, Icon, json, nameOf, Sheet, type Run } from './ui.tsx';
import { shrink } from './shrink.ts';

const KIND_LABEL: Record<Kind, string> = { saida: 'Paguei', entrada: 'Recebi', a_pagar: 'Tenho a pagar', a_receber: 'Tenho a receber' };
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'apagar'];

/** Escolha da categoria pelos ícones. Fechada, ocupa o lugar de um campo; o toque escolhe e fecha, o teclado só escolhe. */
function CategoryPick({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  const box = useRef<HTMLDetailsElement>(null);
  return (
    <details className="pick" ref={box}>
      <summary><span className="pick-label">Categoria</span><span className="pick-now"><Art name={value} size={28} /><b>{value}</b><Icon name="voltar" /></span></summary>
      <div className="pick-grid" role="radiogroup" aria-label="Categoria">
        {CATEGORIES.map((c) => (
          <label key={c} onClick={(e) => { if (e.detail > 0 && box.current) { box.current.open = false; box.current.querySelector('summary')?.focus(); } }}>
            <input className="sr" type="radio" name="category" value={c} checked={c === value} onChange={() => setValue(c)} /><Art name={c} size={52} /><span>{c}</span>
          </label>
        ))}
      </div>
    </details>
  );
}

export function NewEntry({ kind: initial, today, run, onClose }: { kind: Kind; today: string; run: Run; onClose: () => void }) {
  const [kind, setKind] = useState(initial);
  const [cents, setCents] = useState(0);
  const [problem, setProblem] = useState('');
  const pending = kind === 'a_pagar' || kind === 'a_receber';
  const press = (k: string) => setCents((c) => {
    const next = k === 'apagar' ? Math.floor(c / 10) : c * 10 ** k.length + Number(k);
    return next > 1e11 ? c : next;
  });

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!cents) return setProblem('Informe o valor.');
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    await run(async () => {
      try {
        await api('/api/transactions', json('POST', {
          ...f, kind, amountCents: cents, factDate: pending ? today : f.date || today, dueDate: pending ? f.date : null,
        }));
        onClose();
      } catch (err) { setProblem((err as Error).message); }
    });
  }

  return (
    <Sheet title="Novo lançamento" onClose={onClose}>
      <form className="entry" onSubmit={save}>
        <div className="kinds" role="group" aria-label="Tipo">
          {(Object.keys(KIND_LABEL) as Kind[]).map((k) => <button type="button" key={k} className="chip" aria-pressed={k === kind} onClick={() => setKind(k)}><Art name={k} size={26} />{KIND_LABEL[k]}</button>)}
        </div>
        {/* Digitar no teclado físico também funciona, pois o valor é um campo. */}
        <input className="amount" aria-label="Valor" inputMode="none" value={money(cents)}
          onChange={(e) => setCents(Math.min(1e11, Number(e.target.value.replace(/\D/g, ''))))} />
        <div className="keypad">
          {KEYS.map((k) => <button type="button" key={k} aria-label={k === 'apagar' ? 'Apagar' : k} onClick={() => press(k)}>{k === 'apagar' ? <Icon name="apagar" /> : k}</button>)}
        </div>
        <div className="fields">
          <label>Pessoa ou empresa<input name="counterparty" maxLength={80} /></label>
          <CategoryPick initial="Outros" />
          <label>Forma<select name="paymentMethod"><option value="">Não informada</option>{METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
          <label>{pending ? 'Para quando' : 'Data'}<input key={String(pending)} name="date" type="date" defaultValue={pending ? '' : today} /></label>
        </div>
        {problem && <p className="error" role="alert">{problem}</p>}
        <button className="primary wide">Salvar lançamento</button>
      </form>
    </Sheet>
  );
}

type TrailEvent = { id: string; type: string; source: string; text: string | null; before: Transaction | null; after: Transaction | null; at: string };
const EVENT: Record<string, string> = { anexado: 'Comprovante anexado', criado: 'Registrado', quitado: 'Baixa feita', editado: 'Editado', reaberto: 'Baixa desfeita', excluido: 'Excluído' };
const SOURCE: Record<string, string> = { texto: 'por texto', audio: 'por áudio', whatsapp: 'pelo WhatsApp', app: 'pelo app' };

export function Detail({ t, today, run, onClose }: { t: Transaction; today: string; run: Run; onClose: () => void }) {
  const [trail, setTrail] = useState<TrailEvent[] | null>(null);
  const [problem, setProblem] = useState('');
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const open = t.kind === 'a_pagar' || t.kind === 'a_receber';
  useEffect(() => { api(`/api/transactions/${t.id}`).then(setTrail, (e) => setProblem(e.message)); }, [t.id]);

  async function act(fn: () => Promise<unknown>) {
    setProblem('');
    await run(async () => { try { await fn(); onClose(); } catch (e) { setProblem((e as Error).message); } });
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const amountCents = parseBRL(f.amount);
    if (!amountCents) return setProblem('Informe um valor, como 85,50.');
    act(() => api(`/api/transactions/${t.id}`, json('PATCH', { ...f, amountCents })));
  }

  return (
    <Sheet title="Lançamento" tone="dark" onClose={onClose}>
      <div className="detail-top">
        <Badge t={t} today={today} big />
        <p>{nameOf(t)}</p>
        <strong>{t.kind === 'entrada' || t.kind === 'a_receber' ? '+' : '−'}{money(t.amountCents)}</strong>
        <span className="pill">{t.status}</span>
      </div>
      <div className="detail-actions">
        {open && <button className="primary" onClick={() => act(() => api(`/api/transactions/${t.id}`, json('PATCH', { action: 'quitar' })))}>{t.kind === 'a_pagar' ? 'Marcar como pago' : 'Marcar como recebido'}</button>}
        <a className="btn" href={`/api/documents?kind=lancamento&format=pdf&ref=${t.id}`} download>Registro em PDF</a>
        {t.attachmentId && <a className="btn" href={`/api/attachments/${t.attachmentId}`} target="_blank" rel="noreferrer">Ver comprovante</a>}
        <label className="btn attach">
          <Icon name="anexo" />{sending ? 'Enviando…' : t.attachmentId ? 'Trocar comprovante' : 'Anexar comprovante'}
          <input type="file" hidden accept="image/jpeg,image/png,image/webp,application/pdf" disabled={sending} onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            setSending(true);
            const form = new FormData();
            form.set('file', await shrink(file));
            await act(() => api(`/api/transactions/${t.id}/anexo`, { method: 'POST', body: form }));
            setSending(false);
          }} />
        </label>
        <button aria-expanded={editing} onClick={() => setEditing(!editing)}>Editar</button>
      </div>
      {problem && <p className="error" role="alert">{problem}</p>}
      {editing ? (
        <form className="fields panel" onSubmit={save}>
          <label>Valor (R$)<input name="amount" inputMode="decimal" defaultValue={(t.amountCents / 100).toFixed(2).replace('.', ',')} required /></label>
          <label>Situação<select name="kind" defaultValue={t.kind}>{KINDS.map((k) => <option key={k} value={k}>{STATUS[k]}</option>)}</select></label>
          <label>Pessoa ou empresa<input name="counterparty" maxLength={80} defaultValue={t.counterparty ?? ''} /></label>
          <CategoryPick initial={t.category} />
          <label>Forma<select name="paymentMethod" defaultValue={t.paymentMethod ?? ''}><option value="">Não informada</option>{METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
          <label>Data do fato<input name="factDate" type="date" defaultValue={t.factDate} required /></label>
          <label>Vencimento<input name="dueDate" type="date" defaultValue={t.dueDate ?? ''} /></label>
          <div className="form-actions">
            <button className="primary">Salvar</button>
            {confirming
              ? <button type="button" className="danger" onClick={() => act(() => api(`/api/transactions/${t.id}`, { method: 'DELETE' }))}>Confirmar exclusão</button>
              : <button type="button" onClick={() => setConfirming(true)}>Excluir</button>}
          </div>
        </form>
      ) : (
        <dl className="panel facts">
          <div><dt>Categoria</dt><dd>{t.category}</dd></div>
          <div><dt>Forma</dt><dd>{t.paymentMethod ?? 'Não informada'}</dd></div>
          <div><dt>Data do fato</dt><dd>{shortDate(t.factDate, today)}</dd></div>
          {t.dueDate && <div><dt>Vencimento</dt><dd>{shortDate(t.dueDate, today)}</dd></div>}
        </dl>
      )}
      <h3>Trilha</h3>
      <ol className="trail">
        {trail?.map((e) => (
          <li key={e.id}>
            <span className="tick"><Icon name="certo" /></span>
            <div>
              <b>{EVENT[e.type] ?? e.type} {SOURCE[e.source] ?? ''}</b>
              <small>{new Date(e.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</small>
              {e.before && e.after && e.before.status !== e.after.status && <p>De “{e.before.status}” para “{e.after.status}”</p>}
              {e.before && e.after && e.before.amountCents !== e.after.amountCents && <p>De {money(e.before.amountCents)} para {money(e.after.amountCents)}</p>}
              {e.text && <blockquote>{e.text}</blockquote>}
            </div>
          </li>
        ))}
      </ol>
    </Sheet>
  );
}
