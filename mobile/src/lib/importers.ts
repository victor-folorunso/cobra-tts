import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

import { originalPdf, writeDocText, type Doc, type DocKind } from '@/lib/library';
import { docxToText, HEADING, odtToText, openZip, PART, parts, pptxToText, rtfToText } from '@/lib/office';
import { layoutToText, withoutFurniture } from '@/lib/pdf-text';
import { errorText, log } from '@/lib/log';
import { readScan } from '@/lib/scan';
import { cleanText, splitSentences } from '@/lib/text';

import { CobraVoice } from '../../modules/cobra-voice';

/** A PDF as it was opened, the text of each page, and where the words are on pages that are only pictures. */
export type Original = { uri: string; pages: string[]; scan?: Record<string, number[]> };
export type Imported = { title: string; kind: DocKind; text: string; original?: Original };

/** Told about every scanned page that has been read. Reading stops when it returns false. */
export type OnScan = (done: number, total: number) => boolean;

/** Opens the system file picker and turns the chosen file into plain text. Null when the person changed their mind. */
export async function pickAndImport(onScan: OnScan): Promise<Imported | null> {
  const res = await DocumentPicker.getDocumentAsync({
    type: ['application/pdf', 'application/epub+zip', 'text/plain', 'text/markdown', 'text/html', 'application/xhtml+xml', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (res.canceled || !res.assets?.[0]) return null;
  const asset = res.assets[0];
  const name = asset.name ?? 'Untitled';
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const title = name.replace(/\.[^.]+$/, '');
  const read = await readFile(asset.uri, ext, onScan);
  if (!read) return null;
  const { kind, text, original } = read;
  if (!/[\p{L}\p{N}]/u.test(text)) {
    throw new Error(
      kind === 'pdf'
        ? 'Cobra found no text in this PDF, also not in its pictures.'
        : 'There is no text to read in this file.',
    );
  }
  return original ? { title, kind, text, original } : { title, kind, text };
}

async function readFile(uri: string, ext: string, onScan: OnScan): Promise<Omit<Imported, 'title'> | null> {
  if (ext === 'epub') return { kind: 'epub', text: await epubToText(await readBytes(uri)) };
  if (ext === 'pdf') {
    if (!CobraVoice) throw new Error('Cobra opens PDFs in the iPhone app.');
    const pdf = await readPdf(uri, onScan);
    return pdf && { kind: 'pdf', text: pdf.text, original: { uri, pages: pdf.pages, scan: pdf.scan } };
  }
  if (ext === 'docx') return { kind: 'docx', text: await docxToText(await readBytes(uri), decodeEntities) };
  if (ext === 'odt') return { kind: 'odt', text: await odtToText(await readBytes(uri), decodeEntities) };
  if (ext === 'pptx') return { kind: 'pptx', text: await pptxToText(await readBytes(uri), decodeEntities) };
  if (ext === 'doc' || ext === 'ppt') throw new Error(`This is an old Office file. Save it as .${ext}x or PDF, then open that.`);
  if (ext === 'pages' || ext === 'key') throw new Error('Cobra cannot open this directly. In Pages or Keynote, export it as PDF or Word, then open that.');
  if (NOT_TEXT.test(ext)) throw new Error(UNSUPPORTED);
  const raw = await readString(uri);
  if (raw.slice(0, 4000).includes('\0')) throw new Error(UNSUPPORTED);
  if (ext === 'rtf' || raw.startsWith('{\\rtf')) return { kind: 'rtf', text: rtfToText(raw) };
  if (ext === 'html' || ext === 'htm' || ext === 'xhtml') return { kind: 'html', text: htmlToText(raw) };
  if (ext === 'md' || ext === 'markdown') return { kind: 'markdown', text: markdownToText(raw) };
  return { kind: 'text', text: raw };
}

const UNSUPPORTED = 'Cobra cannot read this kind of file. It opens PDF, Word, EPUB, PowerPoint, OpenDocument, RTF, web page (.html), Markdown and text files.';
const NOT_TEXT =
  /^(rtfd|xlsx?|numbers|mobi|azw3?|kfx|zip|rar|7z|jpe?g|png|heic|gif|webp|mp3|m4a|m4b|wav|mp4|mov)$/;

const letterCount = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, '').length;
/** A page with fewer letters is taken for a picture. */
const HAS_TEXT = 12;
/** In a PDF that has text, a picture is only read when it holds this many words: a page, not a drawing. */
const PAGE_OF_WORDS = 40;

/**
 * The text of a PDF, put together from where its lines are printed, and that of each page.
 * Pages that are only pictures (scans) are read too. Null when `onScan` stopped it.
 */
export async function readPdf(uri: string, onScan: OnScan = () => true) {
  const { pages, lines } = await CobraVoice!.pdfPages(uri);
  const pictures = pages.flatMap((text, i) => (letterCount(text) < HAS_TEXT ? [i] : []));
  const mostlyText = pictures.length < pages.length * 0.2;
  const scan: Record<string, number[]> = {};
  try {
    for (const [n, i] of pictures.entries()) {
      if (!onScan(n, pictures.length)) return null;
      const found = await CobraVoice!.scanPage(uri, i).catch((e) => {
        log(`page ${i + 1} not read: ${errorText(e)}`); // the others can still be read
        return null;
      });
      if (!found) continue;
      const page = readScan(found);
      if (!page.text || (mostlyText && page.words.length / 6 < PAGE_OF_WORDS)) continue;
      pages[i] = page.text;
      lines[i] = page.lines;
      scan[i] = page.words;
    }
  } finally {
    if (pictures.length) CobraVoice!.endScan().catch(() => {});
  }
  return { pages, scan: Object.keys(scan).length ? scan : undefined, text: textOf(pages, lines) };
}

function textOf(pages: string[], lines: number[][]) {
  const text = layoutToText(pages, lines);
  // some PDFs do not say where their words are
  const letters = (s: string) => s.replace(/\s/g, '').length;
  return letters(text) < letters(pages.join('')) * 0.7 ? pdfPagesToText(pages) : text;
}

/** Raise this when PDFs already in the library should be read again. */
export const PDF_LAYOUT = 2;

/**
 * Reads a PDF in the library again, if an older Cobra put its text together, and finds the
 * place in it where reading had got to. Returns null when nothing has to change.
 */
export async function rereadPdf(doc: Doc, oldText: string): Promise<Doc | null> {
  // scanned pages take long to read, and an older Cobra never read them
  if (!doc.original || doc.scanned || (doc.layout ?? 1) >= PDF_LAYOUT || !CobraVoice) return null;
  const { pages, lines } = await CobraVoice.pdfPages(originalPdf(doc.id));
  const text = cleanText(textOf(pages, lines));
  const old = splitSentences(oldText);
  const sentences = splitSentences(text);
  // never trade a text for a much shorter one
  if (letterCount(text) < letterCount(oldText) * 0.8) return { ...doc, layout: PDF_LAYOUT };
  const read = letterCount(old.slice(0, doc.position).join('')) * (letterCount(text) / Math.max(1, letterCount(oldText)));
  let position = 0;
  for (let sum = 0; position < sentences.length - 1; position++) {
    sum += letterCount(sentences[position]);
    if (sum > read) break;
  }
  await writeDocText(doc.id, text);
  return { ...doc, layout: PDF_LAYOUT, position: doc.position ? position : 0, chars: text.length, sentences: sentences.length };
}

/** The same without knowing where the lines are, only where the pages end. */
export function pdfPagesToText(pages: string[]) {
  return withoutFurniture(pages.map((p) => p.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)), (l) => l)
    .filter((lines) => lines.length)
    .map((lines) => lines.join('\n'))
    .join('\n');
}

async function readString(uri: string) {
  if (Platform.OS === 'web') return (await fetch(uri)).text();
  return new File(uri).text();
}

async function readBytes(uri: string) {
  if (Platform.OS === 'web') return (await fetch(uri)).arrayBuffer();
  return new File(uri).arrayBuffer();
}

const ENTITIES: Record<string, string> = {
  nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
  mdash: '—', ndash: '–', hellip: '…', shy: '', copy: '©', reg: '®', trade: '™', deg: '°', pound: '£', euro: '€',
  eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', aacute: 'á', acirc: 'â', ccedil: 'ç', iacute: 'í', oacute: 'ó',
  ouml: 'ö', uuml: 'ü', auml: 'ä', ntilde: 'ñ', uacute: 'ú', amp: '&',
};

function entity(whole: string, code: string) {
  if (code[0] !== '#') return ENTITIES[code] ?? whole;
  const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
}

export function htmlToText(html: string) {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, '')
    // in the file a line break is only a space, except in <pre>
    .replace(/<pre\b[\s\S]*?<\/pre>/gi, (pre) => pre.replace(/\r?\n/g, '<br>'))
    .replace(/\s+/g, ' ')
    .replace(/<(?:h[1-6]|hr)\b[^>]*>/gi, HEADING)
    .replace(/<\/?(?:p|div|h[1-6]|li|ul|ol|dt|dd|blockquote|section|article|header|footer|main|aside|nav|figure|figcaption|table|tr|td|th|pre)\b[^>]*>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(ENTITY, entity);
  return parts(text);
}

const ENTITY = /&(#x[\da-f]+|#\d+|[a-z]+);/gi;
const decodeEntities = (xml: string) => xml.replace(ENTITY, entity);

export function markdownToText(md: string) {
  const text = md
    .replace(/```[\s\S]*?```/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+(.*?)\s*#*$/gm, `${HEADING}$1\n\n`)
    .replace(/^(.+)\n(?:=+|-{2,})[ \t]*$/gm, `${HEADING}$1\n\n`)
    .replace(/^\s*(?:[-*_][ \t]*){3,}$/gm, HEADING)
    .replace(/[*_`>~]/g, '')
    .replace(/^[ \t]*[-+][ \t]+/gm, '\n');
  return parts(text);
}

/** EPUB = a zip of XHTML chapters; read them in spine order. */
async function epubToText(bytes: ArrayBuffer) {
  const zip = await openZip(bytes);
  const container = await zip.file('META-INF/container.xml')?.async('string');
  const opfPath = container?.match(/full-path="([^"]+)"/)?.[1];
  if (!opfPath) throw new Error('This EPUB looks damaged (no package file).');
  const opf = (await zip.file(opfPath)?.async('string')) ?? '';
  const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  const manifest = new Map<string, string>();
  for (const m of opf.matchAll(/<item\b[^>]*>/g)) {
    const id = m[0].match(/\bid="([^"]+)"/)?.[1];
    const href = m[0].match(/\bhref="([^"]+)"/)?.[1];
    if (id && href) manifest.set(id, decodeURIComponent(href));
  }
  const chapters: string[] = [];
  for (const m of opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"/g)) {
    const href = manifest.get(m[1]);
    const html = href ? await zip.file(base + href)?.async('string') : undefined;
    if (html) chapters.push(htmlToText(html));
  }
  return chapters.filter(Boolean).join(PART);
}
