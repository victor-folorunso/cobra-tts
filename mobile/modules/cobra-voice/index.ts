import { requireOptionalNativeModule } from 'expo-modules-core';

type LoadResult = { speakers: string[]; customVoice: boolean };
type SynthResult = { audioMs: number; computeMs: number; frames: number; frameLimit: number; lowestMB: number; mlxPeakMB: number };
/** The flight record of the sentence Cobra was making when iOS closed it (older builds: no stage). */
export type SpeakCrash = {
  speaker: string;
  narration: boolean;
  chars: number;
  start: string;
  frameLimit: number;
  availableMB: number;
  at: number;
  stage?: 'starting' | 'generating' | 'decoding';
  frame?: number;
  of?: number;
  startMB?: number;
  lowestMB?: number;
  mlxActiveMB?: number;
  mlxPeakMB?: number;
  elapsedMs?: number;
};
/** Memory figures from the last sentence that finished or was stopped. */
export type SpeakStats = SpeakCrash & {
  frames: number;
  computeMs: number;
  stoppedAt?: 'generating' | 'decoding';
  /** the small-step decoder failed with this MLX message (the one-pass decoder was used) */
  decoderError?: string;
  /** the sentence failed with this MLX message */
  error?: string;
};
export type LoadReport = { stage: 'loading' | 'ready' | 'failed'; availableMB: number; mlxActiveMB: number; mlxPeakMB: number; at: number };

type CobraVoiceNative = {
  isSupported(): boolean;
  deviceMemoryMB(): number;
  availableMemoryMB(): number;
  isLoaded(): boolean;
  lastLoadReport(): LoadReport | null;
  lastSpeakCrash(): SpeakCrash | null;
  clearSpeakCrash(): void;
  lastSpeakStats(): SpeakStats | null;
  excludeFromBackup(path: string): boolean;
  /** the diagnostic log (native and JS events), for the Copy log button */
  readLog(): string;
  clearLog(): void;
  log(message: string): void;
  /** Settings > Reset: stop the sentence being made, unload the voice, forget crash records */
  reset(): Promise<void>;
  load(path: string): Promise<LoadResult>;
  unload(): Promise<void>;
  synthesize(text: string, speaker: string, instruct: string | null, outPath: string): Promise<SynthResult>;
};

/** null on web, Android (for now) and the iOS simulator. */
export const CobraVoice = requireOptionalNativeModule<CobraVoiceNative>('CobraVoice');

export function neuralAvailable() {
  try {
    return !!CobraVoice?.isSupported();
  } catch {
    return false;
  }
}
