/** Text clean-up before speaking: line breaks, hyphens and spacing left over from files. */
export function cleanText(raw: string): string {
  const text = raw
    .replace(/\r\n?/g, '\n')
    .replace(/\u00AD/g, '') // soft hyphens
    // words split across lines by PDFs: "conver-\nsation" -> "conversation"
    .replace(/([a-z])-\n([a-z])/g, '$1$2')
    // "Anglo-\nSaxon", "20-\nyear"
    .replace(/([\p{L}\p{N}][-\u2010\u2011])\n(?=[\p{L}\p{N}])/gu, '$1')
    .replace(/[ \t\u00A0]+/g, ' ')
    .replace(/ ?\n ?/g, '\n');
  return evenGaps(joinLines(text).replace(/ {2,}/g, ' ')).trim();
}

/**
 * A wider gap (three line breaks) sets a new part apart: a chapter, a slide, a title. Where
 * most gaps are wide, that is only how the file spaces its paragraphs.
 */
function evenGaps(text: string) {
  const gaps = text.match(/\n{2,}/g) ?? [];
  const wide = gaps.filter((g) => g.length > 2).length;
  const special = wide <= Math.max(2, gaps.length * 0.3);
  return text.replace(/\n{2,}/g, (g) => (special && g.length > 2 ? '\n\n\n' : '\n\n'));
}

const ENDS_SENTENCE = /[.!?…:]["'”’)\]]*$/;
const LIST_ITEM = /^(?:[-*•–]|\d{1,3}[.)])\s/;

/**
 * Decides what each single line break means. Some files wrap every line at a fixed width
 * (PDFs, old e-books): there a break is only a space, unless the line stops well before the
 * edge, as titles, verses and the ends of paragraphs do. In others (web pages, notes) every
 * line stands on its own.
 */
function joinLines(text: string): string {
  const lines = text.split('\n');
  const wrapped = wrapWidth(lines);
  const lengths = lines.filter(Boolean).map((l) => l.length).sort((a, b) => a - b);
  const width = wrapped ?? lengths[Math.floor(lengths.length * 0.9)] ?? 0;
  let out = lines[0];
  for (let i = 1; i < lines.length; i++) {
    const [before, after] = [lines[i - 1], lines[i]];
    if (!before || !after) {
      out += `\n${after}`;
      continue;
    }
    const first = after.indexOf(' ') < 0 ? after.length : after.indexOf(' ');
    /** the next word had room on this line, so the break was put there on purpose */
    const room = before.length + 1 + first < width * 0.85;
    const goesOn = !ENDS_SENTENCE.test(before) && /^\p{Ll}/u.test(after);
    // the first line of a block that stops early is its title, whatever comes next
    const title = before.length < width * 0.6 && (i === 1 || !lines[i - 2] || ENDS_SENTENCE.test(lines[i - 2]));
    // so is a short line without an end that comes after a full stop
    const nextTitle = ENDS_SENTENCE.test(before) && after.length < width * 0.6 && !/[.!?…:,;]["'”’)\]]*$/.test(after) && !!lines[i + 1];
    const newParagraph =
      LIST_ITEM.test(after) || nextTitle || (wrapped ? room && (!goesOn || title) : !goesOn || room || before.length < 35);
    out += (newParagraph ? '\n\n' : ' ') + after;
  }
  return out;
}

/** The width the text was wrapped at, or null when its lines are whole paragraphs. */
function wrapWidth(lines: string[]): number | null {
  const lengths = lines.filter(Boolean).map((l) => l.length);
  lengths.sort((a, b) => a - b);
  const width = lengths[Math.floor(lengths.length * 0.9)] ?? 0;
  if (width < 35 || width > 130) return null;
  const broken = lines.filter((l, i) => l && lines[i + 1]);
  const midSentence = broken.filter((l) => !ENDS_SENTENCE.test(l));
  const full = midSentence.filter((l) => l.length >= width * 0.7);
  const wrapped = midSentence.length >= broken.length * 0.3 && full.length > midSentence.length * 0.6;
  return wrapped ? width : null;
}

/** Splits text into sentences the voice reads one at a time (and the reader highlights). */
export function splitSentences(text: string): string[] {
  return splitParagraphs(text).sentences;
}

export type Split = {
  sentences: string[];
  /** for each sentence, the number of the paragraph it belongs to */
  paragraph: number[];
  /** is it a title or heading? */
  title: boolean[];
  /** the silence after it, in seconds: what a narrator leaves after a title, a paragraph or a chapter */
  after: number[];
};

const AFTER_LINE = 0.3;
const AFTER_PARAGRAPH = 0.45;
const AFTER_TITLE = 0.7;
const AFTER_PART = 0.9;
const CHAPTER = /^(?:chapter|part|book|act|scene|section|prologue|epilogue|introduction|preface|foreword|afterword|appendix|contents|conclusion)\b/i;

export function splitParagraphs(text: string): Split {
  const out: Split = { sentences: [], paragraph: [], title: [], after: [] };
  const blocks: { text: string; wide: boolean }[] = [];
  for (const piece of text.split(/(\n{2,})/)) {
    if (/^\n/.test(piece)) {
      if (blocks.length && piece.length > 2) blocks[blocks.length - 1].wide = true;
    } else if (piece.trim()) blocks.push({ text: piece.trim(), wide: false });
  }
  blocks.forEach((block, p) => {
    const next = blocks[p + 1];
    const title = isTitle(block.text, next?.text, p > 0 && blocks[p - 1].wide, p > 0 && !out.title[out.title.length - 1] && isLine(blocks[p - 1].text));
    const line = isLine(block.text);
    const found = title ? [block.text] : splitParagraph(block.text);
    found.forEach((s, i) => {
      out.sentences.push(s);
      out.paragraph.push(p);
      out.title.push(title);
      const last = i === found.length - 1;
      const wait = title ? AFTER_TITLE : block.wide ? AFTER_PART : line && next && isLine(next.text) ? AFTER_LINE : AFTER_PARAGRAPH;
      out.after.push(last && next ? wait : 0);
    });
  });
  return out;
}

/** A short line without an end: a title, a verse, an item of a list. */
const isLine = (text: string) => text.length <= 90 && !/[.!?…,;]["'”’)\]]*$/.test(text) && /[\p{L}\p{N}]/u.test(text);

function isTitle(text: string, next: string | undefined, startsPart: boolean, afterLine: boolean) {
  if (!next || text.length > 90 || LIST_ITEM.test(text) && !/^\d/.test(text)) return false;
  if (CHAPTER.test(text) && text.length < 60 && !/[.!?…,;]$/.test(text.replace(/^\S+\s+\S+\.$/, ''))) return true;
  if (!isLine(text)) return false;
  // the last verse or list item before a paragraph is no title
  return startsPart || (!afterLine && !isLine(next));
}

function splitParagraph(para: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (const mark of para.matchAll(/[.!?…]+["'”’)\]]*/g)) {
    const end = mark.index + mark[0].length;
    if (!isSentenceEnd(para.slice(start, end), mark[0], para.slice(end))) continue;
    out.push(...chunkLong(para.slice(start, end).trim()));
    start = end;
  }
  const rest = para.slice(start).trim();
  if (rest) out.push(...chunkLong(rest));
  return out;
}

const NEVER_LAST = /(?:^|[\s("“‘'])(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|Mt|Gen|Col|Capt|Lt|Sgt|Rev|Hon|vs|e\.g|i\.e)\.$/i;
const BEFORE_NUMBER = /(?:^|[\s(])(?:No|Nos|Fig|Vol|Ch|p|pp)\.$/i;
/** "J." in J. K. Rowling, or the "1." that starts a list item */
const INITIAL = /(?:^|[\s.("“])[A-HJ-Z]\.$/;
const LIST_NUMBER = /^\(?\d{1,3}\.$/;
/** "p.m.", "U.S.", "etc.": may or may not end a sentence */
const SHORTENED = /(?:\p{L}\.\p{L}|\b(?:etc|Inc|Ltd|Co|Corp|approx|dept|est))\.$/iu;

/** Does `sentence`, which ends with the punctuation `mark`, really stop before `rest`? */
function isSentenceEnd(sentence: string, mark: string, rest: string): boolean {
  if (!rest.trim()) return true;
  // no space after it: "3.5", "example.com" or a missing space ("the end.Then")
  if (!/^\s/.test(rest)) return /^\p{Lu}\p{Ll}/u.test(rest) && /\p{Ll}{2}[.!?]+$/u.test(sentence.slice(-12));
  if (NEVER_LAST.test(sentence) || INITIAL.test(sentence) || LIST_NUMBER.test(sentence)) return false;
  const next = rest.trimStart();
  if (BEFORE_NUMBER.test(sentence) && /^\d/.test(next)) return false;
  // "How long?" he asked · Wait… what · 5 p.m. on Friday
  if (/^\p{Ll}/u.test(next) && (mark !== '.' || SHORTENED.test(sentence))) return false;
  return true;
}

/** Very long "sentences" are cut at commas, else between words, so the voice can breathe. */
function chunkLong(sentence: string, max = 280): string[] {
  if (sentence.length <= max) return [sentence];
  const pieces: string[] = [];
  let current = '';
  const add = (part: string) => {
    if (current && current.length + 1 + part.length > max) {
      pieces.push(current);
      current = part;
    } else current = current ? `${current} ${part}` : part;
  };
  for (const clause of sentence.split(/(?<=[,;:—])\s+/)) {
    if (clause.length <= max) add(clause);
    else clause.split(/\s+/).forEach(add);
  }
  if (current) pieces.push(current);
  return pieces;
}

export function estimateMinutes(chars: number, rate = 1) {
  // ~15 characters per second of speech at normal speed
  return Math.max(1, Math.round(chars / 15 / 60 / rate));
}
