// SPDX-License-Identifier: MIT
// Copyright (c) 2026 한빛마이크로 주식회사 (Elepang)
import { assemble } from '../z80asm.js';
import { addFont, addMirrored, addTile, color, wavePatterns } from './graphics.js';
import { EVERY_FRAME, HARDWARE, PRINT, SCORES, data } from './boardProgram.js';

// "BIT RUNNER": an original maze game for the one-CPU board, written for
// Elepang so the board runs without anybody's game ROM. A chip collects the
// electrons on a circuit board while four bugs chase it.

// Left half; the right half mirrors it. '.' electron, 'o' capacitor, '#' trace.
export const HALF_MAZE = `
##############
#...#.........
#.#.#.###.#.##
#o#.#.#...#.##
#.#.#.#.#.#.##
#...#.#.....##
#.#.#.###.####
#...#.......##
#.#.#.#.###.##
#...#.#.#.....
#.#.#.#.#.####
#.#.#...#...##
#.#.#.#.###.##
#.#...#.#.....
#.#####.#.####
#.....#.....##
#####.#.###.##
#.....#.#...##
#.###.#.#.#.##
#.#...#.#.....
#.#.#.#.###.##
#...#.#.....##
#.#.#.#.###.##
#.#...#.....##
#.#####.###.##
#.........#.##
#.#.#.###.#.##
#o......#.#...
#.#.#.#.#.#.##
#...#.........
##############`.trim().split('\n');
export const MAZE = HALF_MAZE.map(row => row + [...row].reverse().join(''));

const WALL = 0x10;
const isWall = (x, y) => MAZE[y]?.[x] === '#';
// Tile of a maze cell; a wall's low bits say which neighbours it joins.
const tileAt = (x, y) => {
  if (!isWall(x, y)) return MAZE[y][x] === 'o' ? 2 : 1;
  return WALL | Number(isWall(x, y - 1)) | isWall(x + 1, y) << 1 | isWall(x, y + 1) << 2 | isWall(x - 1, y) << 3;
};
// In video RAM order: 28 columns from the right edge, 32 rows each.
const mazeBytes = [];
for (let right = 0; right < 28; right++) {
  for (let row = 0; row < 32; row++) mazeBytes.push(row >= 1 && row <= 31 ? tileAt(27 - right, row - 1) : 0);
}
const DOTS = mazeBytes.filter(tile => tile === 1 || tile === 2).length;

const SOURCE = `
${HARDWARE}; ---- work RAM ----
VBLANK  EQU 0x4c00
FRAMES  EQU 0x4c01
SEED    EQU 0x4c02
COINBIT EQU 0x4c04
CREDIT  EQU 0x4c05
SCORE   EQU 0x4c06      ; three BCD bytes, lowest first
HIGH    EQU 0x4c09
LIVES   EQU 0x4c0c
LEVEL   EQU 0x4c0d
LEFT    EQU 0x4c0e      ; electrons left, 16 bits
FEAR    EQU 0x4c10      ; frames the bugs stay afraid
EFFECT  EQU 0x4c12      ; address of the sound being played
EFFTIME EQU 0x4c14
BEST    EQU 0x4c15
PICK    EQU 0x4c16
TRY     EQU 0x4c17
WANT    EQU 0x4c18
HUM     EQU 0x4c19
DEAD    EQU 0x4c1a
ACTORS  EQU 0x4c40      ; player, then four bugs, 16 bytes each
X       EQU 0
Y       EQU 1
DIR     EQU 2           ; 0 up, 1 left, 2 down, 3 right
AFRAID  EQU 3
SLEEP   EQU 4
HOMEX   EQU 5
HOMEY   EQU 6
WILD    EQU 7           ; how often a bug turns at random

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
        LD HL,0xace1
        LD (SEED),HL
        LD A,32                 ; a coin at power-on counts as well
        LD (COINBIT),A
        LD A,1
        LD (SNDON),A
        LD (IRQON),A
        CALL silence
        EI

; ---- title screen ----
title:  CALL clear
        CALL hud
        LD HL,t_name
        LD DE,VRAM+(29-9)*32+8
        LD B,5
        CALL print
        LD HL,t_dot
        LD DE,VRAM+(29-8)*32+13
        LD B,1
        CALL print
        LD HL,t_cap
        LD DE,VRAM+(29-8)*32+15
        CALL print
        LD HL,t_by
        LD DE,VRAM+(29-4)*32+29
        LD B,2
        CALL print
        LD IX,ACTORS
        LD (IX+X),104
        LD (IX+Y),152
        LD (IX+DIR),3
        LD (IX+AFRAID),0
        CALL hidebugs
.wait:  CALL frame
        CALL drawall
        LD A,(FRAMES)
        AND 32
        LD HL,t_blank
        JR Z,.show
        LD HL,t_coin
        LD A,(CREDIT)
        OR A
        JR Z,.show
        LD HL,t_start
.show:  LD DE,VRAM+(29-8)*32+24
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
        INC A
        LD (LEVEL),A
        LD A,3
        LD (LIVES),A
newmaze: CALL clear
        CALL drawmaze
newlife: CALL placeall
        CALL hud
        LD HL,t_ready
        LD DE,VRAM+(29-11)*32+17
        LD B,4
        CALL printsafe
        LD HL,e_start
        CALL play
        LD B,100
.hold:  PUSH BC
        CALL frame
        CALL drawall
        POP BC
        DJNZ .hold
        CALL drawmazeback

; ---- one frame of the game ----
game:   CALL frame
        CALL joystick
        LD IX,ACTORS
        CALL moveplayer
        LD A,(FRAMES)
        AND 3
        CALL Z,moveplayer       ; five steps in four frames
        LD HL,(LEFT)
        LD A,H
        OR L
        JP Z,cleared
        CALL bugs
        CALL touch
        CALL drawall
        CALL blink
        LD HL,(FEAR)
        LD A,H
        OR L
        JR Z,.calm
        DEC HL
        LD (FEAR),HL
        LD A,H
        OR L
        CALL Z,calm
.calm:  LD A,(DEAD)
        OR A
        JR Z,game

; ---- caught ----
        LD HL,e_dead
        CALL play
        LD B,90
.fall:  PUSH BC
        CALL frame
        POP BC
        PUSH BC
        LD A,B
        AND 8
        LD A,0
        JR Z,.off
        LD A,8
.off:   LD (SPRATT+7),A
        POP BC
        DJNZ .fall
        LD A,(LIVES)
        DEC A
        LD (LIVES),A
        JP NZ,newlife
        CALL hud
        LD HL,t_over
        LD DE,VRAM+(29-9)*32+17
        LD B,6
        CALL printsafe
        CALL record
        LD B,150
.over:  PUSH BC
        CALL frame
        POP BC
        DJNZ .over
        JP title

cleared: LD HL,e_clear
        CALL play
        CALL hidebugs
        LD B,96
.flash: PUSH BC
        CALL frame
        POP BC
        PUSH BC
        LD A,B
        AND 16
        LD C,2
        JR Z,.tint
        LD C,1
.tint:  CALL tint
        POP BC
        DJNZ .flash
        LD A,(LEVEL)             ; 9 is the hardest
        CP 9
        ADC A,0
        LD (LEVEL),A
        JP newmaze

${EVERY_FRAME}; ---- moving on the maze ----
; HL = video address of the tile at x = D, y = E
address: LD A,D
        AND 0xf8
        LD C,A
        LD B,0
        LD HL,VRAM+0x3a1
        OR A
        SBC HL,BC
        SBC HL,BC
        SBC HL,BC
        SBC HL,BC
        LD A,E
        RRCA
        RRCA
        RRCA
        AND 31
        ADD A,L
        LD L,A
        RET NC
        INC H
        RET

; A = direction: Z when a trace blocks the way from D,E
blocked: PUSH AF
        CALL address
        POP AF
        ADD A,A
        PUSH HL
        LD C,A
        LD B,0
        LD HL,offsets
        ADD HL,BC
        LD C,(HL)
        INC HL
        LD B,(HL)
        POP HL
        ADD HL,BC
        LD A,(HL)
        AND 0xf0
        CP 0x10
        RET
offsets: DW -1,32,1,-32

aligned: LD A,(IX+X)
        OR (IX+Y)
        AND 7
        RET

advance: LD A,(IX+DIR)
        OR A
        JR NZ,.left
        DEC (IX+Y)
        RET
.left:  DEC A
        JR NZ,.down
        DEC (IX+X)
        RET
.down:  DEC A
        JR NZ,.right
        INC (IX+Y)
        RET
.right: INC (IX+X)
        RET

joystick: LD A,(IN0)
        LD B,0
        BIT 0,A
        JR Z,.set
        INC B
        BIT 1,A
        JR Z,.set
        INC B
        BIT 3,A
        JR Z,.set
        INC B
        BIT 2,A
        RET NZ
.set:   LD A,B
        LD (WANT),A
        RET

moveplayer: CALL aligned
        JR Z,.corner
        LD A,(WANT)             ; turning back is possible at any time
        XOR 2
        CP (IX+DIR)
        JR NZ,.go
        XOR 2
        LD (IX+DIR),A
        JR .go
.corner: LD D,(IX+X)
        LD E,(IX+Y)
        LD A,(WANT)
        CALL blocked
        JR Z,.ahead
        LD A,(WANT)
        LD (IX+DIR),A
.ahead: LD A,(IX+DIR)
        CALL blocked
        RET Z
.go:    CALL advance
        CALL aligned
        RET NZ
; falls through: arrived on a tile
        LD D,(IX+X)
        LD E,(IX+Y)
        CALL address
        LD A,(HL)
        OR A
        RET Z
        CP 3
        RET NC
        LD (HL),0
        PUSH AF
        LD HL,(LEFT)
        DEC HL
        LD (LEFT),HL
        POP AF
        DEC A
        JR NZ,.power
        LD DE,0x0010
        CALL addscore
        LD HL,e_dot
        JP play
.power: LD DE,0x0050
        CALL addscore
        LD HL,360
        LD (FEAR),HL
        LD HL,ACTORS+16+AFRAID
        LD DE,16
        LD B,4
.scare: LD (HL),1
        ADD HL,DE
        DJNZ .scare
        LD HL,e_power
        JP play

calm:   LD HL,ACTORS+16+AFRAID
        LD DE,16
        LD B,4
.next:  LD (HL),0
        ADD HL,DE
        DJNZ .next
        RET

bugs:   LD IX,ACTORS+16
        LD B,4
.next:  PUSH BC
        CALL bug
        LD DE,16
        ADD IX,DE
        POP BC
        DJNZ .next
        RET

bug:    LD A,(IX+SLEEP)
        OR A
        JR Z,.awake
        DEC (IX+SLEEP)
        RET
.awake: LD A,(IX+AFRAID)
        OR A
        LD A,(FRAMES)
        JR Z,.pace
        AND 1
        RET Z                   ; half speed when afraid
        JR .go
.pace:  AND 15                  ; slower on the first mazes
        LD B,A
        LD A,(LEVEL)
        ADD A,A
        CP B
        JR NC,.go
        BIT 0,B
        JR Z,.go
        LD A,B
        AND 6
        RET Z
.go:    CALL aligned
        CALL Z,choose
        JP advance

; the way that brings the bug nearest to the player (or farthest when afraid)
choose: LD A,255
        LD (BEST),A
        LD A,(IX+DIR)
        XOR 2
        LD (PICK),A
        XOR A
        LD (TRY),A
.loop:  LD A,(IX+DIR)
        XOR 2
        LD B,A
        LD A,(TRY)
        CP B
        JR Z,.next
        LD D,(IX+X)
        LD E,(IX+Y)
        CALL blocked
        JR Z,.next
        LD D,(IX+X)
        LD E,(IX+Y)
        LD A,(TRY)
        OR A
        JR NZ,.t1
        LD A,E
        SUB 8
        LD E,A
        JR .far
.t1:    DEC A
        JR NZ,.t2
        LD A,D
        SUB 8
        LD D,A
        JR .far
.t2:    DEC A
        JR NZ,.t3
        LD A,E
        ADD A,8
        LD E,A
        JR .far
.t3:    LD A,D
        ADD A,8
        LD D,A
.far:   LD A,(ACTORS+X)
        SUB D
        JR NC,.dx
        NEG
.dx:    SRL A
        LD B,A
        LD A,(ACTORS+Y)
        SUB E
        JR NC,.dy
        NEG
.dy:    SRL A
        ADD A,B
        LD B,A
        LD A,(IX+AFRAID)
        OR A
        JR Z,.brave
        LD A,B
        CPL
        LD B,A
.brave: CALL random
        CP (IX+WILD)
        JR NC,.judge
        CALL random
        SRL A
        LD B,A
.judge: LD A,(BEST)
        CP B
        JR C,.next
        JR Z,.next
        LD A,B
        LD (BEST),A
        LD A,(TRY)
        LD (PICK),A
.next:  LD A,(TRY)
        INC A
        LD (TRY),A
        CP 4
        JP NZ,.loop
        LD A,(PICK)
        LD (IX+DIR),A
        RET

; player against each bug
touch:  LD IX,ACTORS+16
        LD B,4
.next:  LD A,(ACTORS+X)
        SUB (IX+X)
        ADD A,7
        CP 15
        JR NC,.apart
        LD A,(ACTORS+Y)
        SUB (IX+Y)
        ADD A,7
        CP 15
        JR NC,.apart
        LD A,(IX+AFRAID)
        OR A
        JR NZ,.catch
        LD A,1
        LD (DEAD),A
        RET
.catch: LD A,(IX+HOMEX)
        LD (IX+X),A
        LD A,(IX+HOMEY)
        LD (IX+Y),A
        LD (IX+AFRAID),0
        LD (IX+SLEEP),120
        PUSH BC
        LD DE,0x0200
        CALL addscore
        LD HL,e_catch
        CALL play
        POP BC
.apart: LD DE,16
        ADD IX,DE
        DJNZ .next
        RET

placeall: LD HL,places
        LD DE,ACTORS
        LD BC,80
        LDIR
        XOR A
        LD (DEAD),A
        LD H,A
        LD L,A
        LD (FEAR),HL
        LD A,1
        LD (WANT),A
        LD (HUM),A
        RET
places: DB 104,216,1,0,0,0,0,0,0,0,0,0,0,0,0,0
        DB 96,72,1,0,0,96,72,10,0,0,0,0,0,0,0,0
        DB 112,72,3,0,60,112,72,60,0,0,0,0,0,0,0,0
        DB 96,104,1,0,120,96,104,110,0,0,0,0,0,0,0,0
        DB 112,104,3,0,180,112,104,160,0,0,0,0,0,0,0,0

hidebugs: LD HL,SPRPOS+8
        LD B,8
        XOR A
.next:  LD (HL),A
        INC HL
        DJNZ .next
        LD (HUM),A
        LD (VOICE+0x1a),A
        LD HL,ACTORS+16
        LD DE,16
        LD B,4
.away:  LD (HL),0xff
        ADD HL,DE
        DJNZ .away
        RET

; ---- sprites 3 to 7 ----
drawall: LD IX,ACTORS
        LD HL,SPRATT+6
        LD DE,SPRPOS+6
        LD B,5
.next:  LD A,(FRAMES)
        RRCA
        RRCA
        RRCA
        AND 1
        LD C,A
        LD A,B
        CP 5
        LD A,C
        JR Z,.shape
        ADD A,2
.shape: ADD A,A
        ADD A,A
        LD (HL),A
        INC HL
        LD A,13                 ; colours 8 to 12, 13 when afraid
        SUB B
        LD C,A
        LD A,(IX+AFRAID)
        OR A
        JR Z,.color
        LD C,13
        LD A,(FEAR+1)           ; flashes shortly before it ends
        OR A
        JR NZ,.color
        LD A,(FEAR)
        CP 100
        JR NC,.color
        BIT 3,A
        JR Z,.color
        INC C
.color: LD (HL),C
        INC HL
        LD A,(IX+X)
        INC A
        JR Z,.hidden
        LD A,243
        SUB (IX+X)
        LD (DE),A
        INC DE
        LD A,252
        SUB (IX+Y)
        LD (DE),A
        INC DE
        JR .done
.hidden: XOR A
        LD (DE),A
        INC DE
        LD (DE),A
        INC DE
.done:  PUSH DE
        LD DE,16
        ADD IX,DE
        POP DE
        DJNZ .next
        LD A,(HUM)
        ADD A,A
        LD (VOICE+0x1a),A
        RET

blink:  LD A,(FRAMES)           ; capacitors pulse
        AND 15
        RET NZ
        LD A,(FRAMES)
        AND 16
        LD A,5
        JR Z,.paint
        LD A,3
.paint: LD (0x4400+(29-1)*32+4),A
        LD (0x4400+(29-26)*32+4),A
        LD (0x4400+(29-1)*32+28),A
        LD (0x4400+(29-26)*32+28),A
        RET

; ---- screen ----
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

drawmaze: LD HL,maze
        LD DE,VRAM+0x40
        LD BC,28*32
        LDIR
        LD HL,DOTS
        LD (LEFT),HL
        LD C,2
tint:   LD HL,VRAM+0x40         ; colour C for traces, 3 for the rest
        LD DE,28*32
.next:  LD A,(HL)
        AND 0xf0
        CP 0x10
        LD A,C
        JR Z,.wall
        LD A,3
.wall:  PUSH HL
        LD B,A
        LD A,H
        ADD A,4
        LD H,A
        LD (HL),B
        POP HL
        INC HL
        DEC DE
        LD A,D
        OR E
        JR NZ,.next
        RET

; prints over the maze and keeps what was there
printsafe: PUSH HL
        PUSH DE
        LD HL,0x4c90
        LD (HL),E
        INC HL
        LD (HL),D
        INC HL
        LD C,11
.save:  LD A,(DE)
        LD (HL),A
        INC HL
        CALL right
        DEC C
        JR NZ,.save
        POP DE
        POP HL
        JR print
drawmazeback: LD HL,0x4c90
        LD E,(HL)
        INC HL
        LD D,(HL)
        INC HL
        LD C,11
.next:  LD A,(HL)
        LD (DE),A
        INC HL
        CALL right
        DEC C
        JR NZ,.next
        LD C,2
        JP tint

${PRINT}hud:    LD HL,t_score
        LD DE,VRAM+0x3c0+27
        CALL printrow
        CALL scores
        LD HL,t_level
        LD DE,VRAM+29-18
        CALL printrow
        LD A,(LEVEL)
        ADD A,48
        LD (DE),A
        LD DE,VRAM+29-2
        LD A,(LIVES)
        LD B,A
        LD C,5
.next:  LD A,B
        OR A
        LD A,32
        JR Z,.put
        DEC B
        LD A,3
.put:   LD (DE),A
        DEC DE
        DEC C
        JR NZ,.next
credits: LD HL,t_credit
        LD DE,VRAM+0x20+29-18
        CALL printrow
        LD A,(CREDIT)
        ADD A,48
        LD (DE),A
        RET

${SCORES}t_name: DB "BIT RUNNER",0
t_dot:  DB 1,"  ELECTRON 10",0
t_cap:  DB 2,"  CAPACITOR 50",0
t_by:   DB "ELEPANG ORIGINAL GAME",0
t_coin: DB "INSERT COIN",0
t_start: DB "PRESS START",0
t_blank: DB "           ",0
t_ready: DB "READY!",0
t_over: DB "GAME OVER",0
t_score: DB "SCORE        HIGH",0
t_level: DB "LEVEL ",0
t_credit: DB "CREDIT ",0
; time, pitch (two bytes), volume
e_coin: DB 4,0x40,2,12, 10,0x00,3,12, 0
e_dot:  DB 2,0x90,1,8, 2,0x20,1,6, 0
e_power: DB 4,0xc0,0,12, 4,0x20,1,12, 4,0x80,1,12, 4,0x00,2,12, 0
e_catch: DB 3,0x00,2,13, 3,0x80,2,13, 3,0x00,3,13, 6,0x00,4,13, 0
e_start: DB 10,0x06,1,10, 10,0x4a,1,10, 10,0x89,1,10, 10,0x0c,2,10, 10,0x89,1,10, 24,0x0c,2,10, 0
e_dead: DB 8,0x00,2,13, 8,0xb0,1,13, 8,0x70,1,13, 8,0x30,1,13, 8,0x00,1,13, 8,0xd0,0,13, 20,0x80,0,13, 0
e_clear: DB 8,0x06,1,11, 8,0x89,1,11, 8,0x0c,2,11, 8,0x89,1,11, 20,0x12,3,11, 0
maze:
${data(mazeBytes)}`;

const WALL_ART = joins => {
  const cells = Array.from({ length: 8 }, () => Array(8).fill('.'));
  const paint = (x0, x1, y0, y1, value) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells[y][x] = value; };
  paint(3, 4, 3, 4, '1');
  if (joins & 1) paint(3, 4, 0, 4, '1');
  if (joins & 2) paint(3, 7, 3, 4, '1');
  if (joins & 4) paint(3, 4, 3, 7, '1');
  if (joins & 8) paint(0, 4, 3, 4, '1');
  if ([0, 1, 2, 4, 8].includes(joins)) { paint(2, 5, 2, 5, '2'); paint(3, 4, 3, 4, '.'); } // a pad ends the trace
  return cells.map(row => row.join('')).join(' ');
};

function graphics() {
  const tiles = new Uint8Array(0x1000), sprites = new Uint8Array(0x1000);
  addFont(tiles);
  addTile(tiles, 1, '........ ........ ........ ...33... ...33... ........ ........ ........');
  addTile(tiles, 2, '..3333.. .333333. 33333333 33311333 33311333 33333333 .333333. ..3333..');
  addTile(tiles, 3, '.222222. 11111111 .1.11.1. 11111111 11111111 .111111. 11111111 .222222.');
  for (let joins = 0; joins < 16; joins++) addTile(tiles, WALL + joins, WALL_ART(joins));
  // The chip: legs swing between two pictures.
  addMirrored(sprites, 0, '........ ...2..2. ...2..2. ..111111 .1111111 2111.111 .11133.1 211133.1 .1111111 21111111 .1112222 21111111 .1111111 ..111111 ....2..2 ....2..2');
  addMirrored(sprites, 1, '........ ....2..2 ....2..2 ..111111 21111111 .111.111 211133.1 .11133.1 21111111 .1111111 21112222 .1111111 21111111 ..111111 ...2..2. ...2..2.');
  // The bugs.
  addMirrored(sprites, 2, '........ ..3..... ...3.... ....3111 ....1111 .3..1221 3.311221 ...11111 .3311113 3..11113 ...11113 .3311113 3...1113 3...1113 .....111 ........');
  addMirrored(sprites, 3, '........ .3...... ..3..... ...33111 ....1111 3...1221 .3311221 ...11111 33311113 ...11113 .3311113 3..11113 ....1113 ..3.1113 .3...111 ........');
  return { tiles, sprites };
}

export function mazeRoms() {
  const { bytes } = assemble(SOURCE, { define: { DOTS } });
  const palette = new Uint8Array(32);
  palette.set([0, color(7, 1, 0), color(7, 7, 3), color(7, 6, 0), color(1, 7, 3), color(1, 7, 1), color(0, 3, 0), color(7, 4, 0),
    color(4, 4, 2), color(7, 3, 3), color(0, 2, 3), color(4, 1, 3), color(2, 5, 3), color(1, 4, 1)]);
  const lookup = new Uint8Array(256);
  [[0, 0, 0, 0], [0, 2, 2, 2], [0, 13, 5, 5], [0, 7, 3, 3], [0, 3, 3, 3], [0, 4, 4, 4], [0, 1, 1, 1], [0, 7, 7, 7],
    [0, 8, 2, 4], [0, 1, 2, 7], [0, 9, 2, 1], [0, 4, 10, 12], [0, 7, 2, 3], [0, 10, 2, 12], [0, 2, 1, 1]].forEach((four, at) => lookup.set(four, at * 4));
  return { cpu: bytes, ...graphics(), palette, lookup, wave: wavePatterns() };
}
