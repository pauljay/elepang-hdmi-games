// SPDX-License-Identifier: MIT
// Copyright (c) 2026 한빛마이크로 주식회사 (Elepang)
// Zilog Z80 at instruction level (documented and common undocumented opcodes,
// with the published T-state counts). Written for the arcade boards behind the
// virtual HDMI display; it knows nothing about them: memory and ports are the
// four callbacks.
// Register order of the opcodes: B C D E H L F A; pairs start at B, D and H.
const B = 0, D = 2, H = 4, L = 5, F = 6, A = 7;
const CF = 1, NF = 2, PF = 4, HF = 16, ZF = 64, SF = 128;

const SZ = new Uint8Array(256); // sign, zero and the two copied bits
const SZP = new Uint8Array(256); // the same with parity
for (let value = 0; value < 256; value++) {
  let ones = 0;
  for (let bit = 0; bit < 8; bit++) ones += value >> bit & 1;
  SZ[value] = (value & 0xa8) | (value ? 0 : ZF);
  SZP[value] = SZ[value] | (ones & 1 ? 0 : PF);
}

// T-states of the unprefixed opcodes; a taken DJNZ/JR adds 5, CALL 7, RET 6.
const CYCLES = new Uint8Array([
  4, 10, 7, 6, 4, 4, 7, 4, 4, 11, 7, 6, 4, 4, 7, 4,
  8, 10, 7, 6, 4, 4, 7, 4, 12, 11, 7, 6, 4, 4, 7, 4,
  7, 10, 16, 6, 4, 4, 7, 4, 7, 11, 16, 6, 4, 4, 7, 4,
  7, 10, 13, 6, 11, 11, 10, 4, 7, 11, 13, 6, 4, 4, 7, 4,
  ...Array.from({ length: 128 }, (_, index) => {
    const op = index + 0x40;
    if (op === 0x76) return 4;
    return (op & 7) === 6 || (op >= 0x70 && op < 0x78) ? 7 : 4;
  }),
  5, 10, 10, 10, 10, 11, 7, 11, 5, 10, 10, 0, 10, 17, 7, 11,
  5, 10, 10, 11, 10, 11, 7, 11, 5, 4, 10, 11, 10, 0, 7, 11,
  5, 10, 10, 19, 10, 11, 7, 11, 5, 4, 10, 4, 10, 0, 7, 11,
  5, 10, 10, 4, 10, 11, 7, 11, 5, 6, 10, 4, 10, 0, 7, 11,
]);

export function createZ80({ read, write, inPort = () => 0xff, outPort = () => {} }) {
  const r = new Uint8Array(8);
  const alt = new Uint8Array(8);
  const index = [0, 0]; // IX, IY
  let sp = 0, pc = 0, i = 0, refresh = 0, im = 0;
  let iff1 = false, iff2 = false, halted = false, afterEi = false;
  let nmiPending = false, irqLine = false, irqBus = 0xff;
  let pre = -1; // 0: IX, 1: IY, -1: HL
  let extra = 0;

  const next = () => { const value = read(pc); pc = pc + 1 & 0xffff; return value; };
  const next16 = () => { const low = next(); return low | next() << 8; };
  const read16 = address => read(address) | read(address + 1 & 0xffff) << 8;
  const write16 = (address, value) => { write(address, value & 255); write(address + 1 & 0xffff, value >> 8); };
  const push = value => { sp = sp - 1 & 0xffff; write(sp, value >> 8); sp = sp - 1 & 0xffff; write(sp, value & 255); };
  const pop = () => { const value = read16(sp); sp = sp + 2 & 0xffff; return value; };
  const pair = p => r[p] << 8 | r[p + 1];
  const setPair = (p, value) => { r[p] = value >> 8; r[p + 1] = value; };
  const hl = () => (pre < 0 ? pair(H) : index[pre]);
  const setHl = value => { if (pre < 0) setPair(H, value); else index[pre] = value & 0xffff; };
  const rp = p => (p === 0 ? pair(B) : p === 1 ? pair(D) : p === 2 ? hl() : sp);
  const setRp = (p, value) => {
    if (p === 0) setPair(B, value); else if (p === 1) setPair(D, value); else if (p === 2) setHl(value); else sp = value & 0xffff;
  };
  // The address of (HL), or of (IX+d) with its displacement byte.
  const memory = () => {
    if (pre < 0) return pair(H);
    extra += 8;
    return index[pre] + (next() << 24 >> 24) & 0xffff;
  };
  const get = n => {
    if (pre >= 0 && n === H) return index[pre] >> 8;
    if (pre >= 0 && n === L) return index[pre] & 255;
    return r[n];
  };
  const set = (n, value) => {
    if (pre >= 0 && n === H) index[pre] = index[pre] & 255 | value << 8;
    else if (pre >= 0 && n === L) index[pre] = index[pre] & 0xff00 | value;
    else r[n] = value;
  };
  const condition = n => {
    const f = r[F];
    const on = n < 2 ? f & ZF : n < 4 ? f & CF : n < 6 ? f & PF : f & SF;
    return n & 1 ? on !== 0 : on === 0;
  };

  function alu(op, value) {
    const a = r[A];
    let result;
    switch (op) {
      case 0: case 1:
        result = a + value + (op ? r[F] & CF : 0);
        r[A] = result;
        r[F] = SZ[result & 255] | result >> 8 | (a ^ value ^ result) & HF | ((a ^ result) & (value ^ result) & 0x80) >> 5;
        return;
      case 2: case 3: case 7:
        result = a - value - (op === 3 ? r[F] & CF : 0);
        r[F] = SZ[result & 255] | NF | (result < 0 ? CF : 0) | (a ^ value ^ result) & HF | ((a ^ value) & (a ^ result) & 0x80) >> 5;
        if (op === 7) r[F] = r[F] & ~0x28 | value & 0x28; else r[A] = result;
        return;
      case 4: r[A] = a & value; r[F] = SZP[r[A]] | HF; return;
      case 5: r[A] = a ^ value; r[F] = SZP[r[A]]; return;
      default: r[A] = a | value; r[F] = SZP[r[A]];
    }
  }
  const inc = value => {
    const result = value + 1 & 255;
    r[F] = r[F] & CF | SZ[result] | (result & 15 ? 0 : HF) | (result === 0x80 ? PF : 0);
    return result;
  };
  const dec = value => {
    const result = value - 1 & 255;
    r[F] = r[F] & CF | NF | SZ[result] | ((result & 15) === 15 ? HF : 0) | (result === 0x7f ? PF : 0);
    return result;
  };
  function addHl(value) {
    const from = hl(), result = from + value;
    r[F] = r[F] & (SF | ZF | PF) | (from ^ value ^ result) >> 8 & HF | result >> 16 & CF | result >> 8 & 0x28;
    setHl(result & 0xffff);
  }
  function adcHl(value, subtract) {
    const from = pair(H), carry = r[F] & CF;
    const result = subtract ? from - value - carry : from + value + carry;
    const overflow = subtract ? (from ^ value) & (from ^ result) : (from ^ result) & (value ^ result);
    setPair(H, result & 0xffff);
    r[F] = result >> 8 & 0xa8 | (result & 0xffff ? 0 : ZF) | (from ^ value ^ result) >> 8 & HF
      | (overflow & 0x8000 ? PF : 0) | (result & 0x10000 ? CF : 0) | (subtract ? NF : 0);
  }
  function rotate(op, value) {
    let carry, result;
    switch (op) {
      case 0: carry = value >> 7; result = value << 1 | carry; break;
      case 1: carry = value & 1; result = value >> 1 | carry << 7; break;
      case 2: carry = value >> 7; result = value << 1 | r[F] & CF; break;
      case 3: carry = value & 1; result = value >> 1 | (r[F] & CF) << 7; break;
      case 4: carry = value >> 7; result = value << 1; break;
      case 5: carry = value & 1; result = value >> 1 | value & 0x80; break;
      case 6: carry = value >> 7; result = value << 1 | 1; break;
      default: carry = value & 1; result = value >> 1;
    }
    result &= 255;
    r[F] = SZP[result] | carry;
    return result;
  }
  function daa() {
    const a = r[A], f = r[F];
    let fix = 0, carry = f & CF;
    if (f & HF || (a & 15) > 9) fix = 6;
    if (carry || a > 0x99) { fix |= 0x60; carry = CF; }
    const result = f & NF ? a - fix : a + fix;
    r[A] = result;
    r[F] = SZP[r[A]] | f & NF | carry | (a ^ result) & HF;
  }

  function prefixCb() {
    const indexed = pre >= 0;
    const address = indexed ? memory() : 0;
    const op = next();
    if (!indexed) refresh++;
    const group = op >> 6, bit = op >> 3 & 7, target = op & 7;
    const inMemory = indexed || target === 6;
    const at = indexed ? address : inMemory ? pair(H) : 0;
    const value = inMemory ? read(at) : r[target];
    if (group === 1) {
      const result = value & 1 << bit;
      r[F] = r[F] & CF | HF | (result ? result & SF : ZF | PF) | value & 0x28;
      return indexed ? 20 : inMemory ? 12 : 8;
    }
    const result = group === 0 ? rotate(bit, value) : group === 2 ? value & ~(1 << bit) : value | 1 << bit;
    if (inMemory) write(at, result);
    if (!indexed ? !inMemory : target !== 6) r[target] = result;
    return indexed ? 23 : inMemory ? 15 : 8;
  }

  function block(op) {
    const step = op & 8 ? -1 : 1, repeat = op & 16;
    const from = pair(H);
    let again;
    switch (op & 3) {
      case 0: { // LDI, LDD, LDIR, LDDR
        const value = read(from), to = pair(D), count = pair(B) - 1 & 0xffff;
        write(to, value);
        setPair(D, to + step & 0xffff); setPair(B, count);
        const copied = value + r[A];
        r[F] = r[F] & (SF | ZF | CF) | (count ? PF : 0) | copied & 8 | (copied & 2) << 4;
        again = count !== 0;
        break;
      }
      case 1: { // CPI, CPD, CPIR, CPDR
        const value = read(from), count = pair(B) - 1 & 0xffff;
        const result = r[A] - value & 255, half = (r[A] ^ value ^ result) & HF;
        setPair(B, count);
        const copied = result - (half ? 1 : 0);
        r[F] = r[F] & CF | NF | result & SF | (result ? 0 : ZF) | half | (count ? PF : 0) | copied & 8 | (copied & 2) << 4;
        again = count !== 0 && result !== 0;
        break;
      }
      case 2: // INI, IND, INIR, INDR
        write(from, inPort(pair(B)));
        r[B]--;
        r[F] = SZ[r[B]] | NF;
        again = r[B] !== 0;
        break;
      default: { // OUTI, OUTD, OTIR, OTDR
        const value = read(from);
        r[B]--;
        outPort(pair(B), value);
        r[F] = SZ[r[B]] | NF;
        again = r[B] !== 0;
      }
    }
    setPair(H, from + step & 0xffff);
    if (!repeat || !again) return 16;
    pc = pc - 2 & 0xffff;
    return 21;
  }

  function prefixEd() {
    pre = -1; // a DD or FD before ED has no effect
    const op = next();
    refresh++;
    if (op >= 0xa0 && op < 0xc0) return op & 4 ? 8 : block(op);
    if (op < 0x40 || op >= 0x80) return 8;
    const y = op >> 3 & 7, p = y >> 1;
    switch (op & 7) {
      case 0: {
        const value = inPort(pair(B));
        if (y !== 6) r[y] = value;
        r[F] = r[F] & CF | SZP[value];
        return 12;
      }
      case 1: outPort(pair(B), y === 6 ? 0 : r[y]); return 12;
      case 2: adcHl(rp(p), !(y & 1)); return 15;
      case 3: {
        const address = next16();
        if (y & 1) setRp(p, read16(address)); else write16(address, rp(p));
        return 20;
      }
      case 4: { const value = r[A]; r[A] = 0; alu(2, value); return 8; }
      case 5: iff1 = iff2; pc = pop(); return 14;
      case 6: im = [0, 0, 1, 2][y & 3]; return 8;
      default:
        switch (y) {
          case 0: i = r[A]; return 9;
          case 1: refresh = r[A]; return 9;
          case 2: r[A] = i; r[F] = r[F] & CF | SZ[i] | (iff2 ? PF : 0); return 9;
          case 3: r[A] = refresh; r[F] = r[F] & CF | SZ[r[A]] | (iff2 ? PF : 0); return 9;
          case 4: case 5: {
            const at = pair(H), value = read(at);
            if (y === 4) { write(at, r[A] << 4 & 0xf0 | value >> 4); r[A] = r[A] & 0xf0 | value & 15; }
            else { write(at, value << 4 & 0xf0 | r[A] & 15); r[A] = r[A] & 0xf0 | value >> 4; }
            r[F] = r[F] & CF | SZP[r[A]];
            return 18;
          }
          default: return 8;
        }
    }
  }

  function low(op) { // 00-3F
    const y = op >> 3 & 7, p = y >> 1;
    switch (op & 7) {
      case 0:
        if (y === 0) return;
        if (y === 1) { const a = r[A], f = r[F]; r[A] = alt[A]; r[F] = alt[F]; alt[A] = a; alt[F] = f; return; }
        if (y === 2) { const by = next() << 24 >> 24; r[B]--; if (r[B]) { pc = pc + by & 0xffff; extra += 5; } return; }
        {
          const by = next() << 24 >> 24;
          if (y === 3) pc = pc + by & 0xffff;
          else if (condition(y - 4)) { pc = pc + by & 0xffff; extra += 5; }
        }
        return;
      case 1: if (y & 1) addHl(rp(p)); else setRp(p, next16()); return;
      case 2:
        switch (y) {
          case 0: write(pair(B), r[A]); return;
          case 1: r[A] = read(pair(B)); return;
          case 2: write(pair(D), r[A]); return;
          case 3: r[A] = read(pair(D)); return;
          case 4: write16(next16(), hl()); return;
          case 5: setHl(read16(next16())); return;
          case 6: write(next16(), r[A]); return;
          default: r[A] = read(next16()); return;
        }
      case 3: setRp(p, rp(p) + (y & 1 ? -1 : 1) & 0xffff); return;
      case 4: case 5: {
        const change = op & 1 ? dec : inc;
        if (y === 6) { const at = memory(); write(at, change(read(at))); } else set(y, change(get(y)));
        return;
      }
      case 6:
        if (y !== 6) { set(y, next()); return; }
        { const at = memory(); if (pre >= 0) extra -= 3; write(at, next()); }
        return;
      default:
        switch (y) {
          case 0: case 1: case 2: case 3: {
            const kept = r[F] & (SF | ZF | PF);
            r[A] = rotate(y, r[A]);
            r[F] = kept | r[F] & CF | r[A] & 0x28;
            return;
          }
          case 4: daa(); return;
          case 5: r[A] = ~r[A]; r[F] = r[F] & (SF | ZF | PF | CF) | HF | NF | r[A] & 0x28; return;
          case 6: r[F] = r[F] & (SF | ZF | PF) | CF | r[A] & 0x28; return;
          default: r[F] = r[F] & (SF | ZF | PF) | (r[F] & CF ? HF : CF) | r[A] & 0x28;
        }
    }
  }

  function high(op) { // C0-FF, without the prefixes
    const y = op >> 3 & 7;
    switch (op & 7) {
      case 0: if (condition(y)) { pc = pop(); extra += 6; } return;
      case 1:
        if (!(y & 1)) {
          const value = pop();
          if (y === 6) { r[A] = value >> 8; r[F] = value; } else setRp(y >> 1, value);
        } else if (y === 1) pc = pop();
        else if (y === 3) for (let n = 0; n < 6; n++) { const value = r[n]; r[n] = alt[n]; alt[n] = value; }
        else if (y === 5) pc = hl();
        else sp = hl();
        return;
      case 2: { const to = next16(); if (condition(y)) pc = to; return; }
      case 3:
        switch (y) {
          case 0: pc = next16(); return;
          case 2: outPort(r[A] << 8 | next(), r[A]); return;
          case 3: r[A] = inPort(r[A] << 8 | next()); return;
          case 4: { const value = read16(sp); write16(sp, hl()); setHl(value); return; }
          case 5: { const de = pair(D); setPair(D, pair(H)); setPair(H, de); return; }
          case 6: iff1 = iff2 = false; return;
          default: iff1 = iff2 = true; afterEi = true; return;
        }
      case 4: { const to = next16(); if (condition(y)) { push(pc); pc = to; extra += 7; } return; }
      case 5:
        if (y & 1) { const to = next16(); push(pc); pc = to; } // CALL; DD, ED, FD are handled before
        else push(y === 6 ? r[A] << 8 | r[F] : rp(y >> 1));
        return;
      case 6: alu(y, next()); return;
      default: push(pc); pc = y << 3;
    }
  }

  function step() {
    const mayInterrupt = !afterEi;
    afterEi = false;
    if (nmiPending) {
      nmiPending = false; halted = false; iff1 = false; refresh++;
      push(pc); pc = 0x66;
      return 11;
    }
    if (irqLine && iff1 && mayInterrupt) {
      halted = false; iff1 = iff2 = false; refresh++;
      push(pc);
      if (im === 2) { pc = read16(i << 8 | irqBus); return 19; }
      pc = im === 1 ? 0x38 : irqBus & 0x38;
      return 13;
    }
    if (halted) { refresh++; return 4; }
    pre = -1; extra = 0;
    let op = next();
    refresh++;
    while (op === 0xdd || op === 0xfd) { pre = op === 0xdd ? 0 : 1; extra += 4; op = next(); refresh++; }
    if (op === 0xcb) return prefixCb();
    if (op === 0xed) return prefixEd();
    if (op < 0x40) low(op);
    else if (op < 0x80) {
      const to = op >> 3 & 7, from = op & 7;
      if (op === 0x76) halted = true;
      else if (from === 6) r[to] = read(memory()); // H and L stay H and L next to (IX+d)
      else if (to === 6) write(memory(), r[from]);
      else set(to, get(from));
    } else if (op < 0xc0) alu(op >> 3 & 7, (op & 7) === 6 ? read(memory()) : get(op & 7));
    else high(op);
    return CYCLES[op] + extra;
  }

  function reset() {
    pc = 0; i = 0; refresh = 0; im = 0;
    iff1 = iff2 = halted = afterEi = nmiPending = irqLine = false;
    sp = 0xffff; r[A] = r[F] = 255;
  }
  reset();

  return {
    step, reset,
    // Runs at least `cycles` T-states and returns how many it used.
    run(cycles) { let used = 0; while (used < cycles) used += step(); return used; },
    nmi() { nmiPending = true; },
    irq(active, bus = 0xff) { irqLine = active; irqBus = bus; },
    regs: r,
    get state() { return { pc, sp, ix: index[0], iy: index[1], i, r: refresh & 255, im, iff1, iff2, halted, bc: pair(B), de: pair(D), hl: pair(H), af: r[A] << 8 | r[F] }; },
    set(values) {
      if ('pc' in values) pc = values.pc;
      if ('sp' in values) sp = values.sp;
      if ('ix' in values) index[0] = values.ix;
      if ('iy' in values) index[1] = values.iy;
      if ('bc' in values) setPair(B, values.bc);
      if ('de' in values) setPair(D, values.de);
      if ('hl' in values) setPair(H, values.hl);
      if ('af' in values) { r[A] = values.af >> 8; r[F] = values.af; }
    },
  };
}
