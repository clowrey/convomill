// photo_example.mjs - the example photo of Build's tracing (page/photo/photo_example.jpg), drawn in code: a cork gasket on a Letter sheet on a bench, from a phone that was not held quite straight.
//   node photo_example.mjs OUT.ppm      then: python3 -c "from PIL import Image; Image.open('OUT.ppm').save('page/photo/photo_example.jpg', quality=86)"
// Its true sizes, in inches: the ears round, radius 1/2, at X 2 and -2, Y 1 1/4, and at X 1 1/2 and -1 1/2, Y -1 1/4; a 3/8 hole in each; the opening 2 1/4 by 1 1/2, its corners 3/8; 1/16 thick.
import fs from 'node:fs';
import { drawPhoto, gasket, turned } from './drawn_photo.mjs';

const IN = 25.4, part = gasket({ ears: [[-2, 1.25, 0.5], [2, 1.25, 0.5], [1.5, -1.25, 0.5], [-1.5, -1.25, 0.5]].map((q) => q.map((v) => v * IN)), bolt: 0.375 * IN, opening: [0, 0, 2.25, 1.5, 0.375].map((v) => v * IN) });
const p = drawPhoto({ w: 2200, h: 1650, part: turned(part, 4, [6, 3]), thick: 1.6, camera: { lean: 11, way: 250, turn: -5, high: 400 }, light: { uneven: 0.28, shadow: 0.3, way: 35 }, noise: 2.5, bend: 0.015, paint: [168, 124, 78], fine: 3 });
fs.writeFileSync(process.argv[2], Buffer.concat([Buffer.from(`P6 ${p.w} ${p.h} 255\n`), Buffer.from(p.data.filter((_v, i) => i % 4 !== 3))]));
