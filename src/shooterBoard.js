// SPDX-License-Identifier: MIT
// Copyright (c) 2026 한빛마이크로 주식회사 (Elepang)
import { createZ80 } from './z80.js';
import { SCREEN_HEIGHT, SCREEN_WIDTH, decodeGraphics, decodePalette, drawSprite, drawTiles } from './arcadeVideo.js';
import { createWaveSound } from './waveSound.js';

// Shooting game board: three 3.072 MHz Z80s sharing RAM, 64 sprites, star field, the
// three-voice sound of the maze board and the custom chips (06xx bus, 51xx inputs and
// credits, 54xx explosions) by function.
export const FRAME_RATE = 3072000 / (264 * 192);
const LINES = 264, LINE_CYCLES = 192, SLICES = 4;
const BUS_PERIOD = 614; // about 200 us between two bytes on the 06xx bus
const SWITCH_A = 0x97, SWITCH_B = 0xf7; // 1 coin 1 play, 3 lives, easy, upright, demo sounds
// 51xx joystick code by the four switch lines (0 = pressed): up, right, down, left.
const STICK = [15, 14, 13, 5, 12, 9, 7, 6, 11, 3, 10, 4, 1, 2, 0, 8];

function createInputChip() {
  let mode = 'switches', count = 0, setup = 0, credits = 0, lastCoins = 0, lastButtons = 0;
  let coinsNeeded = [1, 1], creditsGiven = [1, 1], coins = [0, 0], remap = true, ports = [15, 15, 15, 15];
  const step = part => {
    if (mode === 'switches') return [ports[0] | ports[1] << 4, ports[2] | ports[3] << 4, 0][part];
    if (part === 0) {
      const on = ~(ports[0] | ports[1] << 4) & 255, pressed = on & ~lastCoins;
      lastCoins = on;
      if (coinsNeeded[0]) {
        for (const slot of [0, 1]) if (pressed & 0x10 << slot && ++coins[slot] >= coinsNeeded[slot]) { credits += creditsGiven[slot]; coins[slot] = 0; }
        if (pressed & 0x40) credits++;
        credits = Math.min(credits, 99);
      } else credits = 100;
      if (mode === 'credits') {
        const players = pressed & 4 ? 1 : pressed & 8 ? 2 : 0;
        if (players && credits >= players) { if (coinsNeeded[0]) credits -= players; mode = 'play'; }
      }
      return on & 0x80 ? 0xbb : Math.floor(credits / 10) << 4 | credits % 10;
    }
    const player = part - 1, on = ~ports[0] >> player & 1, before = lastButtons >> player & 1;
    lastButtons = lastButtons & ~(1 << player) | on << player;
    const stick = ports[2 + player];
    return (remap ? STICK[stick] : stick) | (on && !before ? 0 : 0x10) | (on ? 0 : 0x20);
  };
  return {
    setPorts(next) { ports = next; },
    reset() { mode = 'switches'; count = setup = credits = lastCoins = lastButtons = 0; coins = [0, 0]; remap = true; },
    write(value) {
      value &= 7;
      if (setup) {
        const slot = setup > 2 ? 0 : 1;
        if (setup & 1) creditsGiven[slot] = value; else coinsNeeded[slot] = value;
        setup--;
        return;
      }
      if (value === 1) { setup = 4; credits = 0; }
      else if (value === 2) { mode = 'credits'; count = 0; }
      else if (value === 3) remap = false;
      else if (value === 4) remap = true;
      else if (value === 5) { mode = 'switches'; count = 0; }
    },
    read() { const part = count; count = (count + 1) % 3; return step(part); },
  };
}

// 54xx: three noise channels. The filters are approximated by one pole each.
function createNoiseChip() {
  const channels = [{ decay: 0.9, tone: 0.12, level: 0, low: 0 }, { decay: 0.45, tone: 0.25, level: 0, low: 0 }, { decay: 0.2, tone: 0.5, level: 0, low: 0 }];
  let skip = 0, seed = 1;
  return {
    reset() { skip = 0; for (const channel of channels) channel.level = 0; },
    write(value) {
      if (skip) { skip--; return; }
      const command = value >> 4;
      if (command === 1 || command === 2) channels[command - 1].level = 1;
      else if (command === 5) channels[2].level = 1;
      else if (command === 3 || command === 4) skip = 4;
      else if (command === 6) skip = 5;
    },
    mix(out, rate) {
      for (const channel of channels) {
        if (channel.level < 0.002) continue;
        const fade = Math.exp(-5 / (channel.decay * rate));
        for (let n = 0; n < out.length; n++) {
          seed = (seed >>> 1) ^ (-(seed & 1) & 0xb400);
          channel.low += ((seed & 1 ? 1 : -1) - channel.low) * channel.tone;
          out[n] += channel.low * channel.level * 0.35;
          channel.level *= fade;
        }
      }
    },
  };
}

// Four sets of 63 stars; the latch at A003/A004 picks two of them.
const STARS = [];
for (let seed = 0x7a5, set = 0; set < 4; set++) {
  for (let n = 0; n < 63; n++) {
    const next = () => { seed = (seed * 1103515245 + 12345) % 0x80000000; return Math.floor(seed / 65536); };
    STARS.push({ set, x: next() & 255, y: next() & 255, color: next() % 63 + 1 });
  }
}
const STAR_SHADES = [0x00, 0x47, 0x97, 0xde];
const STAR_SPEEDS = [-1, -2, -3, 0, 3, 2, 1, 0];

export function createShooterBoard({ cpu, sub, sub2, tiles: tileRom, sprites: spriteRom, palette: colorProm, tileLookup, spriteLookup, wave }) {
  const ram = new Uint8Array(0x2000); // 8000-9FFF, shared by the three CPUs
  const tiles = decodeGraphics(tileRom, 8), sprites = decodeGraphics(spriteRom, 16);
  const spriteMask = sprites.length / 256 - 1;
  const palette = decodePalette(colorProm);
  const codes = ram.subarray(0, 0x400), colors = ram.subarray(0x400, 0x800);
  const sound = createWaveSound(wave), inputs = createInputChip(), noise = createNoiseChip();
  let mainIrq = false, subIrq = false, soundNmi = false, running = false;
  let busControl = 0, busTimer = 0, stars = 0, scroll = 0;
  const starLatch = new Uint8Array(8), debt = [0, 0, 0];
  const cpus = [];

  function read(address, rom) {
    if (address < 0x4000) return rom[address] ?? 0xff;
    if (address >= 0x8000 && address < 0xa000) return ram[address & 0x1fff];
    if (address >= 0x6800 && address < 0x6808) return SWITCH_B >> (address & 7) & 1 | (SWITCH_A >> (address & 7) & 1) << 1;
    if (address >= 0x7000 && address < 0x7100) return (busControl & 0x11) === 0x11 ? inputs.read() : busControl & 0x10 ? 0xff : 0;
    if (address === 0x7100) return busControl;
    return 0xff;
  }
  function write(address, value) {
    if (address >= 0x8000 && address < 0xa000) { ram[address & 0x1fff] = value; return; }
    if (address >= 0x6800 && address < 0x6820) { sound.write(address, value); return; }
    if (address >= 0x6820 && address < 0x6828) {
      const on = Boolean(value & 1);
      switch (address & 7) {
        case 0: mainIrq = on; if (!on) cpus[0].irq(false); return;
        case 1: subIrq = on; if (!on) cpus[1].irq(false); return;
        case 2: soundNmi = !on; return;
        case 3:
          if (running && !on) { cpus[1].reset(); cpus[2].reset(); inputs.reset(); noise.reset(); }
          running = on;
          return;
        default: return;
      }
    }
    if (address >= 0x7000 && address < 0x7100) {
      if (busControl & 0x10) return;
      if (busControl & 1) inputs.write(value);
      if (busControl & 8) noise.write(value);
      return;
    }
    if (address === 0x7100) { busControl = value; busTimer = value & 15 ? BUS_PERIOD : 0; return; }
    if (address >= 0xa000 && address < 0xa008) { starLatch[address & 7] = value & 1; stars = starLatch.reduce((all, bit, n) => all | bit << n, 0); }
  }
  for (const rom of [cpu, sub, sub2]) cpus.push(createZ80({ read: address => read(address, rom), write }));

  return {
    frameRate: FRAME_RATE, ram, cpus,
    reset() {
      ram.fill(0); starLatch.fill(0); debt.fill(0); sound.reset(); inputs.reset(); noise.reset();
      mainIrq = subIrq = soundNmi = running = false; busControl = busTimer = stars = scroll = 0;
      cpus.forEach(one => one.reset());
    },
    frame(input = {}) {
      const low = (on, bit) => (on ? 0 : 1 << bit);
      inputs.setPorts([
        low(input.fire, 0) | 2 | low(input.start1, 2) | low(input.start2, 3), low(input.coin, 0) | 14,
        5 | low(input.right, 1) | low(input.left, 3), 15,
      ]);
      if (mainIrq) cpus[0].irq(true);
      if (subIrq && running) cpus[1].irq(true);
      const slice = LINE_CYCLES / SLICES;
      for (let line = 0; line < LINES; line++) {
        if ((line === 64 || line === 192) && soundNmi && running) cpus[2].nmi();
        for (let part = 0; part < SLICES; part++) {
          for (let n = 0; n < (running ? 3 : 1); n++) { debt[n] += slice; debt[n] -= cpus[n].run(debt[n]); }
          if (busTimer && (busTimer -= slice) <= 0) { busTimer += BUS_PERIOD; cpus[0].nmi(); }
        }
      }
      if (stars & 0x20) scroll = scroll + STAR_SPEEDS[stars & 7] & 255;
    },
    render(out) {
      out.fill(0xff000000);
      if (stars & 0x20) {
        for (const star of STARS) {
          if (star.set !== (stars >> 3 & 1) && star.set !== (stars >> 4 & 1 | 2)) continue;
          if (star.y >= SCREEN_WIDTH) continue;
          const { color } = star, x = (star.x + scroll & 255) + 16;
          out[x * SCREEN_WIDTH + SCREEN_WIDTH - 1 - star.y] = (0xff000000 | STAR_SHADES[color >> 4 & 3] << 16 | STAR_SHADES[color >> 2 & 3] << 8 | STAR_SHADES[color & 3]) >>> 0;
        }
      }
      for (let at = 0; at < 0x80; at += 2) {
        const code = ram[0xb80 + at] & 0x7f, color = ram[0xb81 + at] & 0x3f, control = ram[0x1b80 + at];
        const x = ram[0x1381 + at] - 40 + 0x100 * (ram[0x1b81 + at] & 3);
        const flipX = control & 1, flipY = control >> 1 & 1, wide = control >> 2 & 1, tall = control >> 3 & 1;
        const y = (256 - ram[0x1380 + at] + 1 - 16 * tall & 0xff) - 32;
        for (let row = 0; row <= tall; row++) {
          for (let column = 0; column <= wide; column++) {
            const part = (row ^ tall & flipY) * 2 + (column ^ wide & flipX);
            drawSprite(out, sprites, code + part & spriteMask, color, spriteLookup, palette, 15, x + 16 * column, y + 16 * row, flipX, flipY, 0, SCREEN_HEIGHT);
          }
        }
      }
      drawTiles(out, tiles, codes, colors, 0x7f, 0x3f, tileLookup, palette, 16, 15);
      return out;
    },
    audio(out, rate) { out.fill(0); sound.mix(out, rate); noise.mix(out, rate); return out; },
  };
}
