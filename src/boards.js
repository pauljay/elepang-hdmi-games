// SPDX-License-Identifier: MIT
// Copyright (c) 2026 한빛마이크로 주식회사 (Elepang)
import { createMazeBoard } from './mazeBoard.js';
import { createShooterBoard } from './shooterBoard.js';
import { mazeRoms } from './games/maze.js';
import { shooterRoms } from './games/shooter.js';
import { blockRoms } from './games/blocks.js';

// The arcade boards the virtual HDMI display can compute, by the name of the
// Verilog module that stands for them in the design.
export const ARCADE_BOARDS = {
  maze: { module: 'maze_board', title: '미로 게임 보드', game: '미로 게임 BIT RUNNER', create: createMazeBoard, roms: mazeRoms, keys: '방향키' },
  shooter: { module: 'shooter_board', title: '슈팅 게임 보드', game: '슈팅 게임 SIGNAL DEFENDER', create: createShooterBoard, roms: shooterRoms, keys: '← →, Space 발사' },
  // The same circuit as the maze game board.
  blocks: { module: 'block_board', title: '블록 게임 보드', game: '블록 쌓기 게임 SOLDER STACK', create: createMazeBoard, roms: blockRoms, keys: '← → 이동, ↑ 돌리기, ↓ 빨리 내리기' },
};
