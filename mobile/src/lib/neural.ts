import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import * as FS from 'expo-file-system/legacy';

import { CobraVoice } from '../../modules/cobra-voice';
import { errorText, log } from '@/lib/log';
import { DEFAULT_MODEL, modelDir, voiceOf, type VoiceModel } from '@/lib/models';
import type { OutsideChange, Say, SpeechEngine, VoiceStatus } from '@/lib/speech';
import { voiced } from '@/lib/voiced';
import { wordAt, wordTimes, type WordTime } from '@/lib/word-times';

const CACHE_DIR = `${FS.cacheDirectory}cobra-audio/`;
/** Finished sentences kept in memory (their WAVs stay on disk either way). */
const MAX_DONE = 40;
/** Bump when the voice's settings change, so older WAVs are not replayed. */
const VOICE_VERSION = 'v9';
/** Finished sentences on disk: the oldest go once there is more than this. */
const CACHE_MB = 500;
const TRIM_EVERY = 100;
/** How often the reader checks which word is being spoken, and how far ahead it looks (seconds). */
const WORD_CHECK_MS = 60;
const WORD_LEAD = 0.04;
/** How often Cobra checks that sound really comes out, and how long a silence is allowed (ms). */
const WATCH_MS = 400;
const QUIET_MS = 900;
const FROZEN_MS = 3000;
/** Below this (seconds) a sentence that stands still never got going. */
const NOT_STARTED = 0.15;
/** Reports sent just before a stop can still arrive this long after it (ms). */
const LATE_MS = 700;

/** The word being spoken: its sentence and where it sits in it. */
export type SpokenWord = { text: string; start: number; end: number };

type Job = {
  key: string;
  model: VoiceModel;
  voice: string;
  text: string;
  after: number;
  promise: Promise<string>;
  resolve: (uri: string) => void;
  reject: (e: unknown) => void;
  state: 'queued' | 'running' | 'done';
};

/**
 * Cobra's voices, made on the phone by the model and voice last given to `use`. Each
 * sentence becomes a WAV file. Sentences are made one at a time (the native side can only
 * do one): the sentence being waited for always goes first, then the ones `prepare` asked
 * for, in reading order, so playback rarely has to wait.
 */
function createNeuralEngine() {
  let model = DEFAULT_MODEL;
  let voice = voiceOf(model).id;
  let made = 0;
  const jobs = new Map<string, Job>();
  let urgent: Say | null = null;
  let wanted: Say[] = [];
  /** The sentence an audiobook waits for. It only gets the time that reading leaves over. */
  let quiet: Job | null = null;
  let running = false;

  let player: AudioPlayer | null = null;
  /** What the player is playing now: a sentence (with its finish callback) or the silence loop. */
  let playing: { token: number; onDone: (() => void) | null } = { token: 0, onDone: null };
  /** Word times of the sentence being played. `started`: the player reports this sentence, not the one before. */
  let spoken: { text: string; times: WordTime[]; started: boolean } | null = null;
  let word: SpokenWord | null = null;
  const wordListeners = new Set<() => void>();
  const setWord = (w: SpokenWord | null) => {
    if (w === word || (w && word && w.text === word.text && w.start === word.start)) return;
    word = w;
    wordListeners.forEach((l) => l());
  };
  let nowPlaying = 'Cobra';
  let lockScreenSet = false;
  let playToken = 0;
  /** What should be sounding now, so a player that fell silent can be started again. */
  let sound: { token: number; loop: boolean; at: number; movedAt: number; tries: number; again: () => void } | null = null;
  let watcher: ReturnType<typeof setInterval> | null = null;
  /** Paused by something other than Cobra. `held` is a sentence that became ready meanwhile. */
  let outside = false;
  let held: (() => void) | null = null;
  /** When Cobra itself stopped the sound, until it starts something again. */
  let stoppedAt: number | null = null;
  const outsideListeners = new Set<(what: OutsideChange) => void>();
  let modeSet = false;
  let status: VoiceStatus = 'idle';
  const statusListeners = new Set<(s: VoiceStatus) => void>();
  const setStatus = (s: VoiceStatus) => {
    if (s === status) return;
    status = s;
    statusListeners.forEach((l) => l(s));
  };

  const isLoaded = () => !!CobraVoice?.isLoaded(modelDir(model));

  const key = (say: Say, m = model, v = voice) => `${m.id}|${v}|${VOICE_VERSION}|${say.after}|${say.text}`;
  const short = (text: string) => JSON.stringify(text.length > 40 ? `${text.slice(0, 40)}…` : text);

  function job(say: Say, m = model, v = voice): Job {
    const k = key(say, m, v);
    const found = jobs.get(k);
    if (found) return found;
    let resolve!: (uri: string) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<string>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    promise.catch(() => {}); // a prepared sentence nobody plays must not warn
    const j: Job = { key: k, model: m, voice: v, text: say.text, after: say.after, promise, resolve, reject, state: 'queued' };
    jobs.set(k, j);
    return j;
  }

  async function make(j: Job) {
    if (!CobraVoice) throw new Error('The Cobra voices need the Cobra app on a phone.');
    const out = `${CACHE_DIR}${hash(j.key)}.wav`;
    const info = await FS.getInfoAsync(out);
    if (info.exists) return out;
    await FS.makeDirectoryAsync(CACHE_DIR, { intermediates: true }).catch(() => {});
    const dir = modelDir(j.model);
    if (!CobraVoice.isLoaded(dir)) await CobraVoice.load(j.model.id, dir);
    if (status === 'loading') setStatus('preparing');
    await CobraVoice.synthesize(j.model.id, dir, j.voice, voiced(j.text, j.after > 0, j.voice), j.after, out);
    if (++made % TRIM_EVERY === 0) CobraVoice.trimAudio(CACHE_DIR, CACHE_MB).catch(() => {});
    return out;
  }

  function pump() {
    if (running) return;
    const order = [urgent, ...wanted].filter((t): t is Say => t !== null);
    const ahead = order.map((t) => jobs.get(key(t))).find((j) => j?.state === 'queued');
    // Two models do not fit in memory: while Cobra reads aloud, an audiobook made with the other one waits.
    const spare = quiet?.state === 'queued' && (status === 'idle' || quiet.model === model) ? quiet : null;
    const next = ahead ?? spare;
    if (!next) return;
    running = true;
    next.state = 'running';
    make(next)
      .then(
        (uri) => {
          next.state = 'done';
          next.resolve(uri);
        },
        (e) => {
          jobs.delete(next.key); // so a later try makes it again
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
    const keep = new Set([urgent, ...wanted].filter((t): t is Say => t !== null).map((t) => key(t)));
    if (quiet) keep.add(quiet.key);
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
  function play(uri: string, loop: boolean, token: number, rate: number, onDone: (() => void) | null, again: () => void) {
    playing = { token, onDone };
    sound = { token, loop, at: 0, movedAt: Date.now(), tries: 0, again };
    watcher ??= setInterval(watch, WATCH_MS);
    spoken = null;
    setWord(null);
    if (!player) {
      // Without keepAudioSessionActive, expo-audio turns the phone's sound off 0.1 s after each
      // sentence unless the next one already plays: a busy phone then went silent mid-book.
      player = createAudioPlayer({ uri }, { updateInterval: WORD_CHECK_MS, keepAudioSessionActive: true });
      player.addListener('playbackStatusUpdate', (st) => {
        if (!st.didJustFinish) {
          if (outside && st.playing) resumedOutside();
          if (st.playing && stoppedAt !== null && Date.now() - stoppedAt > LATE_MS) {
            // the lock screen only knows the last sentence: let the reader carry on properly
            stoppedAt = null;
            player?.pause();
            outsideListeners.forEach((l) => l('asked'));
            return;
          }
          followWord(st.currentTime);
          return;
        }
        finished();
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

  function finished() {
    const { token, onDone } = playing;
    if (!onDone || token !== playToken) return;
    playing = { token, onDone: null };
    sound = null;
    onDone();
  }

  function pausedOutside() {
    log('paused by something other than Cobra');
    outside = true;
    setStatus('idle');
    outsideListeners.forEach((l) => l('paused'));
  }

  function resumedOutside() {
    log('playing again');
    outside = false;
    if (sound) sound.movedAt = Date.now();
    setStatus(sound?.loop ? 'preparing' : 'speaking');
    outsideListeners.forEach((l) => l('resumed'));
    const next = held;
    held = null;
    next?.();
  }

  /** Forgets what should be sounding, when Cobra itself stops or starts something else. */
  function unwatch() {
    if (watcher) clearInterval(watcher);
    watcher = null;
    sound = null;
    outside = false;
    held = null;
  }

  /** Reading must never go quiet by itself: finishes, restarts or reports a player that stands still. */
  function watch() {
    if (!player || !sound || sound.token !== playToken) return;
    const now = Date.now();
    const at = player.currentTime;
    const on = player.playing;
    if (at !== sound.at) {
      sound.at = at;
      sound.movedAt = now;
      if (outside && on) resumedOutside();
      return;
    }
    const quietFor = now - sound.movedAt;
    if (outside || quietFor < (on ? FROZEN_MS : QUIET_MS)) return;
    const length = player.duration;
    if (!sound.loop && length > 0 && at >= length - 0.05) {
      log('the end of a sentence was missed');
      finished();
    } else if (!on && at > NOT_STARTED) {
      pausedOutside();
    } else if (sound.tries < 4) {
      sound.tries++;
      sound.movedAt = now;
      log(`no sound for ${quietFor} ms: starting it again`);
      player.play();
    } else sound.again();
  }

  function followWord(time: number) {
    if (!spoken) return;
    if (time < 0.5) spoken.started = true;
    if (!spoken.started) return;
    const now = spoken.times[wordAt(spoken.times, time + WORD_LEAD)];
    if (now) setWord({ text: spoken.text, start: now.start, end: now.end });
  }

  /** Gets the word times of the sentence that has just started playing. */
  async function timeWords(text: string, uri: string, token: number) {
    const heard = await CobraVoice?.pauses(uri);
    if (heard && token === playToken) spoken = { text, times: wordTimes(text, heard.seconds, heard.pauses), started: false };
  }

  function speak(say: Say, opts: Parameters<SpeechEngine['speak']>[1], secondTry = false) {
    const { text } = say;
    const { rate, onDone, onError } = opts;
    const my = ++playToken;
    unwatch();
    stoppedAt = null;
    const asked = Date.now();
    const j = job(say);
    const ready = j.state === 'done';
    urgent = say;
    pump();
    // Say what is happening unless the sentence is ready almost at once
    // (cached sentences start in a few ms; no flash of "Preparing").
    const waiting = setTimeout(async () => {
      if (my !== playToken) return;
      setStatus(isLoaded() ? 'preparing' : 'loading');
      const quiet = await silence().catch(() => null);
      // nothing to do when the silence itself does not play: the sentence follows anyway
      if (quiet && my === playToken && j.state !== 'done') play(quiet, true, my, 1, null, () => {});
    }, 250);
    (async () => {
      await startAudio();
      const uri = await j.promise;
      clearTimeout(waiting);
      if (my !== playToken) return;
      const start = () => {
        if (my !== playToken) return;
        const waited = Date.now() - asked;
        log(`play ${short(text)} ${ready ? 'ready' : `after waiting ${(waited / 1000).toFixed(1)} s`}`);
        play(uri, false, my, rate, onDone, () => {
          if (secondTry) return pausedOutside(); // the phone does not let Cobra play now, as during a call
          log(`making it again: ${short(text)}`);
          jobs.delete(j.key);
          FS.deleteAsync(uri, { idempotent: true })
            .catch(() => {})
            .then(() => my === playToken && speak(say, opts, true));
        });
        timeWords(text, uri, my).catch((e) => log(`no word times: ${errorText(e)}`));
        setStatus('speaking');
      };
      if (outside) held = start;
      else start();
    })().catch((e) => {
      clearTimeout(waiting);
      if (my === playToken) {
        log(`sentence failed ${short(text)}: ${errorText(e)}`);
        unwatch();
        setStatus('idle');
        onError(e);
      }
    });
  }

  /** Stops the sound and forgets every sentence still waiting to be made. */
  function halt() {
    playToken++;
    unwatch();
    urgent = null;
    wanted = [];
    spoken = null;
    setWord(null);
    player?.pause();
    stoppedAt = Date.now();
    trim();
    setStatus('idle');
    pump();
  }

  async function startAudio() {
    if (modeSet) return;
    await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' });
    modeSet = true;
  }

  return {
    id: 'cobra',
    name: 'Cobra',
    /** Reads with this model and voice from now on. */
    use(nextModel: VoiceModel, nextVoice: string) {
      if (nextModel.id === model.id && nextVoice === voice) return;
      halt();
      model = nextModel;
      voice = nextVoice;
      log(`voice: ${model.name} · ${voice}`);
    },
    /** Loads the model before it is needed, so the first sentence starts sooner. */
    async warm() {
      if (!CobraVoice) return;
      CobraVoice.trimAudio(CACHE_DIR, CACHE_MB).catch(() => {});
      CobraVoice.setSystemVoice?.(modelDir(model), voice, model.voices.map((v) => v.id));
      if (!isLoaded()) await CobraVoice.load(model.id, modelDir(model));
    },
    setNowPlaying(title: string) {
      nowPlaying = title;
      if (lockScreenSet) player?.updateLockScreenMetadata({ title, artist: 'Cobra' });
    },
    async reset() {
      log('reset: clearing queued sentences, saved audio and the loaded voice');
      playToken++;
      unwatch();
      urgent = null;
      wanted = [];
      for (const j of jobs.values()) if (j.state === 'queued') j.reject(new Error('reset'));
      jobs.clear();
      quiet = null;
      spoken = null;
      setWord(null);
      player?.pause();
      stoppedAt = Date.now();
      setStatus('idle');
      await CobraVoice?.reset();
      await FS.deleteAsync(CACHE_DIR, { idempotent: true }).catch(() => {});
    },
    prepare(next: Say[]) {
      wanted = next;
      for (const s of next) job(s);
      trim();
      const queued = next.filter((s) => jobs.get(key(s))?.state === 'queued').length;
      if (queued) log(`prepare ${next.length} ahead (${queued} still to make)`);
      pump();
    },
    /** The word being spoken, and a way to hear when it changes. */
    spokenWord: () => word,
    onWord(listener: () => void) {
      wordListeners.add(listener);
      return () => {
        wordListeners.delete(listener);
      };
    },
    onStatus(listener: (s: VoiceStatus) => void) {
      statusListeners.add(listener);
      listener(status);
      return () => {
        statusListeners.delete(listener);
      };
    },
    onOutside(listener: (what: OutsideChange) => void) {
      outsideListeners.add(listener);
      return () => {
        outsideListeners.delete(listener);
      };
    },
    speak,
    stop() {
      playToken++;
      unwatch();
      urgent = null;
      spoken = null;
      setWord(null);
      player?.pause();
      stoppedAt = Date.now();
      setStatus('idle');
      pump();
    },
    /** Makes one sentence for an audiobook whenever reading leaves time for it. */
    makeQuietly(m: VoiceModel, v: string, say: Say): Promise<string> {
      quiet = job(say, m, v);
      pump();
      return quiet.promise;
    },
    dropQuiet() {
      quiet = null;
      trim();
    },
  };
}

/** One engine for the whole app: reading and trying a voice never overlap. */
export const cobraVoice = createNeuralEngine();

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
