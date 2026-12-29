'use client';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { AppState, ChatMessage, DocSpec, Option } from '../lib/types.ts';
import { canDictate, startDictation } from './dictation.ts';
import { startRecording } from './recorder.ts';
import { shrink } from './shrink.ts';
import { api, Icon, type Run } from './ui.tsx';

const docUrl = (d: DocSpec) => `/api/documents?kind=${d.kind}&format=${d.format}&ref=${d.ref}`;
const DOC = {
  extrato: 'Extrato', resumo: 'Resumo financeiro', pagar: 'Contas a pagar', receber: 'Valores a receber', lancamento: 'Registro de lançamento', relatorio: 'Relatório completo',
};
const FORMAT = { pdf: 'PDF', png: 'Imagem', xlsx: 'Planilha' };
const START: Option[] = [
  { id: 'm:registrar', title: 'Registrar' }, { id: 'm:consultar', title: 'Consultar' },
  { id: 'm:documentos', title: 'Documentos' }, { id: 'm:perguntas', title: 'Perguntas' },
];

/** A IA está liberada? O servidor responde a cada áudio ou ditado, e o aparelho lembra. */
const aiHears = () => { try { return localStorage.getItem('profit-ia-ouve') === 'sim'; } catch { return false; } };
const rememberAi = (ok: boolean) => { try { localStorage.setItem('profit-ia-ouve', ok ? 'sim' : 'nao'); } catch { /* vale na próxima */ } };

export default function Chat({ state, run, visible, onMenu, talk }: {
  state: AppState; run: Run; visible: boolean; onMenu: () => void;
  /** Recebe a função que começa a ouvir, para o botão Falar do Início. */
  talk: RefObject<() => void>;
}) {
  const [text, setText] = useState('');
  /** O texto da caixa veio do ditado? Ele fica para conferir e corrigir antes de enviar. */
  const [spoken, setSpoken] = useState(false);
  const box = useRef<HTMLInputElement>(null);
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

  async function send(message: string, attachment: File | null, option?: string, voice = false) {
    if (busy !== null || (!message.trim() && !attachment)) return;
    setBusy(message || (attachment!.type.startsWith('audio/') ? 'Áudio enviado, ouvindo…' : 'Arquivo enviado, lendo…'));
    const form = new FormData();
    form.set('text', message);
    if (option) form.set('option', option);
    if (voice) form.set('voice', '1');
    if (attachment) form.set('file', await shrink(attachment));
    if (await run(async () => {
      const reply = await api('/api/chat', { method: 'POST', body: form });
      if (typeof reply?.heardByAi === 'boolean') rememberAi(reply.heardByAi);
    }) && !option) { setText(''); setFile(null); setSpoken(false); }
    setBusy(null);
  }

  async function record() {
    setMicError('');
    if (rec) return rec.stop();
    try {
      // Sem IA liberada, o ditado entende na hora; gravar junto o deixaria mudo.
      if (!(state.ai && aiHears()) && canDictate()) {
        // Ao parar, o texto fica na caixa: dá para conferir, completar ou corrigir e só então enviar.
        const keep = text.trim();
        const d = startDictation((t) => setText(keep ? `${keep} ${t}` : t), (said, problem) => {
          setRec(null);
          if (said) {
            setText(keep ? `${keep} ${said}` : said);
            setSpoken(true);
            setTimeout(() => { const el = box.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 50);
          } else setMicError(problem!);
        });
        setRec({ stop: d.stop, cancel() { d.cancel(); setText(keep); setRec(null); } });
        return;
      }
      const r = await startRecording((f) => { setRec(null); send('', f); }, (m) => { setRec(null); setMicError(m); });
      setRec({ stop: r.stop, cancel() { r.cancel(); setRec(null); } });
    } catch (e) {
      setMicError((e as Error).name === 'NotFoundError' ? 'Nenhum microfone foi encontrado neste aparelho.'
        : 'Não consegui usar o microfone. Libere o acesso nas permissões do navegador. Se abriu o link dentro de outro aplicativo, abra no Chrome ou no Safari.');
    }
  }
  // Chamada dentro do toque: o iPhone só libera o microfone assim. Se já estiver ouvindo, não interrompe.
  useEffect(() => { talk.current = () => { if (!rec && busy === null) record(); }; });
  return (
    <section className="chat" aria-label="Assistente">
      <header className="chat-top">
        <button className="round menu-btn" aria-label="Abrir menu" onClick={onMenu}><Icon name="menu" /></button>
        <span className="bot"><Icon name="chat" /></span>
        <div><h2>Assistente</h2><small>{state.user.whatsapp ? 'Também no seu WhatsApp' : state.whatsappReady && !state.whatsappPersonal ? 'Responde aqui e no WhatsApp' : 'Escreva como você fala'}</small></div>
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
      {spoken && !rec && text.trim() && <p className="note">Confira o que eu ouvi. Corrija se precisar, ou toque no microfone para continuar falando, e envie pela seta.</p>}
      {(rec || (state.ai && file)) && <p className="note">{rec && !(state.ai && aiHears()) && canDictate()
        ? 'Fale à vontade e toque no quadrado quando terminar. O texto fica na caixa para você conferir antes de enviar. O ditado é do navegador, que pode enviar a voz ao fabricante dele.'
        : `${rec || file?.type.startsWith('audio/') ? 'O áudio' : 'O arquivo'} ${state.aiBy === 'gemini' ? 'será lido pelo Gemini, do Google, que no plano grátis pode usar o conteúdo para melhorar os produtos dele.' : 'será lido por IA externa, pela Vercel, com pedido para não treinar com ele.'} O lançamento é gravado direto; se errar, toque em Desfazer.`}</p>}
      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(text, file, undefined, spoken); }}>
        {rec
          ? <button type="button" className="round" aria-label="Descartar gravação" onClick={rec.cancel}><Icon name="fechar" /></button>
          : <button type="button" className="round" aria-label="Enviar foto, PDF ou áudio" onClick={() => picker.current?.click()}><Icon name="clipe" /></button>}
        <input ref={box} aria-label="Mensagem" placeholder={rec ? 'Ouvindo. Toque no quadrado quando terminar' : 'Paguei 85 no Pix…'} value={text} maxLength={2000}
          readOnly={Boolean(rec)} onChange={(e) => setText(e.target.value)} />
        {!rec && spoken && text.trim() && <button type="button" className="round" aria-label="Continuar falando" onClick={record} disabled={busy !== null}><Icon name="mic" /></button>}
        {!rec && (text.trim() || file)
          ? <button className="round gold" aria-label="Enviar" disabled={busy !== null}><Icon name="enviar" /></button>
          : <button type="button" className={`round gold ${rec ? 'recording' : ''}`} aria-label={rec ? 'Parar de ouvir' : 'Falar ou gravar áudio'} onClick={record} disabled={busy !== null}><Icon name={rec ? 'parar' : 'mic'} /></button>}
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
