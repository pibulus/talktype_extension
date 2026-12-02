// Welcome tour — puts the live try-it box above the fold on install, with
// optional engine upgrades tucked cleanly right beneath it.

(function () {
  const S = window.TalkTypeSetup;

  async function isEngineReady(engineId) {
    if (engineId === 'offline' || engineId === 'browser') return true;
    const { get } = S.getKeyAccessor(engineId);
    return Boolean(await get());
  }

  function setTryState(ready, engineId) {
    const tryBox = document.getElementById('try-box');
    const hint = document.getElementById('try-hint');
    tryBox.classList.toggle('locked', !ready);
    tryBox.inert = !ready;

    if (ready) {
      hint.classList.remove('show');
      hint.textContent = '';
    } else {
      const engine = S.engineById(engineId);
      hint.textContent = `Paste a ${engine.providerName || 'API'} key in Step 2 below to try ${engine.name} here, or switch back to Quick or Private.`;
      hint.classList.add('show');
    }

    window.dispatchEvent(new Event('resize'));
  }

  async function reflectEngine(engineId) {
    const detail = document.getElementById('engine-detail');
    const keyField = document.getElementById('key-field');
    const offline = document.getElementById('offline-model');

    if (engineId === 'browser') {
      detail.classList.remove('show');
      keyField.textContent = '';
      offline.style.display = 'none';
    } else if (engineId === 'offline') {
      detail.classList.add('show');
      keyField.textContent = '';
      offline.style.display = 'block';
      if (!offline.dataset.mounted) {
        S.mountOfflineModel(offline);
        offline.dataset.mounted = 'true';
      }
    } else {
      detail.classList.add('show');
      offline.style.display = 'none';
      S.mountKeyField(keyField, engineId);
    }

    const ready = await isEngineReady(engineId);
    setTryState(ready, engineId);
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const picker = await S.mountEnginePicker(document.getElementById('engine-picker'), {
      onChange: reflectEngine
    });

    document.getElementById('key-field').addEventListener('talktype-key-changed', (e) => {
      if (e.detail.engine !== picker.current) return;
      setTryState(e.detail.hasKey, picker.current);
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'sync' && changes.transcriptionEngine) {
        const next = changes.transcriptionEngine.newValue;
        if (next && next !== picker.current) picker.set(next);
      }
    });

    S.mountShortcut(document.getElementById('shortcut'));

    // Tailor the companion card: Mac users see TalkType for Mac first;
    // Windows/Linux/ChromeOS users see TalkType Web Studio & Passport first.
    const isMac =
      navigator.userAgentData?.platform === 'macOS' ||
      navigator.platform.toUpperCase().includes('MAC');
    if (!isMac) {
      document.getElementById('companion-heading').textContent = 'Take TalkType to your phone & voice memos.';
      document.getElementById('companion-copy').textContent =
        'Want dictation on mobile, audio file transcription, 4-word device sync, or cloud hours with zero API keys? Open TalkType Studio — free to use, with a 1-year Passport unlock (no auto-renew).';
      const primary = document.getElementById('companion-primary');
      primary.href = 'https://talktype.app/?ref=chrome-ext-tour';
      primary.textContent = 'Open talktype.app ↗';
      const secondary = document.getElementById('companion-secondary');
      secondary.href = 'https://mac.talktype.app/?ref=chrome-ext-tour';
      secondary.textContent = 'TalkType for Mac ↗';
    }

    document.getElementById('open-settings').addEventListener('click', () => {
      chrome.runtime.openOptionsPage();
    });

    if (await isEngineReady(picker.current)) {
      setTimeout(() => document.getElementById('try-area').focus({ preventScroll: true }), 250);
    }
  });
})();
