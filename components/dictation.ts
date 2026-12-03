/** Ditado do navegador, com o microfone só para ele: gravar ao mesmo tempo o deixa mudo em muitos aparelhos. */
const PROBLEM: Record<string, string> = {
  'not-allowed': 'O microfone está bloqueado. Libere o acesso nas permissões do navegador e tente de novo.',
  'audio-capture': 'Nenhum microfone foi encontrado neste aparelho.',
  'no-speech': 'Não ouvi nada. Toque no microfone e fale perto do aparelho.',
};
const UNAVAILABLE = 'O ditado não funciona neste navegador. Abra o app no Chrome, no Edge ou no Safari, fora de outros aplicativos, ou escreva.';

export const canDictate = () => Boolean((window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition);

export function startDictation(onText: (t: string) => void, onEnd: (text: string, problem: string | null) => void) {
  const Rec = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
  // No Android, o modo contínuo repete palavras; lá cada frase é uma sessão, reaberta até a pessoa parar.
  const restart = /Android/i.test(navigator.userAgent);
  let before = '', now = '', problem: string | null = null, stopped = false, cancelled = false, done = false;
  const text = () => `${before} ${now}`.replace(/\s+/g, ' ').trim();
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(limit);
    if (!cancelled) onEnd(text(), text() ? null : problem ?? PROBLEM['no-speech']);
  };
  const r = new Rec();
  r.lang = 'pt-BR';
  r.continuous = !restart;
  r.interimResults = true;
  r.onresult = (e: any) => { now = [...e.results].map((x: any) => x[0].transcript).join(' '); onText(text()); };
  r.onerror = (e: any) => { if (e.error !== 'aborted' && !(e.error === 'no-speech' && restart)) problem = PROBLEM[e.error] ?? UNAVAILABLE; };
  r.onend = () => {
    before = text();
    now = '';
    if (restart && !stopped && !problem) { try { r.start(); return; } catch { /* termina abaixo */ } }
    finish();
  };
  const stop = () => {
    stopped = true;
    try { r.stop(); } catch { /* já parou */ }
    // Alguns navegadores não avisam que pararam.
    setTimeout(finish, 2500);
  };
  const limit = setTimeout(stop, 90_000);
  r.start();
  return { stop, cancel() { cancelled = true; stopped = true; try { r.abort(); } catch { /* já parou */ } finish(); } };
}
