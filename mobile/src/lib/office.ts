import JSZip from 'jszip';

/** Between two parts of a document: chapters, slides, whatever is under a new heading. */
export const PART = '\n\n\n';

/** Opens a file that is really a zip of XML files (EPUB, Word, OpenDocument, PowerPoint). */
export async function openZip(bytes: ArrayBuffer) {
  try {
    return await JSZip.loadAsync(bytes);
  } catch {
    throw new Error('This file could not be opened. It may be damaged, or locked with a password.');
  }
}

async function part(zip: JSZip, path: string) {
  const xml = await zip.file(path)?.async('string');
  if (!xml) throw new Error('This file could not be opened. Part of it is missing.');
  return xml;
}

/** Word (.docx) */
export async function docxToText(bytes: ArrayBuffer, decode: (xml: string) => string) {
  const xml = await part(await openZip(bytes), 'word/document.xml');
  // Word saves drawings twice: the second copy is for old versions
  const body = xml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '');
  return runs(body, 'w', decode);
}

/** PowerPoint (.pptx): the words on each slide, in the order they are shown */
export async function pptxToText(bytes: ArrayBuffer, decode: (xml: string) => string) {
  const zip = await openZip(bytes);
  const targets = new Map<string, string>();
  for (const [rel] of (await part(zip, 'ppt/_rels/presentation.xml.rels')).matchAll(/<Relationship\b[^>]*>/g)) {
    const id = rel.match(/\bId="([^"]+)"/)?.[1];
    const target = rel.match(/\bTarget="([^"]+)"/)?.[1];
    if (id && target) targets.set(id, target.startsWith('/') ? target.slice(1) : `ppt/${target}`);
  }
  const slides: string[] = [];
  for (const [, id] of (await part(zip, 'ppt/presentation.xml')).matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)) {
    const xml = await zip.file(targets.get(id) ?? '')?.async('string');
    if (xml) slides.push(runs(xml, 'a', decode));
  }
  return slides.map((s) => s.trim().replace(/\n{3,}/g, '\n\n')).filter(Boolean).join(PART);
}

/** OpenDocument (.odt), from LibreOffice and Google Docs */
export async function odtToText(bytes: ArrayBuffer, decode: (xml: string) => string) {
  const xml = await part(await openZip(bytes), 'content.xml');
  const body = xml
    .slice(Math.max(0, xml.indexOf('<office:body')))
    .replace(/<(office:annotation|text:note|text:tracked-changes)\b[^>]*>[\s\S]*?<\/\1>/g, '')
    .replace(/>\s*\n\s*</g, '><')
    .replace(/<text:(?:s|tab)\b[^>]*\/>/g, ' ')
    .replace(/<text:line-break\/>/g, '\n')
    .replace(/<\/text:(?:p|h)>/g, '\n\n')
    .replace(/<text:h\b[^>]*>/g, HEADING)
    .replace(/<[^>]+>/g, '');
  return parts(decode(body));
}

export const HEADING = '\u0001';
/** Empty paragraphs are only spacing; a heading or a new page starts a new part. */
export const parts = (text: string) =>
  text
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{2,}/g, '\n\n')
    .replace(/\s*\u0001\s*/g, PART)
    .trim();

/** Microsoft's XML keeps words in <x:t>, paragraphs in <x:p>. */
function runs(xml: string, x: 'w' | 'a', decode: (xml: string) => string) {
  const tags = new RegExp(`<${x}:t(?: [^>]*)?>([^<]*)</${x}:t>|<${x}:(tab|br|cr)\\b[^>]*/>|<${x}:(pStyle) [^>]*\\bval="(?:Heading|Title|heading)[^>]*/>|</${x}:p>`, 'g');
  let out = '';
  for (const [tag, words, gap, heading] of xml.matchAll(tags)) {
    if (words !== undefined) out += decode(words);
    else if (heading) out += HEADING;
    else if (gap) out += gap === 'tab' ? ' ' : /type="page"/.test(tag) ? HEADING : '\n';
    else if (tag) out += '\n\n';
  }
  return parts(out);
}

/** Groups of an RTF file that hold settings, pictures or page furniture instead of text. */
const RTF_SKIP =
  /^(?:fonttbl|colortbl|stylesheet|info|pict|object|header[lrf]?|footer[lrf]?|footnote|annotation|listtable|listoverridetable|generator|themedata|fldinst|bkmkstart|bkmkend)$/;
const RTF_WORDS: Record<string, string> = {
  par: '\n\n', sect: '\n\n\n', page: '\n\n\n', row: '\n\n', line: '\n', tab: ' ', cell: '\n\n', emdash: '—', endash: '–',
  lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', bullet: '•',
};
/** What Windows puts at 0x80 to 0x9F */
const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008DŽ\u008F\u0090‘’“”•–—˜™š›œ\u009Džÿ';

/** Rich text (.rtf) */
export function rtfToText(rtf: string) {
  let out = '';
  let group = { skip: false, fallback: 1 };
  const outer: (typeof group)[] = [];
  /** characters still to leave out: the plain stand-ins after a \u character */
  let standIns = 0;
  const put = (s: string) => {
    if (standIns > 0) standIns--;
    else if (!group.skip) out += s;
  };
  for (const [token, word, value, hex, symbol] of rtf.matchAll(/\\([a-z]+)(-?\d+)? ?|\\'([\da-f]{2})|\\([^a-z])|[{}]|[^\\{}\r\n]|[\r\n]+/gi)) {
    if (token === '{') {
      outer.push(group);
      group = { ...group };
    } else if (token === '}') {
      group = outer.pop() ?? group;
      standIns = 0;
    } else if (hex) {
      const code = parseInt(hex, 16);
      put(code >= 0x80 && code < 0xa0 ? CP1252[code - 0x80] : String.fromCharCode(code));
    } else if (symbol) {
      if (symbol === '*') group.skip = true;
      else if (symbol === '~') put(' ');
      else if (/[\\{}]/.test(symbol)) put(symbol);
      else if (/[\r\n]/.test(symbol)) put('\n\n');
    } else if (word) {
      if (RTF_SKIP.test(word)) group.skip = true;
      else if (word === 'uc') group.fallback = Number(value);
      else if (word === 'u') {
        if (!group.skip) out += String.fromCharCode((Number(value) + 65_536) % 65_536);
        standIns = group.fallback;
      } else if (RTF_WORDS[word] && !group.skip) out += RTF_WORDS[word];
    } else if (!/[\r\n]/.test(token)) put(token);
  }
  return out;
}
