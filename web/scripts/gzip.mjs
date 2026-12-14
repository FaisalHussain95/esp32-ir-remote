// Compresses the single-file build for the firmware (EMBED_FILES main/web/index.html.gz).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { gzipSync, constants } from 'node:zlib';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = resolve(here, '../dist/index.html');
const dst = resolve(here, '../../main/web/index.html.gz');

const html = readFileSync(src);
const gz = gzipSync(html, { level: constants.Z_BEST_COMPRESSION });
mkdirSync(dirname(dst), { recursive: true });
writeFileSync(dst, gz);
console.log(`gzip: ${src} ${html.length} B -> ${dst} ${gz.length} B`);
if (gz.length > 40 * 1024) console.warn(`warning: web UI is ${(gz.length / 1024).toFixed(1)} KB gzipped (budget 40 KB)`);
