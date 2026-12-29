// SPDX-License-Identifier: MIT
// Copyright (c) 2026 한빛마이크로 주식회사 (Elepang)
import { assemble } from '../z80asm.js';
import { addFont, addMirrored, addTile, color, wavePatterns } from './graphics.js';

// "SIGNAL DEFENDER": an original shooting game for the three-CPU board, written
// for Elepang. It uses the board the way it was meant to be used: the first
// Z80 runs the game, the second one draws the sprites, the third one plays the
// sound, and coins and buttons come through the 06xx bus and the 51xx chip.

const SHARED = `
IRQ1    EQU 0x6820
IRQ2    EQU 0x6821
NMI3    EQU 0x6822      ; 0 = on
RUN23   EQU 0x6823
VOICE   EQU 0x6800
BUSDATA EQU 0x7000
BUSCTRL EQU 0x7100
VRAM    EQU 0x8000
STARS   EQU 0xa000
; ---- RAM all three CPUs see ----
OBJECTS EQU 0x8800      ; 48 x (x, y, shape, colour), y = 0: hidden
VBLANK  EQU 0x8900
REQUEST EQU 0x8901      ; number of the sound to start, 0 = none
FRAMES  EQU 0x8902
SEED    EQU 0x8904
SCORE   EQU 0x8906
HIGH    EQU 0x8909
LIVES   EQU 0x890c
WAVE    EQU 0x890d
ALIVE   EQU 0x890e
SWAY    EQU 0x890f
SWAYDIR EQU 0x8910
PANEL   EQU 0x8911      ; three bytes from the 51xx: credits, player 1, player 2
OLDCRED EQU 0x8914
SHIPX   EQU 0x8915
HITTIME EQU 0x8916      ; frames since the ship was hit
DIVETIME EQU 0x8917
BUSBUF  EQU 0x8918
BOOM    EQU 0x891c      ; command for the explosion chip, 0 = none
ENEMIES EQU 0x8980      ; 32 x 8 bytes
STATE   EQU 0           ; 0 gone, 1 in line, 2 diving, 3 returning, 4+ exploding
EX      EQU 1
EY      EQU 2
PHASE   EQU 3
HOMEX   EQU 4
HOMEY   EQU 5
KIND    EQU 6
SHOTS   EQU 0x8a80      ; two of the ship, four of the enemies: x, y (0 = free), drift
`;

const MAIN = `${SHARED}
        ORG 0
        DI
        LD SP,0x8b80
        JP start

        ORG 0x38
        PUSH AF
        XOR A
        LD (IRQ1),A
        INC A
        LD (VBLANK),A
        LD (IRQ1),A
        POP AF
        EI
        RET

        ORG 0x66                ; the bus chip asks for the next byte
        EX AF,AF'
        EXX
        LDI
        JP PE,.more
        LD A,0x10
        LD (BUSCTRL),A
.more:  EXX
        EX AF,AF'
        RETN

start:  IM 1
        LD HL,0x8800
        LD DE,0x8801
        LD BC,0x300
        LD (HL),0
        LDIR
        LD HL,0xace1
        LD (SEED),HL
        XOR A
        LD (NMI3),A
        INC A
        LD (RUN23),A
        LD (IRQ1),A
        LD A,1                  ; stars: sets 0 and 3, slow
        LD (STARS+5),A
        LD (STARS+4),A
        LD (STARS+1),A
        LD (STARS+2),A
        EI
        LD HL,setup
        LD B,6
        CALL send

title:  CALL clear
        CALL scores
        LD HL,t_name
        LD DE,VRAM+(29-6)*32+7
        LD B,2
        CALL print
        LD HL,t_by
        LD DE,VRAM+(29-4)*32+29
        LD B,4
        CALL print
        CALL hideall
        LD HL,parade
        LD DE,OBJECTS
        LD BC,16
        LDIR
        LD HL,t_red
        LD DE,VRAM+(29-12)*32+13
        LD B,1
        CALL print
        LD HL,t_blue
        LD DE,VRAM+(29-12)*32+16
        CALL print
        LD HL,t_green
        LD DE,VRAM+(29-12)*32+19
        CALL print
.wait:  CALL frame
        LD A,(FRAMES)
        AND 32
        LD HL,t_blank
        JR Z,.show
        LD HL,t_coin
        LD A,(PANEL)
        OR A
        JR Z,.show
        LD HL,t_start
.show:  LD DE,VRAM+(29-8)*32+24
        LD B,3
        CALL print
        CALL credits
        LD A,(PANEL)            ; the 51xx takes a credit when start is pressed
        LD HL,OLDCRED
        LD B,(HL)
        LD (HL),A
        CP B
        JR Z,.wait
        JR C,begin
        LD A,1
        LD (REQUEST),A
        JR .wait

begin:  LD HL,0
        LD (SCORE),HL
        XOR A
        LD (SCORE+2),A
        LD (WAVE),A
        LD A,3
        LD (LIVES),A
        LD A,104
        LD (SHIPX),A
        LD A,2
        LD (REQUEST),A
newwave: CALL clear
        CALL hideall
        LD A,(WAVE)             ; 9 is the hardest
        CP 9
        ADC A,0
        LD (WAVE),A
        CALL lineup
        CALL scores
        CALL status
        LD HL,t_wave
        LD DE,VRAM+(29-10)*32+17
        LD B,2
        CALL print
        LD A,(WAVE)
        ADD A,48
        LD (DE),A
        LD B,90
.hold:  PUSH BC
        CALL frame
        CALL movesway
        CALL moveall
        CALL drawall
        POP BC
        DJNZ .hold
        LD HL,t_blank
        LD DE,VRAM+(29-10)*32+17
        LD B,2
        CALL print

game:   CALL frame
        CALL movesway
        CALL ship
        CALL flyshots
        CALL moveall
        CALL launch
        CALL hits
        CALL drawall
        LD A,(HITTIME)
        OR A
        JR Z,.alive
        INC A
        LD (HITTIME),A
        CP 100
        JR C,.alive
        XOR A
        LD (HITTIME),A
        LD A,104
        LD (SHIPX),A
        LD HL,LIVES
        DEC (HL)
        JR Z,over
        CALL status
.alive: LD A,(ALIVE)
        OR A
        JR NZ,game
        LD A,5
        LD (REQUEST),A
        LD B,60
.rest:  PUSH BC
        CALL frame
        CALL flyshots
        CALL moveall
        CALL drawall
        POP BC
        DJNZ .rest
        JP newwave

over:   CALL status
        LD HL,t_over
        LD DE,VRAM+(29-9)*32+17
        LD B,5
        CALL print
        CALL record
        LD B,160
.wait:  PUSH BC
        CALL frame
        POP BC
        DJNZ .wait
        LD HL,setup+5           ; back to counting credits
        LD B,1
        CALL send
        JP title

; ---- the 06xx bus: the chip's NMI moves one byte at a time ----
send:   LD A,B                  ; B bytes at HL to the 51xx
        EXX
        LD C,A
        LD B,0
        LD DE,BUSDATA
        EXX
        PUSH HL
        EXX
        POP HL
        EXX
        LD A,0x61
        LD (BUSCTRL),A
        JR busy
readpad: EXX                    ; three bytes from the 51xx
        LD HL,BUSDATA
        LD DE,BUSBUF
        LD BC,3
        EXX
        LD A,0x71
        LD (BUSCTRL),A
        CALL busy
        LD HL,BUSBUF
        LD DE,PANEL
        LD BC,3
        LDIR
        RET
busy:   LD A,(BUSCTRL)
        CP 0x10
        JR NZ,busy
        RET
setup:  DB 1,1,1,1,1,2          ; 1 coin 1 play in both slots, then count credits

frame:  LD HL,VBLANK
        LD (HL),0
.wait:  LD A,(HL)
        OR A
        JR Z,.wait
        LD HL,FRAMES
        INC (HL)
        CALL readpad
        LD A,(BOOM)             ; an explosion for the 54xx
        OR A
        RET Z
        EXX
        LD HL,BOOM
        LD DE,BUSDATA
        LD BC,1
        EXX
        LD A,0x68
        LD (BUSCTRL),A
        CALL busy
        XOR A
        LD (BOOM),A
        RET

random: PUSH HL
        LD HL,(SEED)
        SRL H
        RR L
        JR NC,.keep
        LD A,H
        XOR 0xb4
        LD H,A
.keep:  LD (SEED),HL
        LD A,R
        XOR L
        POP HL
        RET

; ---- the ship: 6 = left, 2 = right, bit 4 low = new shot ----
ship:   LD A,(HITTIME)
        OR A
        RET NZ
        LD A,(PANEL+1)
        AND 15
        LD HL,SHIPX
        CP 6
        JR NZ,.right
        LD A,(HL)
        CP 10
        JR C,.fire
        DEC (HL)
        DEC (HL)
        JR .fire
.right: CP 2
        JR NZ,.fire
        LD A,(HL)
        CP 199
        JR NC,.fire
        INC (HL)
        INC (HL)
.fire:  LD A,(PANEL+1)
        BIT 4,A
        RET NZ
        LD IX,SHOTS
        LD DE,4
        LD B,2
.free:  LD A,(IX+1)
        OR A
        JR Z,.shoot
        ADD IX,DE
        DJNZ .free
        RET
.shoot: LD A,(HL)
        LD (IX+0),A
        LD (IX+1),236
        LD A,3
        LD (REQUEST),A
        RET

flyshots: LD IX,SHOTS
        LD DE,4
        LD B,2
.up:    LD A,(IX+1)
        OR A
        JR Z,.none
        SUB 6
        JR NC,.fly
        XOR A
.fly:   LD (IX+1),A
.none:  ADD IX,DE
        DJNZ .up
        LD B,4
.down:  LD A,(IX+1)
        OR A
        JR Z,.idle
        ADD A,3
        JR NC,.fall
        XOR A
.fall:  LD (IX+1),A
        LD A,(FRAMES)
        AND 1
        JR Z,.idle
        LD A,(IX+0)
        ADD A,(IX+2)
        LD (IX+0),A
.idle:  ADD IX,DE
        DJNZ .down
        RET

; ---- 32 enemies in four rows of eight ----
lineup: LD IX,ENEMIES
        LD C,0
.next:  LD A,C
        AND 7
        LD D,A                  ; column * 20 + 34
        ADD A,A
        ADD A,A
        ADD A,D
        ADD A,A
        ADD A,A
        ADD A,34
        LD (IX+HOMEX),A
        LD (IX+EX),A
        LD A,C
        RRCA
        RRCA
        RRCA
        AND 3
        LD E,A                  ; row * 18 + 40
        ADD A,A
        ADD A,A
        ADD A,A
        ADD A,E
        ADD A,A
        ADD A,40
        LD (IX+HOMEY),A
        LD A,8                  ; they fly in from the top
        LD (IX+EY),A
        LD (IX+STATE),3
        LD A,E
        INC A
        SRL A
        LD (IX+KIND),A          ; rows: 0, 1, 1, 2
        LD DE,8
        ADD IX,DE
        INC C
        LD A,C
        CP 32
        JR NZ,.next
        LD (ALIVE),A
        XOR A
        LD (SWAY),A
        LD (DIVETIME),A
        LD A,1
        LD (SWAYDIR),A
        RET

movesway: LD A,(FRAMES)
        AND 3
        RET NZ
        LD A,(SWAYDIR)
        LD B,A
        LD A,(SWAY)
        ADD A,B
        LD (SWAY),A
        CP 20
        JR Z,.back
        CP 0xec
        RET NZ
.back:  LD A,B
        NEG
        LD (SWAYDIR),A
        RET

moveall: LD IX,ENEMIES
        LD B,32
.next:  PUSH BC
        LD A,(IX+STATE)
        OR A
        JR Z,.done
        CP 4
        JR NC,.burst
        CP 2
        JR Z,.dive
        LD A,(SWAY)             ; the place in line moves with the others
        ADD A,(IX+HOMEX)
        LD C,A
        LD A,(IX+STATE)
        DEC A
        JR Z,.line
        LD A,(IX+EY)
        CP (IX+HOMEY)
        JR NC,.level
        INC (IX+EY)
        LD A,(IX+EX)
        CP C
        JR Z,.done
        JR C,.toright
        DEC (IX+EX)
        JR .done
.toright: INC (IX+EX)
        JR .done
.level: LD (IX+STATE),1
.line:  LD (IX+EX),C
        LD A,(IX+HOMEY)
        LD (IX+EY),A
        JR .done
.burst: INC (IX+STATE)
        LD A,(IX+STATE)
        CP 28
        JR C,.done
        LD (IX+STATE),0
        JR .done
.dive:  CALL dive
.done:  LD DE,8
        ADD IX,DE
        POP BC
        DJNZ .next
        RET

dive:   INC (IX+PHASE)
        LD A,(IX+PHASE)
        RRCA
        RRCA
        AND 31
        LD E,A
        LD D,0
        LD HL,swing
        ADD HL,DE
        LD A,(IX+EX)
        ADD A,(HL)
        CP 212
        JR NC,.edge
        LD (IX+EX),A
.edge:  LD A,(WAVE)
        CP 3
        LD A,2
        JR C,.speed
        INC A
.speed: ADD A,(IX+EY)
        JR C,.wrap
        LD (IX+EY),A
        CP 180
        RET NC
        CALL random             ; now and then a shot
        CP 5
        RET NC
        LD IY,SHOTS+8
        LD DE,4
        LD B,4
.free:  LD A,(IY+1)
        OR A
        JR Z,.shoot
        ADD IY,DE
        DJNZ .free
        RET
.shoot: LD A,(IX+EX)
        LD (IY+0),A
        LD C,A
        LD A,(IX+EY)
        ADD A,8
        LD (IY+1),A
        LD A,(SHIPX)
        CP C
        LD A,1
        JR NC,.aim
        LD A,0xff
.aim:   LD (IY+2),A
        RET
.wrap:  LD (IX+EY),8
        LD (IX+STATE),3
        RET
swing:  DB 0,1,1,2,2,2,2,1,1,0,-1,-1,-2,-2,-2,-2,-2,-2,-2,-2,-1,-1,0,1,1,2,2,2,2,2,1,1

; sends the next enemy down
launch: LD A,(HITTIME)
        OR A
        RET NZ
        LD HL,DIVETIME
        INC (HL)
        LD A,(WAVE)
        ADD A,A
        ADD A,A
        LD B,A
        LD A,70
        SUB B
        JR C,.now
        CP 24
        JR NC,.time
.now:   LD A,24
.time:  CP (HL)
        RET NC
        LD (HL),0
        CALL random
        AND 31
        LD L,A
        LD H,0
        ADD HL,HL
        ADD HL,HL
        ADD HL,HL
        LD DE,ENEMIES
        ADD HL,DE
        LD A,(HL)
        DEC A
        RET NZ
        LD (HL),2
        INC HL
        INC HL
        INC HL
        LD (HL),0
        LD A,4
        LD (REQUEST),A
        RET

; ---- who meets whom ----
hits:   LD IX,ENEMIES
        LD B,32
.next:  PUSH BC
        LD A,(IX+STATE)
        OR A
        JR Z,.done
        CP 4
        JR NC,.done
        LD D,(IX+EX)
        LD E,(IX+EY)
        LD HL,SHOTS
        LD B,2
.shot:  LD A,(HL)
        SUB D
        ADD A,8
        CP 17
        INC HL
        JR NC,.miss
        LD A,(HL)
        OR A
        JR Z,.miss
        SUB E
        ADD A,8
        CP 17
        JR NC,.miss
        LD (HL),0
        CALL kill
        JR .done
.miss:  INC HL
        INC HL
        INC HL
        DJNZ .shot
        CALL atship
        JR NC,.done
        CALL kill
        CALL crash
.done:  LD DE,8
        ADD IX,DE
        POP BC
        DJNZ .next
        LD HL,SHOTS+8
        LD B,4
.enemy: LD D,(HL)
        INC HL
        LD E,(HL)
        LD A,E
        OR A
        JR Z,.free
        CALL atship
        JR NC,.free
        LD (HL),0
        CALL crash
.free:  INC HL
        INC HL
        INC HL
        DJNZ .enemy
        RET

; carry when D,E touches the ship and it can be hit
atship: LD A,(HITTIME)
        OR A
        RET NZ
        LD A,(SHIPX)
        SUB D
        ADD A,8
        CP 17
        RET NC
        LD A,240
        SUB E
        ADD A,8
        CP 17
        RET

crash:  LD A,1
        LD (HITTIME),A
        LD A,7
        LD (REQUEST),A
        LD A,0x10
        LD (BOOM),A
        RET

kill:   LD A,(IX+STATE)
        LD (IX+STATE),4
        LD HL,ALIVE
        DEC (HL)
        LD DE,0x0050            ; twice as much for a diving one
        CP 1
        JR Z,.points
        LD DE,0x0100
.points: LD A,6
        LD (REQUEST),A
        LD A,0x20
        LD (BOOM),A
        JP addscore

; ---- the list the second CPU turns into sprites ----
drawall: LD DE,OBJECTS
        LD A,(HITTIME)
        LD C,0
        OR A
        JR Z,.ship
        RRCA
        RRCA
        RRCA
        AND 31
        ADD A,8
        LD C,A
        CP 11
        JR C,.ship
        LD C,15                 ; nothing left to see
.ship:  LD A,(SHIPX)
        LD (DE),A
        INC DE
        LD A,240
        LD (DE),A
        INC DE
        LD A,C
        LD (DE),A
        INC DE
        XOR A
        LD (DE),A
        INC DE
        LD HL,SHOTS
        LD B,6
.shot:  LD A,(HL)
        LD (DE),A
        INC HL
        INC DE
        LD A,(HL)
        LD (DE),A
        INC HL
        INC DE
        LD A,B
        CP 5
        LD A,1
        LD C,4
        JR NC,.mine
        INC A
        INC C
.mine:  LD (DE),A
        INC DE
        LD A,C
        LD (DE),A
        INC DE
        INC HL
        INC HL
        DJNZ .shot
        LD IX,ENEMIES
        LD B,32
.enemy: LD A,(IX+EX)
        LD (DE),A
        INC DE
        LD A,(IX+STATE)
        OR A
        JR Z,.y
        LD A,(IX+EY)
.y:     LD (DE),A
        INC DE
        LD A,(IX+STATE)
        CP 4
        JR C,.whole
        SUB 4
        RRCA
        RRCA
        RRCA
        AND 3
        ADD A,8
        JR .shape
.whole: LD A,(FRAMES)
        RRCA
        RRCA
        RRCA
        RRCA
        AND 1
        LD C,A
        LD A,(IX+KIND)
        AND 1
        ADD A,A
        ADD A,C
        ADD A,4
.shape: LD (DE),A
        INC DE
        LD A,(IX+KIND)
        INC A
        LD (DE),A
        INC DE
        PUSH DE
        LD DE,8
        ADD IX,DE
        POP DE
        DJNZ .enemy
        RET

hideall: LD HL,OBJECTS
        LD DE,OBJECTS+1
        LD BC,191
        LD (HL),0
        LDIR
        LD HL,SHOTS
        LD B,24
        XOR A
.next:  LD (HL),A
        INC HL
        DJNZ .next
        LD (HITTIME),A
        RET
parade: DB 68,120,4,1, 68,144,6,2, 68,168,4,3, 104,220,0,0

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
        LD HL,t_score
        LD DE,VRAM+0x3c0+27
        CALL printrow
        JP credits

print:  LD A,(HL)
        OR A
        RET Z
        LD (DE),A
        INC HL
        PUSH DE
        LD A,D
        ADD A,4
        LD D,A
        LD A,B
        LD (DE),A
        POP DE
        LD A,E
        SUB 32
        LD E,A
        JR NC,print
        DEC D
        JR print

printrow: LD A,(HL)
        OR A
        RET Z
        LD (DE),A
        INC HL
        DEC DE
        JR printrow

status: LD DE,VRAM+29-2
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
        LD HL,t_wave
        LD DE,VRAM+29-18
        CALL printrow
        LD A,(WAVE)
        ADD A,48
        LD (DE),A
        RET

credits: LD HL,t_credit
        LD DE,VRAM+0x20+29-18
        CALL printrow
        LD HL,PANEL
        LD A,(HL)
        JR digit2

addscore: LD HL,SCORE
        LD A,(HL)
        ADD A,E
        DAA
        LD (HL),A
        INC HL
        LD A,(HL)
        ADC A,D
        DAA
        LD (HL),A
        INC HL
        LD A,(HL)
        ADC A,0
        DAA
        LD (HL),A
scores: LD HL,SCORE+2
        LD DE,VRAM+0x3e0+27
        CALL digits
        LD HL,HIGH+2
        LD DE,VRAM+0x3e0+14
digits: LD A,(HL)
        CALL digit2
        DEC HL
        LD A,(HL)
        CALL digit2
        DEC HL
        LD A,(HL)
digit2: PUSH AF
        RRCA
        RRCA
        RRCA
        RRCA
        CALL digit
        POP AF
digit:  AND 15
        ADD A,48
        LD (DE),A
        DEC DE
        RET

record: LD HL,SCORE+2
        LD DE,HIGH+2
        LD B,3
.next:  LD A,(DE)
        CP (HL)
        JR C,.copy
        RET NZ
        DEC HL
        DEC DE
        DJNZ .next
        RET
.copy:  LD HL,SCORE
        LD DE,HIGH
        LD BC,3
        LDIR
        JR scores

t_name: DB "SIGNAL DEFENDER",0
t_by:   DB "ELEPANG ORIGINAL GAME",0
t_red:  DB "50 - 100",0
t_blue: DB "50 - 100",0
t_green: DB "50 - 100",0
t_coin: DB "INSERT COIN",0
t_start: DB "PRESS START",0
t_blank: DB "           ",0
t_wave: DB "WAVE  ",0
t_over: DB "GAME OVER",0
t_score: DB "SCORE        HIGH",0
t_credit: DB "CREDIT ",0
`;

// Second CPU: every picture, the object list becomes sprite registers.
const SPRITES = `${SHARED}
        ORG 0
        DI
        LD SP,0x8b00
        IM 1
        LD A,1
        LD (IRQ2),A
        EI
idle:   HALT
        JR idle
        ORG 0x38
        PUSH AF
        XOR A
        LD (IRQ2),A
        INC A
        LD (IRQ2),A
        LD IX,OBJECTS
        LD HL,0x8b80            ; shape, colour
        LD DE,0x9380            ; position
        LD B,48
.next:  LD A,(IX+2)
        LD (HL),A
        INC HL
        LD A,(IX+3)
        LD (HL),A
        INC HL
        LD A,(IX+0)
        ADD A,17
        LD (DE),A
        INC DE
        LD C,0
        LD A,(IX+1)
        OR A
        JR NZ,.seen
        LD A,0x50               ; behind the edge of the screen
        INC C
        JR .put
.seen:  ADD A,40
        JR NC,.put
        INC C
.put:   LD (DE),A
        PUSH DE
        LD A,D
        ADD A,8                 ; 9Bxx: flags and the ninth position bit
        LD D,A
        LD A,C
        LD (DE),A
        DEC DE
        XOR A
        LD (DE),A
        POP DE
        INC DE
        PUSH DE
        LD DE,4
        ADD IX,DE
        POP DE
        DJNZ .next
        POP AF
        EI
        RET
`;

// Third CPU: an NMI twice a picture drives the sound registers.
const SOUND = `${SHARED}
POINTER EQU 0x9800
TIME    EQU 0x9802
        ORG 0
        DI
        LD SP,0x9900
        LD HL,VOICE
        LD B,32
        XOR A
clear:  LD (HL),A
        INC HL
        DJNZ clear
        LD (TIME),A
        INC A
        LD (VOICE+5),A
idle:   HALT
        JR idle
        ORG 0x66
        LD A,(REQUEST)
        OR A
        JR Z,.play
        LD E,A
        XOR A
        LD (REQUEST),A
        LD D,A
        LD HL,effects-2
        ADD HL,DE
        ADD HL,DE
        LD E,(HL)
        INC HL
        LD D,(HL)
        LD (POINTER),DE
        INC A
        LD (TIME),A
.play:  LD A,(TIME)
        OR A
        JR Z,.end
        DEC A
        LD (TIME),A
        JR NZ,.end
        LD HL,(POINTER)
        LD A,(HL)               ; time, pitch (two bytes), volume
        LD (TIME),A
        OR A
        JR Z,.quiet
        INC HL
        LD A,(HL)
        LD (VOICE+0x11),A
        RRCA
        RRCA
        RRCA
        RRCA
        LD (VOICE+0x12),A
        INC HL
        LD A,(HL)
        LD (VOICE+0x13),A
        INC HL
        LD A,(HL)
        INC HL
        LD (POINTER),HL
.quiet: LD (VOICE+0x15),A
.end:   RETN
effects: DW e_coin,e_start,e_shot,e_dive,e_clear,e_hit,e_crash
e_coin: DB 8,0x40,2,12, 20,0x00,3,12, 0
e_start: DB 16,0x06,1,11, 16,0x4a,1,11, 16,0x89,1,11, 16,0x0c,2,11, 40,0x12,3,11, 0
e_shot: DB 3,0x00,5,9, 3,0x80,4,9, 3,0x00,4,8, 3,0x80,3,7, 3,0x00,3,6, 0
e_dive: DB 6,0x00,3,7, 6,0xc0,2,7, 6,0x80,2,7, 6,0x40,2,7, 6,0x00,2,7, 6,0xc0,1,6, 6,0x80,1,5, 0
e_clear: DB 14,0x06,1,11, 14,0x89,1,11, 14,0x0c,2,11, 14,0x89,1,11, 40,0x12,3,11, 0
e_hit:  DB 4,0x80,1,13, 4,0xc0,0,13, 4,0x40,1,12, 4,0x80,0,11, 6,0x50,0,9, 0
e_crash: DB 10,0x00,1,14, 10,0x90,0,14, 10,0xc0,0,13, 10,0x60,0,13, 14,0x80,0,12, 20,0x40,0,11, 30,0x30,0,9, 0
`;

function graphics() {
  const tiles = new Uint8Array(0x1000), sprites = new Uint8Array(0x2000);
  addFont(tiles);
  addTile(tiles, 3, '...22... ...22... ..2222.. ..2332.. .223322. 22222222 2.2222.2 ...33...');
  addMirrored(sprites, 0, '.......2 .......2 ......22 ......22 ......23 .....223 .1...223 .1..2222 .1..2222 .1.22222 .2222222 22222211 2222.211 22...211 2.....33 .......3');
  addMirrored(sprites, 1, '........ ........ .......3 .......3 .......3 .......3 .......2 .......2 .......2 .......2 .......1 .......1 ........ ........ ........ ........');
  addMirrored(sprites, 2, '........ ........ ........ ........ .......1 ......12 ......12 .....123 .....123 ......12 ......12 .......1 ........ ........ ........ ........');
  // Interference: a spiky wave packet and a winged pulse, two pictures each.
  addMirrored(sprites, 4, '........ ........ 2....... 22....2. 122..222 .12.2211 .1222111 ..122131 ..122111 .1222111 .12.2211 122..222 22....2. 2....... ........ ........');
  addMirrored(sprites, 5, '........ ........ ........ ..2...2. .22..222 .12.2211 11222111 ..122131 ..122111 11222111 .12.2211 .22..222 ..2...2. ........ ........ ........');
  addMirrored(sprites, 6, '........ ........ .......1 ..2...11 .222..11 22222113 2.222133 ..222111 ...22111 ....2211 .....211 ......22 .....2.2 ....2... ........ ........');
  addMirrored(sprites, 7, '........ ........ .......1 ......11 ......11 ..222113 .2222133 22222111 22.22111 2...2211 .....211 ......22 ......22 .....2.. ........ ........');
  addMirrored(sprites, 8, '........ ........ ........ ........ ........ ......3. .....3.3 ......33 .....333 ......3. .....3.3 ........ ........ ........ ........ ........');
  addMirrored(sprites, 9, '........ ........ ....2... ......2. ...2.3.. ....3.33 ..3..333 ....3333 ...33.33 ....3.33 ..2..3.3 ....2... ......2. ...2.... ........ ........');
  addMirrored(sprites, 10, '...1.... .1....2. ........ ..2...1. 1....2.. ...1...3 .2...3.. ......2. 1..2.... .....3.2 ..1..... .2...1.. ....2... .1.....1 ...2.... ........');
  return { tiles, sprites };
}

export function shooterRoms() {
  const palette = new Uint8Array(32);
  const shades = [0, color(7, 1, 1), color(7, 7, 3), color(7, 6, 0), color(1, 6, 3), color(1, 7, 1), color(3, 3, 3), color(7, 4, 0), color(6, 2, 3), color(3, 5, 2), color(0, 2, 3)];
  palette.set(shades, 0);
  palette.set(shades, 16);
  const sets = list => { const lookup = new Uint8Array(256).fill(15); list.forEach((four, at) => lookup.set(four, at * 4)); return lookup; };
  return {
    cpu: assemble(MAIN).bytes, sub: assemble(SPRITES, { size: 0x1000 }).bytes, sub2: assemble(SOUND, { size: 0x1000 }).bytes,
    ...graphics(), palette,
    tileLookup: sets([[15, 15, 15, 15], [15, 2, 2, 7], [15, 4, 4, 4], [15, 3, 3, 3], [15, 5, 5, 5], [15, 1, 1, 1]]),
    spriteLookup: sets([[15, 1, 2, 4], [15, 1, 3, 2], [15, 10, 4, 2], [15, 8, 5, 2], [15, 7, 3, 2], [15, 1, 7, 3]]),
    wave: wavePatterns(),
  };
}
