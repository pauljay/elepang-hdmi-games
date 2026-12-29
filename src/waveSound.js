// SPDX-License-Identifier: MIT
// Copyright (c) 2026 한빛마이크로 주식회사 (Elepang)
// Three-voice wavetable sound generator of both boards: 32 four-bit registers,
// eight 32-step waveforms in a PROM, 20-bit phase added at 96 kHz.
const VOICES = [
  { wave: 0x05, frequency: 0x10, digits: 5, volume: 0x15 },
  { wave: 0x0a, frequency: 0x16, digits: 4, volume: 0x1a },
  { wave: 0x0f, frequency: 0x1b, digits: 4, volume: 0x1f },
];

export function createWaveSound(waveProm) {
  const registers = new Uint8Array(32);
  const phase = [0, 0, 0];
  return {
    registers,
    write(offset, value) { registers[offset & 31] = value & 15; },
    reset() { registers.fill(0); phase.fill(0); },
    // Adds the voices to `out`; full scale of one voice is about 0.22.
    mix(out, rate) {
      VOICES.forEach((voice, index) => {
        const volume = registers[voice.volume];
        let frequency = 0;
        for (let digit = 0; digit < voice.digits; digit++) frequency |= registers[voice.frequency + digit] << 4 * (digit + 5 - voice.digits);
        if (!volume || !frequency) return;
        const wave = (registers[voice.wave] & 7) * 32, step = frequency * 96000 / rate;
        for (let n = 0; n < out.length; n++) {
          phase[index] = (phase[index] + step) % 0x100000;
          out[n] += ((waveProm[wave + (phase[index] >> 15)] & 15) - 7.5) * volume / 512;
        }
      });
    },
  };
}
