// SPDX-License-Identifier: MIT
// Copyright (c) 2026 한빛마이크로 주식회사 (Elepang)
import { createZ80 } from './z80.js';
import { SCREEN_HEIGHT, SCREEN_WIDTH, decodeGraphics, decodePalette, drawSprite, drawTiles } from './arcadeVideo.js';
import { createWaveSound } from './waveSound.js';

// Maze game board: one 3.072 MHz Z80, 16 KB ROM, 36x28 tiles, 8 sprites, three
// voices. Works at the level of the circuit's function: a whole frame of CPU
// time, then the picture the video circuit would show.
export const FRAME_RATE = 3072000 / (264 * 192);
const FRAME_CYCLES = 264 * 192;
// DIP switches: 1 coin 1 play, 3 lives, bonus at 10000, normal.
const SWITCHES = 0xc9;

export function createMazeBoard({ cpu: program, tiles: tileRom, sprites: spriteRom, palette: colorProm, lookup, wave }) {
  const ram = new Uint8Array(0x1000); // 4000-4FFF: codes, colours, work RAM, sprites
  const spritePosition = new Uint8Array(16);
  const tiles = decodeGraphics(tileRom, 8), sprites = decodeGraphics(spriteRom, 16);
  const palette = decodePalette(colorProm);
  const codes = ram.subarray(0, 0x400), colors = ram.subarray(0x400, 0x800);
  const sound = createWaveSound(wave);
  let interruptOn = false, soundOn = false, vector = 0xff, in0 = 0xff, in1 = 0xff, left = 0;

  const cpu = createZ80({
    read(address) {
      address &= 0x7fff;
      if (address < 0x4000) return program[address];
      if (!(address & 0x1000)) return (address & 0x0c00) === 0x0800 ? 0xbf : ram[address & 0xfff];
      switch (address & 0xc0) {
        case 0x00: return in0;
        case 0x40: return in1;
        case 0x80: return SWITCHES;
        default: return 0xff;
      }
    },
    write(address, value) {
      address &= 0x7fff;
      if (address < 0x4000) return;
      if (!(address & 0x1000)) { ram[address & 0xfff] = value; return; }
      const low = address & 0xff;
      if (low === 0) { interruptOn = Boolean(value & 1); if (!interruptOn) cpu.irq(false); }
      else if (low === 1) soundOn = Boolean(value & 1);
      else if (low >= 0x40 && low < 0x60) sound.write(low, value);
      else if (low >= 0x60 && low < 0x70) spritePosition[low & 15] = value;
    },
    outPort(port, value) { if (!(port & 255)) vector = value; },
  });

  return {
    frameRate: FRAME_RATE, ram, cpu,
    reset() { ram.fill(0); spritePosition.fill(0); sound.reset(); interruptOn = soundOn = false; left = 0; cpu.reset(); },
    frame(input = {}) {
      const low = (on, bit) => (on ? 0 : 1 << bit);
      in0 = low(input.up, 0) | low(input.left, 1) | low(input.right, 2) | low(input.down, 3) | 0x10 | low(input.coin, 5) | 0xc0;
      in1 = 0x9f | low(input.start1, 5) | low(input.start2, 6);
      if (interruptOn) cpu.irq(true, vector);
      left += FRAME_CYCLES;
      left -= cpu.run(left);
    },
    render(out) {
      drawTiles(out, tiles, codes, colors, 0xff, 0x1f, lookup, palette, 0, -1);
      for (let n = 7; n >= 0; n--) {
        const attributes = ram[0xff0 + n * 2], x = 272 - spritePosition[n * 2 + 1];
        // The first three sprites come out one line further, as on the real board.
        const y = spritePosition[n * 2] - 31 + (n < 3 ? 1 : 0);
        for (const at of [x, x - 256]) {
          drawSprite(out, sprites, attributes >> 2, ram[0xff1 + n * 2] & 0x1f, lookup, palette, 0, at, y,
            Boolean(attributes & 1), Boolean(attributes & 2), 16, SCREEN_HEIGHT - 16);
        }
      }
      return out;
    },
    audio(out, rate) { out.fill(0); if (soundOn) sound.mix(out, rate); return out; },
  };
}
export { SCREEN_WIDTH, SCREEN_HEIGHT };
