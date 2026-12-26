/**
 * What the voice is given for a sentence. The page keeps the words as they were written; this
 * only turns marks the voices skip, stumble over or read out into ones they pause for.
 */
export function voiced(text: string, ends = false): string {
  let t = text
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/^\s*[•●▪■◦‣∙·*]\s+(?=[\p{L}\p{N}"“])/u, '')
    // "wait..." and ". . ." are one mark
    .replace(/\.(?:\s?\.){2,}/g, '…')
    .replace(/…[.…]+/g, '…')
    // "What?!" is a question, "No!!!" one exclamation
    .replace(/[!?]{2,}/g, (m) => (m.includes('?') ? '?' : '!'))
    .replace(/\?…|…\?/g, '?')
    // 10–20, 1990-1995
    .replace(/(\d)\s?–\s?(?=\d)/g, '$1 to ')
    .replace(/\b((?:1\d|20)\d\d)-(?=(?:1\d|20)\d\d\b)/g, '$1 to ')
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
    .replace(/\s+([,;:.!?…])/g, '$1')
    .replace(/([,;:.!?…—])\s*,/g, '$1')
    .replace(/,\s*—/g, ' —')
    .replace(/^[\s,;:—]+/, '')
    .replace(/\s*—\s*(["”’]*)$/, '…$1')
    .replace(/\s+/g, ' ')
    .trim();
  // a title or a line without a full stop still comes to an end
  if (ends) t = t.replace(/([\p{L}\p{N}%])(["'”’]*)$/u, '$1.$2').replace(/[,;:](["'”’]*)$/, '.$1');
  return t;
}

/** ‘Come here,’ she said: quotation marks, unlike the ones in don't, dogs' and 'tis. */
function singleQuotes(text: string) {
  const short = /^['‘’](?:tis|twas|em|cause|til|bout|n|round|cos|\d\ds?)\b/i;
  return text.replace(/(^|[\s(—“"])['‘](?=[\p{L}\p{N}])([^'‘’]*(?:['’]\p{L}[^'‘’]*)*)['’](?![\p{L}\p{N}])/gu, (all, before: string, inside: string) =>
    short.test(all.slice(before.length)) ? all : `${before}“${inside}”`,
  );
}
