import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { neuralAvailable } from '../../modules/cobra-voice';
import {
  deleteDocText,
  keepOriginalPdf,
  loadLibrary,
  newId,
  readDocText,
  saveLibrary,
  writeDocText,
  type Doc,
  type DocKind,
} from '@/lib/library';
import { HIGHLIGHT_COLORS, highlightColor, isHighlightStyle, type HighlightStyle } from '@/lib/highlight';
import { PDF_LAYOUT, rereadPdf, type Original } from '@/lib/importers';
import { errorText, log } from '@/lib/log';
import { deleteAudiobook, loadAudiobooks, pauseAudiobook } from '@/lib/audiobook';
import { DEFAULT_MODEL, MODELS, deleteRetiredModels, isDownloaded, modelById, voiceOf } from '@/lib/models';
import { cobraVoice } from '@/lib/neural';
import { silentEngine, type Say, type SpeechEngine, type VoiceStatus } from '@/lib/speech';
import { pagesFailed } from '@/lib/pages-guard';
import { cleanText, estimateMinutes, splitParagraphs, splitSentences } from '@/lib/text';
import { onWidgetAsk, showInWidget, widgetDone } from '@/lib/widget';
import { SAMPLE_TEXT, SAMPLE_TITLE, SAMPLE_VERSION } from '@/lib/sample';

export type Settings = {
  rate: number;
  /** the model that reads */
  modelId: string;
  /** the voice picked in each model */
  voices: Record<string, string>;
  /** read by turning pages instead of scrolling */
  pages: boolean;
  /** show a PDF's own pages instead of its text */
  pdfPages: boolean;
  highlight: HighlightStyle;
  highlightColor: string;
  /** the controls step aside while Cobra reads */
  autoHide: boolean;
};
const DEFAULT_SETTINGS: Settings = { rate: 1, modelId: DEFAULT_MODEL.id, voices: {}, pages: false, pdfPages: false, highlight: 'marker', highlightColor: HIGHLIGHT_COLORS[0].id, autoHide: true };
/** The settings about how reading looks; they take effect at once. */
type LookSettings = Pick<Settings, 'pages' | 'pdfPages' | 'highlight' | 'highlightColor' | 'autoHide'>;

/** Sentences are prepared through the end of the paragraph after next (at least 8, at most 20). */
const AHEAD_PARAGRAPHS = 2;
const AHEAD_MIN = 8;
const AHEAD_MAX = 20;
const SETTINGS_KEY = 'cobra.settings.v1';
const SAMPLE_VERSION_KEY = 'cobra.sample.version';

type PlayerState = {
  docs: Doc[];
  current: Doc | null;
  sentences: string[];
  /** for each sentence, the number of its paragraph */
  paragraphs: number[];
  /** for each sentence, whether it is a title */
  titles: boolean[];
  index: number;
  playing: boolean;
  settings: Settings;
  engine: SpeechEngine;
  addDoc: (title: string, kind: DocKind, raw: string, original?: Original) => Promise<Doc>;
  removeDoc: (id: string) => Promise<void>;
  open: (doc: Doc, autoplay?: boolean) => Promise<void>;
  toggle: () => void;
  pause: () => void;
  seek: (index: number) => void;
  skip: (delta: number) => void;
  setRate: (rate: number) => void;
  changeSettings: (change: Partial<LookSettings>) => void;
  /** Reads with this model and voice from now on (stops reading first). */
  chooseVoice: (modelId: string, voiceId?: string) => void;
  /** true once we know whether a Cobra voice is installed */
  voiceChecked: boolean;
  /** the selected model is downloaded */
  voiceReady: boolean;
  /** re-check installed voices (after a download or delete) */
  refreshVoice: () => Promise<boolean>;
  /** loading the model / preparing the sentence / speaking */
  voiceStatus: VoiceStatus;
  /** why reading stopped last time, if it stopped on an error */
  voiceError: string | null;
  dismissVoiceError: () => void;
  /** the pages closed Cobra last time, so it opened as scrolling text */
  pagesGaveUp: boolean;
  /** Settings > Reset: stop, drop queued and saved audio, unload the voice. Library and download stay. */
  resetVoice: () => Promise<void>;
};

const Ctx = createContext<PlayerState | null>(null);

export function PlayerProvider({ children }: { children: ReactNode }) {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [current, setCurrent] = useState<Doc | null>(null);
  const [sentences, setSentences] = useState<string[]>([]);
  const [paragraphs, setParagraphs] = useState<number[]>([]);
  const [titles, setTitles] = useState<boolean[]>([]);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [voiceChecked, setVoiceChecked] = useState(false);
  const [voiceReady, setVoiceReady] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [pagesGaveUp, setPagesGaveUp] = useState(false);
  const engine: SpeechEngine = voiceReady ? cobraVoice : silentEngine;

  // refs so the "sentence finished" callback always sees the latest state
  const live = useRef({ sentences, index, playing, settings, current, docs, paragraphs: [] as number[], after: [] as number[] });
  const engineRef = useRef(engine);
  const speakFromRef = useRef<(i: number) => void>(() => {});
  useLayoutEffect(() => {
    live.current = { ...live.current, sentences, index, playing, settings, current, docs };
    engineRef.current = engine;
  });
  const token = useRef(0);
  const opening = useRef(0);

  useEffect(() => {
    if (!engine.onStatus) return;
    return engine.onStatus(setVoiceStatus);
  }, [engine]);

  const saveSettings = useCallback((next: Settings) => {
    setSettings(next);
    live.current.settings = next;
    AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  }, []);

  /** Finds the model to read with: the chosen one, else any that is downloaded. */
  const checkVoice = useCallback(async () => {
    try {
      const chosen = modelById(live.current.settings.modelId);
      for (const m of [chosen, ...MODELS.filter((x) => x !== chosen)]) {
        if (!(await isDownloaded(m))) continue;
        const st = live.current.settings;
        if (st.modelId !== m.id) saveSettings({ ...st, modelId: m.id });
        cobraVoice.use(m, voiceOf(m, st.voices[m.id]).id);
        cobraVoice.warm().catch((e) => log(`load ahead failed: ${errorText(e)}`));
        setVoiceReady(true);
        return true;
      }
      setVoiceReady(false);
      return false;
    } catch (e) {
      log(`voice check failed: ${errorText(e)}`);
      setVoiceReady(false);
      return false;
    } finally {
      setVoiceChecked(true);
    }
  }, [saveSettings]);

  useEffect(() => {
    deleteRetiredModels().catch((e) => log(`could not delete an old model: ${errorText(e)}`));
    (async () => {
      let list = await loadLibrary();
      if (list.length === 0) {
        const id = newId();
        const text = cleanText(SAMPLE_TEXT);
        await writeDocText(id, text);
        list = [
          {
            id,
            title: SAMPLE_TITLE,
            kind: 'sample',
            addedAt: Date.now(),
            chars: text.length,
            position: 0,
            sentences: splitSentences(text).length,
          },
        ];
        await saveLibrary(list);
      }
      // Older builds' welcome text mentioned the phone's own voices: refresh it once.
      const sampleVer = Number((await AsyncStorage.getItem(SAMPLE_VERSION_KEY)) ?? '1');
      if (sampleVer < SAMPLE_VERSION) {
        const text = cleanText(SAMPLE_TEXT);
        const n = splitSentences(text).length;
        for (const d of list.filter((x) => x.kind === 'sample')) await writeDocText(d.id, text);
        list = list.map((d) => (d.kind === 'sample' ? { ...d, chars: text.length, sentences: n, position: 0 } : d));
        await saveLibrary(list);
        await AsyncStorage.setItem(SAMPLE_VERSION_KEY, String(SAMPLE_VERSION));
      }
      setDocs(list);
      const s = await AsyncStorage.getItem(SETTINGS_KEY);
      const saved: Settings = s ? { ...DEFAULT_SETTINGS, ...pick(JSON.parse(s)) } : DEFAULT_SETTINGS;
      if (neuralAvailable() && pagesFailed()) {
        log('the pages did not open last time: back to scrolling text');
        setPagesGaveUp(true);
        saveSettings({ ...saved, pages: false, pdfPages: false });
      } else {
        setSettings(saved);
        live.current.settings = saved;
      }
      await loadAudiobooks();
      await checkVoice();
    })().catch((e) => console.error('[cobra] library init failed', e));
  }, [checkVoice, saveSettings]);

  const persistPosition = useCallback(async (docId: string, position: number) => {
    const next = live.current.docs.map((d) => (d.id === docId ? { ...d, position } : d));
    setDocs(next);
    await saveLibrary(next);
  }, []);

  const speakFrom = useCallback(
    (i: number) => {
      const { sentences: list, settings: st, current: doc } = live.current;
      if (!doc || i >= list.length) {
        setPlaying(false);
        engineRef.current.stop();
        if (doc) persistPosition(doc.id, 0);
        return;
      }
      const my = ++token.current;
      setIndex(i);
      const eng = engineRef.current;
      eng.prepare?.(aheadOf(i, list, live.current.paragraphs, live.current.after));
      log(`sentence ${i + 1}/${list.length} (paragraph ${(live.current.paragraphs[i] ?? 0) + 1})`);
      eng.speak({ text: list[i], after: live.current.after[i] ?? 0 }, {
        rate: st.rate,
        onDone: () => {
          if (my !== token.current || !live.current.playing) return;
          speakFromRef.current(i + 1);
        },
        onError: (e) => {
          if (my !== token.current) return;
          log(`reading stopped at sentence ${i + 1}: ${errorText(e)}`);
          setPlaying(false);
          live.current.playing = false;
          setVoiceError(describeVoiceError(e));
        },
      });
      if (i % 5 === 0) persistPosition(doc.id, i);
    },
    [persistPosition],
  );

  useLayoutEffect(() => {
    speakFromRef.current = speakFrom;
  }, [speakFrom]);

  const stopSpeech = useCallback(() => {
    token.current++;
    engineRef.current.stop();
  }, []);

  const pause = useCallback(() => {
    log('pause');
    stopSpeech();
    setPlaying(false);
    const { current: doc, index: i } = live.current;
    if (doc) persistPosition(doc.id, i);
  }, [stopSpeech, persistPosition]);

  const play = useCallback(() => {
    if (!engineRef.current || engineRef.current === silentEngine) {
      // No Cobra voice yet: never fall back to a robotic phone voice. Get one first.
      setPlaying(false);
      router.push('/setup');
      return;
    }
    setVoiceError(null);
    log(`play from sentence ${live.current.index + 1} of "${live.current.current?.title ?? '?'}"`);
    setPlaying(true);
    live.current.playing = true;
    speakFrom(live.current.index);
  }, [speakFrom]);

  // A call, unplugged headphones or the lock screen can pause the sound: show it as paused, so
  // one tap continues, and as playing when it goes on by itself.
  const heldOutside = useRef(false);
  useEffect(
    () =>
      engine.onOutside?.((what) => {
        if (what === 'asked') {
          if (live.current.current && !live.current.playing) play();
          return;
        }
        if (what === 'paused') heldOutside.current = live.current.playing; // not while only a voice is being tried
        if (!heldOutside.current) return;
        live.current.playing = what === 'resumed';
        setPlaying(what === 'resumed');
      }),
    [engine, play],
  );

  const seek = useCallback(
    (i: number) => {
      const clamped = Math.max(0, Math.min(i, live.current.sentences.length - 1));
      log(`jump to sentence ${clamped + 1}`);
      stopSpeech();
      setIndex(clamped);
      live.current.index = clamped;
      if (live.current.playing) speakFrom(clamped);
    },
    [stopSpeech, speakFrom],
  );

  const value = useMemo<PlayerState>(
    () => ({
      docs,
      current,
      sentences,
      paragraphs,
      titles,
      index,
      playing,
      settings,
      engine,
      async addDoc(title, kind, raw, original) {
        const text = cleanText(raw);
        if (!text) throw new Error('That file has no readable text.');
        const doc: Doc = {
          id: newId(),
          title: title.trim() || 'Untitled',
          kind,
          addedAt: Date.now(),
          chars: text.length,
          position: 0,
          sentences: splitSentences(text).length,
        };
        await writeDocText(doc.id, text);
        if (original) {
          // without it the text can still be read, so a full phone is no reason to refuse the PDF
          await keepOriginalPdf(doc.id, original.uri, original.pages, original.scan)
            .then(() => {
              doc.original = true;
              if (original.scan) doc.scanned = true;
              doc.layout = PDF_LAYOUT;
            })
            .catch((e) => log(`original PDF not kept: ${errorText(e)}`));
        }
        const next = [doc, ...live.current.docs];
        setDocs(next);
        await saveLibrary(next);
        return doc;
      },
      async removeDoc(id) {
        if (live.current.current?.id === id) {
          stopSpeech();
          setPlaying(false);
          setCurrent(null);
          setSentences([]);
        }
        const next = live.current.docs.filter((d) => d.id !== id);
        setDocs(next);
        await saveLibrary(next);
        await deleteDocText(id);
        await deleteAudiobook(id);
      },
      async open(asked, autoplay = true) {
        stopSpeech();
        const mine = ++opening.current;
        let doc = asked;
        let text = await readDocText(doc.id);
        const again = await rereadPdf(doc, text).catch((e) => {
          log(`PDF not read again: ${errorText(e)}`);
          return null;
        });
        if (again) {
          doc = again;
          text = await readDocText(doc.id);
        }
        if (mine !== opening.current) return; // another one was opened meanwhile
        const { sentences: list, paragraph, title, after } = splitParagraphs(text);
        const start = Math.min(doc.position, Math.max(0, list.length - 1));
        log(`open "${doc.title}" · ${list.length} sentences in ${(paragraph[paragraph.length - 1] ?? 0) + 1} paragraphs · at ${start + 1}`);
        const opened = { ...doc, openedAt: Date.now() };
        const library = live.current.docs.map((d) => (d.id === doc.id ? opened : d));
        setDocs(library);
        setCurrent(opened);
        setSentences(list);
        setParagraphs(paragraph);
        setTitles(title);
        setIndex(start);
        live.current = { ...live.current, docs: library, current: opened, sentences: list, index: start, paragraphs: paragraph, after };
        engineRef.current.setNowPlaying?.(doc.title);
        saveLibrary(library).catch((e) => log(`library not saved: ${errorText(e)}`));
        if (autoplay) play();
        else setPlaying(false);
      },
      toggle() {
        if (!live.current.current) return;
        if (live.current.playing) pause();
        else play();
      },
      pause,
      seek,
      skip(delta) {
        seek(live.current.index + delta);
      },
      setRate(rate) {
        saveSettings({ ...live.current.settings, rate });
        if (live.current.playing) {
          stopSpeech();
          speakFrom(live.current.index);
        }
      },
      changeSettings(change) {
        if (change.pages || change.pdfPages) setPagesGaveUp(false);
        saveSettings({ ...live.current.settings, ...change });
      },
      chooseVoice(modelId, voiceId) {
        if (live.current.playing) pause();
        const st = live.current.settings;
        const m = modelById(modelId);
        const voice = voiceOf(m, voiceId ?? st.voices[m.id]).id;
        saveSettings({ ...st, modelId: m.id, voices: { ...st.voices, [m.id]: voice } });
        cobraVoice.use(m, voice);
        cobraVoice.warm().catch((e) => log(`load ahead failed: ${errorText(e)}`));
      },
      voiceChecked,
      voiceReady,
      refreshVoice: checkVoice,
      voiceStatus,
      voiceError,
      dismissVoiceError: () => setVoiceError(null),
      pagesGaveUp,
      async resetVoice() {
        pauseAudiobook();
        stopSpeech();
        setPlaying(false);
        live.current.playing = false;
        setVoiceError(null);
        setPagesGaveUp(false);
        saveSettings({ ...live.current.settings, pages: false, pdfPages: false });
        await engineRef.current.reset?.();
        log('reset finished');
      },
    }),
    [docs, current, sentences, paragraphs, titles, index, playing, settings, engine, stopSpeech, pause, play, speakFrom, seek, voiceChecked, voiceReady, checkVoice, saveSettings, voiceStatus, voiceError, pagesGaveUp],
  );

  // The widget shows what was read last, also right after Cobra starts.
  const last = current ? (docs.find((d) => d.id === current.id) ?? current) : lastOpened(docs);
  useEffect(() => {
    if (!voiceChecked) return;
    const progress = last?.sentences ? last.position / last.sentences : 0;
    showInWidget({
      title: last?.title ?? '',
      docId: last?.id ?? '',
      progress,
      minutesLeft: last ? estimateMinutes(last.chars * (1 - progress), settings.rate) : 0,
      playing,
      ready: voiceReady,
    });
  }, [last, playing, settings.rate, voiceChecked, voiceReady]);

  // Its button plays and pauses without opening Cobra.
  const valueRef = useRef(value);
  useLayoutEffect(() => {
    valueRef.current = value;
  });
  const asked = useRef<'play' | 'pause' | null>(null);
  useEffect(() => {
    if (!voiceChecked) return;
    return onWidgetAsk((ask) => {
      log(`widget: ${ask}`);
      const { open, toggle } = valueRef.current;
      const { playing: reading, current: doc, docs: all } = live.current;
      const next = doc ?? lastOpened(all);
      if (ask === 'play' && !reading && next && engineRef.current !== silentEngine) {
        asked.current = 'play';
        if (doc) toggle();
        else open(next).catch((e) => log(`widget could not open it: ${errorText(e)}`));
        return;
      }
      if (ask === 'pause' && reading) {
        asked.current = 'pause';
        toggle();
        return;
      }
      widgetDone(); // nothing to do, or nothing that can be done
    });
  }, [voiceChecked]);
  // iOS lets go of the app once the button is answered, so wait for the sound itself
  useEffect(() => {
    if (asked.current === 'play' ? voiceStatus !== 'speaking' && !voiceError : asked.current !== 'pause' || playing) return;
    asked.current = null;
    widgetDone();
  }, [playing, voiceStatus, voiceError]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** What was read last. Older libraries did not note it: then the newest document that was begun. */
function lastOpened(docs: Doc[]): Doc | undefined {
  const opened = docs.filter((d) => d.openedAt).sort((a, b) => (b.openedAt ?? 0) - (a.openedAt ?? 0));
  return opened[0] ?? docs.find((d) => d.position > 0);
}

/** The sentences to prepare after sentence i: the rest of its paragraph and the next two. */
function aheadOf(i: number, list: string[], paragraphs: number[], after: number[]) {
  const last = (paragraphs[i] ?? 0) + AHEAD_PARAGRAPHS;
  const out: Say[] = [];
  for (let j = i + 1; j < list.length && out.length < AHEAD_MAX; j++) {
    if ((paragraphs[j] ?? 0) > last && out.length >= AHEAD_MIN) break;
    out.push({ text: list[j], after: after[j] ?? 0 });
  }
  return out;
}

function describeVoiceError(e: unknown): string {
  const message = (e as { message?: string } | null)?.message;
  const detail = message ? ` (${message})` : '';
  return `Cobra couldn't read this sentence${detail}. Tap play to try again.`;
}

/** Keep only today's settings fields (older builds saved others). */
function pick(o: Partial<Settings> & Record<string, unknown>): Partial<Settings> {
  const out: Partial<Settings> = {};
  if (typeof o.rate === 'number') out.rate = o.rate;
  for (const k of ['pages', 'pdfPages', 'autoHide'] as const) if (typeof o[k] === 'boolean') out[k] = o[k];
  if (isHighlightStyle(o.highlight)) out.highlight = o.highlight;
  if (typeof o.highlightColor === 'string') out.highlightColor = highlightColor(o.highlightColor).id;
  if (typeof o.modelId === 'string') out.modelId = modelById(o.modelId).id;
  if (o.voices && typeof o.voices === 'object') out.voices = o.voices;
  return out;
}

export function usePlayer() {
  const v = useContext(Ctx);
  if (!v) throw new Error('usePlayer outside PlayerProvider');
  return v;
}
