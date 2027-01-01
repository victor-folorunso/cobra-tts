import { MONTHS } from './symbols.ts';

/**
 * Numbers in words: the voices leave some of them out ("3.14") or misread them ("2026", "3%",
 * "$1,250"), each in its own way. English only.
 */
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = '- - twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const SCALES = ['', 'thousand', 'million', 'billion', 'trillion'];
const IRREGULAR: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
const MONEY: Record<string, [one: string, many: string, cent: string, cents: string]> = {
  $: ['dollar', 'dollars', 'cent', 'cents'],
  '£': ['pound', 'pounds', 'penny', 'pence'],
  '€': ['euro', 'euros', 'cent', 'cents'],
  '¥': ['yen', 'yen', '', ''],
  '₦': ['naira', 'naira', 'kobo', 'kobo'],
  '₹': ['rupee', 'rupees', 'paisa', 'paise'],
};
const BIG: Record<string, string> = { k: 'thousand', m: 'million', mn: 'million', bn: 'billion', b: 'billion', tn: 'trillion' };

/** "1,250" → "one thousand two hundred fifty" */
function whole(digits: string, and: string): string {
  const n = digits.replace(/,/g, '').replace(/^0+(?=\d)/, '');
  if (n.length > 15) return each(n);
  const below1000 = (v: number, last: boolean): string => {
    const h = Math.floor(v / 100);
    const rest = v % 100;
    const small = rest < 20 ? ONES[rest] : TENS[Math.floor(rest / 10)] + (rest % 10 ? ` ${ONES[rest % 10]}` : '');
    return [h ? `${ONES[h]} hundred` : '', rest ? `${(h || !last) && and ? and : ''}${small}` : ''].filter(Boolean).join(' ');
  };
  let v = Number(n);
  if (!v) return 'zero';
  const parts: string[] = [];
  for (let i = 0; v > 0; i++, v = Math.floor(v / 1000)) {
    const part = v % 1000;
    // British voices: "one thousand and five"
    if (part) parts.unshift(`${below1000(part, i > 0 || v < 1000)} ${SCALES[i]}`.trim());
  }
  return parts.join(' ');
}

const each = (digits: string) => [...digits].filter((d) => d >= '0' && d <= '9').map((d) => ONES[+d]).join(' ');

/** 1998, 1905, 2007, 2026 */
function year(n: number, and: string): string {
  const [first, last] = [Math.floor(n / 100), n % 100];
  if (n % 1000 === 0 || (first === 20 && last < 10)) return whole(String(n), and);
  return `${whole(String(first), '')} ${last === 0 ? 'hundred' : last < 10 ? `oh ${ONES[last]}` : whole(String(last), '')}`;
}

/** The plural of a number word: twenties, nineteen hundreds */
const plural = (words: string) => (words.endsWith('y') ? `${words.slice(0, -1)}ies` : words.endsWith('x') ? `${words}es` : `${words}s`);

function ordinal(digits: string, and: string): string {
  const words = whole(digits, and).split(' ');
  const last = words.pop()!;
  return [...words, IRREGULAR[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`)].join(' ');
}

/** "3.14" → "three point one four" */
const decimal = (n: string, and: string) => {
  const [a, b] = n.split('.');
  return `${a ? `${whole(a, and)} ` : ''}point ${each(b)}`;
};
const amount = (n: string, and: string) => (n.includes('.') ? decimal(n, and) : whole(n, and));

const N = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+`;

export function numbers(text: string, british = false): string {
  if (!/\d/.test(text)) return text;
  const and = british ? 'and ' : '';
  return (
    text
      .replace(/\b(?:No|Nos)\.\s?(?=\d)/g, 'number ')
      .replace(/\b(Fig|fig|Vol|vol|Ch|ch|Sec|sec|pp|p|Pp)\.\s?(?=\d)/g, (_, w: string) => `${{ fig: 'figure', vol: 'volume', ch: 'chapter', sec: 'section', p: 'page', pp: 'pages' }[w.toLowerCase()]} `)
      // 10am, 10:00 pm
      .replace(/(?<=\d)\s?(am|pm)\b\.?/gi, (_, half: string) => ` ${half[0].toLowerCase()}.m.`)
      // $3.99, £1.5m, €12,000
      .replace(new RegExp(String.raw`([$£€¥₦₹])\s?(${N})(?:\s?(k|m|mn|bn|b|tn)\b|\s(thousand|million|billion|trillion)\b)?`, 'gi'), (_, sign: string, n: string, short?: string, long?: string) => {
        const [one, many, cent, cents] = MONEY[sign];
        const big = long ?? (short && BIG[short.toLowerCase()]);
        if (big) return `${amount(n, and)} ${big} ${many}`;
        const [a, b = ''] = n.split('.');
        if (!cent || (b && b.length !== 2)) return `${amount(n, and)} ${n === '1' ? one : many}`;
        const main = `${whole(a || '0', and)} ${/^0*1$/.test(a) ? one : many}`;
        const rest = +b ? `${whole(b, and)} ${+b === 1 ? cent : cents}` : '';
        return !+a.replace(/,/g, '') && rest ? rest : rest ? `${main} and ${rest}` : main;
      })
      // 10:30, 9:05 a.m., 14:00
      .replace(/(?<![\d:.])(\d{1,2}):([0-5]\d)(?::([0-5]\d))?(?![\d:])(?=(\s?[ap]\.?m\b)?)/gi, (_, h: string, m: string, s?: string, half?: string) => {
        const minutes = +m ? (+m < 10 ? ` oh ${ONES[+m]}` : ` ${whole(m, '')}`) : half || s ? '' : +h > 12 || +h === 0 ? ' hundred' : " o'clock";
        return `${whole(h, '')}${minutes}${s ? ` and ${whole(s, '')} seconds` : ''}`;
      })
      // December 31, 31 December
      .replace(new RegExp(String.raw`\b(${MONTHS.join('|')}) (\d{1,2})(?![\d:%]|[.,]\d)`, 'g'), (_, m: string, d: string) => `${m} ${ordinal(d, and)}`)
      .replace(new RegExp(String.raw`(?<![\d.,:])(\d{1,2}) (?=(?:${MONTHS.join('|')})\b)`, 'g'), (_, d: string) => `${ordinal(d, and)} `)
      // 1st, 22nd
      .replace(/(?<![\d.,])(\d[\d,]*)(?:st|nd|rd|th)\b/gi, (_, n: string) => ordinal(n, and))
      // the 1980s, the '90s
      .replace(/(?<![\d.,])(1\d|20)(\d)0['’]?s\b/g, (_, c: string, t: string) => (t === '0' ? (c === '20' ? 'two thousands' : `${whole(c, '')} hundreds`) : `${whole(c, '')} ${t === '1' ? 'tens' : plural(TENS[+t])}`))
      .replace(/['‘’]?(?<![\d.,])([2-9])0['’]?s\b/g, (_, t: string) => plural(TENS[+t]))
      .replace(/['‘’](\d\d)\b(?!['’])/g, (_, n: string) => (+n < 10 ? `oh ${ONES[+n]}` : whole(n, '')))
      // 1.2.3, 192.168.0.1
      .replace(/(?<![\d.,])\d+(?:\.\d+){2,}/g, (m) => m.split('.').map((n) => whole(n, and)).join(' point '))
      // 3D, H2O, GPT4
      .replace(/(?<=\d)(?=\p{L})|(?<=\p{L})(?=\d)/gu, ' ')
      // the part of a phone number, 007
      .replace(/(?<![\d.,])0\d+(?![\d.,]*\d)/g, each)
      .replace(/(?<![\d.,])\d{10,}(?![\d.,]*\d)/g, each)
      // years
      .replace(/(?<![\d.,])(1[1-9]\d\d|20\d\d)(?![\d%]|[.,]\d)/g, (m) => year(+m, and))
      .replace(new RegExp(`(?<![\\d])(${N})`, 'g'), (m) => amount(m, and))
      .replace(/\s?%/g, ' percent')
  );
}
