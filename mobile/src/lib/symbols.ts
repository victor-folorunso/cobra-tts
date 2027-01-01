/**
 * Signs that are not sentence marks: "&", "/", "°", "[3]", "*", "→", web addresses, emoji. The
 * voices skip them, spell them out or trip over them, so they are written the way they are said,
 * or left out when nobody would say them. `english` is false for voices of other languages,
 * which only get the ones that need no words.
 */
export function symbols(text: string, english: boolean): string {
  let t = text
    // soft hyphens, joined letters and wide marks from PDFs and web pages
    .replace(/[\u00AD\u200B-\u200F\u2028-\u202E\u2060-\u2064\uFEFF\uFE0E\uFE0F]/g, '')
    .replace(/[†‡¶®™℠]/g, '')
    .replace(/[\uFB00-\uFB06\uFF01-\uFF0C\uFF0E-\uFF1A\uFF1C-\uFF5E\u2100-\u214F\u3000]/g, (c) => c.normalize('NFKC'))
    .replace(/[\u02BC\u2032\u00B4`\u201B]/g, "'")
    .replace(/(?<=[\p{L}\p{N}.,!?])“(?=\W|$)/gu, '”')
    .replace(/[«»„‟\u2033\u301D-\u301F]/g, '"')
    .replace(/[‹›‚]/g, "'")
    .replace(/‽/g, '?')
    .replace(/。/g, '. ')
    .replace(/[、،]/g, ', ')
    // notes in the margin: "the king[3]", "the king.¹", "the king†"
    .replace(/\s*\[\d{1,3}(?:\s*[,–-]\s*\d{1,3})*\]/g, '')
    .replace(/(?<=\p{L}{2}|[.,;:!?"”’)])[¹²³⁰⁴-⁹]+/gu, (m, at: number, all: string) => (/\b[kcm]?m$/.test(all.slice(0, at)) ? m : ''))
    // *strong*, _slanted_, ~~gone~~
    .replace(/(?<![\p{L}\p{N}])(\*{1,3}|_{1,3}|~~)(?=\S)([^*_~\n]*[^\s*_~])\1(?![\p{L}\p{N}])/gu, '$2')
    .replace(/_{2,}|\*{2,}|~{2,}|={2,}|#{2,}/g, ' ');
  if (english) t = spoken(t);
  return t
    .replace(/\s*(?:[→⇒➔➜►▶|¦]|->|=>)\s*/g, ', ')
    // whatever is left has no sound: emoji, stars, ticks, stray signs
    .replace(/[\p{Extended_Pictographic}\p{So}\p{Sk}\p{Co}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u20E3]/gu, (c) => (/[\d#*°©]/.test(c) ? c : ' '))
    .replace(/[\\^_~]/g, ' ')
    // "the end.Then", "Note:bring"
    .replace(/(?<=\p{Ll}{2})([.:])(?=\p{Lu}\p{Ll})/gu, '$1 ')
    .replace(/(?<=\p{L}{2}):(?=\p{L}{2})/gu, ': ')
    // "...and then"
    .replace(/^\s*(?:…|\.{2,})\s*(?=[\p{L}"“])/u, '')
    // "Well,, yes", "Really?."
    .replace(/,(?:\s*,)+/g, ',')
    .replace(/([!?])\s*[.,;:]+(?=\s|$)/g, '$1')
    .replace(/([,;:])\s*([.!?])(?=\s|$)/g, '$2');
}

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS: Record<string, string> = {
  mon: 'Monday', tue: 'Tuesday', tues: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', thur: 'Thursday', thurs: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday',
  jan: 'January', feb: 'February', mar: 'March', apr: 'April', may: 'May', jun: 'June', jul: 'July', aug: 'August', sep: 'September', sept: 'September', oct: 'October', nov: 'November', dec: 'December',
};
const NAMES = Object.keys(DAYS).join('|');
const FRACTIONS: Record<string, string> = {
  '½': 'a half', '⅓': 'a third', '⅔': 'two thirds', '¼': 'a quarter', '¾': 'three quarters', '⅛': 'an eighth', '⅜': 'three eighths', '⅝': 'five eighths', '⅞': 'seven eighths', '⅕': 'a fifth',
  '1/2': 'a half', '1/3': 'a third', '2/3': 'two thirds', '1/4': 'a quarter', '3/4': 'three quarters',
};
const UNITS: Record<string, string> = { km: 'kilometers', m: 'meters', cm: 'centimeters', mm: 'millimeters', ft: 'feet', mi: 'miles', in: 'inches' };
const PER: Record<string, string> = { h: 'hour', hr: 'hour', s: 'second', min: 'minute', kg: 'kilogram', l: 'liter', mo: 'month', yr: 'year', wk: 'week' };

/** Signs that English says as words. */
function spoken(text: string): string {
  const address = (a: string) => a.replace(/^(?:https?:\/\/)?(?:www\.)?|\/$/gi, '').replace(/[?#].*$/, '').replace(/\./g, ' dot ').replace(/\//g, ' slash ').replace(/@/g, ' at ').replace(/[-_]/g, ' ').replace(/\s+/g, ' ');
  return (
    text
      // the address without the mark that ends the sentence
      .replace(/(?:https?:\/\/|www\.)[^\s<>"”)]*[^\s<>"”).,;:!?]/gi, address)
      .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, address)
      .replace(/(?<![\w.@/])[a-z][\w-]*(?:\.[a-z][\w-]*)*\.(?:com|org|net|io|app|dev|edu|gov|co\.uk)(?:\/[\w/-]*)?(?![\w@])/gi, address)
      .replace(/(?<=\w)\.(?=(?:pdf|txt|docx?|pptx?|xlsx?|epub|html?|js|ts|py|csv|jpe?g|png|gif|mp[34]|zip|exe)\b)/gi, ' dot ')
      // the short forms that one of the voices spells out
      .replace(/\be\.\s?g\.(?!\p{L})/giu, 'for example')
      .replace(/\bi\.\s?e\.(?!\p{L})/giu, 'that is')
      .replace(/\bvs\.?(?=\s)/gi, 'versus')
      .replace(/\bapprox\.(?=\s)/gi, 'approximately')
      .replace(/\bProf\.(?=\s)/g, 'Professor')
      .replace(/\betc\.?(?=[,;:])/g, 'et cetera')
      .replace(/\betc\.?(?=(["'”’)]*)(?:\s+(.)|$))/gu, (_, _q: string, next?: string) => (next && next === next.toLowerCase() ? 'et cetera' : 'et cetera.'))
      // Mon–Fri, Jan-Mar
      .replace(new RegExp(`\\b(${NAMES})\\.?\\s?[-–—/]\\s?(${NAMES})\\b\\.?(?=\\s*(.?))`, 'gi'), (_, a: string, b: string, next: string) =>
        `${DAYS[a.toLowerCase()]} to ${DAYS[b.toLowerCase()]}${next ? '' : '.'}`)
      // 6'2"
      .replace(/(\d)'\s?(\d{1,2})(?:"|'')/g, '$1 foot $2')
      // 2½, 2 1/2, ¾ of it
      .replace(/(\d)?\s?([½⅓⅔¼¾⅛⅜⅝⅞⅕])/g, (_, n: string | undefined, f: string) => (n ? `${n} and ${FRACTIONS[f]}` : FRACTIONS[f]))
      .replace(/(?<![\d/.,])(?:(\d+) )?([123]\/[234])(?![\d/])/g, (all, n: string | undefined, f: string) => (FRACTIONS[f] ? (n ? `${n} and ` : '') + FRACTIONS[f] : all))
      .replace(/\b24\/7\b/g, '24 7')
      .replace(/\bw\/o\b/gi, 'without')
      .replace(/\bw\/(?=\s|\p{L})\s?/giu, 'with ')
      // 12/31/2026 and 31/12/2026, when only one of them can be the month
      .replace(/(?<![\d/])(\d{1,2})\/(\d{1,2})\/((?:1\d|20)\d\d)(?![\d/])/g, (all, a: string, b: string, y: string) =>
        +a <= 12 && +a > 0 && +b > 12 && +b < 32 ? `${MONTHS[+a - 1]} ${+b}, ${y}` : +b <= 12 && +b > 0 && +a > 12 && +a < 32 ? `${+a} ${MONTHS[+b - 1]} ${y}` : all)
      // km/h, $5/month, 12/31/2026, 7/10, and/or
      .replace(/\b(km|m|cm|mm|ft|mi|in)\/(h|hr|s|min)\b/g, (_, u: string, p: string) => `${UNITS[u]} per ${PER[p]}`)
      .replace(/(?<=\d\s?\p{L}{0,3})\/(h|hr|s|min|kg|l|mo|yr|wk|second|minute|hour|day|night|week|month|year|person|kilo)\b/giu, (_, p: string) => ` per ${PER[p.toLowerCase()] ?? p}`)
      .replace(/(?<=\d)\/(?=\d+\/\d)|(?<=\d\/\d{1,2})\/(?=\d)/g, ' ')
      .replace(/(?<!\d)(\d{1,2}) (\d{1,2}) (\d{4})(?!\d)/g, '$1, $2, $3')
      .replace(/(?<=\d)\/(?=\d)/g, ' out of ')
      .replace(/\b(s?he|his|him|hers?|they|them|theirs?)\/(?=(?:s?he|his|him|hers?|they|them|theirs?)\b)/gi, '$1 or ')
      .replace(/\s*\/+\s*/g, ' ')
      .replace(/(?<=\d)\s?(km|m|cm|mm|ft|mi|in)[²³]/g, (m, u: string) => ` ${m.endsWith('²') ? 'square' : 'cubic'} ${UNITS[u]}`)
      .replace(/²/g, ' squared')
      .replace(/³/g, ' cubed')
      .replace(/°\s?C\b/g, ' degrees Celsius')
      .replace(/°\s?F\b/g, ' degrees Fahrenheit')
      .replace(/°(?=\s(?:turn|angle|view|bend|rotation|corner)\b)/g, ' degree')
      .replace(/°/g, ' degrees')
      // C++, C#, 18+, 2 + 2 = 4
      .replace(/(?<=\p{L})\+\+/gu, ' plus plus')
      .replace(/\b([A-Z])#(?!\w)/g, '$1 sharp')
      .replace(/#\s?(?=\d)/g, 'number ')
      .replace(/#(?=\p{L})/gu, 'hashtag ')
      .replace(/\s*\+\s*(?=\d)|(?<=\d)\s?\+|(?<=\p{L})\s*\+\s*(?=\p{L})/gu, ' plus ')
      .replace(/(?<=\d)[×x](?=\d)/g, ' by ')
      .replace(/\s?×\s?/g, ' times ')
      .replace(/\s?÷\s?/g, ' divided by ')
      .replace(/\s?±\s?/g, ' plus or minus ')
      .replace(/\s?≈\s?|~\s?(?=\d)/g, ' about ')
      .replace(/\s?≠\s?/g, ' is not equal to ')
      .replace(/\s?(?:≥|>=)\s?/g, ' at least ')
      .replace(/\s?(?:≤|<=)\s?/g, ' at most ')
      .replace(/\s?<\s?(?=[\d$£€])/g, ' less than ')
      .replace(/(?<!-)\s?>\s?(?=[\d$£€])/g, ' more than ')
      .replace(/(?<=[\p{L}\d)])\s?=\s?(?=[\p{L}\d(-])/gu, ' equals ')
      .replace(/[=<>]+(?!\s?\d)(?<![-=]>)/g, ' ')
      // AT&T would be read as the word "at"
      .replace(/\b([A-Z]{2,3})&(?=[A-Z]\b)/g, (_, a: string) => `${[...a].join('.')}. and `)
      .replace(/\s*&\s*/g, ' and ')
      .replace(/(?<=^|\s)@(?=\w)/g, 'at ')
      .replace(/§+\s?/g, 'section ')
      .replace(/©\s?/g, 'copyright ')
      // ratios, but not the time of day: 3:1, 16:9
      .replace(/(?<![\d:])(\d{1,3}):(\d)(?![\d:])/g, '$1 to $2')
  );
}
