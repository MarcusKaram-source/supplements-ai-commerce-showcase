import type {
  IVoiceTranscriberAdapter,
  TranscribeAudioInput,
  TranscribeAudioResult,
} from '../interfaces/voiceTranscriber.interface.js';

const DEMO_EGYPTIAN_VOICE_TRANSCRIPT =
  'يا كابتن أنا وزني 80 كيلو وبنشف وعايز حاجة تديني باور في التمرين من غير سهر.';

export class MockVoiceTranscriberAdapter implements IVoiceTranscriberAdapter {
  private readonly simulatedDelayMs: number;

  constructor(simulatedDelayMs = 1200) {
    this.simulatedDelayMs = simulatedDelayMs;
  }

  async transcribe(_input: TranscribeAudioInput): Promise<TranscribeAudioResult> {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, this.simulatedDelayMs);
    });

    return {
      transcript: DEMO_EGYPTIAN_VOICE_TRANSCRIPT,
      durationSeconds: Number((this.simulatedDelayMs / 1000).toFixed(1)),
      provider: 'mock-egyptian-whisper',
    };
  }
}
