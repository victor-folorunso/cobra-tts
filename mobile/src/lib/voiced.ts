import { numbers } from './numbers.ts';
import { MONTHS, symbols } from './symbols.ts';

/**
 * What the voice is given for a sentence. The page keeps the words as they were written; this
 * only turns marks the voices skip, stumble over or read out into ones they pause for.
 */
export function voiced(text: string, ends = false, voice = ''): string {
  // the mark of a list item goes first, or it would count as a sign
  const line = text.replace(/^\s*[•●▪■◦‣∙·*+]\s+(?=[\p{L}\p{N}"“])/u, '');
  let t = hyphens(symbols(line, !/^[efip][fm]_/.test(voice)), voice)
    .replace(/[•●▪■◦‣∙·*]/g, ' ')
    // "wait..." and ". . ." are one mark
    .replace(/\.(?:\s?\.){2,}/g, '…')
    .replace(/…[.…]+/g, '…')
    // "What?!" is a question, "No!!!" one exclamation
    .replace(/[!?]{2,}/g, (m) => (m.includes('?') ? '?' : '!'))
    .replace(/…?([!?])…?/g, '$1')
    // dashes used as pauses: "word -- word", "word - word", "word – word", "word—word"
    .replace(/\s*(?:--+|—+|―)\s*|\s+[-–]\s+/g, ' — ');
  t = singleQuotes(t)
    // item(s), f(x)
    .replace(/(\p{L})\((e?s)\)/gu, '$1$2')
    .replace(/([\p{L}\p{N}])\(([^()]*)\)/gu, '$1 $2')
    // (an aside) and [a note] are set apart the way commas do it
    .replace(/\s*[([{]\s*/g, (m, at: number) => (at === 0 ? '' : /[\s]/.test(m) ? ', ' : ' '))
    .replace(/\s*[)\]}]+/g, (m, at: number, all: string) => (/^\s*(?:[.,;:!?…—]|$)/.test(all.slice(at + m.length)) ? '' : /^\s/.test(all.slice(at + m.length)) ? ',' : ' '))
    // a space left out after a mark: "first,second"
    .replace(/([,;!?])(?=\p{L})/gu, '$1 ')
    .replace(/\s+([,;:.!?…])(?!\d)/g, '$1')
    // but "at 9 a.m., on Friday" keeps its comma
    .replace(/(?<!\.\p{L})([,;:.!?…—])\s*,/gu, '$1')
    .replace(/[,;:]\s*—/g, ' —')
    .replace(/^[\s,;:—]+/, '')
    .replace(/\s*—\s*(["”’]*)$/, '…$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (!/^[efip][fm]_/.test(voice)) t = numbers(t, /^b[fm]_/.test(voice));
  // a title or a line without a full stop still comes to an end
  if (ends) t = t.replace(/([\p{L}\p{N}%])(["'”’]*)$/u, '$1.$2').replace(/[,;:](["'”’]*)$/, '.$1');
  return t;
}

/** "to" and "minus" for the voices that read other languages (their names start this way). */
const WORDS: Record<string, [to: string, minus: string]> = {
  e: ['a', 'menos'], f: ['à', 'moins'], i: ['a', 'meno'], p: ['a', 'menos'],
};
const DAY_OR_MONTH = /^(?:mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;

/**
 * The same little line joins words, sets a thought apart, means "to" or means "minus". The voices
 * pause at it or skip it at the wrong moment, so each kind is written the way it should be said.
 */
function hyphens(text: string, voice: string): string {
  const other = /^[efip][fm]_/.test(voice) ? WORDS[voice[0]] : null;
  const [to, minus] = other ?? ['to', 'minus'];
  let t = text
    // look-alikes from PDFs and web pages
    .replace(/[\u2010\u2011\uFE63\uFF0D]/g, '-')
    .replace(/\u2012/g, '–')
    .replace(/[\u037E\uFF1B]/g, ';')
    // the dash that starts a list item or a line of dialogue
    .replace(/^\s*[-–—]+(?:\s+|(?=[\p{L}"“‘]))/u, '');
  if (!other) t = t.replace(/(?<![\d-])((?:1\d|20)\d\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?![\d-])/g, (_, y: string, m: string, d: string) => `${MONTHS[+m - 1]} ${+d}, ${y}`);
  t = t
    // 555-1234, 020-7946-0958: a phone number is read digit by digit
    .replace(/(?<![\d-])\+?(?:\d{1,4}-)*\d{3,4}-\d{4}(?![\d-])/g, (m) => /^(?:1\d|20)\d\d-\d{4}$/.test(m) ? m : m.replace(/\d(?=\d)/g, '$& ').replace(/-/g, ', '))
    // 10–20, 5-10, 1990-1995, but not the parts of a phone number
    .replace(/(?<![\p{L}\d.,:/-])([$£€]?\d+(?:[.,:]\d+)*%?)(\s?[-–]\s?)([$£€]?\d+(?:[.,:]\d+)*)(?![\d-]|–\d)/gu, (all, a: string, dash: string, b: string) => {
      if (a === b || (a === '9' && b === '11') || (a === '24' && b === '7')) return `${a} ${b}`;
      const year = /^(?:1\d|20)\d\d$/;
      const long = /^\d{4,}$/;
      const years = year.test(a) && (year.test(b) || b.length === 2);
      if (dash.includes('–') || years || !(long.test(a) || long.test(b))) return `${a} ${to} ${b}`;
      return `${a}, ${b}`;
    })
    .replace(/(?<=\d)\s?\u2212\s?(?=\d)|(?<=\s)\u2212(?=\s)/g, ` ${minus} `)
    .replace(/(^|[\s(])[-–\u2212](?=[$£€]?\.?\d)/g, `$1${minus} `)
    .replace(/\u2212/g, '-')
    .replace(/(?<=\d)-(?=\d)/g, ', ')
    // pre- and post-war
    .replace(/(\p{L})-\s+(?=(?:and|or|to|nor|but|y|o|et|ou|e)\s+[\p{L}\p{N}]+-)/gu, '$1 ')
    // a dash with its space left out on one side: "he stopped- and", "he stopped -and"
    .replace(/(?<=[\p{L}\p{N}.,;:!?"”’)])\s*[-–]\s+|\s+[-–](?=[\p{L}"“‘(])|(?<=[.,;:!?"”)])[-–](?=\p{L})/gu, ' — ')
    // Mon–Fri, London–Paris, stop–then go
    .replace(/(\p{L}+)–(?=(\p{L}+))/gu, (_, a: string, b: string) =>
      DAY_OR_MONTH.test(a) && DAY_OR_MONTH.test(b) ? `${a} ${to} ` : /^\p{Lu}/u.test(a) && /^\p{Lu}/u.test(b) ? `${a} ` : `${a} — `,
    )
    .replace(/(?<=\p{L})-(["”’]*)$/u, '$1');
  // "I-I don't" and "w-w-what"
  t = t.replace(/\b(I)-(?=I\b)/g, '$1, ').replace(/\b([b-df-hj-np-tv-z])-(?=\1)/gi, '');
  // well-known, COVID-19, 3-year-old. Other languages need theirs: "est-ce", "peut-être".
  return other ? t : t.replace(/\be-mail/gi, (m) => m.replace('-', '')).replace(/\bre-(?=[aeiou])/gi, 'ree ').replace(/\bco-op/gi, (m) => m.replace('-', '\u2011')).replace(/(?<=[\p{L}\p{N}])[-–](?=[\p{L}\p{N}])/gu, ' ').replace(/\u2011/g, '-');
}

/** ‘Come here,’ she said: quotation marks, unlike the ones in don't, dogs' and 'tis. */
function singleQuotes(text: string) {
  const short = /^['‘’](?:tis|twas|em|cause|til|bout|n|round|cos|\d\ds?)\b/i;
  return text.replace(/(^|[\s(—“"])['‘](?=[\p{L}\p{N}])([^'‘’]*(?:['’]\p{L}[^'‘’]*)*)['’](?![\p{L}\p{N}])/gu, (all, before: string, inside: string) =>
    short.test(all.slice(before.length)) ? all : `${before}“${inside}”`,
  );
}
