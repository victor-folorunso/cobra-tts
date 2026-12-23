/**
 * Text clean-up before speaking. This is the rule-based first pass; the plan is a small
 * on-device language model that also fixes broken punctuation one paragraph ahead.
 */
export function cleanText(raw: string): string {
  return (
    raw
      .replace(/\r\n?/g, '\n')
      .replace(/­/g, '') // soft hyphens
      // words split across lines by PDFs: "conver-\nsation" -> "conversation"
      .replace(/([a-z])-\n([a-z])/g, '$1$2')
      // single line breaks inside a paragraph become spaces; blank lines stay paragraph breaks
      .replace(/([^\n])\n(?!\n)/g, '$1 ')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

const ABBREVIATIONS = /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|Inc|Ltd|No|Fig)\.$/i;

/** Splits text into sentences the voice reads one at a time (and the reader highlights). */
export function splitSentences(text: string): string[] {
  return splitParagraphs(text).sentences;
}

/** Sentences plus, for each one, the number of the paragraph it belongs to. */
export function splitParagraphs(text: string): { sentences: string[]; paragraph: number[] } {
  const out: string[] = [];
  const paragraph: number[] = [];
  let p = 0;
  for (const para of text.split(/\n{2,}/)) {
    const before = out.length;
    pushParagraph(para, out);
    for (let i = before; i < out.length; i++) paragraph.push(p);
    if (out.length > before) p++;
  }
  return { sentences: out, paragraph };
}

function pushParagraph(paragraph: string, out: string[]) {
  const parts = paragraph.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)/g) ?? [paragraph];
  let carry = '';
  for (const part of parts) {
    const piece = (carry + part).trim();
    if (!piece) continue;
    // keep "Dr. Smith" together
    if (ABBREVIATIONS.test(piece)) {
      carry = piece + ' ';
      continue;
    }
    carry = '';
    out.push(...chunkLong(piece));
  }
  if (carry.trim()) out.push(carry.trim());
}

/** Very long run-on "sentences" are cut at commas/semicolons so the voice can breathe. */
function chunkLong(sentence: string, max = 280): string[] {
  if (sentence.length <= max) return [sentence];
  const pieces: string[] = [];
  let current = '';
  for (const clause of sentence.replace(/([,;:—])\s+/g, '$1\u0000').split('\u0000')) {
    if ((current + ' ' + clause).length > max && current) {
      pieces.push(current.trim());
      current = clause;
    } else current = current ? `${current} ${clause}` : clause;
  }
  if (current.trim()) pieces.push(current.trim());
  return pieces;
}

export function estimateMinutes(chars: number, rate = 1) {
  // ~15 characters per second of speech at normal speed
  return Math.max(1, Math.round(chars / 15 / 60 / rate));
}
