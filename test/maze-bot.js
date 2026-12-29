// SPDX-License-Identifier: MIT
// Plays the built-in maze game through its joystick, looking at the board's RAM.
const STEPS = { up: [0, -8], left: [-8, 0], down: [0, 8], right: [8, 0] };
const tileAddress = (x, y) => 0x3a1 + (y >> 3) - (x >> 3) * 32;

export function mazeBot(ram) {
  let way = 'left';
  return () => {
    const actor = n => ram.subarray(0xc40 + n * 16, 0xc50 + n * 16);
    const [px, py] = actor(0);
    if (px & 7 || py & 7) return { [way]: true };
    const danger = new Set();
    for (let n = 1; n < 5; n++) {
      const [x, y, , afraid, sleep] = actor(n);
      if (afraid || sleep > 30) continue;
      for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) if (Math.abs(dx) + Math.abs(dy) < 4) danger.add(tileAddress(x + 4 + dx * 8, y + 4 + dy * 8));
    }
    const search = avoid => {
      const seen = new Set([tileAddress(px, py)]), queue = [[px, py, null]];
      while (queue.length) {
        const [x, y, first] = queue.shift(), tile = ram[tileAddress(x, y)];
        if (first && (tile === 1 || tile === 2)) return first;
        for (const [name, [dx, dy]] of Object.entries(STEPS)) {
          const at = tileAddress(x + dx, y + dy);
          if (seen.has(at) || (ram[at] & 0xf0) === 0x10 || (avoid && danger.has(at))) continue;
          seen.add(at); queue.push([x + dx, y + dy, first ?? name]);
        }
      }
      return null;
    };
    const flee = () => Object.entries(STEPS).filter(([, [dx, dy]]) => (ram[tileAddress(px + dx, py + dy)] & 0xf0) !== 0x10)
      .map(([name, [dx, dy]]) => [name, Math.min(...[1, 2, 3, 4].filter(n => !actor(n)[3]).map(n => Math.abs(actor(n)[0] - px - dx) + Math.abs(actor(n)[1] - py - dy)), 999)])
      .sort((a, b) => b[1] - a[1])[0][0];
    way = search(true) ?? flee();
    return { [way]: true };
  };
}
