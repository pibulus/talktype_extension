// Shared storage helpers — loaded ONLY in trusted extension contexts
// (background service worker, popup, options, onboarding). Never injected into
// webpage content scripts.

(function () {
  const GEMINI_KEY = 'apiKey';
  const GROQ_KEY = 'groqApiKey';
  const DEEPGRAM_KEY = 'deepgramApiKey';
  const HISTORY_KEY = 'transcriptHistory';
  const HISTORY_LIMIT = 20;

  function normalizeApiKey(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  async function lockLocalStorageToTrusted() {
    try {
      await chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });
    } catch (e) {
      // Older Chromium builds without setAccessLevel — keys still stay out of content scripts.
    }
  }

  async function getApiKey() {
    const localResult = await chrome.storage.local.get([GEMINI_KEY]);
    const localKey = normalizeApiKey(localResult?.[GEMINI_KEY]);
    if (localKey) return localKey;

    const legacyResult = await chrome.storage.sync.get([GEMINI_KEY]);
    const legacyKey = normalizeApiKey(legacyResult?.[GEMINI_KEY]);
    if (!legacyKey) return '';

    await chrome.storage.local.set({ [GEMINI_KEY]: legacyKey });
    await chrome.storage.sync.remove([GEMINI_KEY]);
    return legacyKey;
  }

  async function setApiKey(apiKey) {
    const normalized = normalizeApiKey(apiKey);
    if (normalized) {
      await chrome.storage.local.set({ [GEMINI_KEY]: normalized });
    } else {
      await chrome.storage.local.remove([GEMINI_KEY]);
    }
    await chrome.storage.sync.remove([GEMINI_KEY]);
    return normalized;
  }

  async function getGroqApiKey() {
    const result = await chrome.storage.local.get([GROQ_KEY]);
    return normalizeApiKey(result?.[GROQ_KEY]);
  }

  async function setGroqApiKey(apiKey) {
    const normalized = normalizeApiKey(apiKey);
    if (normalized) {
      await chrome.storage.local.set({ [GROQ_KEY]: normalized });
    } else {
      await chrome.storage.local.remove([GROQ_KEY]);
    }
    return normalized;
  }

  async function getDeepgramApiKey() {
    const result = await chrome.storage.local.get([DEEPGRAM_KEY]);
    return normalizeApiKey(result?.[DEEPGRAM_KEY]);
  }

  async function setDeepgramApiKey(apiKey) {
    const normalized = normalizeApiKey(apiKey);
    if (normalized) {
      await chrome.storage.local.set({ [DEEPGRAM_KEY]: normalized });
    } else {
      await chrome.storage.local.remove([DEEPGRAM_KEY]);
    }
    return normalized;
  }

  async function appendTranscriptToHistory(entry) {
    const settings = await chrome.storage.sync.get({ historyEnabled: false });
    if (!settings?.historyEnabled) return;

    const text = typeof entry?.text === 'string' ? entry.text.trim() : '';
    if (!text) return;

    const result = await chrome.storage.local.get({ [HISTORY_KEY]: [] });
    const raw = Array.isArray(result?.[HISTORY_KEY]) ? result[HISTORY_KEY] : [];
    const history = raw.filter((item) => item && typeof item.text === 'string' && item.text.trim());
    history.unshift({
      text,
      host: typeof entry.host === 'string' ? entry.host.slice(0, 120) : '',
      style: typeof entry.style === 'string' ? entry.style.slice(0, 40) : 'standard',
      at: Date.now()
    });
    await chrome.storage.local.set({ [HISTORY_KEY]: history.slice(0, HISTORY_LIMIT) });
  }

  async function getTranscriptHistory() {
    const result = await chrome.storage.local.get({ [HISTORY_KEY]: [] });
    const raw = Array.isArray(result?.[HISTORY_KEY]) ? result[HISTORY_KEY] : [];
    return raw.filter((item) => item && typeof item.text === 'string' && item.text.trim());
  }

  async function clearTranscriptHistory() {
    await chrome.storage.local.remove([HISTORY_KEY]);
  }

  globalThis.TalkTypeStorage = {
    lockLocalStorageToTrusted,
    getApiKey,
    setApiKey,
    migrateApiKeyToLocal: getApiKey,
    getGroqApiKey,
    setGroqApiKey,
    getDeepgramApiKey,
    setDeepgramApiKey,
    appendTranscriptToHistory,
    getTranscriptHistory,
    clearTranscriptHistory
  };
})();
