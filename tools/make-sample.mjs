// Generates samples/table-sample.png (and an optional .y4m fake camera feed) from the synthetic renderer.
// Usage: node tools/make-sample.mjs [y4mPath]
import { writeFile, mkdir } from 'node:fs/promises';
import { renderTable } from '../tests/support/synth.mjs';
import { encodePNG, encodeY4M } from './png.mjs';
const img = renderTable();
await mkdir(new URL('../samples/', import.meta.url), { recursive: true });
await writeFile(new URL('../samples/table-sample.png', import.meta.url), encodePNG(img));
if (process.argv[2]) await writeFile(process.argv[2], encodeY4M(img, 30));
console.log('sample written', img.width + 'x' + img.height);
