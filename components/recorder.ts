// Grava o microfone e entrega WAV mono 16 kHz: formato que toca em qualquer navegador.
export const MAX_SECONDS = 90;

export async function startRecording(onDone: (file: File) => void, onError: (msg: string) => void) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const rec = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  let cancelled = false;
  rec.ondataavailable = (e) => chunks.push(e.data);
  rec.onstop = async () => {
    clearTimeout(timer);
    stream.getTracks().forEach((t) => t.stop());
    if (cancelled) return;
    try {
      onDone(await toWav(new Blob(chunks, { type: rec.mimeType })));
    } catch {
      onError('Não consegui ler a gravação. Grave de novo.');
    }
  };
  rec.start();
  const stop = () => { if (rec.state !== 'inactive') rec.stop(); };
  const timer = setTimeout(stop, MAX_SECONDS * 1000);
  return { stop, cancel() { cancelled = true; stop(); } };
}

async function toWav(blob: Blob) {
  const ctx = new AudioContext();
  const decoded = await ctx.decodeAudioData(await blob.arrayBuffer()).finally(() => ctx.close());
  const rate = 16000;
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  const pcm = (await off.startRendering()).getChannelData(0);

  const v = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  pcm.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 0x7fff, true));
  return new File([v.buffer as ArrayBuffer], 'audio.wav', { type: 'audio/wav' });
}
