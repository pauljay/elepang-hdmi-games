// SPDX-License-Identifier: MIT
// Copyright (c) 2026 한빛마이크로 주식회사 (Elepang)
import { encodeGraphic } from '../arcadeVideo.js';

// 5x7 letters, one byte per column with the top row in bit 0; codes are ASCII.
const FONT = {
  '!': '00005f0000', '-': '0808080808', '.': '0060600000', '/': '2010080402', ':': '0036360000',
  0: '3e5149453e', 1: '00427f4000', 2: '4261514946', 3: '2141454b31', 4: '1814127f10',
  5: '2745454539', 6: '3c4a494930', 7: '0171090503', 8: '3649494936', 9: '064949291e',
  A: '7e1111117e', B: '7f49494936', C: '3e41414122', D: '7f4141221c', E: '7f49494941', F: '7f09090901', G: '3e4149497a',
  H: '7f0808087f', I: '00417f4100', J: '2040413f01', K: '7f08142241', L: '7f40404040', M: '7f020c027f', N: '7f0408107f',
  O: '3e4141413e', P: '7f09090906', Q: '3e4151215e', R: '7f09192946', S: '4649494931', T: '01017f0101', U: '3f4040403f',
  V: '1f2040201f', W: '3f4038403f', X: '6314081463', Y: '0708700807', Z: '6151494543',
};

export function addFont(rom) {
  for (const [char, columns] of Object.entries(FONT)) {
    const bytes = columns.match(/../g).map(pair => parseInt(pair, 16));
    encodeGraphic(Array.from({ length: 8 }, (_, y) => [0, ...bytes, 0, 0].map(byte => byte >> y & 1).join('')), rom, char.charCodeAt(0));
  }
}

const rows = art => art.trim().split(/\s+/);
export function addTile(rom, item, art) { encodeGraphic(rows(art), rom, item); }
// Sprites are drawn as their left half; the right half mirrors it.
export function addMirrored(rom, item, art) {
  encodeGraphic(rows(art).map(row => row + [...row].reverse().join('')), rom, item);
}

// PROM byte of a colour given as 0-7, 0-7, 0-3.
export const color = (red, green, blue) => blue << 6 | green << 3 | red;

// Eight 32-step waveforms, four bits a step.
export function wavePatterns() {
  const shapes = [
    n => Math.sin(n / 16 * Math.PI) * 7.5 + 7.5,
    n => (n < 16 ? 14 : 1),
    n => n / 2,
    n => (n < 16 ? n : 31 - n),
    n => (n < 8 ? 14 : 1),
    n => Math.sin(n / 16 * Math.PI) * 4 + Math.sin(n / 8 * Math.PI) * 3.5 + 7.5,
    n => (n * 7 + (n * n >> 2)) % 15,
    n => (n < 4 ? 15 : 0),
  ];
  return Uint8Array.from({ length: 256 }, (_, at) => Math.round(shapes[at >> 5](at & 31)) & 15);
}
