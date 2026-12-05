// Generates the placeholder app icons from one SVG design.
//   npm run icons
// Writes public/favicon.svg and the PNGs in public/icons/ (commit the results).
// Dev-only: uses `sharp`, which never ships to the browser.
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = fileURLToPath(new URL('..', import.meta.url));
const iconsDir = `${root}public/icons/`;

const BG_TOP = '#dff4e8';
const BG_BOTTOM = '#bfe6d1';
const INK = '#2c6a51';
const LEAF = '#6fc79b';

/** The "K" mark plus a small leaf sprout, on a 512 canvas, scaled around the center. */
function mark(scale) {
  return `
  <g transform="translate(256 256) scale(${scale}) translate(-260 -240)">
    <g fill="none" stroke="${INK}" stroke-width="58" stroke-linecap="round" stroke-linejoin="round">
      <path d="M190 168 V368" />
      <path d="M326 168 L204 282" />
      <path d="M252 238 L330 368" />
    </g>
    <path d="M190 132 C 188 104, 206 84, 240 80 C 242 112, 222 132, 190 132 Z" fill="${LEAF}" />
  </g>`;
}

/**
 * @param {object} o
 * @param {number} o.scale  mark scale
 * @param {number} o.radius corner radius of the background (0 = full bleed square)
 */
function svg({ scale, radius }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${BG_TOP}" />
      <stop offset="1" stop-color="${BG_BOTTOM}" />
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="${radius}" fill="url(#bg)" />${mark(scale)}
</svg>
`;
}

// "any" icons: rounded square with transparent corners.
const rounded = svg({ scale: 1, radius: 112 });
// iOS applies its own corner mask and fills transparency with black, so keep it full bleed.
const appleTouch = svg({ scale: 1, radius: 0 });
// Maskable: full bleed, mark kept well inside the 80% safe-zone circle.
const maskable = svg({ scale: 0.84, radius: 0 });

async function png(source, size, file) {
  await sharp(Buffer.from(source)).resize(size, size).png().toFile(`${iconsDir}${file}`);
  console.log(`  public/icons/${file}`);
}

await mkdir(iconsDir, { recursive: true });
await writeFile(`${root}public/favicon.svg`, rounded);
console.log('  public/favicon.svg');
await png(appleTouch, 180, 'apple-touch-icon-180.png');
await png(rounded, 192, 'icon-192.png');
await png(rounded, 512, 'icon-512.png');
await png(maskable, 512, 'icon-maskable-512.png');
