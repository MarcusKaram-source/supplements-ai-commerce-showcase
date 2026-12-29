import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SAMPLE_RATE_HZ = 16_000;
const CHANNELS = 1;
const BITS_PER_SAMPLE = 16;
const DURATION_SECONDS = 3;
const MAX_AMPLITUDE = 0.28;

interface TonePulse {
  startSec: number;
  endSec: number;
  baseFreqHz: number;
  harmonicFreqHz: number;
}

const SPEECH_CADENCE_PULSES: readonly TonePulse[] = [
  { startSec: 0.12, endSec: 0.62, baseFreqHz: 262, harmonicFreqHz: 524 },
  { startSec: 0.78, endSec: 1.38, baseFreqHz: 311, harmonicFreqHz: 622 },
  { startSec: 1.54, endSec: 2.08, baseFreqHz: 294, harmonicFreqHz: 588 },
  { startSec: 2.24, endSec: 2.84, baseFreqHz: 349, harmonicFreqHz: 698 },
];

function envelope(timeSec: number, pulse: TonePulse): number {
  const duration = pulse.endSec - pulse.startSec;
  const elapsed = timeSec - pulse.startSec;
  if (elapsed < 0 || elapsed > duration) {
    return 0;
  }
  const fadeSec = Math.min(0.06, duration * 0.25);
  if (elapsed < fadeSec) {
    return elapsed / fadeSec;
  }
  if (elapsed > duration - fadeSec) {
    return (duration - elapsed) / fadeSec;
  }
  return 1;
}

function buildPcmWavBuffer(): Buffer {
  const totalSamples = SAMPLE_RATE_HZ * DURATION_SECONDS;
  const bytesPerSample = BITS_PER_SAMPLE / 8;
  const dataByteLength = totalSamples * CHANNELS * bytesPerSample;
  const byteRate = SAMPLE_RATE_HZ * CHANNELS * bytesPerSample;
  const blockAlign = CHANNELS * bytesPerSample;

  const buffer = Buffer.alloc(44 + dataByteLength);

  // RIFF header
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataByteLength, 4);
  buffer.write('WAVE', 8, 'ascii');

  // fmt chunk
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM linear
  buffer.writeUInt16LE(CHANNELS, 22);
  buffer.writeUInt32LE(SAMPLE_RATE_HZ, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(BITS_PER_SAMPLE, 34);

  // data chunk
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataByteLength, 40);

  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / SAMPLE_RATE_HZ;
    let sampleValue = 0;

    for (const pulse of SPEECH_CADENCE_PULSES) {
      const env = envelope(t, pulse);
      if (env > 0) {
        const fundamental = Math.sin(2 * Math.PI * pulse.baseFreqHz * t);
        const harmonic = 0.25 * Math.sin(2 * Math.PI * pulse.harmonicFreqHz * t);
        const softMod = 0.85 + 0.15 * Math.sin(2 * Math.PI * 5 * t);
        sampleValue += env * softMod * (fundamental + harmonic) * 0.8;
      }
    }

    const clamped = Math.max(-1, Math.min(1, sampleValue * MAX_AMPLITUDE));
    const int16 = Math.round(clamped * 32_767);
    buffer.writeInt16LE(int16, 44 + i * bytesPerSample);
  }

  return buffer;
}

async function main(): Promise<void> {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const assetsDir = path.join(scriptDir, 'assets');
  const wavPath = path.join(assetsDir, 'tarek-voice-note.wav');
  const oggPath = path.join(assetsDir, 'tarek-voice-note.ogg');

  await mkdir(assetsDir, { recursive: true });
  const wavBuffer = buildPcmWavBuffer();
  await writeFile(wavPath, wavBuffer);

  console.log(`Generated sample voice note: ${wavPath}`);
  console.log(
    `Format: PCM 16-bit mono | ${SAMPLE_RATE_HZ} Hz | ${DURATION_SECONDS}s | ${(wavBuffer.byteLength / 1024).toFixed(1)} KB`
  );
  console.log(
    `Tip: Drop your own recorded Egyptian Arabic voice file at ${oggPath} and it will take precedence over the generated .wav file in Scene 1.`
  );

  if (existsSync(oggPath)) {
    console.log(`Detected custom voice override: ${oggPath}`);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Failed to generate sample voice note: ${message}`);
  process.exitCode = 1;
});
