/**
 * Finds every sentence Cobra reads back on the pages of the original PDF. The text that is
 * read has been cleaned (running titles, line breaks and hyphens are gone), so only letters
 * and numbers are compared.
 */
export type PdfPlaces = {
  /** where a sentence is printed: [page, first character, length, page, ...] */
  sentence(i: number): number[];
  /** the same for a part of it, given as characters of the sentence */
  part(i: number, from: number, to: number): number[];
  /** the sentence printed at a character of a page, or the first one after it */
  sentenceAt(page: number, char: number): number;
};

const LETTER = /[\p{L}\p{N}]/u;

function isLetter(text: string, i: number) {
  const c = text.charCodeAt(i);
  if (c < 128) return (c > 47 && c < 58) || (c > 64 && c < 91) || (c > 96 && c < 123);
  // the second half of a character that takes two
  if (c >= 0xdc00 && c <= 0xdfff) return i > 0 && LETTER.test(String.fromCodePoint(text.codePointAt(i - 1)!));
  return LETTER.test(String.fromCodePoint(text.codePointAt(i)!));
}

/** The letters of a text in lower case (one for one), and where each one was. */
function lettersOf(text: string) {
  const at: number[] = [];
  const out: string[] = [];
  for (let i = 0; i < text.length; i++) {
    if (!isLetter(text, i)) continue;
    const low = text[i].toLowerCase();
    out.push(low.length === 1 ? low : text[i]);
    at.push(i);
  }
  return { letters: out.join(''), at };
}

/** How many letters are compared at a time, and how many may be skipped (running titles, notes). */
const CHUNK = 14;
const SKIP = 900;

export function findPlaces(pages: string[], sentences: string[]): PdfPlaces {
  const starts: number[] = [];
  let length = 0;
  for (const p of pages) {
    starts.push(length);
    length += p.length + 1;
  }
  const all = pages.join('\n');
  const { letters, at } = lettersOf(all);

  /** for each sentence, runs of letters: [first, how many, first, how many, ...] */
  const runs: number[][] = [];
  let cursor = 0;
  let missed = 0;
  for (const s of sentences) {
    const want = lettersOf(s).letters;
    const found: number[] = [];
    let i = 0;
    let from = cursor;
    while (i < want.length) {
      const chunk = want.slice(i, i + CHUNK);
      // a short chunk is easily found in the wrong place, so it may not be far away
      const reach = Math.min(SKIP, chunk.length * 60) + (i ? 0 : missed * 2);
      const j = letters.slice(from, from + reach + chunk.length).indexOf(chunk);
      if (j < 0) break;
      const first = from + j;
      let n = chunk.length;
      while (i + n < want.length && letters[first + n] === want[i + n]) n++;
      found.push(first, n);
      i += n;
      from = first + n;
    }
    if (found.length) {
      cursor = from;
      missed = 0;
    } else missed += want.length;
    runs.push(found);
  }

  const pageOf = (char: number) => {
    let [low, high] = [0, starts.length - 1];
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (starts[mid] <= char) low = mid;
      else high = mid - 1;
    }
    return low;
  };

  /** Letters first..last as ranges, one per page they are on. */
  const ranges = (first: number, last: number, out: number[]) => {
    let from = at[first];
    let page = pageOf(from);
    let to = from;
    for (let k = first; k <= last; k++) {
      const c = at[k];
      if (page + 1 < starts.length && c >= starts[page + 1]) {
        out.push(page, from - starts[page], to - from);
        from = c;
        page = pageOf(c);
      }
      to = c + 1;
    }
    // the full stop or quotation mark belongs to it
    while (to < all.length && to - at[last] < 4 && /[^\s\p{L}\p{N}]/u.test(all[to])) to++;
    out.push(page, from - starts[page], to - from);
  };

  const inRuns = (i: number, skip: number, take: number) => {
    const out: number[] = [];
    const own = runs[i] ?? [];
    for (let r = 0; r < own.length && take > 0; r += 2) {
      const n = own[r + 1];
      if (skip >= n) {
        skip -= n;
        continue;
      }
      const used = Math.min(take, n - skip);
      ranges(own[r] + skip, own[r] + skip + used - 1, out);
      take -= used;
      skip = 0;
    }
    return out;
  };

  return {
    sentence: (i) => inRuns(i, 0, Infinity),
    part(i, from, to) {
      const text = sentences[i] ?? '';
      const before = lettersOf(text.slice(0, from)).letters.length;
      return inRuns(i, before, lettersOf(text.slice(from, to)).letters.length);
    },
    sentenceAt(page, char) {
      const spot = (starts[page] ?? 0) + char;
      let last = 0;
      for (let i = 0; i < runs.length; i++) {
        const own = runs[i];
        if (!own.length) continue;
        last = i;
        if (at[own[own.length - 2] + own[own.length - 1] - 1] >= spot) return i;
      }
      return last;
    },
  };
}
