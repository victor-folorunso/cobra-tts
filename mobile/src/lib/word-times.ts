/** A stretch of near silence inside a finished sentence, in seconds from its start. */
export type Pause = [from: number, to: number];
/** Where a word sits in its sentence, and when the voice reaches it. */
export type WordTime = { start: number; end: number; at: number };

/** Cost, in seconds, of a pause that is not at punctuation, or that no word boundary explains. */
const UNMARKED = 0.35;
const UNEXPLAINED = 0.45;

/**
 * Works out when each word of a sentence is spoken. The voices do not say, so this fits the
 * words between the pauses really heard in the audio: most of them fall at punctuation. The
 * time between two pauses is shared out by how long each word takes to say.
 */
export function wordTimes(text: string, seconds: number, pauses: Pause[]): WordTime[] {
  const words = spokenWords(text);
  if (!words.length || !(seconds > 0)) return [];

  const lead = pauses.find(([from]) => from <= 0.01)?.[1] ?? 0;
  const tail = pauses.find(([, to]) => to >= seconds - 0.02)?.[0] ?? seconds;
  const inner = pauses.filter(([from, to]) => from > lead && to < tail);
  const quiet = inner.reduce((sum, [from, to]) => sum + to - from, 0);
  const speech = Math.max(0.05, tail - lead - quiet);

  const total = words.reduce((sum, w) => sum + w.length, 0);
  // Speaking time (pauses left out) before each word, if every word went at the same pace.
  const before = [0];
  for (const w of words) before.push(before[before.length - 1] + (w.length / total) * speech);

  const breaks = matchPauses(words, before, inner, lead);
  const out: WordTime[] = [];
  const edges = [{ word: 0, from: lead, to: lead }, ...breaks, { word: words.length, from: tail, to: tail }];
  for (let e = 1; e < edges.length; e++) {
    const [left, right] = [edges[e - 1], edges[e]];
    const scale = (right.from - left.to) / Math.max(0.001, before[right.word] - before[left.word]);
    for (let w = left.word; w < right.word; w++) {
      out.push({ start: words[w].start, end: words[w].end, at: left.to + (before[w] - before[left.word]) * scale });
    }
  }
  return out;
}

/** The word being spoken at `time`, or -1 before the first one. */
export function wordAt(times: WordTime[], time: number): number {
  let i = -1;
  while (i + 1 < times.length && times[i + 1].at <= time) i++;
  return i;
}

type Word = { start: number; end: number; length: number; marked: boolean };

function spokenWords(text: string): Word[] {
  const words: Word[] = [];
  // "well-known" is one word; "stop—then" is two
  for (const m of text.matchAll(/[^\s—–]+[—–]*/g)) {
    const length = spokenLength(m[0]);
    const end = m.index + m[0].length;
    const last = words[words.length - 1];
    if (length) words.push({ start: m.index, end, length, marked: /[,;:.!?…—–)]["'”’)\]]*$/.test(m[0]) });
    // a lone dash or bullet is not spoken, but the voice often stops there
    else if (last) last.marked = true;
  }
  return words;
}

/** Roughly how long a word takes to say, counted in letters. 0 when there is nothing to say. */
function spokenLength(word: string): number {
  const letters = word.match(/\p{L}/gu)?.length ?? 0;
  const digits = word.replace(/(?<=\d)[.,](?=\d)/g, '').match(/\d+/g) ?? [];
  if (!letters && !digits.length) return 0;
  // "NASA" may be spelled out; "1998" is said as several words, "3,000" as two
  const spelled = letters > 1 && letters <= 5 && !/\p{Ll}/u.test(word) ? letters * 1.5 : letters;
  const numbers = digits.reduce((sum, d) => sum + d.replace(/0+$/, '').length * 5 + (/0{2,}$/.test(d) ? 7 : 1), 0);
  return spelled + numbers + 1.5;
}

/** Decides before which word each pause falls: the cheapest matching that keeps their order. */
function matchPauses(words: Word[], before: number[], pauses: Pause[], lead: number) {
  if (!pauses.length || words.length < 2) return [];
  let spoken = 0;
  let last = lead;
  const heard = pauses.map(([from, to]) => {
    spoken += from - last;
    last = to;
    return spoken;
  });
  // best[p][w]: the cheapest way to place the first p pauses before word w or an earlier one
  const best = [new Array<number>(words.length).fill(0)];
  const used: boolean[][] = [[]];
  for (let p = 1; p <= pauses.length; p++) {
    const [from, to] = pauses[p - 1];
    const skip = UNEXPLAINED * Math.min(1.5, (to - from) / 0.15);
    best.push([best[p - 1][0] + skip]);
    used.push([false]);
    for (let w = 1; w < words.length; w++) {
      const here = best[p - 1][w - 1] + Math.abs(before[w] - heard[p - 1]) + (words[w - 1].marked ? 0 : UNMARKED);
      const none = best[p - 1][w] + skip;
      const earlier = best[p][w - 1];
      best[p].push(Math.min(here, none, earlier));
      used[p].push(here < none && here < earlier);
    }
  }
  const breaks: { word: number; from: number; to: number }[] = [];
  let w = words.length - 1;
  for (let p = pauses.length; p > 0; ) {
    if (used[p][w]) {
      breaks.unshift({ word: w, from: pauses[p - 1][0], to: pauses[p - 1][1] });
      p--;
      w--;
    } else if (w > 0 && best[p][w] === best[p][w - 1]) w--;
    else p--;
  }
  return breaks;
}
