import { PART } from '@/lib/office';

/**
 * One page's printed lines, eight numbers each: first character and length in the page's text;
 * left, right, top and bottom edge in points (top of the page = 0); type size; 1 when bold.
 */
export type PageLines = number[];
const FIELDS = 8;

type Line = { text: string; page: number; left: number; right: number; top: number; bottom: number; size: number; bold: boolean };

const ENDS_SENTENCE = /[.!?…:]["'”’)\]]*$/;
const LIST_ITEM = /^(?:[-*•–▪●◦]|\(?(?:\d{1,3}|[a-z])[.)])\s/;
const CHAPTER = /^(?:chapter|part|book|act|scene|section|prologue|epilogue|appendix)\b.{0,20}$/i;
const LOWER = /^\p{Ll}/u;

/** Puts the text of a PDF together: which lines run on, which end a paragraph, which are titles. */
export function layoutToText(pages: string[], layout: PageLines[]): string {
  const all = withoutFurniture(
    pages.map((text, page) => {
      const lines: Line[] = [];
      const at = layout[page] ?? [];
      for (let i = 0; i + FIELDS <= at.length; i += FIELDS) {
        const [start, length, left, right, top, bottom, size, bold] = at.slice(i, i + FIELDS);
        const words = text.slice(start, start + length).replace(/\s+/g, ' ').trim();
        if (!words) continue;
        const last = lines[lines.length - 1];
        // pieces printed side by side, such as a number and its title, are one line
        if (last && Math.abs(bottom - last.bottom) < Math.min(size, last.size) * 0.5 && left > last.left) {
          if (words.length > last.text.length) Object.assign(last, { size, bold: bold === 1 });
          Object.assign(last, { text: `${last.text} ${words}`, right: Math.max(right, last.right), top: Math.min(top, last.top) });
        } else lines.push({ text: words, page, left, right, top, bottom, size, bold: bold === 1 });
      }
      return lines;
    }),
    (l) => l.text,
  );
  const lines = all.flat();
  if (!lines.length) return '';
  const look = measure(lines);
  const out: string[] = [lines[0].text];
  for (let i = 1; i < lines.length; i++) {
    const [a, b] = [lines[i - 1], lines[i]];
    const gap = between(a, b, lines[i - 2], lines[i + 1], look);
    // a word cut in two at the end of the line
    if (gap === ' ' && (/\u00AD$/.test(a.text) || (/\p{Ll}[-‐]$/u.test(a.text) && LOWER.test(b.text)))) {
      out[out.length - 1] = out[out.length - 1].slice(0, -1);
    } else out.push(gap);
    out.push(b.text);
  }
  return out.join('');
}

type Look = {
  /** the type size most of the text is set in, and whether that is bold */
  size: number;
  bold: boolean;
  /** from one line to the next, and how wide a full line is */
  pitch: number;
  width: number;
  /** how far down the page the text normally goes */
  foot: number;
  /** the lines of each page */
  lines: Map<number, Line[]>;
};

const at = (sorted: number[], part: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))];
const sorted = (n: number[]) => n.sort((x, y) => x - y);

function measure(lines: Line[]): Look {
  const letters = new Map<number, number>();
  let bold = 0;
  let total = 0;
  for (const l of lines) {
    const size = Math.round(l.size * 2) / 2;
    letters.set(size, (letters.get(size) ?? 0) + l.text.length);
    if (l.bold) bold += l.text.length;
    total += l.text.length;
  }
  const size = [...letters].sort((x, y) => y[1] - x[1])[0][0];
  const body = lines.filter((l) => Math.abs(l.size - size) < size * 0.08);
  const steps = body
    .slice(1)
    .map((l, i) => (l.page === body[i].page ? l.top - body[i].top : 0))
    .filter((d) => d > size * 0.6 && d < size * 3);
  const feet = new Map<number, number>();
  for (const l of body) {
    feet.set(l.page, Math.max(feet.get(l.page) ?? 0, l.bottom));
  }
  const byPage = new Map<number, Line[]>();
  for (const l of lines) {
    if (!byPage.has(l.page)) byPage.set(l.page, []);
    byPage.get(l.page)!.push(l);
  }
  return {
    size,
    bold: bold > total / 2,
    pitch: steps.length ? at(sorted(steps), 0.5) : size * 1.3,
    width: at(sorted(body.map((l) => l.right - l.left)), 0.85),
    foot: at(sorted([...feet.values()]), 0.7),
    lines: byPage,
  };
}

/** The left and right edge of the column, box or quotation a line is in. */
function column(l: Line, look: Look) {
  const near = (look.lines.get(l.page) ?? []).filter((o) => Math.abs(o.left - l.left) < look.size * 3 && Math.abs(o.size - l.size) < l.size * 0.1);
  const left = near.length > 2 ? at(sorted(near.map((o) => o.left)), 0.25) : l.left;
  if (near.length < 4) return { left, right: left + look.width };
  const right = at(sorted(near.map((o) => o.right)), 0.9);
  // where hardly any line is full (dialogue, verse), the width of the other pages tells
  const full = near.filter((o) => o.right > right - l.size * 4).length;
  return { left, right: full >= near.length * 0.4 ? right : Math.max(right, Math.min(left + look.width, right + look.width * 0.5)) };
}

const isHeading = (l: Line, look: Look) =>
  /[\p{L}\p{N}]/u.test(l.text) &&
  l.text.length < 140 &&
  (l.size > look.size * 1.12 || (l.bold && !look.bold && l.right - l.left < look.width * 0.9 && !/[.,;]$/.test(l.text)));

function between(a: Line, b: Line, before: Line | undefined, next: Line | undefined, look: Look): string {
  const [ha, hb] = [isHeading(a, look), isHeading(b, look)];
  const ended = ENDS_SENTENCE.test(a.text);
  const lower = LOWER.test(b.text);
  const down = b.top - a.top;
  const samePage = a.page === b.page;
  if (ha && hb) {
    const oneTitle = samePage && Math.abs(a.size - b.size) < a.size * 0.05 && a.bold === b.bold && down < a.size * 1.9 && !CHAPTER.test(a.text);
    return oneTitle ? ' ' : '\n\n';
  }
  if (hb) {
    // a big first letter or a bold word inside a paragraph is no heading
    if (samePage && !ended && lower && down < look.pitch * 1.3) return ' ';
    return PART;
  }
  if (ha) {
    if (a.text.length === 1) return /^[AI]$/.test(a.text) ? ' ' : '';
    return '\n\n';
  }

  const edge = column(a, look);
  const first = b.text.split(' ', 1)[0];
  const word = ((b.right - b.left) / b.text.length) * (first.length + 1);
  const left = edge.right - a.right;
  /** the next word had room on this line, so the break was put there on purpose */
  const room = left > word * 1.15 + look.size * 0.5;
  const plenty = left > Math.max(word * 2, look.width * 0.2);
  const goesOn = !ended && lower;
  // small print (figures, boxes, notes) is broken anywhere
  const body = Math.abs(a.size - look.size) < look.size * 0.05 && Math.abs(b.size - look.size) < look.size * 0.05;
  /** a stands alone above b, as a title in ordinary type does */
  const alone = !before || before.page !== a.page || a.top - before.top > look.pitch * 1.4 || ENDS_SENTENCE.test(before.text);

  // a short line without an end, after a full stop: a title in ordinary type
  const short = b.right - b.left < look.width * 0.6 && !/[.!?…:,;]["'”’)\]]*$/.test(b.text);
  if (ended && short && next && next.page === b.page && !LOWER.test(next.text)) return !samePage || down > look.pitch * 1.35 ? PART : '\n\n';

  if (LIST_ITEM.test(b.text) && (ended || room || LIST_ITEM.test(a.text))) return '\n\n';
  const column2 = samePage && down < 0;
  if (!samePage || column2) {
    if (goesOn && !(body && plenty && alone)) return ' ';
    // the page was left early: a new chapter
    if (!samePage && a.bottom < look.foot - look.pitch * 5) return PART;
    if (room) return '\n\n';
    return ended && indented(b, look) ? '\n\n' : ' ';
  }
  // verses stop far from the edge, line after line
  if (goesOn) return body && ((plenty && alone) || left > look.width * 0.3) ? '\n\n' : ' ';
  if (down > look.pitch * 2.6) return PART;
  if (down > look.pitch * 1.35) return '\n\n';
  if (room) return '\n\n';
  return ended && indented(b, look) ? '\n\n' : ' ';
}

function indented(l: Line, look: Look) {
  const by = l.left - column(l, look).left;
  return by > look.size * 0.6 && by < look.size * 6;
}

const PAGE_NUMBER = /^(?:page )?[-–— ]*(?:\d{1,4}|[ivxl]{1,7})[-–— ]*(?:(?:of|\/) ?\d{1,4})?$/i;

/**
 * Leaves out what is printed on every page: page numbers and the running title at the top or
 * bottom, which may differ between chapters and between left and right pages.
 */
export function withoutFurniture<T>(pages: T[][], text: (line: T) => string): T[][] {
  const plain = (line: T) => text(line).replace(/\d+/g, '#').toLowerCase();
  const ends = (lines: T[]) => new Set([...lines.slice(0, 2), ...lines.slice(-2)].map(plain));
  const all = pages.map(ends);
  const seen = new Map<string, number>();
  for (const set of all) for (const l of set) seen.set(l, (seen.get(l) ?? 0) + 1);
  const printed = (line: T | undefined, page: number) => {
    if (line === undefined) return false;
    if (PAGE_NUMBER.test(text(line))) return true;
    // the end of a sentence is text, however often it comes
    if (/^\p{Ll}.*[.!?]$/u.test(text(line))) return false;
    const p = plain(line);
    const often = seen.get(p) ?? 0;
    if (pages.length < 4 || often < 3) return false;
    return often >= pages.length * 0.3 || [-2, -1, 1, 2].filter((d) => all[page + d]?.has(p)).length >= 2;
  };
  return pages.map((lines, page) => {
    let [from, to] = [0, lines.length];
    for (let k = 0; k < 2 && printed(lines[from], page) && from < to; k++) from++;
    for (let k = 0; k < 2 && printed(lines[to - 1], page) && to > from; k++) to--;
    return lines.slice(from, to);
  });
}
