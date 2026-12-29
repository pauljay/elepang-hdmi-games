// SPDX-License-Identifier: MIT
// Copyright (c) 2026 한빛마이크로 주식회사 (Elepang)
// Small two-pass Z80 assembler for the games in ./games. Supports the
// documented instruction set plus ORG, EQU, DB, DW and DS.
const R8 = ['B', 'C', 'D', 'E', 'H', 'L', '(HL)', 'A'];
const PAIRS = ['BC', 'DE', 'HL', 'SP'];
const STACK = ['BC', 'DE', 'HL', 'AF'];
const CONDITIONS = ['NZ', 'Z', 'NC', 'C', 'PO', 'PE', 'P', 'M'];
const ALU = ['ADD', 'ADC', 'SUB', 'SBC', 'AND', 'XOR', 'OR', 'CP'];
const ROTATE = ['RLC', 'RRC', 'RL', 'RR', 'SLA', 'SRA', 'SLL', 'SRL'];
const PLAIN = {
  NOP: [0], HALT: [0x76], DI: [0xf3], EI: [0xfb], EXX: [0xd9], RLCA: [7], RRCA: [15], RLA: [0x17], RRA: [0x1f],
  DAA: [0x27], CPL: [0x2f], SCF: [0x37], CCF: [0x3f], NEG: [0xed, 0x44], RETI: [0xed, 0x4d], RETN: [0xed, 0x45],
  LDI: [0xed, 0xa0], LDIR: [0xed, 0xb0], LDD: [0xed, 0xa8], LDDR: [0xed, 0xb8], CPI: [0xed, 0xa1], CPIR: [0xed, 0xb1],
  RRD: [0xed, 0x67], RLD: [0xed, 0x6f],
};

// Splits on commas outside quotes and brackets.
function splitArguments(text) {
  const parts = [];
  let depth = 0, quote = '', part = '';
  for (const char of text) {
    if (quote) { if (char === quote) quote = ''; } else if (char === '"' || char === "'") quote = char;
    else if (char === '(') depth++; else if (char === ')') depth--;
    if (char === ',' && !depth && !quote) { parts.push(part.trim()); part = ''; } else part += char;
  }
  if (part.trim()) parts.push(part.trim());
  return parts;
}

function evaluate(text, symbols, here, strict) {
  const tokens = text.match(/0x[0-9a-f]+|\d+|[A-Za-z_.][\w.]*|'.'|<<|>>|[-+*/&|()$]/gi) ?? [];
  let at = 0;
  const primary = () => {
    const token = tokens[at++];
    if (token === '(') { const value = level(0); at++; return value; }
    if (token === '-') return -primary();
    if (token === '$') return here;
    if (token === undefined) throw new Error(`bad expression "${text}"`);
    if (/^\d/.test(token)) return Number(token);
    if (token[0] === "'") return token.charCodeAt(1);
    const name = token.toUpperCase();
    if (name in symbols) return symbols[name];
    if (strict) throw new Error(`unknown name "${token}"`);
    return 0;
  };
  const levels = [['|'], ['&'], ['<<', '>>'], ['+', '-'], ['*', '/']];
  const apply = { '|': (a, b) => a | b, '&': (a, b) => a & b, '<<': (a, b) => a << b, '>>': (a, b) => a >> b, '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => Math.trunc(a / b) };
  const level = depth => {
    if (depth === levels.length) return primary();
    let value = level(depth + 1);
    while (levels[depth].includes(tokens[at])) { const operator = tokens[at++]; value = apply[operator](value, level(depth + 1)); }
    return value;
  };
  const value = level(0);
  if (at < tokens.length) throw new Error(`bad expression "${text}"`);
  return value;
}

function encode(op, args, value) {
  const [a = '', b = ''] = args.map(arg => (/["']/.test(arg) ? arg : arg.toUpperCase().replace(/\s+/g, '')));
  const raw = args;
  const byte = text => {
    const number = value(text);
    if (number < -128 || number > 255) throw new Error(`${number} does not fit in a byte`);
    return number & 255;
  };
  const word = text => { const number = value(text) & 0xffff; return [number & 255, number >> 8]; };
  const inner = text => text.slice(1, -1);
  const isMemory = text => text.startsWith('(') && text.endsWith(')');
  // An 8-bit operand: { prefix, code, tail } with the IX/IY displacement in tail.
  const operand = text => {
    const code = R8.indexOf(text);
    if (code >= 0) return { prefix: [], code, tail: [] };
    const indexed = /^\((IX|IY)([+-].+)?\)$/.exec(text);
    if (indexed) return { prefix: [indexed[1] === 'IX' ? 0xdd : 0xfd], code: 6, tail: [byte(indexed[2] ? `0${indexed[2]}` : '0')] };
    return null;
  };
  const wide = text => (text === 'IX' ? { prefix: [0xdd], code: 2 } : text === 'IY' ? { prefix: [0xfd], code: 2 }
    : PAIRS.includes(text) ? { prefix: [], code: PAIRS.indexOf(text) } : null);
  const relative = text => {
    const by = value(text) - value('$') - 2;
    if (value.strict && (by < -128 || by > 127)) throw new Error(`jump of ${by} bytes is too far`);
    return by & 255;
  };

  if (PLAIN[op] && !args.length) return PLAIN[op];
  if (ALU.includes(op)) {
    const n = ALU.indexOf(op);
    const left = args.length > 1 ? wide(a) : null;
    if (left) {
      const right = wide(b);
      const code = b === a ? 2 : right.code;
      if (op === 'ADD') return [...left.prefix, 0x09 | code << 4];
      return [0xed, (op === 'ADC' ? 0x4a : 0x42) | code << 4];
    }
    const text = args.length > 1 ? b : a, source = operand(text);
    return source ? [...source.prefix, 0x80 | n << 3 | source.code, ...source.tail] : [0xc6 | n << 3, byte(raw.at(-1))];
  }
  if (ROTATE.includes(op) || ['BIT', 'RES', 'SET'].includes(op)) {
    const n = ROTATE.indexOf(op);
    const target = operand(n >= 0 ? a : b);
    const base = n >= 0 ? n << 3 : (['BIT', 'RES', 'SET'].indexOf(op) + 1) << 6 | value(a) << 3;
    return [...target.prefix, 0xcb, ...target.tail, base | target.code];
  }
  switch (op) {
    case 'INC': case 'DEC': {
      const pair = wide(a), down = op === 'DEC';
      if (pair) return [...pair.prefix, (down ? 0x0b : 0x03) | pair.code << 4];
      const target = operand(a);
      return [...target.prefix, (down ? 5 : 4) | target.code << 3, ...target.tail];
    }
    case 'PUSH': case 'POP': {
      const pair = wide(a) ?? { prefix: [], code: 3 };
      if (!STACK.includes(a) && !pair.prefix.length) break;
      return [...pair.prefix, (op === 'PUSH' ? 0xc5 : 0xc1) | pair.code << 4];
    }
    case 'JP':
      if (isMemory(a)) return [...wide(inner(a)).prefix, 0xe9];
      return b ? [0xc2 | CONDITIONS.indexOf(a) << 3, ...word(raw[1])] : [0xc3, ...word(raw[0])];
    case 'CALL': return b ? [0xc4 | CONDITIONS.indexOf(a) << 3, ...word(raw[1])] : [0xcd, ...word(raw[0])];
    case 'RET': return a ? [0xc0 | CONDITIONS.indexOf(a) << 3] : [0xc9];
    case 'JR':
      if (b && CONDITIONS.indexOf(a) > 3) break;
      return b ? [0x20 | CONDITIONS.indexOf(a) << 3, relative(raw[1])] : [0x18, relative(raw[0])];
    case 'DJNZ': return [0x10, relative(raw[0])];
    case 'RST': return [0xc7 | value(raw[0])];
    case 'IM': return [0xed, [0x46, 0x56, 0x5e][value(raw[0])]];
    case 'OUT': if (b === 'A') return [0xd3, byte(inner(raw[0]))]; break;
    case 'IN': if (a === 'A') return [0xdb, byte(inner(raw[1]))]; break;
    case 'EX':
      if (a === 'DE') return [0xeb];
      if (a === 'AF') return [0x08];
      return [...wide(b).prefix, 0xe3];
    case 'LD': {
      if (a === 'I' && b === 'A') return [0xed, 0x47];
      if (a === 'A' && b === 'R') return [0xed, 0x5f];
      if (a === 'A' && b === 'I') return [0xed, 0x57];
      if (a === '(BC)') return [0x02];
      if (a === '(DE)') return [0x12];
      if (a === 'A' && b === '(BC)') return [0x0a];
      if (a === 'A' && b === '(DE)') return [0x1a];
      const to = operand(a), from = operand(b);
      if (to && from) return [...to.prefix, ...from.prefix, 0x40 | to.code << 3 | from.code, ...to.tail, ...from.tail];
      const pairTo = wide(a), pairFrom = wide(b);
      if (a === 'SP' && pairFrom) return [...pairFrom.prefix, 0xf9];
      if (pairTo) {
        if (!isMemory(b)) return [...pairTo.prefix, 0x01 | pairTo.code << 4, ...word(raw[1])];
        return pairTo.code === 2 ? [...pairTo.prefix, 0x2a, ...word(inner(raw[1]))] : [0xed, 0x4b | pairTo.code << 4, ...word(inner(raw[1]))];
      }
      if (isMemory(a) && pairFrom) return pairFrom.code === 2 ? [...pairFrom.prefix, 0x22, ...word(inner(raw[0]))] : [0xed, 0x43 | pairFrom.code << 4, ...word(inner(raw[0]))];
      if (!to && isMemory(a) && b === 'A') return [0x32, ...word(inner(raw[0]))];
      if (a === 'A' && isMemory(b)) return [0x3a, ...word(inner(raw[1]))];
      if (to && !isMemory(b)) return [...to.prefix, 0x06 | to.code << 3, ...to.tail, byte(raw[1])];
      break;
    }
    default:
  }
  throw new Error(`cannot assemble "${op} ${args.join(', ')}"`);
}

// Returns { bytes, symbols }. `define` adds names from JavaScript.
export function assemble(source, { size = 0x4000, define = {} } = {}) {
  const symbols = Object.fromEntries(Object.entries(define).map(([name, value]) => [name.toUpperCase(), value]));
  let bytes, used;
  for (const strict of [false, true]) {
    bytes = new Uint8Array(size);
    used = new Uint8Array(size);
    let here = 0, scope = '';
    source.split('\n').forEach((line, number) => {
      try {
        const code = line.replace(/;(?=(?:[^"]*"[^"]*")*[^"]*$).*/, '').trim();
        const [, label, rest] = /^(?:([A-Za-z_.][\w.]*):)?\s*(.*)$/.exec(code);
        const local = name => name.replace(/(^|[^\w])\.(\w+)/g, (_, before, tail) => `${before}${scope}.${tail}`);
        if (label && label[0] !== '.') scope = label;
        const value = text => evaluate(local(text), symbols, here, strict);
        value.strict = strict;
        const constant = /^([A-Za-z_]\w*)\s+EQU\s+(.+)$/i.exec(code);
        if (constant) { symbols[constant[1].toUpperCase()] = value(constant[2]); return; }
        if (label) {
          const name = local(label).toUpperCase();
          if (!strict && name in symbols) throw new Error(`"${label}" is defined twice`);
          symbols[name] = here;
        }
        if (!rest) return;
        const [, word, tail] = /^(\S+)\s*(.*)$/.exec(rest);
        const op = word.toUpperCase(), args = splitArguments(tail);
        let out;
        if (op === 'ORG') { here = value(args[0]); return; }
        if (op === 'DS') out = Array(value(args[0])).fill(args[1] ? value(args[1]) & 255 : 0);
        else if (op === 'DB') out = args.flatMap(arg => (arg[0] === '"' ? Array.from(arg.slice(1, -1), char => char.charCodeAt(0)) : [value(arg) & 255]));
        else if (op === 'DW') out = args.flatMap(arg => { const number = value(arg); return [number & 255, number >> 8 & 255]; });
        else out = encode(op, args, value);
        for (const byte of out) {
          if (here >= size) throw new Error('the program is larger than the ROM');
          if (used[here]) throw new Error(`address ${here.toString(16)} is written twice`);
          used[here] = 1; bytes[here++] = byte;
        }
      } catch (error) {
        throw new Error(`line ${number + 1}: ${error.message}\n  ${line.trim()}`, { cause: error });
      }
    });
  }
  return { bytes, symbols };
}
