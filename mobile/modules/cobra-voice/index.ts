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
  /** the text of each page of a PDF and where its lines are (see lib/pdf-text.ts); fails when it is locked with a password */
  pdfPages(path: string): Promise<{ pages: string[]; lines: number[][] }>;
  /**
   * reads a page that is only a picture: its size in points, and for each line its text, its box
   * (left, right, top, bottom) and its words (first character, length, left, right, top, bottom, ...)
   */
  scanPage(path: string, page: number): Promise<{ width: number; height: number; lines: { text: string; box: number[]; words: number[] }[] }>;
  endScan(): Promise<void>;
  /** checks a downloaded model .zip and unpacks it into a folder */
  unpack(zip: string, folder: string, sha256: string): Promise<void>;
  /** loads a model ahead of time; synthesize also does it when needed */
  load(kind: EngineKind, path: string): Promise<{ voices: string[] }>;
  unload(): Promise<void>;
  /** Android: the voice other apps get when Cobra is the phone's text-to-speech engine */
  setSystemVoice?(path: string, voice: string, voices: string[]): void;
  /** keeps the folder of finished sentences under a size, oldest deleted first */
  trimAudio(folder: string, limitMB: number): Promise<void>;
  /** `after`: seconds of silence at the end of the file */
  synthesize(kind: EngineKind, path: string, voice: string, text: string, after: number, outPath: string): Promise<void>;
  /** iOS keeps Cobra working on an audiobook while other apps are open */
  beginExport(title: string, done: number, total: number): void;
  exportProgress(done: number, note: string): void;
  endExport(success: boolean): void;
  /** encodes finished sentences (with extra silence after each, in seconds) into one part of an audiobook */
  encodePart(wavs: string[], gaps: number[], out: string): Promise<void>;
  /** puts the parts together; returns the length in seconds */
  joinParts(parts: string[], out: string, title: string): Promise<number>;
  addListener(event: 'onExportStopped', listener: () => void): { remove(): void };
  /** how long a finished sentence is and where the voice goes quiet in it, in seconds */
  pauses(path: string): Promise<{ seconds: number; pauses: [from: number, to: number][] }>;
};

/** null on web. The iOS simulator has it, without voices. */
export const CobraVoice = requireOptionalNativeModule<CobraVoiceNative>('CobraVoice');

export function neuralAvailable() {
  try {
    return !!CobraVoice?.isSupported();
  } catch {
    return false;
  }
}
