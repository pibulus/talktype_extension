// Regenerates the extension icon set from src/icons/ghost.svg — the one
// canonical mascot shared with talktype.app and TalkType for Mac.
//   src/icons/ghost/ghost-{16,32,48,128,256,512}.png
// Needs playwright + Chromium: `npm i -g playwright && npx playwright install chromium`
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
// The 1024 canvas carries its own breathing room. Scale up a touch so the ghost
// fills a toolbar tile, but leave the smallest sizes a hair of air so the
// outline and the bottom curl stay legible.
const fillFor = (size) => (size <= 32 ? 1.06 : size === 48 ? 1.12 : 1.16);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 });

for (const size of SIZES) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent;overflow:hidden">
    <div style="width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;overflow:hidden">
      <img src="${dataUrl}" width="${size * fillFor(size)}" height="${size * fillFor(size)}"
           style="display:block;max-width:none;transform:translateY(-0.6px)">
    </div></body></html>`);
  await page.screenshot({
    path: path.join(outDir, `ghost-${size}.png`),
    omitBackground: true,
    clip: { x: 0, y: 0, width: size, height: size },
  });
  console.log(`→ ghost-${size}.png`);
}

await browser.close();
