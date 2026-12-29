export interface TranscribeAudioInput {
  audioBuffer: Buffer;
  filename: string;
  contentType: string;
  vocabularyHint?: string;
}

export interface TranscribeAudioResult {
  transcript: string;
  durationSeconds: number;
  provider: string;
}

export interface IVoiceTranscriberAdapter {
  transcribe(input: TranscribeAudioInput): Promise<TranscribeAudioResult>;
}
