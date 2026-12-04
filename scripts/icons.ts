// Gera os ícones do app instalado em public/icons: node scripts/icons.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { ImageResponse } from 'next/og.js';

const GREEN = '#0d3b2c', DEEP = '#0a2f23', GOLD = '#e8b24a', CREAM = '#f6f0e3';
const box = (style: object) => h('div', { style: { position: 'absolute', display: 'flex', ...style } });

/** `safe`: fração ocupada pelo desenho. Ícone "maskable" é recortado pelo sistema e precisa de folga. */
function mark(size: number, safe: number, round: boolean) {
  const s = size * safe;
  return h('div', { style: {
    width: size, height: size, display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: `linear-gradient(150deg, ${GREEN}, ${DEEP})`, borderRadius: round ? size * 0.22 : 0,
  } }, h('div', { style: { width: s, height: s, position: 'relative', display: 'flex' } },
    box({ left: s * 0.18, top: s * 0.14, width: s * 0.17, height: s * 0.72, background: GOLD, borderRadius: s * 0.05 }),
    box({ left: s * 0.28, top: s * 0.14, width: s * 0.5, height: s * 0.46, borderTop: `${s * 0.17}px solid ${GOLD}`,
      borderRight: `${s * 0.17}px solid ${GOLD}`, borderBottom: `${s * 0.17}px solid ${GOLD}`, borderRadius: `0 ${s * 0.23}px ${s * 0.23}px 0` }),
    box({ right: s * 0.1, bottom: s * 0.1, width: s * 0.2, height: s * 0.2, borderRadius: s, background: CREAM }),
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