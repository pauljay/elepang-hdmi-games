// SPDX-License-Identifier: MIT
// Copyright (c) 2026 한빛마이크로 주식회사 (Elepang)
// Z80 parts that the games for the maze game board share: addresses, the work of
// every picture (random numbers, coin, sound), text and the score. A game places
// VBLANK, FRAMES, SEED, COINBIT, CREDIT, SCORE, HIGH, EFFECT, EFFTIME and HUM in
// its work RAM and brings the sound e_coin.
export const data = bytes => { let text = ''; for (let at = 0; at < bytes.length; at += 16) text += ` DB ${bytes.slice(at, at + 16).join(',')}\n`; return text; };

export const HARDWARE = `; ---- Maze game board addresses ----
IN0     EQU 0x5000      ; joystick and coin, 0 = pressed
IN1     EQU 0x5040      ; start buttons
IRQON   EQU 0x5000
SNDON   EQU 0x5001
VOICE   EQU 0x5040      ; sound registers
SPRPOS  EQU 0x5060      ; sprite positions
SPRATT  EQU 0x4ff0      ; sprite shape and colour
VRAM    EQU 0x4000

`;

export const EVERY_FRAME = `; ---- once per picture: wait, random numbers, coin, sound ----
frame:  LD HL,VBLANK
        LD (HL),0
.wait:  HALT
        LD A,(HL)
        OR A
        JR Z,.wait
        LD HL,FRAMES
        INC (HL)
        LD A,(IN0)              ; a coin counts when the switch closes
        AND 32
        LD HL,COINBIT
        LD B,(HL)
        LD (HL),A
        CP B
        JR Z,sound
        OR A
        JR NZ,sound
        LD HL,CREDIT
        LD A,(HL)
        CP 9
        JR Z,sound
        INC (HL)
        LD HL,e_coin
        CALL play

; plays (time, pitch, volume) steps on voice 0 and a soft hum on voice 1
sound:  LD A,(EFFTIME)
        OR A
        JR Z,.hum
        DEC A
        LD (EFFTIME),A
        JR NZ,.hum
        LD HL,(EFFECT)
        CALL steps
.hum:   LD A,(HUM)
        OR A
        RET Z
        LD A,(FRAMES)
        BIT 4,A
        LD A,3
        JR Z,.low
        LD A,5
.low:   LD (VOICE+0x17),A
        RET

play:   XOR A
        LD (EFFTIME),A
steps:  LD A,(HL)               ; next step of the effect
        LD (EFFTIME),A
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
        LD (EFFECT),HL
.quiet: LD (VOICE+0x15),A
        RET

silence: LD HL,VOICE
        LD B,32
        XOR A
.next:  LD (HL),A
        INC HL
        DJNZ .next
        INC A
        LD (VOICE+5),A          ; square wave for effects
        LD A,3
        LD (VOICE+10),A         ; triangle for the hum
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

`;

export const PRINT = `right:  LD A,E                  ; one tile to the right is 32 bytes back
        SUB 32
        LD E,A
        RET NC
        DEC D
        RET

; text HL at DE in colour B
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
        CALL right
        JR print

; the two rows above and below the maze run one byte per tile
printrow: LD A,(HL)
        OR A
        RET Z
        LD (DE),A
        INC HL
        DEC DE
        JR printrow

`;

export const SCORES = `addscore: LD HL,SCORE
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
digits: LD B,3
.next:  LD A,(HL)
        RRCA
        RRCA
        RRCA
        RRCA
        CALL .digit
        LD A,(HL)
        CALL .digit
        DEC HL
        DJNZ .next
        RET
.digit: AND 15
        ADD A,48
        LD (DE),A
        DEC DE
        RET

record: LD HL,SCORE+2           ; new best score?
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
        JP scores

`;
