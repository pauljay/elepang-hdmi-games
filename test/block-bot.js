// SPDX-License-Identifier: MIT
import { COLUMNS, ROWS, partCells } from '../src/games/blocks.js';

// Plays SOLDER STACK through its joystick, looking at the board's RAM: tries
// every turn and column on a copy of the grid and steers to the best one.
const STRIDE = 12, GRID = 0xd00, LAST = ROWS + 2;

export function blockBot(ram) {
  let plan = null, before = null, tick = 0;
  const free = (grid, cells, at) => cells.every(cell => grid[at + cell] === 0);
  function choose() {
    const grid = ram.slice(GRID, GRID + (LAST + 1) * STRIDE), kind = ram[0xc20], start = ram[0xc22];
    let best = null;
    for (let turns = 0; turns < 4; turns++) {
      const cells = partCells(kind, turns);
      for (const step of [-1, 1]) for (let at = start; free(grid, cells, at); at += step) {
        let down = at;
        while (free(grid, cells, down + STRIDE)) down += STRIDE;
        const after = grid.slice();
        for (const cell of cells) after[down + cell] = kind;
        let closed = 0, holes = 0, bumps = 0, last = null, height = 0;
        for (let y = 1; y < LAST; y++) if (after.subarray(y * STRIDE + 1, y * STRIDE + 1 + COLUMNS).every(Boolean)) closed++;
        for (let x = 1; x <= COLUMNS; x++) {
          let top = LAST;
          for (let y = 1; y < LAST; y++) if (after[y * STRIDE + x]) { top = Math.min(top, y); } else if (top < LAST) holes++;
          if (last !== null) bumps += Math.abs(top - last);
          last = top; height += LAST - top;
        }
        const cost = height * 0.5 + holes * 5 + bumps * 0.6 - closed * 9;
        if (!best || cost < best.cost) best = { cost, turns, column: at % STRIDE };
      }
    }
    return best;
  }
  return () => {
    const place = ram[0xc22];
    // A new part starts at the top again.
    if (before === null || place < before - 1 || ram[0xc27] === 0 && place < 2 * STRIDE && before >= 2 * STRIDE) plan = null;
    before = place;
    plan ??= choose();
    if (tick++ % 4 > 1 || !plan) return {};
    if (ram[0xc21] !== plan.turns) return { up: true };
    const column = place % STRIDE;
    if (column !== plan.column) return column < plan.column ? { right: true } : { left: true };
    return { down: true };
  };
}
