// SPDX-License-Identifier: MIT
// Writes the program, graphics and sound data of the three games to roms/.
import { mkdir, writeFile } from 'node:fs/promises';
import { ARCADE_BOARDS } from './src/boards.js';

for (const [name, board] of Object.entries(ARCADE_BOARDS)) {
  const folder = new URL(`roms/${name}/`, import.meta.url);
  await mkdir(folder, { recursive: true });
  for (const [part, bytes] of Object.entries(board.roms())) await writeFile(new URL(`${part}.bin`, folder), bytes);
  console.log(`roms/${name}: ${board.game}`);
}
