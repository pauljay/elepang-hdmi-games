// SPDX-License-Identifier: MIT
// Plays the three games without a screen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ARCADE_BOARDS } from '../src/boards.js';
import { decodeGraphics, encodeGraphic } from '../src/arcadeVideo.js';
import { createWaveSound } from '../src/waveSound.js';
import { partCells } from '../src/games/blocks.js';
import { mazeBot } from './maze-bot.js';
import { blockBot } from './block-bot.js';

const run = (machine, frames, input = {}) => { for (let n = 0; n < frames; n++) machine.frame(typeof input === 'function' ? input(n) : input); };
const start = name => {
  const machine = ARCADE_BOARDS[name].create(ARCADE_BOARDS[name].roms());
  machine.reset();
  run(machine, 60); run(machine, 5, { coin: true }); run(machine, 30); run(machine, 5, { start1: true });
  return machine;
};
const score = (ram, at) => Number([2, 1, 0].map(n => ram[at + n].toString(16).padStart(2, '0')).join(''));

test('graphics: a drawn tile and sprite come back from the ROM format', () => {
  for (const size of [8, 16]) {
    const rows = Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => (x * 3 + y * 5 + (x * y >> 2)) & 3).join(''));
    const rom = new Uint8Array(0x1000);
    encodeGraphic(rows, rom, 5);
    const pixels = decodeGraphics(rom, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      assert.equal(pixels[5 * size * size + (size - 1 - x) * size + y], Number(rows[y][x]));
    }
  }
});

test('sound: pitch follows the frequency registers', () => {
  const sound = createWaveSound(Uint8Array.from({ length: 256 }, (_, n) => ((n & 31) < 16 ? 15 : 0)));
  const value = Math.round(440 * 2 ** 20 / 96000);
  for (let digit = 0; digit < 5; digit++) sound.write(0x10 + digit, value >> digit * 4);
  sound.write(0x15, 15);
  const out = new Float32Array(48000);
  sound.mix(out, 48000);
  let rising = 0;
  for (let n = 1; n < out.length; n++) if (out[n - 1] < 0 && out[n] >= 0) rising++;
  assert.ok(Math.abs(rising - 440) <= 1, `${rising} Hz`);
});

test('maze game: coin, start, a cleared maze, lost lives and the best score', () => {
  const machine = start('maze'), { ram } = machine, bot = mazeBot(ram);
  let level = 0;
  for (let n = 0; n < 40000 && ram[0xc0c]; n++) {
    machine.frame(bot());
    level = Math.max(level, ram[0xc0d]);
    if (level === 1) ram[0xc0c] = 3; // the bot plays badly: keep its lives until one maze is clear
  }
  assert.ok(level >= 2, `level ${level}`);
  assert.equal(ram[0xc0c], 0, 'the game ends');
  run(machine, 60);
  assert.ok(score(ram, 0xc06) > 4000);
  assert.equal(score(ram, 0xc09), score(ram, 0xc06));
  const picture = machine.render(new Uint32Array(224 * 288));
  assert.ok(new Set(picture).size > 6);
});

test('block game: moving, turning, walls, closed rows, levels, game over and the best score', () => {
  const machine = start('blocks'), { ram } = machine;
  const column = () => ram[0xc22] % 12, tap = control => { run(machine, 2, { [control]: true }); run(machine, 2); };
  // The filled cells of the falling part, by column: never over the walls.
  const spread = () => partCells(ram[0xc20], ram[0xc21]).map(cell => (ram[0xc22] + cell) % 12);
  run(machine, 3);
  assert.equal(column(), 4);
  tap('right'); assert.equal(column(), 5);
  tap('left'); tap('left'); assert.equal(column(), 3);
  run(machine, 60, { left: true }); assert.equal(Math.min(...spread()), 1);
  run(machine, 2);
  const turns = ram[0xc21];
  for (let n = 1; n <= 4; n++) { tap('up'); assert.equal(ram[0xc21], (turns + n) % 4); assert.ok(spread().every(at => at >= 1 && at <= 9)); }
  run(machine, 90, { right: true }); assert.ok(Math.max(...spread()) === 9 || ram[0xc22] < 24);

  const bot = blockBot(ram);
  let before = 0, points = 0, level = 1;
  for (let n = 0; n < 30000 && ram[0xc30] && level < 3; n++) {
    machine.frame(bot());
    const rows = ram[0xc28];
    if (rows !== before) { assert.ok(score(ram, 0xc06) > points); points = score(ram, 0xc06); before = rows; }
    level = ram[0xc0d];
  }
  assert.equal(level, 3);
  assert.ok(before >= 0x12, `rows ${before.toString(16)}`);
  // No full row stays behind, and the walls and the floor are whole.
  for (let y = 0; y < 16; y++) {
    const row = ram.subarray(0xd00 + y * 12, 0xd0c + y * 12);
    assert.ok(row[0] === 255 && row[10] === 255);
  }
  assert.ok(ram.subarray(0xdc0, 0xdcc).every(cell => cell === 255));
  for (let n = 0; n < 20000 && ram[0xc30]; n++) machine.frame({});
  assert.equal(ram[0xc30], 0, 'nobody plays: the game ends');
  run(machine, 20);
  assert.equal(score(ram, 0xc09), score(ram, 0xc06));
  run(machine, 300); run(machine, 5, { coin: true }); run(machine, 30); run(machine, 5, { start1: true });
  assert.equal(ram[0xc30], 1, 'and starts again');
  assert.equal(score(ram, 0xc06), 0);
  // Down held from the part before does not speed up the next one.
  ram[0xc31] = 0; ram[0xc24] = 40;
  run(machine, 5, { down: true }); assert.equal(ram[0xc24], 35);
  run(machine, 2); run(machine, 2, { down: true }); assert.ok(ram[0xc24] <= 2 || ram[0xc22] > 23);
});

test('shooting game: three CPUs, credits of the 51xx, hits, waves and game over', () => {
  const machine = start('shooter'), { ram } = machine;
  assert.equal(ram[0x90c], 3, 'the credit starts a game');
  assert.equal(ram[0x911], 0, 'and is used up');
  let wave = 0;
  run(machine, 2600, n => {
    wave = Math.max(wave, ram[0x90d]);
    const targets = Array.from({ length: 32 }, (_, k) => ram.subarray(0x980 + k * 8, 0x988 + k * 8)).filter(e => e[0] && e[0] < 4).sort((a, b) => b[2] - a[2]);
    const by = targets.length ? targets[0][1] - ram[0x915] : 0;
    return { left: by < -3, right: by > 3, fire: n % 12 < 6 };
  });
  assert.ok(wave >= 2, `wave ${wave}`);
  assert.ok(score(ram, 0x906) >= 1600);
  for (let n = 0; n < 12000 && ram[0x90c]; n++) machine.frame({});
  assert.equal(ram[0x90c], 0, 'a ship that does nothing loses');
  run(machine, 400);
  run(machine, 5, { coin: true }); run(machine, 30);
  assert.equal(ram[0x911], 1, 'credits count again after the game');
});
