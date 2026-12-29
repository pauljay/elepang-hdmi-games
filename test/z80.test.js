// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import test from 'node:test';
import { createZ80 } from '../src/z80.js';
import { assemble } from '../src/z80asm.js';

function machine(source, setup) {
  const memory = new Uint8Array(0x10000);
  memory.set(assemble(source).bytes);
  const ports = [];
  const cpu = createZ80({ read: at => memory[at], write: (at, value) => { memory[at] = value; }, inPort: port => port & 255 ^ 0x5a, outPort: (port, value) => ports.push([port & 255, value]) });
  if (setup) cpu.set(setup);
  let cycles = 0;
  for (let steps = 0; !cpu.state.halted; steps++) { assert.ok(steps < 2e6, 'program does not end'); cycles += cpu.step(); }
  return { cpu, memory, ports, cycles, state: cpu.state };
}
const flag = { c: 1, n: 2, p: 4, h: 16, z: 64, s: 128 };

test('8-bit arithmetic: every operand pair against arithmetic on plain integers', () => {
  const memory = new Uint8Array(0x10000);
  const cpu = createZ80({ read: at => memory[at], write: () => {} });
  const signed = value => value << 24 >> 24;
  for (const [opcode, minus, useCarry, keep] of [[0x80, 0, 0], [0x88, 0, 1], [0x90, 1, 0], [0x98, 1, 1], [0xb8, 1, 0, 1]]) {
    memory[0] = opcode;
    for (let a = 0; a < 256; a++) for (let b = 0; b < 256; b++) for (const c of [0, 1]) {
      cpu.set({ pc: 0, bc: b << 8, af: a << 8 | c });
      cpu.step();
      const carry = useCarry ? c : 0;
      const full = minus ? a - b - carry : a + b + carry;
      const nibble = minus ? (a & 15) - (b & 15) - carry : (a & 15) + (b & 15) + carry;
      const exact = minus ? signed(a) - signed(b) - carry : signed(a) + signed(b) + carry;
      const result = full & 255;
      const want = (result & 128 ? flag.s : 0) | (result ? 0 : flag.z) | (nibble < 0 || nibble > 15 ? flag.h : 0)
        | (exact < -128 || exact > 127 ? flag.p : 0) | (minus ? flag.n : 0) | (full < 0 || full > 255 ? flag.c : 0);
      const { af } = cpu.state;
      if ((af & 0xd7) !== want || af >> 8 !== (keep ? a : result)) assert.fail(`${opcode.toString(16)} a=${a} b=${b} c=${c}: ${af.toString(16)}`);
    }
  }
});

test('DAA gives the decimal result for every pair of two-digit numbers', () => {
  const memory = new Uint8Array(0x10000);
  const cpu = createZ80({ read: at => memory[at], write: () => {} });
  const bcd = value => Math.floor(value / 10) << 4 | value % 10;
  for (let a = 0; a < 100; a++) for (let b = 0; b < 100; b++) {
    for (const [opcode, result] of [[0x80, a + b], [0x90, a - b + 100]]) {
      memory[0] = opcode; memory[1] = 0x27;
      cpu.set({ pc: 0, bc: bcd(b) << 8, af: bcd(a) << 8 });
      cpu.step(); cpu.step();
      assert.equal(cpu.state.af >> 8, bcd(result % 100), `${a} ${opcode === 0x80 ? '+' : '-'} ${b}`);
      assert.equal(cpu.state.af & 1, opcode === 0x80 ? Number(a + b > 99) : Number(a < b));
    }
  }
});

test('16-bit arithmetic and its flags', () => {
  const values = [0, 1, 0xff, 0x100, 0xfff, 0x1000, 0x7fff, 0x8000, 0x8001, 0xfffe, 0xffff, 0x1234];
  const memory = new Uint8Array(0x10000);
  const cpu = createZ80({ read: at => memory[at], write: () => {} });
  const signed = value => value << 16 >> 16;
  for (const a of values) for (const b of values) for (const c of [0, 1]) for (const minus of [0, 1]) {
    memory[0] = 0xed; memory[1] = minus ? 0x52 : 0x5a; // SBC/ADC HL,DE
    cpu.set({ pc: 0, hl: a, de: b, af: c });
    cpu.step();
    const full = minus ? a - b - c : a + b + c, result = full & 0xffff;
    const half = minus ? (a & 0xfff) - (b & 0xfff) - c : (a & 0xfff) + (b & 0xfff) + c;
    const exact = minus ? signed(a) - signed(b) - c : signed(a) + signed(b) + c;
    assert.equal(cpu.state.hl, result);
    assert.equal(cpu.state.af & 0xd7, (result & 0x8000 ? flag.s : 0) | (result ? 0 : flag.z) | (half < 0 || half > 0xfff ? flag.h : 0)
      | (exact < -32768 || exact > 32767 ? flag.p : 0) | (minus ? flag.n : 0) | (full < 0 || full > 0xffff ? flag.c : 0));
  }
});

test('loops, stack, block copy, index registers, bit and exchange instructions', () => {
  const { memory, state, ports } = machine(`
    LD SP,0x5000
    LD HL,text
    LD DE,0x4000
    LD BC,5
    LDIR
    LD IX,0x4000
    LD (IX+5),'!'
    INC (IX+0)
    SET 7,(IX+1)
    RES 0,(IX+2)
    LD B,10
    XOR A
sum: ADD A,B
    DJNZ sum
    LD (0x4100),A
    LD HL,0x1122
    PUSH HL
    LD HL,0x3344
    EX (SP),HL
    LD (0x4102),HL
    POP DE
    LD (0x4104),DE
    LD A,0x81
    RLCA
    LD (0x4106),A
    CALL twice
    LD (0x4107),A
    OUT (9),A
    IN A,(3)
    LD (0x4108),A
    LD HL,0x4110
    LD (HL),0x3c
    LD A,0x12
    RLD
    LD (0x4111),A
    LD IY,0x4112
    LD (IY-1+1),7
    LD A,(IY+0)
    CP 7
    JR NZ,bad
    LD HL,text
    LD BC,5
    LD A,'l'
    CPIR
    LD (0x4120),BC
    HALT
bad: LD A,0xee
    HALT
twice: ADD A,A
    RET
text: DB "hello"`);
  assert.deepEqual([...memory.slice(0x4000, 0x4006)], [105, 101 | 128, 108, 108, 111, 33]);
  assert.equal(memory[0x4100], 55);
  assert.deepEqual([...memory.slice(0x4102, 0x4109)], [0x22, 0x11, 0x44, 0x33, 3, 6, 3 ^ 0x5a]);
  assert.deepEqual([memory[0x4110], memory[0x4111]], [0xc2, 0x13]);
  assert.equal(memory[0x4120], 2);
  assert.equal(state.sp, 0x5000);
  assert.deepEqual(ports, [[9, 6]]);
});

test('T-states of documented instructions', () => {
  const time = source => machine(`${source}\nHALT`, { sp: 0x5000, hl: 0x4000, ix: 0x4000 }).cycles - 4;
  for (const [source, cycles] of [['NOP', 4], ['LD A,5', 7], ['LD HL,1', 10], ['LD A,(0x4000)', 13], ['LD (0x4000),HL', 16], ['LD (0x4000),BC', 20],
    ['LD A,(IX+1)', 19], ['LD (IX+1),4', 19], ['INC (IX+1)', 23], ['INC (HL)', 11], ['ADD HL,BC', 11], ['ADD IX,BC', 15], ['PUSH BC', 11], ['PUSH IX', 15],
    ['EX (SP),HL', 19], ['BIT 1,(HL)', 12], ['SET 1,(HL)', 15], ['SET 1,A', 8], ['BIT 1,(IX+1)', 20], ['SET 1,(IX+1)', 23], ['LDI', 16], ['NEG', 8],
    ['LD BC,3\nLDIR', 10 + 21 * 2 + 16], ['LD B,3\nx: DJNZ x', 7 + 13 * 2 + 8], ['JR $+2', 12], ['XOR A\nJR NZ,$+2', 4 + 7], ['CALL f\nJR e\nf: RET\ne: NOP', 17 + 10 + 12 + 4], ['XOR A\nCALL NZ,0', 4 + 10]]) {
    assert.equal(time(source), cycles, source);
  }
});

test('interrupts: EI delay, IM 1, IM 2 vector, NMI and return', () => {
  const memory = new Uint8Array(0x10000);
  const program = assemble(`
    LD SP,0x5000
    LD A,0x01
    LD I,A
    IM 2
    EI
    INC B
loop: HALT
    JR loop
    ORG 0x66
    INC C
    RETN
    ORG 0x1fa
    DW handler
    ORG 0x200
handler: INC D
    EI
    RETI`);
  memory.set(program.bytes);
  const cpu = createZ80({ read: at => memory[at], write: (at, value) => { memory[at] = value; } });
  cpu.set({ bc: 0, de: 0 });
  for (let n = 0; n < 5; n++) cpu.step(); // up to and including EI
  cpu.irq(true, 0xfa);
  cpu.step();
  assert.equal(cpu.state.bc >> 8, 1, 'the instruction after EI still runs first');
  assert.equal(cpu.step(), 19);
  assert.equal(cpu.state.pc, 0x200);
  cpu.irq(false);
  cpu.run(100);
  assert.equal(cpu.state.de >> 8, 1);
  assert.equal(cpu.state.halted, true);
  cpu.nmi(); cpu.run(60);
  assert.equal(cpu.state.bc & 255, 1);
  assert.equal(cpu.state.iff1, true, 'RETN restores the interrupt enable');
  assert.equal(cpu.state.sp, 0x5000);
});

test('assembler reports mistakes with the line', () => {
  assert.throws(() => assemble('NOP\nLD A,missing'), /line 2: unknown name/);
  assert.throws(() => assemble('LD A,300'), /line 1: 300 does not fit/);
  assert.throws(() => assemble('FOO 1'), /cannot assemble/);
  assert.throws(() => assemble('JR far\nDS 200\nfar: NOP'), /too far/);
});
