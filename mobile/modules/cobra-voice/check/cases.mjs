// Writes what the check needs: the sentences to speak (as written, and as Cobra hands them to
// the voice) and the list of Kokoro files. node cases.mjs <folder>
import fs from 'node:fs';
import { voiced } from '../../../src/lib/voiced.ts';
import { DICTIONARY_BASE, DICTIONARY_FILES, KOKORO_BASE, KOKORO_FILES } from '../../../src/lib/kokoro-files.ts';

const lines = [
  ['title', 'The Story', true],
  ['comma', 'She opened the door, looked around, and sat down.'],
  ['semicolon', 'He was late; nobody noticed.'],
  ['colon', 'There was one rule: never look back.'],
  ['dash', 'The house -- old and cold -- stood on the hill.'],
  ['emdash', 'The house—old and cold—stood on the hill.'],
  ['spaced', 'We waited - as always - for the last bus.'],
  ['ellipsis', 'I thought... maybe we should go.'],
  ['brackets', 'The dog (a very big one) slept by the fire.'],
  ['single', '‘Come here,’ she said, ‘and close the door.’'],
  ['double', '“Come here,” she said, “and close the door.”'],
  ['question', 'What did you say?!'],
  ['shout', 'Stop!!! It is not safe.'],
  ['range', 'Read pages 10–20 before Monday.'],
  ['bullet', '• Bread and milk'],
  ['ellipsis2', 'The truth is… nobody ever knew… not even him.'],
  ['stop', 'He looked at 5 p.m. on Friday, and it was gone.'],
  ['long', 'Mr. Hale had warned her about this, of course; but warnings are easily forgotten when the kettle is on, the rain is falling, and nobody is there to remind you.'],
  ['nospace', 'First,wash your hands;then eat.'],
];
const out = process.argv[2];
fs.writeFileSync(`${out}/cases.json`, JSON.stringify(lines.map(([id, text, ends]) => ({ id, raw: text, voiced: voiced(text, !!ends) }))));
const files = [
  ...KOKORO_FILES.map(([from, to]) => [KOKORO_BASE + from, to]),
  ...DICTIONARY_FILES.map(([from, to]) => [DICTIONARY_BASE + from, to]),
  [`${KOKORO_BASE}voices/af_heart.bin`, 'voices/af_heart.bin'],
];
fs.writeFileSync(`${out}/kokoro.curl`, files.map(([url, to]) => `url = "${url}"\noutput = "${out}/kokoro/${to}"\n`).join(''));
