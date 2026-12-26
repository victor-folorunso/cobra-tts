/**
 * The interface the reader talks to. Cobra has one engine for all its on-device
 * voices (lib/neural.ts). The phone's built-in voices are deliberately not used.
 */
/** What the voice is doing right now, so the screens never show silent, still text. */
export type VoiceStatus = 'idle' | 'loading' | 'preparing' | 'speaking';

/**
 * `paused`: a call, unplugged headphones or the lock screen paused the sound. `resumed`: it goes on.
 * `asked`: play was pressed on the lock screen or headphones after a pause in Cobra.
 */
export type OutsideChange = 'paused' | 'resumed' | 'asked';

/** A sentence, and the silence (seconds) that belongs after it: longer after a title or a paragraph. */
export type Say = { text: string; after: number };

export interface SpeechEngine {
  id: string;
  name: string;
  speak(say: Say, opts: { rate: number; onDone: () => void; onError: (e: unknown) => void }): void;
  stop(): void;
  /** Sentences that come next, to be made ahead of time. */
  prepare?(next: Say[]): void;
  /** Called on every status change; returns an unsubscribe function. */
  onStatus?(listener: (s: VoiceStatus) => void): () => void;
  /** Something other than Cobra's own buttons paused or started the sound. */
  onOutside?(listener: (what: OutsideChange) => void): () => void;
  /** Title shown on the lock screen and in Control Center. */
  setNowPlaying?(title: string): void;
  /** Settings > Reset: drop everything queued, cached or loaded. */
  reset?(): Promise<void>;
}

/** Used until a Cobra voice is installed: it never speaks. */
export const silentEngine: SpeechEngine = {
  id: 'none',
  name: 'No voice yet',
  speak(_say, { onError }) {
    onError(new Error('Cobra needs its voice first.'));
  },
  stop() {},
};
