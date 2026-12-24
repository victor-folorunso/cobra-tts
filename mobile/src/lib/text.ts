/** Text clean-up before speaking: line breaks, hyphens and spacing left over from files. */
export function cleanText(raw: string): string {
  const text = raw
    .replace(/\r\n?/g, '\n')
    .replace(/\u00AD/g, '') // soft hyphens
    // words split across lines by PDFs: "conver-\nsation" -> "conversation"
    .replace(/([a-z])-\n([a-z])/g, '$1$2')
    .replace(/[ \t\u00A0]+/g, ' ')
    .replace(/ ?\n ?/g, '\n');
  return joinLines(text)
    .replace(/ {2,}/g, ' ')
    .replace(/\n{2,}/g, '\n\n')
    .trim();
}

const ENDS_SENTENCE = /[.!?…:]["'”’)\]]*$/;
const LIST_ITEM = /^(?:[-*•–]|\d{1,3}[.)])\s/;

/**
 * Decides what each single line break means. Some files wrap every line at a fixed width
 * (PDFs, old e-books): there a break is only a space. In others (web pages, notes) every
 * line is a paragraph of its own.
 */
function joinLines(text: string): string {
  const lines = text.split('\n');
  const width = wrapWidth(lines);
  let out = lines[0];
  for (let i = 1; i < lines.length; i++) {
    const [before, after] = [lines[i - 1], lines[i]];
    if (!before || !after) {
      out += `\n${after}`;
      continue;
    }
    const ended = ENDS_SENTENCE.test(before);
    const newParagraph =
      LIST_ITEM.test(after) || (width ? ended && before.length < width * 0.75 : ended || !/^\p{Ll}/u.test(after));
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

/** Sentences plus, for each one, the number of the paragraph it belongs to. */
export function splitParagraphs(text: string): { sentences: string[]; paragraph: number[] } {
  const sentences: string[] = [];
  const paragraph: number[] = [];
  let p = 0;
  for (const para of text.split(/\n{2,}/)) {
    const found = splitParagraph(para.trim());
    for (const s of found) {
      sentences.push(s);
      paragraph.push(p);
    }
    if (found.length) p++;
  }
  return { sentences, paragraph };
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
  if (!/^\s/.test(rest)) return /\p{Ll}{2}[.!?]+$/u.test(sentence) && /^\p{Lu}\p{Ll}/u.test(rest);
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
