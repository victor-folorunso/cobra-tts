import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import * as FS from 'expo-file-system/legacy';

import { CobraVoice } from '../../modules/cobra-voice';
import { errorText, log } from '@/lib/log';
import { MODEL, SPEAKER, modelDir } from '@/lib/models';
import type { SpeechEngine, VoiceStatus } from '@/lib/speech';

const CACHE_DIR = `${FS.cacheDirectory}cobra-audio/`;
/** Finished sentences kept in memory (their WAVs stay on disk either way). */
const MAX_DONE = 40;
/** Bump when the voice's settings change, so older WAVs are not replayed. */
const VOICE_VERSION = 'v6';

type Stats = { audioMs: number; computeMs: number };
export const voiceStats = { last: null as Stats | null, listeners: new Set<(s: Stats) => void>() };

type Job = {
  text: string;
  promise: Promise<string>;
  resolve: (uri: string) => void;
  reject: (e: unknown) => void;
  state: 'queued' | 'running' | 'done';
};

/**
 * Cobra's voice: Qwen3-TTS on the phone, one standard voice. Each sentence becomes a
 * WAV file. Sentences are made one at a time (the native side can only do one): the
 * sentence being waited for always goes first, then the ones `prepare` asked for, in
 * reading order, so playback rarely has to wait.
 */
export function createNeuralEngine(): SpeechEngine & { prepare(texts: string[]): void } {
  const jobs = new Map<string, Job>();
  let urgent: string | null = null;
  let wanted: string[] = [];
  let running = false;

  let player: AudioPlayer | null = null;
  /** What the player is playing now: a sentence (with its finish callback) or the silence loop. */
  let playing: { token: number; onDone: (() => void) | null } = { token: 0, onDone: null };
  let nowPlaying = 'Cobra';
  let lockScreenSet = false;
  let playToken = 0;
  let loaded: Promise<unknown> | null = null;
  let isLoaded = false;
  let modeSet = false;
  let status: VoiceStatus = 'idle';
  const statusListeners = new Set<(s: VoiceStatus) => void>();
  const setStatus = (s: VoiceStatus) => {
    if (s === status) return;
    status = s;
    statusListeners.forEach((l) => l(s));
  };

  const ensureLoaded = () => {
    if (!CobraVoice) throw new Error('The Cobra voice needs the iPhone app.');
    if (!loaded) {
      loaded = CobraVoice.load(modelDir(MODEL));
      loaded.then(
        () => (isLoaded = true),
        (e) => {
          log(`load failed: ${errorText(e)}`);
          loaded = null; // let the next attempt try again
        },
      );
    }
    return loaded;
  };

  const key = (text: string) => `${MODEL.id}|${SPEAKER}|${VOICE_VERSION}|${text}`;
  const short = (text: string) => JSON.stringify(text.length > 40 ? `${text.slice(0, 40)}…` : text);

  function job(text: string): Job {
    const k = key(text);
    const found = jobs.get(k);
    if (found) return found;
    let resolve!: (uri: string) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<string>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    promise.catch(() => {}); // a prepared sentence nobody plays must not warn
    const j: Job = { text, promise, resolve, reject, state: 'queued' };
    jobs.set(k, j);
    return j;
  }

  async function make(text: string) {
    await ensureLoaded();
    await FS.makeDirectoryAsync(CACHE_DIR, { intermediates: true }).catch(() => {});
    const out = `${CACHE_DIR}${hash(key(text))}.wav`;
    const info = await FS.getInfoAsync(out);
    if (info.exists) return out;
    const stats = await CobraVoice!.synthesize(text, SPEAKER, null, out);
    voiceStats.last = stats;
    voiceStats.listeners.forEach((l) => l(stats));
    return out;
  }

  function pump() {
    if (running) return;
    const order = [urgent, ...wanted].filter((t): t is string => t !== null);
    const next = order.map((t) => jobs.get(key(t))).find((j) => j?.state === 'queued');
    if (!next) return;
    running = true;
    next.state = 'running';
    make(next.text)
      .then(
        (uri) => {
          next.state = 'done';
          next.resolve(uri);
        },
        (e) => {
          jobs.delete(key(next.text)); // so a later try makes it again
          next.reject(e);
        },
      )
      .finally(() => {
        running = false;
        trim();
        pump();
      });
  }

  /** Forget finished sentences beyond MAX_DONE (oldest first) and queued ones no longer wanted. */
  function trim() {
    const keep = new Set([urgent, ...wanted].filter((t): t is string => t !== null).map(key));
    for (const [k, j] of jobs) {
      if (j.state === 'queued' && !keep.has(k)) {
        jobs.delete(k);
        j.reject(new Error('no longer needed'));
      }
    }
    let done = [...jobs].filter(([, j]) => j.state === 'done').length;
    for (const [k, j] of jobs) {
      if (done <= MAX_DONE) break;
      if (j.state === 'done' && !keep.has(k)) {
        jobs.delete(k);
        done--;
      }
    }
  }

  /**
   * One player for the whole session (so the lock screen keeps one "now playing" entry).
   * While a sentence is still being made it plays silence: iOS keeps an app running in the
   * background only while it plays audio, so this lets Cobra keep making sentences when the
   * phone is locked or Cobra is minimized.
   */
  function play(uri: string, loop: boolean, token: number, rate: number, onDone: (() => void) | null) {
    playing = { token, onDone };
    if (!player) {
      player = createAudioPlayer({ uri });
      player.addListener('playbackStatusUpdate', (st) => {
        if (!st.didJustFinish) return;
        const { token: t, onDone: done } = playing;
        if (done && t === playToken) {
          playing = { token: t, onDone: null };
          done();
        }
      });
    } else {
      player.replace({ uri });
    }
    player.loop = loop;
    player.setPlaybackRate(loop ? 1 : rate, 'high');
    player.play();
    if (!lockScreenSet) {
      lockScreenSet = true;
      try {
        player.setActiveForLockScreen(true, { title: nowPlaying, artist: 'Cobra' }, { showSeekForward: false, showSeekBackward: false });
      } catch (e) {
        log(`lock screen controls unavailable: ${errorText(e)}`);
      }
    }
  }

  return {
    id: `neural:${MODEL.id}`,
    setNowPlaying(title) {
      nowPlaying = title;
      if (lockScreenSet) player?.updateLockScreenMetadata({ title, artist: 'Cobra' });
    },
    async reset() {
      log('reset: clearing queued sentences, saved audio and the loaded voice');
      playToken++;
      urgent = null;
      wanted = [];
      for (const j of jobs.values()) if (j.state === 'queued') j.reject(new Error('reset'));
      jobs.clear();
      player?.pause();
      setStatus('idle');
      await CobraVoice?.reset();
      loaded = null;
      isLoaded = false;
      await FS.deleteAsync(CACHE_DIR, { idempotent: true }).catch(() => {});
    },
    name: MODEL.name,
    prepare(texts) {
      wanted = texts;
      for (const t of texts) job(t);
      trim();
      const queued = texts.filter((t) => jobs.get(key(t))?.state === 'queued').length;
      if (queued) log(`prepare ${texts.length} ahead (${queued} still to make)`);
      pump();
    },
    onStatus(listener) {
      statusListeners.add(listener);
      listener(status);
      return () => statusListeners.delete(listener);
    },
    speak(text, { rate, onDone, onError }) {
      const my = ++playToken;
      const asked = Date.now();
      const j = job(text);
      const ready = j.state === 'done';
      urgent = text;
      pump();
      // Say what is happening unless the sentence is ready almost at once
      // (cached sentences start in a few ms; no flash of "Preparing").
      const waiting = setTimeout(async () => {
        if (my !== playToken) return;
        setStatus(isLoaded ? 'preparing' : 'loading');
        const quiet = await silence().catch(() => null);
        if (quiet && my === playToken && j.state !== 'done') play(quiet, true, my, 1, null);
        loaded?.then(() => my === playToken && status === 'loading' && setStatus('preparing'));
      }, 250);
      (async () => {
        if (!modeSet) {
          await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' });
          modeSet = true;
        }
        const uri = await j.promise;
        clearTimeout(waiting);
        if (my !== playToken) return;
        const waited = Date.now() - asked;
        log(`play ${short(text)} ${ready ? 'ready' : `after waiting ${(waited / 1000).toFixed(1)} s`}`);
        play(uri, false, my, rate, onDone);
        setStatus('speaking');
      })().catch((e) => {
        clearTimeout(waiting);
        if (my === playToken) {
          log(`sentence failed ${short(text)}: ${errorText(e)}`);
          setStatus('idle');
          onError(e);
        }
      });
    },
    stop() {
      playToken++;
      urgent = null;
      player?.pause();
      setStatus('idle');
    },
  };
}

let silenceUri: Promise<string> | null = null;
/** A one-second silent WAV (8 kHz, 8-bit), written once. */
function silence() {
  if (!silenceUri) {
    silenceUri = (async () => {
      const uri = `${FS.cacheDirectory}cobra-silence.wav`;
      const info = await FS.getInfoAsync(uri);
      if (!info.exists) {
        const rate = 8000;
        const bytes = new Uint8Array(44 + rate);
        const view = new DataView(bytes.buffer);
        const text = (at: number, t: string) => [...t].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
        text(0, 'RIFF');
        view.setUint32(4, 36 + rate, true);
        text(8, 'WAVEfmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true); // PCM
        view.setUint16(22, 1, true); // mono
        view.setUint32(24, rate, true);
        view.setUint32(28, rate, true);
        view.setUint16(32, 1, true);
        view.setUint16(34, 8, true);
        text(36, 'data');
        view.setUint32(40, rate, true);
        bytes.fill(128, 44); // 8-bit silence is the middle value
        await FS.writeAsStringAsync(uri, base64(bytes), { encoding: FS.EncodingType.Base64 });
      }
      return uri;
    })();
    silenceUri.catch(() => (silenceUri = null));
  }
  return silenceUri;
}

function base64(bytes: Uint8Array) {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += abc[(n >> 18) & 63] + abc[(n >> 12) & 63];
    out += i + 1 < bytes.length ? abc[(n >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? abc[n & 63] : '=';
  }
  return out;
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36) + s.length.toString(36);
}
