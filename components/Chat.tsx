'use client';
import { useEffect, useRef, useState } from 'react';
import type { AppState, ChatMessage, DocSpec, Option } from '../lib/types.ts';
import { startRecording } from './recorder.ts';
import { shrink } from './shrink.ts';
import { api, Icon, type Run } from './ui.tsx';

const docUrl = (d: DocSpec) => `/api/documents?kind=${d.kind}&format=${d.format}&ref=${d.ref}`;
const DOC = {
  extrato: 'Extrato', resumo: 'Resumo financeiro', pagar: 'Contas a pagar', receber: 'Valores a receber', lancamento: 'Registro de lançamento',
};
const FORMAT = { pdf: 'PDF', png: 'Imagem', xlsx: 'Planilha' };
const START: Option[] = [
  { id: 'm:registrar', title: 'Registrar' }, { id: 'm:consultar', title: 'Consultar' },
  { id: 'm:documentos', title: 'Documentos' }, { id: 'm:perguntas', title: 'Perguntas' },
];

/** A IA já ouviu um áudio neste aparelho? Então o ditado fica desligado, pois em muitos celulares ele disputa o microfone. */
const aiHears = () => { try { return localStorage.getItem('profit-ia-ouve') === 'sim'; } catch { return false; } };
const rememberAi = (ok: boolean) => { try { localStorage.setItem('profit-ia-ouve', ok ? 'sim' : 'nao'); } catch { /* vale na próxima */ } };

/** Ditado do próprio navegador: reserva para quando a IA não ouve. */
function listen(onText: (t: string) => void) {
  const W = window as any;
  const Rec = W.SpeechRecognition ?? W.webkitSpeechRecognition;
  if (!Rec) return null;
  const r = new Rec();
  r.lang = 'pt-BR';
  r.continuous = true;
  r.onresult = (e: any) => onText([...e.results].map((x: any) => x[0].transcript).join(' ').trim());
  r.onerror = () => {};
  try { r.start(); } catch { return null; }
  return r as { stop(): void };
}

export default function Chat({ state, run, visible }: { state: AppState; run: Run; visible: boolean }) {
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rec, setRec] = useState<{ stop(): void; cancel(): void } | null>(null);
  const [micError, setMicError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const last = state.messages.at(-1);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight, behavior: 'smooth' }); }, [last?.id, busy]);
  // No celular a conversa fica escondida até a aba abrir; aí ela começa no fim.
  useEffect(() => { if (visible) log.current?.scrollTo({ top: log.current.scrollHeight }); }, [visible]);

  async function send(message: string, attachment: File | null, option?: string, heard?: string) {
    if (busy !== null || (!message.trim() && !attachment)) return;
    setBusy(message || (attachment!.type.startsWith('audio/') ? 'Áudio enviado, ouvindo…' : 'Arquivo enviado, lendo…'));
    const form = new FormData();
    form.set('text', message);
    if (option) form.set('option', option);
    if (heard) form.set('heard', heard);
    if (attachment) form.set('file', await shrink(attachment));
    if (await run(async () => {
      const reply = await api('/api/chat', { method: 'POST', body: form });
      if (typeof reply?.heardByAi === 'boolean') rememberAi(reply.heardByAi);
    }) && !option) { setText(''); setFile(null); }
    setBusy(null);
  }

  async function record() {
    setMicError('');
    if (rec) return rec.stop();
    let heard = '';
    let dictation: ReturnType<typeof listen> = null;
    try {
      const r = await startRecording(
        (f) => {
          dictation?.stop();
          setRec(null);
          // O ditado entrega o trecho final pouco depois de parar.
          setTimeout(() => send('', f, undefined, heard), dictation ? 1200 : 0);
        },
        (m) => { dictation?.stop(); setRec(null); setMicError(m); },
      );
      dictation = state.ai && aiHears() ? null : listen((t) => { heard = t; });
      setRec({ stop: r.stop, cancel() { dictation?.stop(); r.cancel(); setRec(null); } });
    } catch (e) {
      setMicError((e as Error).name === 'NotFoundError' ? 'Nenhum microfone foi encontrado neste aparelho.'
        : 'Não consegui usar o microfone. Libere o acesso nas permissões do navegador. Se abriu o link dentro de outro aplicativo, abra no Chrome ou no Safari.');
    }
  }

  return (
    <section className="chat" aria-label="Assistente">
      <header className="chat-top">
        <span className="bot"><Icon name="chat" /></span>
        <div><h2>Assistente</h2><small>{state.user.whatsapp ? 'Também no seu WhatsApp' : 'Responde aqui e no WhatsApp'}</small></div>
        <button className="chip" disabled={busy !== null} onClick={() => send('Menu', null, 'menu')}>Menu</button>
      </header>
      <div className="log" ref={log} aria-live="polite">
        {!last && (
          <div className="msg assistant">
            <p>Olá, {state.user.name.split(' ')[0]}. O que entrou ou saiu hoje? Escreva como você fala ou escolha uma opção.{state.ai && ' Também pode gravar um áudio ou mandar a foto de um comprovante.'}</p>
            <Options items={START} disabled={busy !== null} onPick={(o) => send(o.title, null, o.id)} />
          </div>
        )}
        {state.messages.map((m) => (
          <div key={m.id} className={`msg ${m.role}`}>
            {m.attachmentId && <Attachment m={m} />}
            {m.text && <p>{m.text}</p>}
            {m.doc && <Doc doc={m.doc} />}
            {m.role === 'user' && m.source === 'whatsapp' && <small>Pelo WhatsApp</small>}
            {m === last && m.options.length > 0 && <Options items={m.options} disabled={busy !== null} onPick={(o) => send(o.title, null, o.id)} />}
          </div>
        ))}
        {busy !== null && <><div className="msg user pending"><p>{busy}</p></div><div className="msg assistant typing" aria-label="Respondendo"><i /><i /><i /></div></>}
      </div>
      {micError && <p className="error" role="alert">{micError}</p>}
      {file && <p className="picked">{file.name} <button className="link" onClick={() => setFile(null)}>Remover</button></p>}
      {state.ai && (rec || file) && <p className="note">{rec || file?.type.startsWith('audio/') ? 'O áudio' : 'O arquivo'} será lido por IA externa, pela Vercel, com pedido para não treinar com ele.{rec && !aiHears() && ' O ditado do navegador também ouve, como reserva, e pode enviar a voz ao fabricante dele.'} Nada é registrado sem você confirmar.</p>}
      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(text, file); }}>
        {rec
          ? <button type="button" className="round" aria-label="Descartar gravação" onClick={rec.cancel}><Icon name="fechar" /></button>
          : <button type="button" className="round" aria-label="Enviar foto, PDF ou áudio" onClick={() => picker.current?.click()}><Icon name="clipe" /></button>}
        <input aria-label="Mensagem" placeholder={rec ? 'Gravando. Toque no quadrado para enviar' : 'Paguei 85 no Pix…'} value={text} maxLength={2000}
          disabled={Boolean(rec)} onChange={(e) => setText(e.target.value)} />
        {text.trim() || file
          ? <button className="round gold" aria-label="Enviar" disabled={busy !== null}><Icon name="enviar" /></button>
          : <button type="button" className={`round gold ${rec ? 'recording' : ''}`} aria-label={rec ? 'Parar e enviar' : 'Gravar áudio'} onClick={record} disabled={busy !== null}><Icon name={rec ? 'parar' : 'mic'} /></button>}
        <input ref={picker} type="file" hidden accept={`image/jpeg,image/png,image/webp,application/pdf${state.ai ? ',audio/*' : ''}`}
          onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
      </form>
    </section>
  );
}

const Options = ({ items, disabled, onPick }: { items: Option[]; disabled: boolean; onPick: (o: Option) => void }) => (
  <div className="options">
    {items.map((o) => (
      <button key={o.id} disabled={disabled} onClick={() => onPick(o)}><b>{o.title}</b>{o.hint && <small>{o.hint}</small>}</button>
    ))}
  </div>
);

function Attachment({ m }: { m: ChatMessage }) {
  const url = `/api/attachments/${m.attachmentId}`;
  if (m.attachmentMime?.startsWith('audio/')) return <audio controls preload="none" src={url} />;
  if (m.attachmentMime?.startsWith('image/')) return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="Comprovante enviado" /></a>;
  return <a href={url} target="_blank" rel="noreferrer">{m.attachmentName ?? 'Abrir arquivo'}</a>;
}

const Doc = ({ doc }: { doc: DocSpec }) => (
  <a className="doc" href={docUrl(doc)} download>
    {doc.format === 'png' && <img src={`${docUrl(doc)}&ver`} alt={DOC[doc.kind]} />}
    <span className="doc-icon"><Icon name="doc" /></span>
    <span><b>{DOC[doc.kind]}</b><small>{FORMAT[doc.format]}, baixar</small></span>
  </a>
);
