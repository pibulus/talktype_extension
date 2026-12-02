// Background service worker for TalkType extension
importScripts('storage-service.js', 'gemini-service.js', 'groq-service.js', 'deepgram-live.js');

const ONBOARDING_URL = 'onboarding.html';
const VALID_ENGINES = new Set(['browser', 'groq', 'cloud', 'live', 'offline']);
const DEFAULT_ENGINE = 'browser';

// Lock chrome.storage.local to trusted extension pages (SW, popup, options,
// onboarding) so webpage content scripts physically cannot read BYOK API keys.
globalThis.TalkTypeStorage.lockLocalStorageToTrusted();

function normalizeEngine(value, fallback = DEFAULT_ENGINE) {
  return typeof value === 'string' && VALID_ENGINES.has(value) ? value : fallback;
}

chrome.runtime.onInstalled.addListener(async (details) => {
  await globalThis.TalkTypeStorage.lockLocalStorageToTrusted();
  await globalThis.TalkTypeStorage.migrateApiKeyToLocal();

  if (details.reason === 'install') {
    await chrome.storage.sync.set({
      smartModeEnabled: true,
      transcriptionStyle: 'standard',
      transcriptionEngine: DEFAULT_ENGINE
    });
    chrome.tabs.create({ url: chrome.runtime.getURL(ONBOARDING_URL) });
    return;
  }

  const settings = await chrome.storage.sync.get([
    'smartModeEnabled',
    'transcriptionStyle',
    'transcriptionEngine'
  ]);
  const updates = {};
  if (settings.smartModeEnabled === undefined) updates.smartModeEnabled = true;
  if (settings.transcriptionStyle === undefined) updates.transcriptionStyle = 'standard';
  if (!VALID_ENGINES.has(settings.transcriptionEngine)) {
    updates.transcriptionEngine = settings.transcriptionEngine ? DEFAULT_ENGINE : 'cloud';
  }
  if (Object.keys(updates).length) await chrome.storage.sync.set(updates);
});

async function getShortcutBinding() {
  try {
    const commands = await chrome.commands.getAll();
    const toggle = commands.find((c) => c.name === 'toggle-recording');
    return toggle?.shortcut || '';
  } catch (e) {
    return '';
  }
}

const CONTENT_SCRIPT_FILES = [
  'sound-service.js',
  'audio-service.js',
  'api-service.js',
  'live-service.js',
  'content.js'
];

const injectingTabs = new Map();

async function injectContentScripts(tabId) {
  if (injectingTabs.has(tabId)) return injectingTabs.get(tabId);
  const task = (async () => {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ['styles.css'] });
    await chrome.scripting.executeScript({ target: { tabId }, files: CONTENT_SCRIPT_FILES });
  })().finally(() => {
    injectingTabs.delete(tabId);
  });
  injectingTabs.set(tabId, task);
  return task;
}

async function sendToTab(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch (firstError) {
    try {
      await injectContentScripts(tabId);
    } catch (injectError) {
      return null;
    }
    try {
      return await chrome.tabs.sendMessage(tabId, message);
    } catch (secondError) {
      return null;
    }
  }
}

// ===================================================================
// OFFSCREEN DOCUMENT (offline Whisper WASM host)
// ===================================================================

let offscreenCreationPromise = null;

async function ensureOffscreenDocument() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (contexts.length > 0) return;

  if (!offscreenCreationPromise) {
    offscreenCreationPromise = chrome.offscreen
      .createDocument({
        url: 'offscreen.html',
        reasons: ['WORKERS'],
        justification:
          'Runs the offline speech-recognition model (WASM) so audio never leaves the device.'
      })
      .finally(() => {
        offscreenCreationPromise = null;
      });
  }
  await offscreenCreationPromise;
}

// offscreen.js loads as <script type="module">, so right after createDocument()
// its listener may need a short beat to register. Retry briefly on cold start.
async function sendToOffscreen(payload) {
  await ensureOffscreenDocument();
  let lastError = null;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      const response = await chrome.runtime.sendMessage({ ...payload, target: 'offscreen' });
      if (response !== undefined) return response;
    } catch (err) {
      lastError = err;
    }
    await new Promise((r) => setTimeout(r, 120 * (attempt + 1)));
  }
  throw lastError || new Error('Offline engine did not respond. Try again.');
}

// ===================================================================
// ENGINE ROUTER & RATE LIMITER
// ===================================================================

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_PER_WINDOW = 10;
const recentTranscriptions = [];

function enforceTranscriptionRateLimit() {
  const now = Date.now();
  while (recentTranscriptions.length && now - recentTranscriptions[0] > RATE_LIMIT_WINDOW_MS) {
    recentTranscriptions.shift();
  }
  if (recentTranscriptions.length >= RATE_LIMIT_MAX_PER_WINDOW) {
    throw new Error('Over 10 transcriptions in a minute. Pause a moment and try again.');
  }
  recentTranscriptions.push(now);
}

async function routeTranscription(message, { isTrustedView = false } = {}) {
  const stored = await chrome.storage.sync.get({ transcriptionEngine: DEFAULT_ENGINE });
  const engine = VALID_ENGINES.has(message.engine)
    ? message.engine
    : normalizeEngine(stored?.transcriptionEngine);

  if (engine === 'offline') {
    const response = await sendToOffscreen({
      action: 'offscreenTranscribe',
      audioBase64: message.audioBase64,
      mimeType: message.mimeType
    });
    if (!response) throw new Error('Offline engine did not respond. Try again.');
    if (response.error) throw new Error(response.error);
    return finishBatchResult(response.text, message, isTrustedView);
  }

  if (engine === 'browser') {
    throw new Error('Quick transcribes in the page directly. Pick another engine for batch audio.');
  }

  enforceTranscriptionRateLimit();

  let text;
  if (engine === 'groq') {
    text = await globalThis.TalkTypeGroq.transcribe(message);
  } else if (engine === 'live') {
    text = await globalThis.TalkTypeDeepgram.transcribePrerecorded(message);
  } else {
    text = await globalThis.TalkTypeGemini.transcribe(message);
  }

  return finishBatchResult(text, message, isTrustedView);
}

async function finishBatchResult(text, message, isTrustedView) {
  const cleaned = typeof text === 'string' ? text.trim() : '';
  if (!cleaned) return { text: '', inserted: false };

  await globalThis.TalkTypeStorage.appendTranscriptToHistory({
    text: cleaned,
    style: message.style || 'standard',
    host: typeof message.host === 'string' ? message.host : ''
  }).catch(() => {});

  // If the popup initiated transcription with a target tab, insert right from
  // the worker so closing the popup mid-flight still drops the words in.
  let inserted = false;
  if (isTrustedView && Number.isInteger(message.insertTabId)) {
    const res = await sendToTab(message.insertTabId, {
      action: 'insertTranscription',
      text: cleaned
    });
    inserted = Boolean(res?.success);
  }

  return { text: cleaned, inserted };
}

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-recording') return;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;

  const shortcut = await getShortcutBinding();
  await sendToTab(tab.id, { action: 'toggleRecording', shortcut });
});

const EXTENSION_ORIGIN = chrome.runtime.getURL('');

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !message || typeof message !== 'object') return;
  if (message.target === 'offscreen') return;

  // Extension pages (popup, options, onboarding, permission-fix) have a
  // chrome-extension:// sender.url, whereas webpage content scripts have http(s)://.
  const isTrustedView = typeof sender.url === 'string' && sender.url.startsWith(EXTENSION_ORIGIN);

  if (message.action === 'transcribeAudio') {
    routeTranscription(message, { isTrustedView })
      .then((result) => sendResponse(result))
      .catch((error) => sendResponse({ error: error.message || 'Transcription failed.' }));
    return true;
  }

  if (message.action === 'saveHistory') {
    globalThis.TalkTypeStorage.appendTranscriptToHistory({
      text: message.text,
      style: message.style || 'standard',
      host: typeof message.host === 'string' ? message.host : ''
    })
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.action === 'prepareOfflineModel') {
    if (!isTrustedView) return;
    sendToOffscreen({ action: 'offscreenPrepareModel' })
      .then((response) => sendResponse(response || { error: 'Offline engine did not respond.' }))
      .catch((error) => sendResponse({ error: error.message || 'Could not start the offline engine.' }));
    return true;
  }

  if (message.action === 'offlineHeartbeat' || message.action === 'offlineModelProgress') {
    return;
  }

  if (message.action === 'getSetupState') {
    Promise.all([
      globalThis.TalkTypeStorage.getApiKey(),
      globalThis.TalkTypeStorage.getGroqApiKey(),
      globalThis.TalkTypeStorage.getDeepgramApiKey(),
      chrome.storage.sync.get({ transcriptionEngine: DEFAULT_ENGINE }),
      getShortcutBinding()
    ])
      .then(([geminiKey, groqKey, deepgramKey, syncPrefs, shortcut]) => {
        const engine = normalizeEngine(syncPrefs?.transcriptionEngine);
        const engineReady =
          engine === 'browser' ||
          engine === 'offline' ||
          (engine === 'groq' && Boolean(groqKey)) ||
          (engine === 'live' && Boolean(deepgramKey)) ||
          (engine === 'cloud' && Boolean(geminiKey));
        sendResponse({
          engine,
          engineReady,
          hasApiKey: Boolean(geminiKey),
          hasGroqKey: Boolean(groqKey),
          hasDeepgramKey: Boolean(deepgramKey),
          shortcut
        });
      })
      .catch(() =>
        sendResponse({
          engine: DEFAULT_ENGINE,
          engineReady: true,
          hasApiKey: false,
          hasGroqKey: false,
          hasDeepgramKey: false,
          shortcut: ''
        })
      );
    return true;
  }

  if (message.action === 'sendToActiveTab') {
    if (!isTrustedView) return;
    chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => (tab?.id ? sendToTab(tab.id, message.payload) : null))
      .then((response) => sendResponse(response ?? null))
      .catch(() => sendResponse(null));
    return true;
  }

  if (message.action === 'activeInputChanged') {
    chrome.runtime
      .sendMessage({
        action: 'updateSmartModeStatus',
        hasActiveInput: Boolean(message.hasActiveInput),
        inputInfo: message.inputInfo || null
      })
      .catch(() => {});
    return;
  }

  if (message.action === 'requestMicrophonePermission') {
    if (!isTrustedView) return;
    chrome.windows.create(
      {
        url: chrome.runtime.getURL('permission-fix.html'),
        type: 'popup',
        width: 400,
        height: 460
      },
      () => sendResponse({ success: true })
    );
    return true;
  }

  if (message.action === 'openOptions') {
    chrome.runtime.openOptionsPage(() => sendResponse({ success: true }));
    return true;
  }

  if (message.action === 'openOnboarding') {
    if (!isTrustedView) return;
    chrome.tabs.create({ url: chrome.runtime.getURL(ONBOARDING_URL) }, () =>
      sendResponse({ success: true })
    );
    return true;
  }

  if (message.action === 'openShortcutSettings') {
    if (!isTrustedView) return;
    chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }, () =>
      sendResponse({ success: true })
    );
    return true;
  }
});
