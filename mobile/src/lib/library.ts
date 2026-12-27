import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

export type DocKind = 'text' | 'markdown' | 'html' | 'epub' | 'pdf' | 'docx' | 'odt' | 'rtf' | 'pptx' | 'pasted' | 'sample';

export type Doc = {
  id: string;
  title: string;
  kind: DocKind;
  addedAt: number;
  chars: number;
  /** index of the sentence to resume from */
  position: number;
  sentences: number;
  /** when it was last opened to be read */
  openedAt?: number;
  /** the PDF itself is kept, so its pages can be shown */
  original?: boolean;
  /** which version of lib/pdf-text.ts put the text of the PDF together (none: before titles were known) */
  layout?: number;
  /** some of its pages are pictures that Cobra read itself */
  scanned?: boolean;
};

const INDEX_KEY = 'cobra.library.v1';
const web = Platform.OS === 'web';

function docsDir() {
  const dir = new Directory(Paths.document, 'docs');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

export async function loadLibrary(): Promise<Doc[]> {
  const raw = await AsyncStorage.getItem(INDEX_KEY);
  return raw ? (JSON.parse(raw) as Doc[]) : [];
}

export async function saveLibrary(docs: Doc[]) {
  await AsyncStorage.setItem(INDEX_KEY, JSON.stringify(docs));
}

/** Book text lives in files on the phone (AsyncStorage only on web previews). */
export async function writeDocText(id: string, text: string) {
  if (web) return AsyncStorage.setItem(`cobra.doc.${id}`, text);
  new File(docsDir(), `${id}.txt`).write(text);
}

export async function readDocText(id: string): Promise<string> {
  if (web) return (await AsyncStorage.getItem(`cobra.doc.${id}`)) ?? '';
  const f = new File(docsDir(), `${id}.txt`);
  return f.exists ? f.text() : '';
}

export async function deleteDocText(id: string) {
  if (web) return AsyncStorage.removeItem(`cobra.doc.${id}`);
  for (const name of [`${id}.txt`, `${id}.pdf`, `${id}.pages.json`, `${id}.scan.json`]) {
    const f = new File(docsDir(), name);
    if (f.exists) f.delete();
  }
}

/** Keeps the PDF and the text of each of its pages (to find sentences on them). */
export async function keepOriginalPdf(id: string, uri: string, pages: string[], scan?: Record<string, number[]>) {
  await new File(uri).copy(new File(docsDir(), `${id}.pdf`));
  if (scan) new File(docsDir(), `${id}.scan.json`).write(JSON.stringify(scan));
  new File(docsDir(), `${id}.pages.json`).write(JSON.stringify(pages));
}

export const originalPdf = (id: string) => new File(docsDir(), `${id}.pdf`).uri;
/** Where the words are on its scanned pages; empty when it has none. */
export function pdfScan(id: string) {
  const f = new File(docsDir(), `${id}.scan.json`);
  return f.exists ? f.uri : '';
}

export async function readPdfPages(id: string): Promise<string[]> {
  return JSON.parse(await new File(docsDir(), `${id}.pages.json`).text()) as string[];
}

export function newId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
