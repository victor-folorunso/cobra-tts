import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import JSZip from 'jszip';
import { Platform } from 'react-native';

import type { DocKind } from '@/lib/library';

export type Imported = { title: string; kind: DocKind; text: string };

/** Opens the system file picker and turns the chosen file into plain text. */
export async function pickAndImport(): Promise<Imported | null> {
  const res = await DocumentPicker.getDocumentAsync({
    type: ['text/plain', 'text/markdown', 'text/html', 'application/epub+zip', 'application/xhtml+xml', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (res.canceled || !res.assets?.[0]) return null;
  const asset = res.assets[0];
  const name = asset.name ?? 'Untitled';
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const title = name.replace(/\.[^.]+$/, '');

  if (ext === 'epub') return { title, kind: 'epub', text: await epubToText(await readBytes(asset.uri)) };
  if (ext === 'pdf') {
    throw new Error('PDF reading arrives in the next build. For now, open .txt, .md, .html or .epub files.');
  }
  const raw = await readString(asset.uri);
  if (ext === 'html' || ext === 'htm' || ext === 'xhtml') return { title, kind: 'html', text: htmlToText(raw) };
  if (ext === 'md' || ext === 'markdown') return { title, kind: 'markdown', text: markdownToText(raw) };
  return { title, kind: 'text', text: raw };
}

async function readString(uri: string) {
  if (Platform.OS === 'web') return (await fetch(uri)).text();
  return new File(uri).text();
}

async function readBytes(uri: string) {
  if (Platform.OS === 'web') return (await fetch(uri)).arrayBuffer();
  return new File(uri).arrayBuffer();
}

export function htmlToText(html: string) {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/(p|div|h[1-6]|li|blockquote|section|article|tr)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;|&lsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&mdash;/g, '—')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

export function markdownToText(md: string) {
  return md
    .replace(/```[\s\S]*?```/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+(.*)$/gm, '$1.\n')
    .replace(/[*_`>~]/g, '')
    .replace(/^\s*[-+]\s+/gm, '');
}

/** EPUB = a zip of XHTML chapters; read them in spine order. */
async function epubToText(bytes: ArrayBuffer) {
  const zip = await JSZip.loadAsync(bytes);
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
  return chapters.join('\n\n');
}
