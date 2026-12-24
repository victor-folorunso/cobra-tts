import { requireOptionalNativeModule } from 'expo-modules-core';

/** Which speech engine a model folder is for. */
export type EngineKind = 'kokoro' | 'phonon';

/** The sentence being made when the app was closed. Builds before 8 saved no model or heat. */
export type SpeakRecord = {
  model?: EngineKind;
  voice?: string;
  chars: number;
  start: string;
  /** Cobra was minimized or the phone locked */
  background?: boolean;
  availableMB: number;
  at: number;
};
/** A finished sentence. */
export type SpeakStats = SpeakRecord & { audioMs: number; computeMs: number; heat?: string };
export type LoadReport = { model?: EngineKind; stage: 'loading' | 'ready' | 'failed'; availableMB: number; at: number };

type CobraVoiceNative = {
  isSupported(): boolean;
  deviceMemoryMB(): number;
  availableMemoryMB(): number;
  /** is the model in this folder in memory? */
  isLoaded(path: string): boolean;
  lastLoadReport(): LoadReport | null;
  lastSpeakCrash(): SpeakRecord | null;
  clearSpeakCrash(): void;
  lastSpeakStats(): SpeakStats | null;
  excludeFromBackup(path: string): boolean;
  /** the diagnostic log (native and JS events), for the Copy log button */
  readLog(): string;
  clearLog(): void;
  log(message: string): void;
  /** Settings > Reset: drop waiting sentences, unload the voice, forget crash records */
  reset(): Promise<void>;
  /** the text of each page of a PDF; fails when it is locked with a password */
  pdfPages(path: string): Promise<string[]>;
  /** checks a downloaded model .zip and unpacks it into a folder */
  unpack(zip: string, folder: string, sha256: string): Promise<void>;
  /** loads a model ahead of time; synthesize also does it when needed */
  load(kind: EngineKind, path: string): Promise<{ voices: string[] }>;
  unload(): Promise<void>;
  /** keeps the folder of finished sentences under a size, oldest deleted first */
  trimAudio(folder: string, limitMB: number): Promise<void>;
  synthesize(kind: EngineKind, path: string, voice: string, text: string, outPath: string): Promise<SpeakStats>;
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
