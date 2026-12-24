import { requireOptionalNativeModule } from 'expo-modules-core';

/** Which speech engine a model folder is for. */
export type EngineKind = 'kokoro' | 'phonon';

type CobraVoiceNative = {
  isSupported(): boolean;
  /** is the model in this folder in memory? */
  isLoaded(path: string): boolean;
  excludeFromBackup(path: string): boolean;
  /** Settings > Reset: drop waiting sentences and unload the voice */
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
  synthesize(kind: EngineKind, path: string, voice: string, text: string, outPath: string): Promise<void>;
  /** how long a finished sentence is and where the voice goes quiet in it, in seconds */
  pauses(path: string): Promise<{ seconds: number; pauses: [from: number, to: number][] }>;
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
