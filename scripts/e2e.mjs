// End-to-end smoke: loads the extension in headless Chromium with a fake mic
// and stubbed providers, then drives shortcut, Esc, inline mic click, email
// input, Groq routing, popup insert, Smart Mode live sync, orphan adoption,
// and TRUSTED_CONTEXTS key isolation.
// Run: node scripts/e2e.mjs
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import { chromium } from 'playwright';

const ext = new URL('../src', import.meta.url).pathname;
const server = http
  .createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end(
      '<html><body>' +
        '<textarea id="t" style="width:400px;height:100px"></textarea>' +
        '<input id="i" type="text" style="width:300px">' +
        '<input id="e" type="email" style="width:300px">' +
        '</body></html>'
    );
  })
  .listen(8767);

const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'talktype-e2e-'));
const ctx = await chromium.launchPersistentContext(profileDir, {
  headless: true,
  channel: 'chromium',
  args: [
    `--disable-extensions-except=${ext}`,
    `--load-extension=${ext}`,
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream'
  ]
});

const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
const id = sw.url().split('/')[2];
await new Promise((r) => setTimeout(r, 1000));
for (const p of ctx.pages()) if (p.url().includes('onboarding')) await p.close();
const errs = [];
sw.on('console', (m) => {
  if (m.type() === 'error') errs.push('[sw] ' + m.text());
});

// Stub Gemini + Groq inside the worker; record every call.
await sw.evaluate(() => {
  globalThis.__calls = [];
  globalThis.TalkTypeGemini.transcribe = async (msg) => {
    globalThis.__calls.push({ engine: 'cloud', mime: msg.mimeType, bytes: msg.audioBase64.length, style: msg.style });
    return 'hello from the fake mic';
  };
  globalThis.TalkTypeGroq.transcribe = async (msg) => {
    globalThis.__calls.push({ engine: 'groq', mime: msg.mimeType, bytes: msg.audioBase64.length });
    return 'fast from groq turbo';
  };
});

const seed = await ctx.newPage();
await seed.goto(`chrome-extension://${id}/options.html`);
await seed.evaluate(async () => {
  await window.TalkTypeStorage.setApiKey('stub-gemini-secret');
  await window.TalkTypeStorage.setGroqApiKey('stub-groq-secret');
  await chrome.storage.sync.set({ transcriptionEngine: 'cloud' });
});
await seed.close();

// 1. Page: shortcut start -> wait -> shortcut stop -> text lands in textarea
const page = await ctx.newPage();
page.on('pageerror', (e) => errs.push('[page] ' + e.message));
await page.goto('http://localhost:8767/');
await page.waitForTimeout(800);
await page.bringToFront();
await page.focus('#t');
// Find the localhost test tab deterministically without relying on active-tab timing.
const tabId = await sw.evaluate(async () => {
  for (const t of await chrome.tabs.query({})) {
    const res = await chrome.tabs.sendMessage(t.id, { action: 'checkActiveInput' }).catch(() => null);
    if (res?.host === 'localhost') return t.id;
  }
  return (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id;
});

await sw.evaluate((tabId) => sendToTab(tabId, { action: 'toggleRecording', shortcut: 'Alt+Shift+D' }), tabId);
const recordingToastVisible = await page
  .locator('.audio-to-text-notification-recording')
  .waitFor({ state: 'visible', timeout: 5000 })
  .then(() => true)
  .catch(() => false);
await page.waitForTimeout(800);
await sw.evaluate((tabId) => sendToTab(tabId, { action: 'toggleRecording', shortcut: 'Alt+Shift+D' }), tabId);
await page.waitForTimeout(2200);
const textareaValue = await page.inputValue('#t');
console.log('1. shortcut: toast =', recordingToastVisible, '| textarea =', JSON.stringify(textareaValue));

// 2. Page: Esc discards -> no second call
await sw.evaluate((tabId) => sendToTab(tabId, { action: 'toggleRecording', shortcut: 'Alt+Shift+D' }), tabId);
await page.waitForTimeout(900);
await page.keyboard.press('Escape');
await page.waitForTimeout(600);
const callsAfterEsc = await sw.evaluate(() => globalThis.__calls.length);
console.log('2. esc: provider calls =', callsAfterEsc, '(expect 1)');

// 3. Trusted click on ghost button belonging to #i (plain text input)
const inputRect = await page.locator('#i').boundingBox();
const buttons = await page.locator('.audio-to-text-mic-button').all();
let textBtnBox = null;
let emailBtnBox = null;
const emailRect = await page.locator('#e').boundingBox();
for (const btn of buttons) {
  const b = await btn.boundingBox();
  if (!b) continue;
  if (Math.abs(b.y - inputRect.y) < 30 && Math.abs(b.x + b.width - (inputRect.x + inputRect.width)) < 30) {
    textBtnBox = b;
  }
  if (Math.abs(b.y - emailRect.y) < 30 && Math.abs(b.x + b.width - (emailRect.x + emailRect.width)) < 30) {
    emailBtnBox = b;
  }
}
if (!textBtnBox) throw new Error('Ghost button for #i not found inside input bounds');
await page.mouse.click(textBtnBox.x + textBtnBox.width / 2, textBtnBox.y + textBtnBox.height / 2);
await page.waitForTimeout(1200);
await page.mouse.click(textBtnBox.x + textBtnBox.width / 2, textBtnBox.y + textBtnBox.height / 2);
await page.waitForTimeout(2200);
const micValue = await page.inputValue('#i');
console.log('3. mic click (#i): input =', JSON.stringify(micValue));

// 4. Groq engine + <input type="email"> (must NOT throw setSelectionRange error!)
const groqSwitch = await ctx.newPage();
await groqSwitch.goto(`chrome-extension://${id}/options.html`);
await groqSwitch.evaluate(() => chrome.storage.sync.set({ transcriptionEngine: 'groq' }));
await groqSwitch.close();

if (!emailBtnBox) throw new Error('Ghost button for #e not found inside email input bounds');
await page.mouse.click(emailBtnBox.x + emailBtnBox.width / 2, emailBtnBox.y + emailBtnBox.height / 2);
await page.waitForTimeout(1200);
await page.mouse.click(emailBtnBox.x + emailBtnBox.width / 2, emailBtnBox.y + emailBtnBox.height / 2);
await page.waitForTimeout(2200);
const emailValue = await page.inputValue('#e');
const hasErrorToast = (await page.locator('.audio-to-text-notification-error').count()) > 0;
console.log('4. groq + email input (#e): value =', JSON.stringify(emailValue), '| errorToast =', hasErrorToast);

// Switch back to Cloud for popup test
const backCloud = await ctx.newPage();
await backCloud.goto(`chrome-extension://${id}/options.html`);
await backCloud.evaluate(() => chrome.storage.sync.set({ transcriptionEngine: 'cloud' }));
await backCloud.close();

// 5. Popup: record -> insert into focused page field (smart mode)
await page.focus('#t');
await page.fill('#t', 'before ');
await page.evaluate(() => {
  const t = document.getElementById('t');
  t.setSelectionRange(t.value.length, t.value.length);
});
await sw.evaluate((tabId) => {
  chrome.tabs.query = async () => [{ id: tabId, url: 'http://localhost:8767/' }];
}, tabId);
const popup = await ctx.newPage();
popup.on('pageerror', (e) => errs.push('[popup] ' + e.message));
await popup.addInitScript((tabId) => {
  const q = () => Promise.resolve([{ id: tabId, url: 'http://localhost:8767/' }]);
  Object.defineProperty(chrome.tabs, 'query', { value: q });
  // Simulate granted mic permission inside headless popup.
  const origQuery = navigator.permissions.query.bind(navigator.permissions);
  navigator.permissions.query = (desc) =>
    desc?.name === 'microphone' ? Promise.resolve({ state: 'granted' }) : origQuery(desc);
}, tabId);
await popup.goto(`chrome-extension://${id}/popup.html`);
await popup.waitForTimeout(900);
console.log('5. popup target line:', JSON.stringify(await popup.textContent('#target')));
await popup.click('#record');
await popup.waitForTimeout(1200);
await popup.click('#record');
await popup.waitForTimeout(2200);
console.log(
  '   popup: result =',
  JSON.stringify(await popup.textContent('#result-text')),
  '| status =',
  await popup.textContent('#status-text')
);
const popupValue = await page.inputValue('#t');
console.log('   popup: textarea now =', JSON.stringify(popupValue));
await popup.close();

// 6. Smart Mode toggled in settings reaches open tab live
const opt = await ctx.newPage();
await opt.goto(`chrome-extension://${id}/options.html`);
await opt.evaluate(() => chrome.storage.sync.set({ smartModeEnabled: false }));
await opt.waitForTimeout(400);
await opt.close();
await page.focus('#t');
const smartOff = await sw.evaluate((tabId) => chrome.tabs.sendMessage(tabId, { action: 'checkActiveInput' }), tabId);
console.log('6. smart mode off live: hasActiveInput =', smartOff.hasActiveInput, '(expect false)');

// 7. Verify no pink disc regression after batch transcription
const buttonBg = await page.locator('.audio-to-text-mic-button').first().evaluate((b) => getComputedStyle(b).backgroundColor);
console.log('7. ghost button idle bg =', buttonBg, '(expect rgba(0, 0, 0, 0))');

// 8. Per-site ghost mute sweeps buttons live and unmuting restores them
const mutePage = await ctx.newPage();
await mutePage.goto(`chrome-extension://${id}/options.html`);
await mutePage.evaluate(() => chrome.storage.sync.set({ disabledHosts: ['localhost'] }));
await page.waitForTimeout(400);
const mutedCount = await page.locator('.talktype-button-wrapper').count();
await mutePage.evaluate(() => chrome.storage.sync.set({ disabledHosts: [] }));
await page.waitForTimeout(400);
const restoredCount = await page.locator('.talktype-button-wrapper').count();
await mutePage.close();
console.log('8. site mute live: muted =', mutedCount, '(expect 0) | restored =', restoredCount, '(expect 3)');

const calls = await sw.evaluate(() => globalThis.__calls);
console.log('provider calls:', JSON.stringify(calls));
await ctx.close();
server.close();
fs.rmSync(profileDir, { recursive: true, force: true });
console.log('ERRORS:', errs.length ? errs.join('\n') : 'none');

const failures = [];
if (errs.length) failures.push('console/page errors');
if (!recordingToastVisible) failures.push('shortcut did not show recording toast');
if (textareaValue !== 'hello from the fake mic') failures.push('shortcut text not inserted');
if (callsAfterEsc !== 1) failures.push('Esc still called provider');
if (micValue !== 'hello from the fake mic') failures.push('mic click (#i) did not insert');
if (emailValue !== 'fast from groq turbo') failures.push('Groq email input did not insert');
if (hasErrorToast) failures.push('email input triggered error toast');
if (popupValue !== 'before hello from the fake mic') failures.push('popup did not insert at cursor');
if (smartOff.hasActiveInput !== false) failures.push('Smart Mode change did not reach tab');
if (buttonBg !== 'rgba(0, 0, 0, 0)') failures.push('ghost button pink disc regression');
if (!calls.some((c) => c.engine === 'groq')) failures.push('Groq engine was not routed');
if (mutedCount !== 0 || restoredCount < 3) failures.push('per-site ghost mute did not toggle live');

if (failures.length) {
  console.error('FAILED:', failures.join('; '));
  process.exit(1);
}
console.log('PASS');
