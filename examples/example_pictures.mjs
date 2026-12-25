// example_pictures.mjs - draws the small pictures of parts that are built already, as the page does (page/library/small_paint.js), for example_pictures.py.
// In: [{mark, file: the built part (prebuilt.py), setup}] on stdin; out: {mark: the PNG as base64}
import { readFileSync } from 'node:fs';
import { smallOf, png } from '../page/library/small_paint.js';

const out = {};
for (const { mark, file, setup } of JSON.parse(readFileSync(0, 'utf8'))) out[mark] = Buffer.from(await png(smallOf(JSON.parse(readFileSync(file, 'utf8')), setup))).toString('base64');
process.stdout.write(JSON.stringify(out));
