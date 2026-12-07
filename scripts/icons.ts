// Gera os ícones do app instalado em public/icons: node scripts/icons.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { ImageResponse } from 'next/og.js';

const GREEN = '#0d3b2c', DEEP = '#0a2f23', GOLD = '#e8b24a', CREAM = '#f6f0e3';
const box = (style: object) => h('div', { style: { position: 'absolute', display: 'flex', ...style } });

/** `safe`: fração ocupada pelo desenho. Ícone "maskable" é recortado pelo sistema e precisa de folga.
 * Logo do FinançasPro: um "F" dourado cujos braços terminam em três barras crescentes, de gráfico. */
function mark(size: number, safe: number, round: boolean) {
  const s = size * safe, r = s * 0.045;
  return h('div', { style: {
    width: size, height: size, display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: `linear-gradient(150deg, ${GREEN}, ${DEEP})`, borderRadius: round ? size * 0.22 : 0,
  } }, h('div', { style: { width: s, height: s, position: 'relative', display: 'flex' } },
    // Haste e braços do F.
    box({ left: s * 0.12, top: s * 0.1, width: s * 0.17, height: s * 0.8, background: GOLD, borderRadius: r }),
    box({ left: s * 0.12, top: s * 0.1, width: s * 0.56, height: s * 0.16, background: GOLD, borderRadius: r }),
    box({ left: s * 0.12, top: s * 0.42, width: s * 0.4, height: s * 0.15, background: GOLD, borderRadius: r }),
    // Barras crescentes, em creme, ao pé do F.
    box({ left: s * 0.4, bottom: s * 0.1, width: s * 0.12, height: s * 0.2, background: CREAM, borderRadius: r }),
    box({ left: s * 0.58, bottom: s * 0.1, width: s * 0.12, height: s * 0.36, background: CREAM, borderRadius: r }),
    box({ left: s * 0.76, bottom: s * 0.1, width: s * 0.12, height: s * 0.54, background: CREAM, borderRadius: r }),
  ));
}

mkdirSync('public/icons', { recursive: true });
for (const [name, size, safe, round] of [
  ['icon-192.png', 192, 0.62, true], ['icon-512.png', 512, 0.62, true],
  ['maskable-512.png', 512, 0.5, false], ['apple-touch-icon.png', 180, 0.58, false],
] as const) {
  const png = await new ImageResponse(mark(size, safe, round), { width: size, height: size }).arrayBuffer();
  writeFileSync(`public/icons/${name}`, Buffer.from(png));
  console.log(name, png.byteLength);
}