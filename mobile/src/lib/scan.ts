import type { PageLines } from '@/lib/pdf-text';

/** A line the phone found on a picture of a page. The box is left, right, top, bottom, in points. */
export type ScanLine = { text: string; box: number[]; words: number[] };
export type ScannedPage = { width: number; height: number; lines: ScanLine[] };

/** A scanned page in the form other PDF pages have, plus where each word is. */
export type ReadPage = {
  text: string;
  /** as lib/pdf-text.ts wants them */
  lines: PageLines;
  /** first character, length, then left, right, top and bottom edge as parts of the page (0 to 1) */
  words: number[];
};

const WORD = 6;

export function readScan({ width, height, lines }: ScannedPage): ReadPage {
  const ordered = inReadingOrder(
    lines.filter((l) => /[\p{L}\p{N}]/u.test(l.text)),
    width,
  );
  const sizes = typeSizes(ordered);
  let text = '';
  const out: PageLines = [];
  const words: number[] = [];
  ordered.forEach((l, i) => {
    if (text) text += '\n';
    const start = text.length;
    text += l.text;
    const [left, right, top, bottom] = l.box;
    out.push(start, l.text.length, left, right, top, bottom, sizes[i], 0);
    for (let w = 0; w + WORD <= l.words.length; w += WORD) {
      const [at, length, x0, x1, y0, y1] = l.words.slice(w, w + WORD);
      words.push(start + at, length, part(x0, width), part(x1, width), part(y0, height), part(y1, height));
    }
  });
  return { text, lines: out, words };
}

const part = (at: number, whole: number) => Math.round((at / whole) * 1e4) / 1e4;
const middle = (n: number[]) => [...n].sort((a, b) => a - b)[Math.floor(n.length / 2)] ?? 0;

/**
 * The type size of each line. A box is only as tall as its letters ("on" is lower than "high"),
 * so sizes near the usual one count as the usual one.
 */
function typeSizes(lines: ScanLine[]): number[] {
  const raw = lines.map(({ text, box }) => {
    const above = /[\p{Lu}\p{N}bdfhklt"“”'‘’!?(]/u.test(text) ? 0.74 : 0.52;
    const below = /[gjpqyQ,;()]/.test(text) ? 0.22 : 0;
    return (box[3] - box[2]) / (above + below);
  });
  const usual = middle(lines.flatMap((l, i) => Array.from({ length: Math.ceil(l.text.length / 10) }, () => raw[i])));
  return raw.map((s) => (s > usual * 0.72 && s < usual * 1.3 ? usual : s));
}

/** Top to bottom, but one column after the other where a page has columns. */
function inReadingOrder(lines: ScanLine[], width: number): ScanLine[] {
  const down = [...lines].sort((a, b) => a.box[2] - b.box[2] || a.box[0] - b.box[0]);
  const gutter = findGutter(down, width);
  if (gutter === null) return rows(down);
  const out: ScanLine[] = [];
  let [left, right]: ScanLine[][] = [[], []];
  const flush = () => {
    out.push(...inReadingOrder(left, width / 2), ...inReadingOrder(right, width / 2));
    [left, right] = [[], []];
  };
  for (const l of down) {
    if (l.box[1] <= gutter + 1) left.push(l);
    else if (l.box[0] >= gutter - 1) right.push(l);
    else {
      // a title or picture text across the page: the columns above it come first
      flush();
      out.push(l);
    }
  }
  flush();
  return out;
}

/** Pieces of one printed line, which the phone may find in any order, from left to right. */
function rows(down: ScanLine[]): ScanLine[] {
  const out: ScanLine[][] = [];
  for (const l of down) {
    const row = out[out.length - 1];
    const first = row?.[0].box;
    const mid = (l.box[2] + l.box[3]) / 2;
    if (first && mid > first[2] && mid < first[3] && row.every((o) => l.box[0] >= o.box[1] - 2 || l.box[1] <= o.box[0] + 2)) row.push(l);
    else out.push([l]);
  }
  return out.flatMap((row) => row.sort((a, b) => a.box[0] - b.box[0]));
}

/** Where the empty strip between two columns is, or null when the page has one column. */
function findGutter(lines: ScanLine[], width: number): number | null {
  if (lines.length < 8) return null;
  let best: { x: number; crossing: number } | null = null;
  for (const { box } of lines) {
    const x = box[1];
    const left = lines.filter((l) => l.box[1] <= x + 1);
    const right = lines.filter((l) => l.box[0] >= x + 1);
    if (left.length < 4 || right.length < 4) continue;
    const crossing = lines.length - left.length - right.length;
    if (crossing > lines.length * 0.3 || (best && crossing >= best.crossing)) continue;
    // columns of text are wide and stand side by side; page numbers in a list of contents are not
    const wide = (side: ScanLine[]) => middle(side.map((l) => l.box[1] - l.box[0])) > width * 0.18;
    const span = (side: ScanLine[]) => [Math.min(...side.map((l) => l.box[2])), Math.max(...side.map((l) => l.box[3]))];
    const [a, b] = [span(left), span(right)];
    const beside = Math.min(a[1], b[1]) - Math.max(a[0], b[0]);
    if (wide(left) && wide(right) && beside > Math.min(a[1] - a[0], b[1] - b[0]) * 0.5) best = { x: x + 1, crossing };
  }
  return best?.x ?? null;
}
