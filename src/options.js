// Options page — every control writes to storage on change.

(function () {
  const S = window.TalkTypeSetup;

  const STYLES = [
    { id: 'standard', name: 'Clean & Accurate', blurb: 'Straight transcription. Filler words trimmed.' },
    { id: 'surlyPirate', name: 'Surly Pirate', blurb: 'Arr! Saltier, grumpier prose.' },
    { id: 'leetSpeak', name: 'L33t Sp34k', blurb: 'W0rd5 1n h4ck3r sp34k.' },
    { id: 'sparklePop', name: 'Sparkle Pop', blurb: 'OMG so bubbly!!! Emojis everywhere!!!' },
    { id: 'codeWhisperer', name: 'Code Whisperer', blurb: 'Rambling in, tidy technical notes out.' },
    { id: 'quillAndInk', name: 'Quill & Ink', blurb: 'Victorian prose, dear reader.' },
    { id: 'custom', name: 'Bring your own', blurb: 'Write custom post-transcription instructions.', wide: true }
  ];

  const VALID_STYLES = new Set(STYLES.map((s) => s.id));

  async function mountStyles() {
    const grid = document.getElementById('style-grid');
    const stored = await chrome.storage.sync.get({ transcriptionStyle: 'standard' });
    const activeStyle = VALID_STYLES.has(stored?.transcriptionStyle)
      ? stored.transcriptionStyle
      : 'standard';

    const customBox = document.getElementById('custom-style');
    const reflect = (id) => {
      customBox.style.display = id === 'custom' ? 'block' : 'none';
    };

    const options = STYLES.map((style) => {
      const input = S.el('input', { type: 'radio', name: 'style', value: style.id });
      input.checked = style.id === activeStyle;
      const classes = [
        'style-option',
        style.wide ? 'style-option--wide' : '',
        input.checked ? 'selected' : ''
      ]
        .filter(Boolean)
        .join(' ');
      const option = S.el('label', { class: classes }, [
        input,
        S.el('span', { class: 'engine-check', text: '✓' }),
        S.el('div', { class: 'style-name', text: style.name }),
        S.el('div', { class: 'style-blurb', text: style.blurb })
      ]);
      input.addEventListener('change', async () => {
        if (!input.checked) return;
        options.forEach((o) => o.classList.toggle('selected', o === option));
        reflect(style.id);
        await chrome.storage.sync.set({ transcriptionStyle: style.id });
        S.toast(`Style: ${style.name}`);
      });
      grid.appendChild(option);
      return option;
    });
    reflect(activeStyle);

    const prompt = document.getElementById('custom-prompt');
    const note = document.getElementById('custom-note');
    const HINT = 'Applied after transcription. Short and direct works best.';
    const { customStylePrompt } = await chrome.storage.sync.get({ customStylePrompt: '' });
    prompt.value = typeof customStylePrompt === 'string' ? customStylePrompt : '';

    let saveTimer = null;
    let resetTimer = null;
    const flushPrompt = async () => {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      await chrome.storage.sync.set({ customStylePrompt: prompt.value.trim().slice(0, 1000) });
      note.textContent = 'Saved.';
      note.classList.add('saved');
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        note.textContent = HINT;
        note.classList.remove('saved');
      }, 1500);
    };

    prompt.addEventListener('input', () => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(flushPrompt, 450);
    });
    prompt.addEventListener('blur', () => {
      if (saveTimer) flushPrompt();
    });
    window.addEventListener('pagehide', () => {
      if (saveTimer) flushPrompt();
    });
  }

  function reflectEngine(engineId) {
    const keyField = document.getElementById('key-field');
    const offline = document.getElementById('offline-model');
    const styleCard = document.getElementById('style-card');

    S.mountKeyField(keyField, engineId);

    if (engineId === 'offline') {
      offline.style.display = 'block';
      if (!offline.dataset.mounted) {
        S.mountOfflineModel(offline);
        offline.dataset.mounted = 'true';
      }
    } else {
      offline.style.display = 'none';
    }

    const cloud = engineId === 'cloud';
    styleCard.classList.toggle('muted', !cloud);
    styleCard.querySelectorAll('input, textarea').forEach((field) => {
      field.disabled = !cloud;
    });
  }

  async function mountToggles() {
    const prefs = await chrome.storage.sync.get({
      inlineButtonsEnabled: true,
      disabledHosts: [],
      smartModeEnabled: true,
      soundEffectsEnabled: true,
      historyEnabled: false
    });
    const map = {
      inlineButtons: ['inlineButtonsEnabled', prefs?.inlineButtonsEnabled !== false],
      smartMode: ['smartModeEnabled', prefs?.smartModeEnabled !== false],
      soundEffects: ['soundEffectsEnabled', prefs?.soundEffectsEnabled !== false],
      historyEnabled: ['historyEnabled', prefs?.historyEnabled === true]
    };
    Object.entries(map).forEach(([id, [key, value]]) => {
      const box = document.getElementById(id);
      box.checked = value;
      box.addEventListener('change', async () => {
        await chrome.storage.sync.set({ [key]: box.checked });
        S.toast(box.checked ? 'On' : 'Off');
      });
    });

    renderMutedSites(Array.isArray(prefs?.disabledHosts) ? prefs.disabledHosts : []);
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'sync' && changes.disabledHosts) {
        renderMutedSites(
          Array.isArray(changes.disabledHosts.newValue) ? changes.disabledHosts.newValue : []
        );
      }
    });
  }

  function renderMutedSites(hosts) {
    const row = document.getElementById('muted-sites-row');
    if (!hosts.length) {
      row.style.display = 'none';
      row.replaceChildren();
      return;
    }
    row.style.display = 'block';
    const clearBtn = S.el('button', {
      type: 'button',
      class: 'ghost',
      text: `Show again on all (${hosts.length})`,
      style: 'padding: 2px 8px; font-size: 12.5px; margin-left: 6px;'
    });
    clearBtn.addEventListener('click', async () => {
      await chrome.storage.sync.set({ disabledHosts: [] });
      S.toast('Ghosts restored on all sites');
    });
    row.replaceChildren(
      document.createTextNode(`Hidden on: ${hosts.slice(0, 4).join(', ')}${hosts.length > 4 ? ` +${hosts.length - 4} more` : ''}`),
      clearBtn
    );
  }

  document.addEventListener('DOMContentLoaded', async () => {
    await mountStyles();
    const picker = await S.mountEnginePicker(document.getElementById('engine-picker'), {
      onChange: reflectEngine
    });
    S.mountWords(document.getElementById('words'));
    S.mountShortcut(document.getElementById('shortcut'));
    S.mountMicTest(document.getElementById('mic-test'));
    mountToggles();

    // Sync engine selection if changed from onboarding or another tab.
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'sync' && changes.transcriptionEngine) {
        const next = changes.transcriptionEngine.newValue;
        if (next && next !== picker.current) picker.set(next);
      }
    });

    document.getElementById('version').textContent = `v${chrome.runtime.getManifest().version}`;
    document.getElementById('show-tour').addEventListener('click', (e) => {
      e.preventDefault();
      chrome.runtime.sendMessage({ action: 'openOnboarding' });
    });
  });
})();
