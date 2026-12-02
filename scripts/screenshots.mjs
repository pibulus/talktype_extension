// Regenerates marketing assets in store/ from the live extension UI at 2x DPI:
//   screenshot-1..5.png   1280x800  Chrome Web Store captioned screenshots
//   web-hero.png          1120x690  Uncaptioned browser hero frame for talktype.app/extension
//   web-popup.png          760x920  Uncaptioned popup card for talktype.app/extension
//   web-engines.png       1040x760  Uncaptioned 5-engine bento for talktype.app/extension
//   web-styles.png        1040x760  Uncaptioned styles card for talktype.app/extension
//   web-private.png       1040x560  Uncaptioned private mode card for talktype.app/extension
//   promo-small.png        440x280  store small tile
//   promo-marquee.png     1400x560  store marquee tile
//   og-image.png          1200x630  OpenGraph / social card for talktype.app/extension
// Run: node scripts/screenshots.mjs
import { chromium } from 'playwright';
import http from 'http';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ext = path.join(root, 'src');
const out = path.join(root, 'store');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'talktype-shots-'));
const ghost = fs.readFileSync(path.join(ext, 'icons/ghost.svg'), 'utf8');

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Inter, sans-serif";
const BG =
  'radial-gradient(circle at 50% -10%, rgba(255,224,205,.88), transparent 46%), linear-gradient(180deg,#fffaf1 0%,#fff6e6 56%,#fff1e0 100%)';

const demoPage = `<!doctype html><html><head><meta charset="utf-8"><style>
  body{margin:0;font-family:${FONT};background:#f6f7fb;color:#1e1714}
  .top{height:56px;background:#fffcf5;border-bottom:1px solid #e6dfd5;display:flex;align-items:center;padding:0 24px;font-weight:800;gap:12px}
  .top span{width:28px;height:28px;border-radius:8px;background:linear-gradient(135deg,#ff82ca,#ffb060)}
  .compose{max-width:560px;margin:48px 0 0 44px;background:#fff;border-radius:16px;box-shadow:0 12px 40px rgba(30,23,20,.08);padding:26px}
  .compose h2{margin:0 0 16px;font-size:20px}
  input,textarea{width:100%;box-sizing:border-box;border:1.5px solid #dcd6cd;border-radius:10px;padding:12px 14px;font:15px ${FONT};margin-bottom:14px;color:#1e1714}
  textarea{height:165px;resize:none;line-height:1.5}
  .send{display:inline-block;padding:10px 22px;border-radius:999px;background:#1e1714;color:#fffcf5;font-weight:700}
</style></head><body>
<div class="top"><span></span> Mail</div>
<div class="compose"><h2>New message</h2>
<input placeholder="To" value="alex@studio.fm">
<input placeholder="Subject" value="Re: Friday">
<textarea id="body">Hey, just talked this in with TalkType. Friday works, I'll bring the good coffee and the questionable playlist.</textarea>
<span class="send">Send</span></div></body></html>`;

const server = http
  .createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end(demoPage);
  })
  .listen(8766);

const ctx = await chromium.launchPersistentContext(profile, {
  headless: true,
  channel: 'chromium',
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 2,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`]
});
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
const id = sw.url().split('/')[2];
await new Promise((r) => setTimeout(r, 1200));
for (const p of ctx.pages()) if (p.url().includes('onboarding')) await p.close();

// Seed keys + sample history so popup, engines, and styles all look alive.
const seed = await ctx.newPage();
await seed.goto(`chrome-extension://${id}/options.html`);
await seed.evaluate(async () => {
  await window.TalkTypeStorage.setApiKey('screenshot-key');
  await window.TalkTypeStorage.setGroqApiKey('screenshot-groq-key');
  await chrome.storage.sync.set({ transcriptionEngine: 'groq', historyEnabled: true });
  await window.TalkTypeStorage.appendTranscriptToHistory({
    text: 'Friday works, bringing the good coffee and the questionable playlist.',
    host: 'mail.google.com',
    style: 'standard'
  });
  await window.TalkTypeStorage.appendTranscriptToHistory({
    text: 'Ship the 1.10 extension build after lunch and check the privacy page.',
    host: 'notion.so',
    style: 'standard'
  });
});
await seed.close();

async function capturePage(url, { width, height, prep, selector } = {}) {
  const page = await ctx.newPage();
  await page.setViewportSize({ width, height });
  await page.goto(url);
  await page.waitForTimeout(800);
  if (prep) await prep(page);
  const png = selector
    ? await page.locator(selector).screenshot({ type: 'png' })
    : await page.screenshot({ type: 'png' });
  await page.close();
  return png.toString('base64');
}

// Separate 1x browser for exact-pixel store PNG output (embeds crisp 2x captures inside!).
const outBrowser = await chromium.launch();

async function composeExact(file, { size, headline, sub, image, imageWidth, layout = 'right', imageStyle = '' }) {
  const page = await outBrowser.newPage({ viewport: size, deviceScaleFactor: 1 });
  const frame = `border-radius:20px;box-shadow:0 28px 64px rgba(30,23,20,.14), 0 0 0 1px rgba(30,23,20,.09);${imageStyle}`;
  const text = `<div style="max-width:${layout === 'top' ? '920px' : '430px'};${layout === 'top' ? 'text-align:center' : ''}">
      <div style="font-size:${layout === 'top' ? 42 : 48}px;font-weight:800;color:#1e1714;letter-spacing:-0.03em;line-height:1.05">${headline}</div>
      ${sub ? `<div style="font-size:${layout === 'top' ? 18 : 19}px;color:rgba(30,23,20,.68);margin-top:14px;line-height:1.5;font-weight:500">${sub}</div>` : ''}
    </div>`;
  const img = image
    ? `<img src="data:image/png;base64,${image}" style="width:${imageWidth}px;height:auto;display:block;${frame}">`
    : '';
  const body =
    layout === 'top'
      ? `<div style="display:flex;flex-direction:column;align-items:center;gap:26px;padding-top:38px">${text}${img}</div>`
      : `<div style="display:flex;align-items:center;justify-content:center;gap:56px;height:100%;padding:0 56px">${layout === 'left' ? img + text : text + img}</div>`;
  await page.setContent(
    `<html><body style="margin:0;width:${size.width}px;height:${size.height}px;overflow:hidden;font-family:${FONT};background:${BG}">${body}</body></html>`
  );
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(out, file) });
  await page.close();
}

// Uncaptioned, clean product frames for talktype.app/extension (zero duplicated headlines, auto-sized to never clip!).
async function composeWebFrame(file, { image, imageWidth, pad = 44, browserBar = null }) {
  const page = await outBrowser.newPage({ viewport: { width: imageWidth + pad * 2, height: 1200 }, deviceScaleFactor: 1 });
  const card = browserBar
    ? `<div id="shot" style="width:${imageWidth}px;border-radius:18px;overflow:hidden;box-shadow:0 24px 56px rgba(30,23,20,.14), 0 0 0 1.5px rgba(30,23,20,.12);background:#fffcf5">
        <div style="height:38px;background:#fbf1e4;border-bottom:1px solid rgba(30,23,20,.1);display:flex;align-items:center;gap:8px;padding:0 16px">
          <span style="width:11px;height:11px;border-radius:50%;background:#ff8a80;border:1px solid rgba(30,23,20,.15)"></span>
          <span style="width:11px;height:11px;border-radius:50%;background:#ffd180;border:1px solid rgba(30,23,20,.15)"></span>
          <span style="width:11px;height:11px;border-radius:50%;background:#a5d6a7;border:1px solid rgba(30,23,20,.15)"></span>
          <span style="margin-left:10px;padding:4px 14px;border-radius:999px;background:#fffef7;border:1px solid rgba(30,23,20,.1);font-size:12px;font-weight:700;color:rgba(30,23,20,.62)">${browserBar}</span>
        </div>
        <img src="data:image/png;base64,${image}" style="width:100%;height:auto;display:block">
      </div>`
    : `<img id="shot" src="data:image/png;base64,${image}" style="width:${imageWidth}px;height:auto;display:block;border-radius:18px;box-shadow:0 22px 52px rgba(30,23,20,.13), 0 0 0 1.5px rgba(30,23,20,.1)">`;
  await page.setContent(
    `<html><body style="margin:0;padding:${pad}px;display:inline-flex;align-items:center;justify-content:center;font-family:${FONT};background:${BG}">${card}</body></html>`
  );
  await page.waitForTimeout(200);
  const dims = await page.evaluate(() => {
    const r = document.getElementById('shot').getBoundingClientRect();
    return { w: Math.ceil(r.width), h: Math.ceil(r.height) };
  });
  await page.setViewportSize({ width: dims.w + pad * 2, height: dims.h + pad * 2 });
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(out, file) });
  await page.close();
}

// ---- 1. Inline ghost + live toast on a clean mail window ----
const inlinePage = await ctx.newPage();
await inlinePage.setViewportSize({ width: 1040, height: 610 });
await inlinePage.goto('http://localhost:8766/');
await inlinePage.waitForTimeout(800);
await inlinePage.focus('#body');
// Inject the live toast directly inside the demo page (using our extension's styles.css classes).
await inlinePage.evaluate(() => {
  const n = document.createElement('div');
  n.className = 'audio-to-text-notification audio-to-text-notification-recording talktype-in';
  n.innerHTML =
    '<span class="talktype-notification-icon">●</span>' +
    '<div class="talktype-notification-body">' +
    '<span class="talktype-notification-message">Listening. Words land as spoken.</span>' +
    '<span class="talktype-notification-hint">To finish: click the ghost or press Alt+Shift+D · Esc discards</span>' +
    '<span class="talktype-notification-caption">…and the questionable playlist</span>' +
    '<button type="button" class="talktype-notification-action">Done</button>' +
    '</div>' +
    '<button type="button" class="talktype-notification-close">✕</button>';
  document.body.appendChild(n);
});
await inlinePage.waitForTimeout(500);
const inline = (await inlinePage.screenshot({ type: 'png' })).toString('base64');
await inlinePage.close();

await composeExact('screenshot-1-inline.png', {
  size: { width: 1280, height: 800 },
  layout: 'top',
  headline: 'Talk into any text box.',
  sub: 'A little ghost sits inside every text field on the web. Click it, speak, done.',
  image: inline,
  imageWidth: 940
});
await composeWebFrame('web-hero.png', {
  image: inline,
  imageWidth: 1020,
  pad: 42,
  browserBar: 'mail.studio.fm — New message'
});

// ---- 2. Popup (2x crisp, seeded with history + focused field) ----
const popupPage = await ctx.newPage();
await popupPage.setViewportSize({ width: 340, height: 420 });
await popupPage.goto(`chrome-extension://${id}/popup.html`);
await popupPage.waitForTimeout(900);
// Set clean target line + show site toggle for mail.google.com, then fit viewport cleanly.
await popupPage.evaluate(() => {
  const target = document.getElementById('target');
  if (target) {
    target.replaceChildren();
    const a = document.createElement('span');
    a.className = 'arrow';
    a.textContent = '→';
    const w = document.createElement('span');
    w.appendChild(document.createTextNode('Lands in the text box on '));
    const b = document.createElement('b');
    b.textContent = 'mail.google.com';
    w.appendChild(b);
    target.append(a, w);
  }
  const siteRow = document.getElementById('site-toggle');
  if (siteRow) {
    document.getElementById('site-host').textContent = 'mail.google.com';
    document.getElementById('site-ghosts').checked = true;
    siteRow.classList.add('show');
  }
});
await popupPage.waitForTimeout(200);
const popupHeight = await popupPage.evaluate(() => Math.ceil(document.body.getBoundingClientRect().height));
await popupPage.setViewportSize({ width: 340, height: popupHeight });
await popupPage.waitForTimeout(150);
const popup = (await popupPage.screenshot({ type: 'png' })).toString('base64');
await popupPage.close();

await composeExact('screenshot-2-popup.png', {
  size: { width: 1280, height: 800 },
  layout: 'right',
  headline: 'One button.<br>Any text box.',
  sub: 'Click the ghost or press <b>Alt+Shift+D</b>. Words land at the cursor, with a clipboard copy ready just in case.',
  image: popup,
  imageWidth: 400
});
await composeWebFrame('web-popup.png', {
  image: popup,
  imageWidth: 370,
  pad: 38
});

// ---- 3. Five engines ----
const engines = await capturePage(`chrome-extension://${id}/onboarding.html`, {
  width: 760,
  height: 1400,
  prep: async (page) => {
    await page.evaluate(() => {
      const detail = document.getElementById('engine-detail');
      if (detail) detail.classList.remove('show');
    });
  },
  selector: '#step-engine'
});
await composeExact('screenshot-3-engines.png', {
  size: { width: 1280, height: 800 },
  layout: 'left',
  headline: 'Five engines.<br>Your call.',
  sub: 'Quick works on install. Turbo (Groq) is sub-second. Cloud adds styles. Live streams words. Private stays offline.',
  image: engines,
  imageWidth: 590
});

// Clean options-style ENGINE card for the web page (matches OUTPUT STYLE card identically!).
const webEngines = await capturePage(`chrome-extension://${id}/options.html`, {
  width: 760,
  height: 1400,
  prep: async (page) => {
    await page.evaluate(async () => {
      await chrome.storage.sync.set({ transcriptionEngine: 'groq' });
    });
    await page.reload();
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      const s = document.querySelector('.panel .section:first-child');
      document.getElementById('key-field').style.display = 'none';
      document.getElementById('offline-model').style.display = 'none';
      s.style.padding = '24px';
      s.style.background = '#fffcf5';
      s.style.borderRadius = '18px';
    });
  },
  selector: '.panel .section:first-child'
});
await composeWebFrame('web-engines.png', {
  image: webEngines,
  imageWidth: 660,
  pad: 36
});

// ---- 4. Styles (clean #style-card capture with full-width Bring your own) ----
const styles = await capturePage(`chrome-extension://${id}/options.html`, {
  width: 760,
  height: 1600,
  prep: async (page) => {
    await page.evaluate(async () => {
      await chrome.storage.sync.set({ transcriptionEngine: 'cloud' });
    });
    await page.reload();
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      const card = document.getElementById('style-card');
      card.style.padding = '24px';
      card.style.background = '#fffcf5';
      card.style.borderRadius = '18px';
      card.style.borderTop = 'none';
    });
  },
  selector: '#style-card'
});
await composeExact('screenshot-4-styles.png', {
  size: { width: 1280, height: 800 },
  layout: 'right',
  headline: 'Six personalities.<br>Or write your own.',
  sub: 'Clean & Accurate for work. Surly Pirate for Slack. Quill & Ink for the email that deserves it. Plus custom instructions.',
  image: styles,
  imageWidth: 590
});
await composeWebFrame('web-styles.png', {
  image: styles,
  imageWidth: 660,
  pad: 36
});

// ---- 5. Private mode + Custom vocabulary (shows Whisper model chooser + offline controls!) ----
const priv = await capturePage(`chrome-extension://${id}/options.html`, {
  width: 760,
  height: 1400,
  prep: async (page) => {
    await page.evaluate(async () => {
      await chrome.storage.sync.set({ transcriptionEngine: 'offline' });
    });
    await page.reload();
    await page.waitForTimeout(700);
    await page.evaluate(() => {
      const firstSection = document.querySelector('.panel .section');
      firstSection.style.padding = '22px';
      firstSection.style.background = '#fffcf5';
      firstSection.style.borderRadius = '18px';
    });
  },
  selector: '.panel .section:first-child'
});
await composeExact('screenshot-5-private.png', {
  size: { width: 1280, height: 800 },
  layout: 'left',
  headline: 'Local keys.<br>Zero middleman.',
  sub: 'Keys stay on your device and talk straight to the provider you pick. Switch to Private and Whisper runs right inside Chrome.',
  image: priv,
  imageWidth: 560
});

// Clean web frame showing Private offline Whisper controls + Custom vocabulary chips together!
const webPrivate = await capturePage(`chrome-extension://${id}/options.html`, {
  width: 760,
  height: 1600,
  prep: async (page) => {
    await page.evaluate(async () => {
      await chrome.storage.sync.set({
        transcriptionEngine: 'offline',
        customVocabulary: ['Brunswick', 'Spanglish', 'SvelteKit', 'TalkType', 'pibulus']
      });
    });
    await page.reload();
    await page.waitForTimeout(700);
    await page.evaluate(() => {
      const wrap = document.createElement('div');
      wrap.id = 'web-priv-wrap';
      wrap.style.cssText = 'padding:26px;background:#fffcf5;border-radius:18px;display:flex;flex-direction:column;gap:22px;';
      const offline = document.getElementById('offline-model');
      offline.style.marginTop = '0';
      const kicker1 = document.createElement('div');
      kicker1.className = 'kicker';
      kicker1.textContent = 'Private offline Whisper';
      const block1 = document.createElement('div');
      block1.append(kicker1, offline);
      const vocabSection = document.getElementById('words').closest('.section');
      vocabSection.style.borderTop = '1px solid rgba(30,23,20,.1)';
      vocabSection.style.padding = '20px 0 0';
      wrap.append(block1, vocabSection);
      document.querySelector('.panel').replaceChildren(wrap);
    });
  },
  selector: '#web-priv-wrap'
});
await composeWebFrame('web-private.png', {
  image: webPrivate,
  imageWidth: 740,
  pad: 38
});

// ---- Promo tiles & OG image (proportional kerning) ----
async function tile(file, size, { ghostSize, title, tag, titleSize, tagSize, gap = 28 }) {
  const page = await outBrowser.newPage({ viewport: size, deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0;width:${size.width}px;height:${size.height}px;display:flex;align-items:center;justify-content:center;gap:${gap}px;font-family:${FONT};background:${BG}">
    ${ghost
      .replace(/\s(?:width|height)="[^"]*"/g, '')
      .replace('<svg ', `<svg style="width:${ghostSize}px;height:${ghostSize}px;flex:0 0 auto" `)}
    <div><div style="font-size:${titleSize}px;font-weight:800;color:#1e1714;letter-spacing:-0.03em;line-height:1">${title}</div>
    <div style="font-size:${tagSize}px;font-weight:700;color:#b53272;margin-top:10px;line-height:1.35">${tag}</div></div></body></html>`);
  await page.screenshot({ path: path.join(out, file) });
  await page.close();
}

await tile('promo-small.png', { width: 440, height: 280 }, {
  ghostSize: 112,
  title: 'TalkType',
  tag: 'Talk into any text box.',
  titleSize: 44,
  tagSize: 16.5,
  gap: 20
});
await tile('promo-marquee.png', { width: 1400, height: 560 }, {
  ghostSize: 280,
  title: 'TalkType',
  tag: 'Talk into any text box on the web.',
  titleSize: 118,
  tagSize: 34,
  gap: 56
});
await tile('og-image.png', { width: 1200, height: 630 }, {
  ghostSize: 265,
  title: 'TalkType',
  tag: 'Say it messy, get it clean.<br>Voice to text in any text box.',
  titleSize: 106,
  tagSize: 30,
  gap: 52
});

await outBrowser.close();
await ctx.close();
server.close();
fs.rmSync(profile, { recursive: true, force: true });
console.log('Assets written to', out);
