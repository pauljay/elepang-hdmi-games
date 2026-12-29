# Elepang HDMI Games

Three original games written in Z80 assembly, with the assembler and the emulator that run them in a browser. No game ROMs of other companies are included or needed.

[한국어 설명](#한국어)

| BIT RUNNER | SIGNAL DEFENDER | SOLDER STACK |
| --- | --- | --- |
| ![BIT RUNNER](docs/images/maze.png) | ![SIGNAL DEFENDER](docs/images/shooter.png) | ![SOLDER STACK](docs/images/blocks.png) |
| Maze: a chip collects electrons while four bugs chase it. | Shooter: a ship defends the signal against waves of interference. | Puzzle: fill a row with electronic parts to close the circuit. |

## Run

You need [Node.js](https://nodejs.org) 20 or later. There is nothing to install.

```
npm start
```

Open `http://localhost:8000`, choose a game, then press **5** (coin) and **1** (start).

| Key | Action |
| --- | --- |
| Arrow keys | Move. In SOLDER STACK, up turns the part and down drops it faster. |
| Space | Fire (SIGNAL DEFENDER) |

`play.html` is a small player without sound. The emulator computes the sound too: see `audio()` in `src/mazeBoard.js` and `src/shooterBoard.js`.

## Build and test

```
npm run build
npm test
```

`npm run build` assembles the games and writes their program, graphics, colour and waveform data to `roms/`. `npm test` checks the CPU and plays all three games automatically.

## What is inside

| Path | Contents |
| --- | --- |
| `src/games/` | The games: Z80 assembly inside JavaScript files, graphics and sounds |
| `src/z80asm.js` | Two-pass Z80 assembler |
| `src/z80.js` | Z80 CPU emulator |
| `src/mazeBoard.js`, `src/shooterBoard.js` | The two emulated game boards |
| `src/arcadeVideo.js`, `src/waveSound.js` | Tiles, sprites, colours and sound |
| `verilog/` | FPGA Lab example designs for the Tang Nano 9K, with test benches |
| `docs/` | [How it works](docs/how-it-works.md) |

## Relation to Elepang

[Elepang](https://www.elepang.com) is an electronics learning site with circuit, breadboard and FPGA simulators. In its FPGA Lab, a design with an HDMI output opens a virtual screen, and these games run there. The emulator in this repository does the work of the CPU and the picture circuit.

**The Verilog alone does not run the games on a real FPGA board.** Its `z80_cpu` and `arcade_video` modules are placeholders. The HDMI part has been simulated but not tested on real hardware.

This repository contains only the games and what is needed to run them. The rest of Elepang is not open source.

## Contributing

Bug reports and pull requests are welcome. Please run `npm test` first. Send only work that you made yourself and are willing to publish under the MIT License. Do not send ROMs, graphics, sounds, names or code taken from other games or emulators.

## License and trademarks

[MIT License](LICENSE), copyright 2026 한빛마이크로 주식회사 (Elepang). You may use, change, sell and redistribute everything here. Keep the copyright and license text with copies.

The game programs, graphics and sounds were made for Elepang. The project is not affiliated with, sponsored by or approved by any commercial game or its owner. Product and company names, such as Z80 and Tang Nano, belong to their owners and are used only to describe what the code works with.

To report a rights problem, write to hanbitmicro@gmail.com.

---

## 한국어

Z80 어셈블리로 직접 만든 게임 3개와, 이를 브라우저에서 실행하는 어셈블러와 에뮬레이터입니다. 다른 회사의 게임 ROM은 들어 있지 않으며 필요하지도 않습니다.

- **BIT RUNNER** (미로): 칩이 버그 네 마리를 피해 전자를 모읍니다.
- **SIGNAL DEFENDER** (슈팅): 몰려오는 간섭 신호를 막습니다.
- **SOLDER STACK** (블록 쌓기): 전자 부품으로 한 줄을 채워 회로를 잇습니다.

### 실행하기

[Node.js](https://nodejs.org) 20 이상이 필요합니다. 따로 설치할 패키지는 없습니다.

```
npm start
```

`http://localhost:8000`을 열고 게임을 고른 뒤 **5**(동전), **1**(시작)을 누릅니다. 방향키로 움직이고 Space로 발사합니다. SOLDER STACK에서는 ↑로 돌리고 ↓로 빨리 내립니다. `play.html`은 소리가 없는 간단한 화면입니다.

### 만들기와 시험

- `npm run build`: 게임을 어셈블해 프로그램, 그림, 색, 파형 데이터를 `roms/`에 저장합니다.
- `npm test`: CPU를 검사하고 세 게임을 자동으로 플레이합니다.

파일 구성은 위의 표에, 동작 원리는 [docs/how-it-works.md](docs/how-it-works.md)에 있습니다.

### Elepang과의 관계

[Elepang](https://www.elepang.com)은 회로, 브레드보드, FPGA를 시뮬레이션하는 전자 학습 사이트입니다. FPGA Lab에서 HDMI 출력이 있는 설계를 열면 가상 화면이 나오고, 이 게임들이 그 화면에서 실행됩니다. CPU와 화면 회로의 일은 이 저장소의 에뮬레이터가 합니다.

**Verilog만 실제 FPGA 보드에 올리면 게임은 나오지 않습니다.** `z80_cpu`와 `arcade_video`는 자리만 있는 모듈입니다. HDMI 부분은 시뮬레이션만 했고 실제 보드에서는 시험하지 않았습니다.

이 저장소에는 게임과 실행에 필요한 코드만 있습니다. Elepang의 나머지 부분은 오픈소스가 아닙니다.

### 참여하기

오류 신고와 풀 리퀘스트를 환영합니다. 먼저 `npm test`를 실행해 주세요. 직접 만들었고 MIT 라이선스로 공개해도 되는 것만 보내 주세요. 다른 게임이나 에뮬레이터의 ROM, 그림, 소리, 이름, 코드는 받지 않습니다.

### 라이선스와 상표

[MIT 라이선스](LICENSE)입니다. 상업적 이용을 포함해 자유롭게 쓰고, 고치고, 배포할 수 있습니다. 복사본에는 저작권 표시와 라이선스 문구를 함께 넣어 주세요.

게임 프로그램, 그림, 소리는 Elepang을 위해 직접 만들었습니다. 어떤 상용 게임이나 그 권리자와도 제휴, 후원, 승인 관계가 없습니다. Z80, Tang Nano 등 제품과 회사의 이름은 각 권리자의 것이며, 무엇과 함께 동작하는지 설명하려고 적었습니다.

권리 침해 신고: hanbitmicro@gmail.com
