import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FS from 'expo-file-system/legacy';
import { useSyncExternalStore } from 'react';

import { CobraVoice } from '../../modules/cobra-voice';
import { readDocText, type Doc } from '@/lib/library';
import { errorText, log } from '@/lib/log';
import { isDownloaded, modelById, voiceOf } from '@/lib/models';
import { cobraVoice } from '@/lib/neural';
import { splitParagraphs } from '@/lib/text';

/** An audiobook of one document: being made, stopped part-way, or finished. */
export type Audiobook = {
  docId: string;
  title: string;
  modelId: string;
  voiceId: string;
  /** sentences made, of `total` */
  done: number;
  total: number;
  state: 'making' | 'paused' | 'ready';
  /** why it stopped, when it stopped by itself */
  error?: string;
  /** length in seconds, once finished */
  seconds?: number;
};

const KEY = 'cobra.audiobooks.v1';
const ROOT = `${FS.documentDirectory}audiobooks/`;
/** Sentences in one part (a few minutes): what is made again, at most, after Cobra was closed. */
const PART = 40;
/** Extra silence after a paragraph, in seconds, as a narrator would leave. */
const PARAGRAPH_GAP = 0.35;
/** 48 kbit/s sound, at about 15 characters of text a second. */
const BYTES_PER_CHAR = 6000 / 15;

let books: Record<string, Audiobook> = {};
let loaded = false;
/** The run that may work now. A new one, or stopping, makes the old one give up. */
let run = 0;
let minutesLeft: number | null = null;
const listeners = new Set<() => void>();

function set(book: Audiobook, save = true) {
  books = { ...books, [book.docId]: book };
  changed(save);
}

function changed(save: boolean) {
  listeners.forEach((l) => l());
  if (save) AsyncStorage.setItem(KEY, JSON.stringify(books)).catch((e) => log(`audiobooks not saved: ${errorText(e)}`));
}

/** Reads the list once at start. A book that was being made when Cobra closed can be continued. */
export async function loadAudiobooks() {
  if (loaded) return;
  loaded = true;
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) return;
  const saved = JSON.parse(raw) as Record<string, Audiobook>;
  for (const b of Object.values(saved)) if (b.state === 'making') b.state = 'paused';
  books = { ...saved, ...books };
  changed(false);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const useAudiobooks = () => useSyncExternalStore(subscribe, () => books);
/** Minutes until the book being made is finished; null until that is known. */
export const useMinutesLeft = () => useSyncExternalStore(subscribe, () => minutesLeft);

const folder = (docId: string) => `${ROOT}${docId}/`;
const partFile = (docId: string, n: number) => `${folder(docId)}part-${String(n).padStart(4, '0')}.m4a`;

/** The finished file. Named after the book, since the name is what people see when they share it. */
export function audiobookFile(b: Audiobook) {
  const name = b.title.replace(/[\\/:*?"<>|%#\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return `${folder(b.docId)}${encodeURIComponent(name || 'Audiobook')}.m4a`;
}

export const audiobookMB = (doc: Doc) => Math.max(1, Math.round((doc.chars * BYTES_PER_CHAR) / 1e6));

/** Starts a new audiobook with this voice, replacing an older one of the same document. */
export async function startAudiobook(doc: Doc, modelId: string, voiceId: string) {
  await deleteAudiobook(doc.id);
  const { sentences } = splitParagraphs(await readDocText(doc.id));
  set({ docId: doc.id, title: doc.title, modelId, voiceId, done: 0, total: sentences.length, state: 'paused' });
  await continueAudiobook(doc.id);
}

/** Works on the book until it is finished or stopped. Only one is made at a time. */
export async function continueAudiobook(docId: string) {
  const book = books[docId];
  if (!book || book.state !== 'paused' || !CobraVoice) return;
  pauseAudiobook();
  const mine = ++run;
  set({ ...book, state: 'making', error: undefined });
  CobraVoice.beginExport(book.title, book.done, book.total);
  const stopped = CobraVoice.addListener('onExportStopped', () => {
    if (mine === run) pauseAudiobook('Your iPhone stopped it in the background. Tap Continue to carry on from here.');
  });
  try {
    const seconds = await make(books[docId], mine);
    if (seconds === null) return;
    run++;
    minutesLeft = null;
    set({ ...books[docId], done: books[docId].total, state: 'ready', seconds });
    CobraVoice.endExport(true);
  } catch (e) {
    if (mine === run) pauseAudiobook(errorText(e));
  } finally {
    stopped.remove();
  }
}

/** Stops the book being made. What is finished stays, so it can be continued. */
export function pauseAudiobook(error?: string) {
  run++;
  minutesLeft = null;
  cobraVoice.dropQuiet();
  const book = Object.values(books).find((b) => b.state === 'making');
  if (!book) return;
  if (error) log(`audiobook stopped: ${error}`);
  set({ ...book, state: 'paused', error });
  CobraVoice?.endExport(false);
}

export async function deleteAudiobook(docId: string) {
  if (books[docId]?.state === 'making') pauseAudiobook();
  if (books[docId]) {
    const { [docId]: _gone, ...rest } = books;
    books = rest;
    changed(true);
  }
  await FS.deleteAsync(folder(docId), { idempotent: true });
}

/** Makes what is missing. Returns the length in seconds, or null when it was stopped. */
async function make(book: Audiobook, mine: number): Promise<number | null> {
  const model = modelById(book.modelId);
  const voice = voiceOf(model, book.voiceId).id;
  if (!(await isDownloaded(model))) throw new Error(`Download ${model.name} again under Voices to continue.`);
  const { sentences, paragraph } = splitParagraphs(await readDocText(book.docId));
  if (sentences.length !== book.total) {
    // an update of Cobra splits the text differently: the old parts no longer fit
    await FS.deleteAsync(folder(book.docId), { idempotent: true });
    book = { ...book, done: 0, total: sentences.length };
  }
  if (!sentences.length) throw new Error('There is no text to read in this document.');
  const letters = sentences.map((s) => s.length + 1);
  const count = (from: number) => letters.slice(from).reduce((a, b) => a + b, 0);
  // the parts and the finished file exist side by side for a moment
  const free = await FS.getFreeDiskStorageAsync();
  if (free < count(0) * BYTES_PER_CHAR * 2 + 300e6) throw new Error('There is not enough free space on this iPhone.');
  await FS.makeDirectoryAsync(folder(book.docId), { intermediates: true }).catch(() => {});
  CobraVoice!.excludeFromBackup(ROOT);
  if (mine !== run) return null;

  const parts = Array.from({ length: Math.ceil(sentences.length / PART) }, (_, n) => partFile(book.docId, n));
  let started = 0;
  let spent = 0; // letters read out since `started`
  let left = count(0);
  for (const [n, file] of parts.entries()) {
    const from = n * PART;
    const to = Math.min(from + PART, sentences.length);
    if ((await FS.getInfoAsync(file)).exists) {
      left -= letters.slice(from, to).reduce((a, b) => a + b, 0);
      continue;
    }
    started ||= Date.now();
    const wavs: string[] = [];
    const gaps: number[] = [];
    for (let i = from; i < to; i++) {
      const wav = await cobraVoice.makeQuietly(model, voice, sentences[i]);
      if (mine !== run) return null;
      wavs.push(wav);
      gaps.push(i + 1 < sentences.length && paragraph[i + 1] !== paragraph[i] ? PARAGRAPH_GAP : 0);
      spent += letters[i];
      left -= letters[i];
      const elapsed = Date.now() - started;
      // the first sentences include loading the voice, so they say little about the speed
      minutesLeft = elapsed > 20_000 ? Math.max(1, Math.round((elapsed / spent) * left / 60_000)) : null;
      set({ ...books[book.docId], done: i + 1, total: sentences.length }, i + 1 === to);
      CobraVoice!.exportProgress(i + 1, `${Math.floor(((i + 1) / sentences.length) * 100)}%${minutesLeft ? ` · about ${timeText(minutesLeft)} left` : ''}`);
    }
    await CobraVoice!.encodePart(wavs, gaps, file);
    if (mine !== run) return null;
  }
  const seconds = await CobraVoice!.joinParts(parts, audiobookFile(book), book.title);
  if (mine !== run) return null;
  for (const file of parts) await FS.deleteAsync(file, { idempotent: true });
  return seconds;
}

export function timeText(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const [h, m] = [Math.floor(minutes / 60), Math.round(minutes % 60)];
  return m ? `${h} h ${m} min` : `${h} h`;
}
