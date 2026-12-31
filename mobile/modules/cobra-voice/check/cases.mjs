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
  ['joined', 'The well-known author has a three-year-old son and a part-time job.'],
  ['joined2', 'My mother-in-law wore a T-shirt, sent an e-mail, and re-entered the co-op.'],
  ['joined3', 'A state-of-the-art, self-driving car is up-to-date and user-friendly.'],
  ['special', 'It was a long‑term, high‐quality plan.'],
  ['oneside', 'He stopped- and then he left -without a word.'],
  ['endash', 'He opened the box–it was empty.'],
  ['places', 'The London–Paris train runs Mon–Fri.'],
  ['numbers', 'Wait 5-10 minutes, then call 555-1234 about COVID-19.'],
  ['minus', 'It was -5 degrees on 2026-12-31.'],
  ['prefix', 'The pre- and post-war years were hard.'],
  ['semi1', 'She was tired; however, she kept walking; the road was long.'],
  ['semi1c', 'She was tired, however, she kept walking, the road was long.'],
  ['semi1p', 'She was tired. however, she kept walking. the road was long.'],
  ['semi2', 'We packed bread, milk, and eggs; blankets and pillows; and a small red lamp.'],
  ['semi2c', 'We packed bread, milk, and eggs, blankets and pillows, and a small red lamp.'],
  ['semi3', 'I came; I saw; I left.'],
  ['semi3c', 'I came, I saw, I left.'],
  ['semi4', 'Some people like tea; others prefer coffee.'],
  ['semi5', 'It is not a question of money; it is a question of time.'],
  ['cutsemi', 'The rain had been falling since the early morning;'],
  ['cutdash', 'The rain had been falling since the early morning —'],
  ['cutcomma', 'The rain had been falling since the early morning,'],
];
const out = process.argv[2];
fs.writeFileSync(`${out}/cases.json`, JSON.stringify(lines.map(([id, text, ends]) => ({ id, raw: text, voiced: voiced(text, !!ends) }))));
const files = [
  ...KOKORO_FILES.map(([from, to]) => [KOKORO_BASE + from, to]),
  ...DICTIONARY_FILES.map(([from, to]) => [DICTIONARY_BASE + from, to]),
  [`${KOKORO_BASE}voices/af_heart.bin`, 'voices/af_heart.bin'],
];
fs.writeFileSync(`${out}/kokoro.curl`, files.map(([url, to]) => `url = "${url}"\noutput = "${out}/kokoro/${to}"\n`).join(''));
