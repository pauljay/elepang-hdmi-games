# How it works

[한국어](#동작-원리)

1. `src/games/*.js` holds the Z80 assembly of a game as text, and its graphics as rows of digits (one digit per pixel, 0 to 3).
2. `assemble()` in `src/z80asm.js` turns the text into bytes. `mazeRoms()`, `shooterRoms()` and `blockRoms()` return the program with the graphics, colours and waveforms.
3. `src/boards.js` lists the boards. `create(roms)` makes an emulated board.
4. For each picture, call `frame(pressed)`, then `render(pixels)`. `audio(samples, rate)` gives the sound of that picture.

```js
import { ARCADE_BOARDS } from '../src/boards.js';

const game = ARCADE_BOARDS.maze; // or shooter, blocks
const board = game.create(game.roms());
board.reset();
board.frame({ coin: true }); // up, down, left, right, fire, coin, start1
const picture = board.render(new Uint32Array(224 * 288));
```

| | Maze board | Shooter board |
| --- | --- | --- |
| Games | BIT RUNNER, SOLDER STACK | SIGNAL DEFENDER |
| CPUs | One Z80 at 3.072 MHz | Three Z80s sharing RAM |
| Program memory | 16 KB | 16 KB + 4 KB + 4 KB |
| Picture | 224 x 288, tiles and 8 sprites | 224 x 288, tiles, 64 sprites and stars |
| Sound | Three voices | Three voices and noise |

The emulated boards follow the general design of Z80 arcade hardware of the early 1980s: memory addresses, tile and sprite formats, and the function of the input, credit and sound chips. The emulator was written for Elepang and contains no code from other emulators. The programs, graphics and sound data come only from `src/games/`.

The Verilog in `verilog/` creates the 1280 x 720 HDMI signal. It has placeholders where the CPU and the picture circuit would be.

## 동작 원리

1. `src/games/*.js`에는 Z80 어셈블리가 글자로, 그림이 숫자 줄로 들어 있습니다. 숫자 하나가 점 하나(0~3)입니다.
2. `src/z80asm.js`의 `assemble()`이 글자를 바이트로 바꿉니다. `mazeRoms()`, `shooterRoms()`, `blockRoms()`가 프로그램과 그림, 색, 파형을 돌려줍니다.
3. `src/boards.js`에 보드 목록이 있고, `create(roms)`가 가상 보드를 만듭니다.
4. 화면 한 장마다 `frame(누른 버튼)`을 부르고 `render(점 배열)`로 그림을 받습니다. `audio(샘플 배열, 주파수)`는 그 장면의 소리입니다.

가상 보드는 1980년대 초 Z80 아케이드 하드웨어의 일반적인 구조(메모리 주소, 타일과 스프라이트 형식, 입력·동전·소리 칩의 기능)를 따릅니다. 에뮬레이터는 Elepang을 위해 직접 작성했으며 다른 에뮬레이터의 코드는 없습니다. 프로그램, 그림, 소리 데이터는 모두 `src/games/`에서 나옵니다.

`verilog/`의 코드는 1280 x 720 HDMI 신호를 만듭니다. CPU와 화면 회로는 자리만 있습니다.
