// SPDX-License-Identifier: MIT
// Copyright (c) 2026 한빛마이크로 주식회사 (Elepang)
import { assemble } from '../z80asm.js';
import { encodeGraphic } from '../arcadeVideo.js';
import { addFont, addTile, color, wavePatterns } from './graphics.js';
import { EVERY_FRAME, HARDWARE, PRINT, SCORES, data } from './boardProgram.js';

// "SOLDER STACK": an original falling-block puzzle for the maze game board, written
// for Elepang. Electronic parts of one to five cells fall onto a circuit board of
// 9 x 14 cells; a full row closes a circuit and the current that runs through it
// takes the row away. Only the general idea of filling rows is common to such
// games: the parts, the board, the pictures, the colours, the points, the sounds
// and the name are its own.

// The parts as the player sees them: cells in a square box that turns clockwise.
export const PARTS = [
  { name: 'resistor', box: ['...', '###', '...'], often: 4 },
  { name: 'diode', box: ['#.', '##'], often: 4 },
  { name: 'capacitor', box: ['##', '..'], often: 3 },
  { name: 'chip', box: ['#.#', '###', '...'], often: 2 },
  { name: 'crystal', box: ['.#.', '###', '.#.'], often: 1 },
  { name: 'coil', box: ['#..', '#..', '###'], often: 1 },
  { name: 'LED', box: ['#'], often: 1 },
];
export const COLUMNS = 9, ROWS = 14;
// Work RAM: 12 bytes per row, column 0 and 10 are the walls, rows 0 and 1 lie
// above the picture and row 16 is the floor.
const STRIDE = 12, FIRST_ROW = 2, FLOOR = FIRST_ROW + ROWS;
const turn = box => box.map((_, y) => box.map((_, x) => box[box.length - 1 - x][y]).join(''));
export function partCells(kind, turns) {
  let box = PARTS[kind - 1].box;
  for (let n = 0; n < turns; n++) box = turn(box);
  return box.flatMap((row, y) => [...row].flatMap((cell, x) => (cell === '#' ? [y * STRIDE + x] : [])));
}
// Eight bytes for each part and turn: how many cells, then where they are.
const shapes = PARTS.flatMap((_, k) => [0, 1, 2, 3].flatMap(turns => {
  const cells = partCells(k + 1, turns);
  return [cells.length, ...cells, ...Array(7 - cells.length).fill(0)];
}));
const chances = PARTS.flatMap(({ often }, k) => Array(often).fill(k + 1));

// Video address of the tile at column x, row y of the 28 x 32 middle part.
const tile = (x, y) => 0x4000 + (29 - x) * 32 + y;
const words = list => list.flatMap(value => [value & 255, value >> 8]);
const cellPlaces = words(Array.from({ length: FLOOR * STRIDE }, (_, at) => {
  const row = Math.floor(at / STRIDE), column = at % STRIDE;
  return row < FIRST_ROW || column < 1 || column > COLUMNS ? 0 : tile(column * 2 - 1, (row - FIRST_ROW) * 2 + 1);
}));
const nextPlaces = words(Array.from({ length: 3 * STRIDE }, (_, at) => (at % STRIDE < 3 ? tile(21 + at % STRIDE * 2, 4 + Math.floor(at / STRIDE) * 2) : 0)));
const LIT = 8, EDGE = 0xa4;

const SOURCE = `
${HARDWARE}; ---- work RAM ----
VBLANK  EQU 0x4c00
FRAMES  EQU 0x4c01
SEED    EQU 0x4c02
COINBIT EQU 0x4c04
CREDIT  EQU 0x4c05
SCORE   EQU 0x4c06      ; three BCD bytes, lowest first
HIGH    EQU 0x4c09
LEVEL   EQU 0x4c0d
EFFECT  EQU 0x4c12      ; address of the sound being played
EFFTIME EQU 0x4c14
HUM     EQU 0x4c19
KIND    EQU 0x4c20      ; the falling part: 1 to 7
TURN    EQU 0x4c21      ; 0 to 3
PLACE   EQU 0x4c22      ; its box in the grid
NEXT    EQU 0x4c23
TIMER   EQU 0x4c24      ; frames until it falls one row
HELD    EQU 0x4c25      ; joystick of the frame before, 1 = pressed
REPEAT  EQU 0x4c26      ; frames until a held direction moves again
LANDED  EQU 0x4c27
DONE    EQU 0x4c28      ; closed rows, BCD; its hundreds are in DONE100
DONE100 EQU 0x4c32
TOGO    EQU 0x4c29      ; rows until the next level
CLOSED    EQU 0x4c2a      ; how many rows are full, then their first bytes
PLAYING EQU 0x4c30
GRID    EQU 0x4d00
FALLDOWN EQU 0x4c31     ; 1 = down has been released since this part appeared

        ORG 0
        DI
        LD SP,0x4fc0
        JP start

        ORG 0x38
        PUSH AF
        XOR A
        LD (IRQON),A
        INC A
        LD (VBLANK),A
        LD (IRQON),A
        POP AF
        EI
        RET

start:  IM 1
        LD HL,0x4c00
        LD DE,0x4c01
        LD BC,0x3a0
        LD (HL),0
        LDIR
        LD HL,0x5a3c
        LD (SEED),HL
        LD A,32                 ; a coin at power-on counts as well
        LD (COINBIT),A
        LD A,1
        LD (SNDON),A
        LD (IRQON),A
        CALL silence
        EI

; ---- title screen ----
title:  XOR A
        LD (HUM),A
        LD (PLAYING),A
        LD (VOICE+0x1a),A
        CALL clear
        CALL hud
        LD HL,t_name
        LD DE,${tile(8, 5)}
        LD B,5
        CALL print
        LD HL,t_by
        LD DE,${tile(4, 28)}
        LD B,8
        CALL print
        LD HL,t_fill
        LD DE,${tile(3, 13)}
        LD B,1
        CALL print
        LD HL,t_fill2
        LD DE,${tile(3, 15)}
        CALL print
        LD HL,t_keys
        LD DE,${tile(3, 18)}
        LD B,3
        CALL print
        LD HL,t_keys2
        LD DE,${tile(3, 20)}
        CALL print
        LD C,1                  ; one cell of every part
        LD HL,${tile(7, 8)}
.parts: PUSH HL
        CALL paint
        POP HL
        LD DE,-64
        ADD HL,DE
        INC C
        LD A,C
        CP 8
        JR NZ,.parts
.wait:  CALL frame
        CALL random
        LD A,(FRAMES)
        AND 32
        LD HL,t_blank
        JR Z,.show
        LD HL,t_coin
        LD A,(CREDIT)
        OR A
        JR Z,.show
        LD HL,t_start
.show:  LD DE,${tile(8, 24)}
        LD B,4
        CALL print
        CALL credits
        LD A,(CREDIT)
        OR A
        JR Z,.wait
        LD A,(IN1)
        BIT 5,A
        JR NZ,.wait
        LD A,(CREDIT)
        DEC A
        LD (CREDIT),A

; ---- new game ----
        LD HL,0
        LD (SCORE),HL
        XOR A
        LD (SCORE+2),A
        LD (DONE),A
        LD (DONE100),A
        LD (HELD),A
        INC A
        LD (LEVEL),A
        LD (PLAYING),A
        LD (HUM),A
        LD A,6
        LD (TOGO),A
        LD HL,walls
        LD DE,GRID
        LD BC,${(FLOOR + 1) * STRIDE}
        LDIR
        CALL clear
        CALL board
        CALL field
        CALL hud
        CALL rows
        LD HL,e_start
        CALL play
        CALL pick
        LD (NEXT),A

spawn:  LD A,(NEXT)
        LD (KIND),A
        CALL pick
        LD (NEXT),A
        CALL shownext
        XOR A
        LD (TURN),A
        LD (LANDED),A
        LD (FALLDOWN),A
        LD A,${STRIDE + 4}
        LD (PLACE),A
        CALL speed
        LD A,(PLACE)
        CALL fits
        JP NZ,over
        CALL showpart

; ---- one frame of the game ----
game:   CALL frame
        CALL mains
        CALL steer
        LD HL,TIMER
        DEC (HL)
        JR NZ,game
        CALL speed
        LD A,(PLACE)
        ADD A,${STRIDE}
        CALL fits
        JR NZ,.rest
        CALL hidepart
        LD A,(PLACE)
        ADD A,${STRIDE}
        LD (PLACE),A
        XOR A
        LD (LANDED),A
        CALL showpart
        JR game
.rest:  LD A,(LANDED)           ; a moment to push it sideways
        OR A
        JR NZ,.fix
        INC A
        LD (LANDED),A
        LD A,16
        LD (TIMER),A
        JR game
.fix:   CALL fix
        CALL full
        LD A,(CLOSED)
        OR A
        CALL NZ,close
        JP spawn

over:   CALL showpart
        XOR A
        LD (HUM),A
        LD (VOICE+0x1a),A
        LD (PLAYING),A
        LD HL,e_over
        CALL play
        LD HL,t_over
        LD DE,${tile(5, 13)}
        LD B,6
        CALL print
        LD HL,t_over2
        LD DE,${tile(5, 14)}
        CALL print
        LD HL,t_over
        LD DE,${tile(5, 15)}
        CALL print
        LD HL,t_over
        LD DE,${tile(5, 16)}
        CALL print
        CALL record
        LD B,200
.hold:  PUSH BC
        CALL frame
        POP BC
        DJNZ .hold
        JP title

; ---- the joystick ----
; B = pressed now, C = newly pressed; bits as in IN0: up, left, right, down
steer:  LD A,(IN0)
        CPL
        AND 15
        LD B,A
        LD HL,HELD
        LD A,(HL)
        CPL
        AND B
        LD C,A
        LD (HL),B
        BIT 0,C
        CALL NZ,spin
        LD A,C
        AND 6
        JR Z,.held
        LD A,14
        LD (REPEAT),A
        LD A,C
        JR .move
.held:  LD A,B
        AND 6
        JR Z,.down
        LD HL,REPEAT
        DEC (HL)
        JR NZ,.down
        LD (HL),4
        LD A,B
.move:  BIT 1,A
        LD D,-1
        JR NZ,.side
        LD D,1
.side:  LD A,(PLACE)
        ADD A,D
        LD D,A
        CALL fits
        JR NZ,.down
        CALL hidepart
        LD A,D
        LD (PLACE),A
        CALL showpart
.down:  LD HL,FALLDOWN
        BIT 3,B
        JR NZ,.fast
        LD (HL),1
        RET
.fast:  LD A,(HL)               ; held since the last part: does not count
        OR A
        RET Z
        LD A,(TIMER)
        CP 3
        RET C
        LD A,2
        LD (TIMER),A
        RET

; turns the part; next to a wall it moves over by one column if that helps
spin:   LD A,(TURN)
        LD E,A                  ; the turn before
        INC A
        AND 3
        LD D,A
        CALL hidepart
        LD A,D
        LD (TURN),A
        LD A,(PLACE)
        CALL fits
        JR Z,.turned
        LD A,(PLACE)
        INC A
        CALL fits
        JR Z,.shift
        LD A,(PLACE)
        DEC A
        CALL fits
        JR Z,.shift2
        LD A,E
        LD (TURN),A
        JP showpart
.shift: LD HL,PLACE
        INC (HL)
        JR .turned
.shift2: LD HL,PLACE
        DEC (HL)
.turned: PUSH BC
        LD HL,e_turn
        CALL play
        POP BC
        JP showpart

; ---- the falling part ----
; HL = cells of the part KIND at TURN: count, places
shape:  LD A,(KIND)
        DEC A
        ADD A,A
        ADD A,A
        LD L,A
        LD A,(TURN)
        ADD A,L
        LD L,A
        LD H,0
        ADD HL,HL
        ADD HL,HL
        ADD HL,HL
        PUSH DE
        LD DE,shapes
        ADD HL,DE
        POP DE
        RET

; A = place of the box: Z when every cell there is free. Keeps BC and DE.
fits:   PUSH BC
        PUSH DE
        LD C,A
        CALL shape
        LD B,(HL)
        LD D,GRID/256
.next:  INC HL
        LD A,(HL)
        ADD A,C
        LD E,A
        LD A,(DE)
        OR A
        JR NZ,.no
        DJNZ .next
.no:    POP DE
        POP BC
        RET

hidepart: PUSH BC
        LD C,0
        JR drawpart
showpart: PUSH BC
        LD A,(KIND)
        LD C,A
drawpart: PUSH DE
        CALL shape
        LD B,(HL)
.next:  INC HL
        PUSH HL
        LD A,(PLACE)
        ADD A,(HL)
        CALL cell
        POP HL
        DJNZ .next
        POP DE
        POP BC
        RET

shownext: LD DE,0
.wipe:  LD A,E
        LD C,9
        LD HL,nextplaces
        CALL cellin
        INC E
        LD A,E
        CP ${3 * STRIDE}
        JR NZ,.wipe
        LD A,(NEXT)
        LD C,A
        DEC A
        LD L,A
        LD H,0
        ADD HL,HL
        ADD HL,HL
        ADD HL,HL
        ADD HL,HL
        ADD HL,HL
        LD DE,shapes
        ADD HL,DE
        LD B,(HL)
.next:  INC HL
        PUSH HL
        LD A,(HL)
        LD HL,nextplaces
        CALL cellin
        POP HL
        DJNZ .next
        RET

fix:    CALL shape
        LD B,(HL)
        LD A,(KIND)
        LD C,A
        LD D,GRID/256
.next:  INC HL
        LD A,(PLACE)
        ADD A,(HL)
        LD E,A
        LD A,C
        LD (DE),A
        DJNZ .next
        LD HL,e_land
        JP play

pick:   CALL random
        AND 15
        LD L,A
        LD H,0
        LD DE,chances
        ADD HL,DE
        LD A,(HL)
        RET

speed:  LD A,(LEVEL)
        LD L,A
        LD H,0
        LD DE,speeds-1
        ADD HL,DE
        LD A,(HL)
        LD (TIMER),A
        RET
speeds: DB 46,38,31,25,20,16,13,10,8

; ---- full rows ----
full:   XOR A
        LD (CLOSED),A
        LD HL,GRID+${STRIDE + 1}
        LD C,${FLOOR - 1}
.row:   PUSH HL
        LD B,${COLUMNS}
.cell:  LD A,(HL)
        OR A
        JR Z,.gap
        INC HL
        DJNZ .cell
        POP HL
        PUSH HL
        LD B,L                  ; remember the row
        LD HL,CLOSED
        INC (HL)
        LD A,(HL)
        ADD A,L
        LD L,A
        LD (HL),B
.gap:   POP HL
        LD DE,${STRIDE}
        ADD HL,DE
        DEC C
        JR NZ,.row
        RET

; the current runs from left to right, then the rows disappear
close:  LD HL,e_close
        CALL play
        LD D,0
.column: LD HL,CLOSED
        LD B,(HL)
.row:   INC HL
        PUSH HL
        LD A,(HL)
        ADD A,D
        LD C,${LIT}
        CALL cell
        POP HL
        DJNZ .row
        PUSH DE
        CALL frame
        CALL frame
        CALL frame
        POP DE
        INC D
        LD A,D
        CP ${COLUMNS}
        JR NZ,.column
        LD HL,CLOSED
        LD B,(HL)
.take:  INC HL
        PUSH HL
        PUSH BC
        LD A,(HL)               ; first cell of the row
        LD C,A
        LD B,0
        ADD A,${STRIDE - 2}
        LD E,A
        LD D,GRID/256
        LD L,C
        LD H,D
        DEC L
        DEC L                   ; last byte of the row above
        LD A,C
        DEC A
        LD C,A
        LDDR
        LD HL,DONE
        LD A,(HL)
        ADD A,1
        DAA
        LD (HL),A
        JR NC,.below
        LD HL,DONE100
        INC (HL)
.below: LD HL,TOGO
        DEC (HL)
        JR NZ,.same
        LD (HL),6
        LD A,(LEVEL)            ; 9 is the fastest
        CP 9
        ADC A,0
        LD (LEVEL),A
.same:  POP BC
        POP HL
        DJNZ .take
        LD A,(CLOSED)             ; 40, 100 or 200 points, times the level
        LD DE,0x0040
        DEC A
        JR Z,.points
        LD DE,0x0100
        DEC A
        JR Z,.points
        LD DE,0x0200
.points: LD A,(LEVEL)
        LD B,A
.add:   PUSH BC
        PUSH DE
        CALL addscore
        POP DE
        POP BC
        DJNZ .add
        CALL field
        CALL hud
        JP rows

; ---- drawing ----
; A = place in the grid, C = what to draw. Keeps BC and DE.
cell:   LD HL,cellplaces
cellin: PUSH DE
        LD E,A
        LD D,0
        ADD HL,DE
        ADD HL,DE
        LD E,(HL)
        INC HL
        LD D,(HL)
        LD A,D
        OR A
        EX DE,HL
        POP DE
        RET Z                   ; above the picture
; C = what to draw with its top left tile at HL
paint:  PUSH BC
        PUSH DE
        LD A,C
        ADD A,A
        ADD A,A
        ADD A,0x80
        CP 0xa4                 ; 9: nothing at all
        JR C,.tiles
        LD A,32
        LD B,0
        JR .put
.tiles: LD B,1
.put:   LD DE,-33
        LD (HL),A
        INC HL
        ADD A,B
        LD (HL),A
        ADD HL,DE
        ADD A,B
        LD (HL),A
        INC HL
        ADD A,B
        LD (HL),A
        LD A,C
        ADD A,16
        LD DE,0x41f
        ADD HL,DE
        LD (HL),A
        INC HL
        LD (HL),A
        LD DE,-33
        ADD HL,DE
        LD (HL),A
        INC HL
        LD (HL),A
        POP DE
        POP BC
        RET

field:  LD DE,GRID+${FIRST_ROW * STRIDE}
.next:  LD A,(DE)
        LD C,A
        LD A,E
        CALL cell               ; the walls have no place in the picture
        INC E
        LD A,E
        CP ${FLOOR * STRIDE}
        JR NZ,.next
        RET

; the edge of the circuit board and the panel beside it
board:  LD HL,${tile(0, 1)}
        LD DE,${tile(COLUMNS * 2 + 1, 1)}
        LD B,${ROWS * 2}
.side:  LD (HL),${EDGE}
        LD A,${EDGE + 1}
        LD (DE),A
        PUSH HL
        PUSH DE
        LD A,H
        ADD A,4
        LD H,A
        LD (HL),2
        LD A,D
        ADD A,4
        LD D,A
        LD A,2
        LD (DE),A
        POP DE
        POP HL
        INC HL
        INC DE
        DJNZ .side
        LD DE,${tile(0, ROWS * 2 + 1)}
        LD HL,t_edge
        LD B,7
        CALL print
        LD HL,t_next
        LD DE,${tile(22, 2)}
        LD B,3
        CALL print
        LD HL,t_rows
        LD DE,${tile(22, 13)}
        CALL print
        LD HL,t_level
        LD DE,${tile(22, 18)}
        JP print

rows:   LD DE,${tile(22, 15)}
        LD A,(DONE100)
        CALL .digit
        LD A,(DONE)
        LD C,A
        RRCA
        RRCA
        RRCA
        RRCA
        CALL .digit
        LD A,C
        CALL .digit
        LD A,(LEVEL)
        LD DE,${tile(24, 20)}
.digit: AND 15
        ADD A,48
        LD (DE),A
        JP right

clear:  LD HL,VRAM
        LD DE,VRAM+1
        LD BC,0x3ff
        LD (HL),32
        LDIR
        LD HL,VRAM+0x400
        LD DE,VRAM+0x401
        LD BC,0x3ff
        LD (HL),1
        LDIR
        LD HL,SPRPOS
        LD B,16
        XOR A
.next:  LD (HL),A
        INC HL
        DJNZ .next
        RET

hud:    LD HL,t_score
        LD DE,VRAM+0x3c0+27
        CALL printrow
        CALL scores
credits: LD HL,t_credit
        LD DE,VRAM+0x20+29-18
        CALL printrow
        LD A,(CREDIT)
        ADD A,48
        LD (DE),A
        RET

; a quiet hum of the mains, higher when the stack is high
mains:  LD HL,GRID+${(FIRST_ROW + 5) * STRIDE + 1}
        LD B,${COLUMNS}
        XOR A
.next:  OR (HL)
        INC HL
        DJNZ .next
        LD A,2
        JR Z,.calm
        LD A,(FRAMES)
        RRCA
        RRCA
        AND 4
.calm:  LD (VOICE+0x1a),A
        RET

${EVERY_FRAME}${PRINT}${SCORES}
t_name: DB "SOLDER STACK",0
t_by:   DB "ELEPANG ORIGINAL GAME",0
t_fill: DB "FILL A ROW WITH PARTS",0
t_fill2: DB "TO CLOSE THE CIRCUIT",0
t_keys: DB "LEFT RIGHT TO MOVE",0
t_keys2: DB "UP TURNS  DOWN SPEEDS",0
t_coin: DB "INSERT COIN",0
t_start: DB "PRESS START",0
t_blank: DB "           ",0
t_over: DB "            ",0
t_over2: DB " GAME  OVER ",0
t_score: DB "SCORE        HIGH",0
t_credit: DB "CREDIT ",0
t_next: DB "NEXT",0
t_rows: DB "ROWS",0
t_level: DB "LEVEL",0
t_edge: DB ${[EDGE + 2, ...Array(COLUMNS * 2).fill(EDGE + 3), EDGE + 2, 0].join(',')}
; time, pitch (two bytes), volume
e_coin: DB 4,0x40,2,12, 10,0x00,3,12, 0
e_turn: DB 2,0x50,1,7, 2,0xa0,1,6, 0
e_land: DB 2,0x60,0,12, 3,0x38,0,10, 0
e_close: DB 3,0xc0,0,11, 3,0x00,1,11, 3,0x40,1,11, 3,0x80,1,11, 3,0xc0,1,11, 3,0x00,2,11, 3,0x60,2,11, 3,0xc0,2,11, 8,0x40,3,12, 0
e_start: DB 6,0x00,1,10, 6,0x80,1,10, 6,0x40,1,10, 12,0x00,2,10, 0
e_over: DB 10,0x00,2,12, 10,0x60,1,12, 10,0x00,1,12, 10,0xa0,0,12, 30,0x50,0,12, 0
chances:
${data(chances)}
shapes:
${data(shapes)}
cellplaces:
${data(cellPlaces)}
nextplaces:
${data(nextPlaces)}
walls:
${data(Array.from({ length: (FLOOR + 1) * STRIDE }, (_, at) => (at >= FLOOR * STRIDE || at % STRIDE < 1 || at % STRIDE > COLUMNS ? 255 : 0)))}`;

// Every cell is 16 x 16: an eight-sided part body with the sign of its kind.
const inside = (x, y, size) => Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)) < size && Math.abs(x - 7.5) + Math.abs(y - 7.5) < size * 1.6;
const round = (x, y, size) => (x - 7.5) ** 2 + (y - 7.5) ** 2 < size * size;
const SIGNS = [
  (x, y) => (round(x, y, 1.3) ? 0 : round(x, y, 2.7) ? 1 : 0),                                    // empty: a hole of the board
  x => ([4, 5].includes(x) ? 2 : [8].includes(x) ? 3 : [11].includes(x) ? 2 : 1),          // resistor: colour rings
  (x, y) => (x === 11 && y > 3 && y < 12 ? 2 : x >= 4 && x < 11 && Math.abs(y - 7.5) < (11 - x) * 0.6 ? 2 : 1), // diode
  (x, y) => ([6, 9].includes(x) && y > 3 && y < 12 ? 2 : y > 6 && y < 9 && (x < 6 || x > 9) ? 2 : 1), // capacitor
  (x, y) => (x > 4 && x < 11 && y > 2 && y < 13 ? 1 : y % 3 === 1 ? 2 : 3),                      // chip: legs
  (x, y) => (Math.abs(x - 7.5) + Math.abs(y - 7.5) < 3 ? 3 : Math.abs(x - 7.5) + Math.abs(y - 7.5) < 5 ? 2 : 1), // crystal
  (x, y) => (Math.abs(y - 7.5 - 3 * Math.sin(x * 1.05)) < 1.2 ? 2 : 1),                         // coil
  (x, y) => (round(x, y, 2.5) ? 3 : round(x, y, 4.6) ? 2 : 1),                                   // LED
  (x, y) => (round(x, y, 3.5) ? 3 : 2),                                                          // current
];

function graphics() {
  const tiles = new Uint8Array(0x1000);
  addFont(tiles);
  SIGNS.forEach((sign, kind) => {
    const rows = Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x) => (!kind || inside(x, y, 7.3) ? sign(x, y) : 0)).join(''));
    [[0, 0], [0, 8], [8, 0], [8, 8]].forEach(([x, y], part) => encodeGraphic(rows.slice(y, y + 8).map(row => row.slice(x, x + 8)), tiles, 0x80 + kind * 4 + part));
  });
  addTile(tiles, EDGE, '.....112 .....112 .....112 .....112 .....112 .....112 .....112 .....112');
  addTile(tiles, EDGE + 1, '211..... 211..... 211..... 211..... 211..... 211..... 211..... 211.....');
  addTile(tiles, EDGE + 2, '........ ........ ........ ........ ........ ........ ........ ........');
  addTile(tiles, EDGE + 3, '22222222 11111111 .333333. .333333. .333333. .333333. .333333. ........');
  return { tiles, sprites: new Uint8Array(0x1000) };
}

export function blockRoms() {
  const { bytes } = assemble(SOURCE);
  const palette = new Uint8Array(32);
  palette.set([0, color(0, 2, 0), color(7, 7, 3), color(7, 6, 0), color(1, 7, 3), color(1, 6, 1), color(6, 4, 1), color(5, 1, 0),
    color(2, 2, 1), color(7, 2, 1), color(1, 3, 3), color(4, 2, 3), color(0, 5, 3), color(5, 5, 2), color(7, 5, 2), color(3, 3, 0)]);
  const lookup = new Uint8Array(256);
  const four = (at, colors) => lookup.set(colors, at * 4);
  [[0, 0, 0, 0], [0, 2, 2, 2], [0, 1, 5, 5], [0, 3, 3, 3], [0, 4, 4, 4], [0, 14, 14, 14], [0, 9, 9, 9], [0, 1, 5, 3], [0, 5, 5, 5]].forEach((colors, at) => four(at, colors));
  // From 16 on: the empty hole, the seven parts, the current.
  [[0, 1, 1, 1], [0, 6, 7, 3], [0, 10, 2, 2], [0, 3, 15, 15], [0, 8, 13, 13], [0, 13, 12, 2], [0, 5, 2, 2], [0, 7, 9, 2], [0, 4, 4, 2], [0, 0, 0, 0]].forEach((colors, at) => four(16 + at, colors));
  return { cpu: bytes, tiles: graphics().tiles, sprites: graphics().sprites, palette, lookup, wave: wavePatterns() };
}
