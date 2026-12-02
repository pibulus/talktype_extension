// Regenerates the extension icon set from src/icons/ghost.svg — the canonical
// TalkType mascot shared with talktype.app and TalkType for Mac.
//   src/icons/ghost/ghost-{16,32,48,128,256,512}.png
// Run: node scripts/make-icons.mjs
import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const svgPath = path.join(root, 'src/icons/ghost.svg');
const outDir = path.join(root, 'src/icons/ghost');
const svg = fs.readFileSync(svgPath, 'utf8');
const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
const SIZES = [16, 32, 48, 128, 256, 512];

// ghost.svg artwork spans ~77.5% of its 1024 viewBox (x 137..889, y 105..896).
// Store/large sizes (128+) sit right on the 72–75% canvas fill standard
// (matching Chrome Web Store's 96x96 + 16px pad spec); tiny toolbar sizes
// (16..48) scale slightly fuller so the eyes stay crisp at 16px.
const scaleFor = (size) => (size <= 32 ? 1.02 : size === 48 ? 1.0 : 0.96);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 });

for (const size of SIZES) {
  await page.setViewportSize({ width: size, height: size });
  const imgSize = Math.round(size * scaleFor(size));
  await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent;overflow:hidden">
    <div style="width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;overflow:hidden">
      <img src="${dataUrl}" width="${imgSize}" height="${imgSize}" style="display:block;max-width:none">
    </div></body></html>`);
  await page.screenshot({
    path: path.join(outDir, `ghost-${size}.png`),
    omitBackground: true,
    clip: { x: 0, y: 0, width: size, height: size }
  });
  console.log(`→ ghost-${size}.png`);
}

await browser.close();
