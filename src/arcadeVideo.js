// SPDX-License-Identifier: MIT
// Copyright (c) 2026 한빛마이크로 주식회사 (Elepang)
// Tile and sprite formats shared by the maze and shooter boards.
// The boards scan a 288x224 picture and the monitor stands on its side, so a
// player sees 224x288: shown x = 223 - line, shown y = scan x. The renderers
// write straight into the picture as the player sees it.
export const SCREEN_WIDTH = 224;
export const SCREEN_HEIGHT = 288;

// Bytes of an 8x8 (16 bytes) or 16x16 (64 bytes) graphic -> one pixel (0-3) per
// byte, by scan line. Every byte holds four pixels: low nibble = bit 0.
const TILE_COLUMNS = [8, 0];
const SPRITE_COLUMNS = [8, 16, 24, 0];

export function decodeGraphics(rom, size) {
  const columns = size === 8 ? TILE_COLUMNS : SPRITE_COLUMNS;
  const length = size * size / 4, count = rom.length / length;
  const pixels = new Uint8Array(count * size * size);
  for (let item = 0; item < count; item++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const byte = rom[item * length + (y >> 3) * 32 + columns[x >> 2] + (y & 7)];
        const bit = 3 - (x & 3);
        pixels[item * size * size + y * size + x] = (byte >> bit + 4 & 1) << 1 | byte >> bit & 1;
      }
    }
  }
  return pixels;
}

// The reverse, for the built-in games: rows of digits as the player sees them.
export function encodeGraphic(rows, rom, item) {
  const size = rows.length, columns = size === 8 ? TILE_COLUMNS : SPRITE_COLUMNS;
  rows.forEach((row, shownY) => {
    for (let shownX = 0; shownX < size; shownX++) {
      const value = Number(row[shownX]) || 0, x = shownY, y = size - 1 - shownX;
      const at = item * size * size / 4 + (y >> 3) * 32 + columns[x >> 2] + (y & 7);
      const bit = 3 - (x & 3);
      rom[at] |= (value >> 1) << bit + 4 | (value & 1) << bit;
    }
  });
}

// Colour PROM byte (BBGGGRRR through resistors) -> canvas pixel.
export function decodePalette(prom) {
  return Uint32Array.from(prom, value => {
    const three = bits => (bits & 1) * 0x21 + (bits >> 1 & 1) * 0x47 + (bits >> 2 & 1) * 0x97;
    const blue = (value >> 6 & 1) * 0x51 + (value >> 7 & 1) * 0xae;
    return (0xff000000 | blue << 16 | three(value >> 3 & 7) << 8 | three(value & 7)) >>> 0;
  });
}

// The video RAM address of tile column 0-35 along the scan line, row 0-27.
export const TILE_ADDRESS = new Uint16Array(36 * 28);
for (let row = 0; row < 28; row++) {
  for (let column = 0; column < 36; column++) {
    const x = column - 2, y = row + 2;
    TILE_ADDRESS[row * 36 + column] = x & 0x20 ? y + ((x & 0x1f) << 5) : x + (y << 5);
  }
}

// lookup: 4 colours per colour number; `clear` is the lookup value left out (-1: none).
export function drawTiles(out, tiles, codes, colors, codeMask, colorMask, lookup, palette, bank, clear) {
  for (let row = 0; row < 28; row++) {
    for (let column = 0; column < 36; column++) {
      const address = TILE_ADDRESS[row * 36 + column];
      const from = (codes[address] & codeMask) * 64, color = (colors[address] & colorMask) * 4;
      for (let y = 0; y < 8; y++) {
        const shownX = SCREEN_WIDTH - 1 - (row * 8 + y);
        for (let x = 0; x < 8; x++) {
          const pen = lookup[color + tiles[from + y * 8 + x]] & 15;
          if (pen !== clear) out[(column * 8 + x) * SCREEN_WIDTH + shownX] = palette[bank + pen];
        }
      }
    }
  }
}

// One 16x16 sprite at scan position (left, top), inside [minX, maxX).
export function drawSprite(out, sprites, code, color, lookup, palette, clear, left, top, flipX, flipY, minX, maxX) {
  const from = code * 256;
  for (let y = 0; y < 16; y++) {
    const line = top + y;
    if (line < 0 || line >= SCREEN_WIDTH) continue;
    for (let x = 0; x < 16; x++) {
      const at = left + x;
      if (at < minX || at >= maxX) continue;
      const pen = lookup[color * 4 + sprites[from + (flipY ? 15 - y : y) * 16 + (flipX ? 15 - x : x)]] & 15;
      if (pen !== clear) out[at * SCREEN_WIDTH + SCREEN_WIDTH - 1 - line] = palette[pen];
    }
  }
}
