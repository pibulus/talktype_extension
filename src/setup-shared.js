// Setup widgets shared by options and onboarding:
// 5-engine picker (Quick hero + Turbo/Cloud/Live/Private 2x2), autosaving key
// fields, offline model download, real keyboard shortcut, and mic test.

(function () {
  const GEMINI_KEY_URL = 'https://aistudio.google.com/app/apikey';
  const GROQ_KEY_URL = 'https://console.groq.com/keys';
  const DEEPGRAM_KEY_URL = 'https://console.deepgram.com/signup';

  const ICONS = {
    quick: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polygon points="10 8.5 16 12 10 15.5 10 8.5" fill="currentColor" stroke="none"/></svg>',
    turbo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>',
    cloud: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19a4.5 4.5 0 0 0 .6-8.96A6.5 6.5 0 0 0 5.6 8.9 4.5 4.5 0 0 0 6.5 19z"/></svg>',
    live: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h2M7 8v8M11 4v16M15 7v10M19 10v4M21 12h0"/></svg>',
    offline: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
    mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6"/></svg>'
  };

  const hasBuiltInRecognition = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  const ENGINES = [
    {
      id: 'browser',
      emoji: 'quick',
      name: 'Quick',
      hero: true,
      blurb: "Chrome's built-in speech. Works the second TalkType installs.",
      cost: hasBuiltInRecognition ? 'Free · no key · ready now' : 'Unavailable here',
      available: hasBuiltInRecognition,
      keyLabel: null,
      note: 'Zero setup. Uses the speech recognition already built into Chrome.'
    },
    {
      id: 'groq',
      emoji: 'turbo',
      name: 'Turbo',
      blurb: 'Groq Whisper v3 Turbo. Sub-second speed, multilingual.',
      cost: 'Free Groq key',
      keyLabel: 'Groq API key',
      providerName: 'Groq',
      keyUrl: GROQ_KEY_URL,
      keyHint: 'Free tier at Groq Console (2 hrs/day free, then 4¢/hr). Stored only on this device.',
      keyLinkLabel: 'Get a Groq key ↗'
    },
    {
      id: 'cloud',
      emoji: 'cloud',
      name: 'Cloud',
      blurb: 'Gemini transcribes after stop. Six personality styles.',
      cost: 'Free Gemini key',
      keyLabel: 'Gemini API key',
      providerName: 'Gemini',
      keyUrl: GEMINI_KEY_URL,
      keyHint: 'Free key from Google. Stored only on this device, sent only to Google.',
      keyLinkLabel: 'Get a Gemini key ↗'
    },
    {
      id: 'live',
      emoji: 'live',
      name: 'Live',
      blurb: 'Deepgram Nova-3 streams words straight into the box.',
      cost: '$200 free credit',
      keyLabel: 'Deepgram API key',
      providerName: 'Deepgram',
      keyUrl: DEEPGRAM_KEY_URL,
      keyHint: 'Signup includes ~$200 of credit (~400 hours of dictation). Stored only on this device.',
      keyLinkLabel: 'Get a Deepgram key ↗'
    },
    {
      id: 'offline',
      emoji: 'offline',
      name: 'Private',
      blurb: 'Whisper runs inside Chrome. Audio stays on this machine.',
      cost: 'Free · no key · offline',
      keyLabel: null,
      note: 'No key needed. Private mode runs Whisper inside Chrome with zero network calls.'
    }
  ];

  const engineById = (id) => ENGINES.find((e) => e.id === id) || ENGINES[0];

  function getKeyAccessor(engineId) {
    if (engineId === 'groq') {
      return {
        get: window.TalkTypeStorage.getGroqApiKey,
        set: window.TalkTypeStorage.setGroqApiKey
      };
    }
    if (engineId === 'live') {
      return {
        get: window.TalkTypeStorage.getDeepgramApiKey,
        set: window.TalkTypeStorage.setDeepgramApiKey
      };
    }
    return {
      get: window.TalkTypeStorage.getApiKey,
      set: window.TalkTypeStorage.setApiKey
    };
  }

  function icon(name) {
    const span = document.createElement('span');
    span.className = 'engine-emoji';
    span.innerHTML = ICONS[name] || '';
    return span;
  }

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([k, v]) => {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    });
    children.forEach((c) => node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
    return node;
  }

  let toastTimer = null;
  function toast(message) {
    let node = document.querySelector('.toast');
    if (!node) {
      node = el('div', { class: 'toast', role: 'status' });
      document.body.appendChild(node);
    }
    node.textContent = message;
    requestAnimationFrame(() => node.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('show'), 1600);
  }

  // ---------------------------------------------------------------
  // Engine picker
  // ---------------------------------------------------------------
  async function mountEnginePicker(container, { onChange } = {}) {
    const stored = await chrome.storage.sync.get({ transcriptionEngine: 'browser' });
    let current = engineById(stored?.transcriptionEngine).id;

    const grid = el('div', { class: 'engine-grid', role: 'radiogroup', 'aria-label': 'Transcription engine' });
    const cards = ENGINES.map((engine) => {
      const input = el('input', { type: 'radio', name: 'engine', value: engine.id });
      if (engine.available === false) input.disabled = true;
      const classes = [
        'engine-card',
        engine.hero ? 'engine-card--hero' : '',
        engine.available === false ? 'unavailable' : ''
      ]
        .filter(Boolean)
        .join(' ');
      const card = el('label', { class: classes }, [
        input,
        el('span', { class: 'engine-check', text: '✓' }),
        icon(engine.emoji),
        el('div', { class: 'engine-name', text: engine.name }),
        el('div', { class: 'engine-blurb', text: engine.blurb }),
        el('div', { class: 'engine-cost', text: engine.cost })
      ]);
      input.addEventListener('change', async () => {
        if (!input.checked) return;
        current = engine.id;
        cards.forEach((c) => c.classList.toggle('selected', c === card));
        await chrome.storage.sync.set({ transcriptionEngine: engine.id });
        toast(`${engine.name} engine saved`);
        if (onChange) onChange(engine.id);
      });
      grid.appendChild(card);
      return card;
    });

    const syncSelection = (id) => {
      current = engineById(id).id;
      cards.forEach((card) => {
        const input = card.querySelector('input');
        input.checked = input.value === current;
        card.classList.toggle('selected', input.checked);
      });
    };

    syncSelection(current);
    container.appendChild(grid);
    if (onChange) onChange(current);

    return {
      get current() {
        return current;
      },
      set(id) {
        syncSelection(id);
        if (onChange) onChange(current);
      }
    };
  }

  // ---------------------------------------------------------------
  // Custom vocabulary (used by Turbo, Cloud, and Live)
  // ---------------------------------------------------------------
  function mountWords(container) {
    const HINT = 'Commas or new lines. Used by Turbo, Cloud, and Live.';
    const area = el('textarea', {
      placeholder: 'Svelte, Obsidian, Brunswick, Mesa Cosa',
      'aria-label': 'Custom vocabulary',
      'data-talktype-ignore': '',
      rows: '2'
    });
    const note = el('div', { class: 'field-note', text: HINT });

    chrome.storage.sync.get({ customVocabulary: '' }).then(({ customVocabulary }) => {
      area.value = typeof customVocabulary === 'string' ? customVocabulary : '';
    });

    let saveTimer = null;
    let resetTimer = null;
    const flush = async () => {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      await chrome.storage.sync.set({ customVocabulary: area.value.trim().slice(0, 2000) });
      note.textContent = 'Saved.';
      note.classList.add('saved');
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        note.textContent = HINT;
        note.classList.remove('saved');
      }, 1500);
    };

    area.addEventListener('input', () => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(flush, 450);
    });
    area.addEventListener('blur', () => {
      if (saveTimer) flush();
    });
    window.addEventListener('pagehide', () => {
      if (saveTimer) flush();
    });

    container.appendChild(area);
    container.appendChild(note);
  }

  // ---------------------------------------------------------------
  // Key field — autosaves locally, flushes on blur/pagehide
  // ---------------------------------------------------------------
  let keyFieldCleanup = null;

  function mountKeyField(container, engineId) {
    if (keyFieldCleanup) {
      keyFieldCleanup();
      keyFieldCleanup = null;
    }

    const engine = engineById(engineId);
    container.textContent = '';
    if (!engine.keyLabel) {
      container.appendChild(el('p', { class: 'field-note', text: engine.note }));
      return;
    }

    const input = el('input', {
      type: 'password',
      placeholder: `Paste ${engine.keyLabel} here`,
      spellcheck: 'false',
      autocomplete: 'off',
      'aria-label': engine.keyLabel,
      'data-talktype-ignore': ''
    });
    const reveal = el('button', { type: 'button', class: 'secondary', text: 'Show', 'aria-label': 'Show or hide key' });
    reveal.addEventListener('click', () => {
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      reveal.textContent = showing ? 'Show' : 'Hide';
    });
    const note = el('div', { class: 'field-note', text: engine.keyHint });
    const link = el('a', {
      href: engine.keyUrl,
      target: '_blank',
      rel: 'noopener',
      text: engine.keyLinkLabel || `Get ${engine.keyLabel} ↗`
    });
    const studioLink = el('a', {
      href: 'https://talktype.app/?ref=chrome-ext-keys',
      target: '_blank',
      rel: 'noopener',
      text: 'Skip API keys on talktype.app ↗',
      style: 'color: var(--ink-soft); font-weight: 600;'
    });

    const { get: getter, set: setter } = getKeyAccessor(engine.id);
    let disposed = false;

    getter().then((value) => {
      if (disposed) return;
      input.value = value || '';
      if (value) {
        note.textContent = `${engine.keyLabel} is saved locally.`;
        note.classList.add('saved');
      }
    });

    let saveTimer = null;
    const flush = async () => {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      if (disposed) return;
      const saved = await setter(input.value);
      if (disposed) return;
      note.textContent = saved
        ? `Saved. ${engine.keyLabel} stays on this device only.`
        : engine.keyHint;
      note.classList.toggle('saved', Boolean(saved));
      if (saved) toast('Key saved');
      container.dispatchEvent(
        new CustomEvent('talktype-key-changed', {
          bubbles: true,
          detail: { engine: engine.id, hasKey: Boolean(saved) }
        })
      );
    };

    input.addEventListener('input', () => {
      clearTimeout(saveTimer);
      note.classList.remove('saved');
      note.textContent = 'Saving…';
      saveTimer = setTimeout(flush, 400);
    });
    input.addEventListener('blur', () => {
      if (saveTimer) flush();
    });

    const onPageHide = () => {
      if (saveTimer) flush();
    };
    window.addEventListener('pagehide', onPageHide);

    keyFieldCleanup = () => {
      disposed = true;
      clearTimeout(saveTimer);
      window.removeEventListener('pagehide', onPageHide);
    };

    container.appendChild(el('label', { text: engine.keyLabel }));
    container.appendChild(el('div', { class: 'field-row' }, [input, reveal]));
    container.appendChild(note);
    container.appendChild(el('div', { class: 'btn-row', style: 'gap: 8px 18px;' }, [link, studioLink]));
  }

  // ---------------------------------------------------------------
  // Offline Whisper model chooser + download with progress
  // ---------------------------------------------------------------
  function mountOfflineModel(container) {
    container.textContent = '';

    const select = el('select', { 'aria-label': 'Private mode model' }, [
      el('option', { value: 'tiny', text: 'Tiny English (~96MB, fastest, runs anywhere)' }),
      el('option', { value: 'small', text: 'Distil-Small English (~251MB, sharper, uses GPU when available)' })
    ]);
    chrome.storage.sync.get({ offlineModel: 'tiny' }).then(({ offlineModel }) => {
      select.value = offlineModel === 'small' ? 'small' : 'tiny';
    });
    select.addEventListener('change', () => {
      chrome.storage.sync.set({ offlineModel: select.value });
      toast('Model choice saved');
    });

    const button = el('button', { type: 'button', text: 'Download model now' });
    const status = el('div', { class: 'status' });
    const bar = el('div', { class: 'progress', style: 'display:none' }, [el('span')]);

    const show = (text, kind) => {
      status.textContent = text;
      status.className = `status show ${kind || ''}`;
    };

    button.addEventListener('click', () => {
      button.disabled = true;
      select.disabled = true;
      bar.style.display = 'block';
      show('Starting one-time download. After this it runs fully offline…');
      chrome.runtime
        .sendMessage({ action: 'prepareOfflineModel' })
        .then((response) => {
          if (response?.ready) {
            show('✓ Model ready. Private mode now runs offline.', 'ok');
            bar.firstChild.style.width = '100%';
          } else {
            show(response?.error || 'Model setup failed. Try again.', 'err');
          }
        })
        .catch(() => show('Model setup failed. Try again.', 'err'))
        .finally(() => {
          button.disabled = false;
          select.disabled = false;
        });
    });

    chrome.runtime.onMessage.addListener((message) => {
      if (message?.action !== 'offlineModelProgress') return;
      if (message.status === 'ready') {
        show('✓ Model ready. Private mode now runs offline.', 'ok');
        bar.firstChild.style.width = '100%';
      } else if (message.status === 'progress' && message.file && message.progress !== null) {
        bar.style.display = 'block';
        bar.firstChild.style.width = `${message.progress}%`;
        show(`Downloading ${message.file} (${message.progress}%)`);
      }
    });

    container.appendChild(el('label', { text: 'Whisper model' }));
    container.appendChild(select);
    container.appendChild(el('div', { class: 'field-note', text: 'Optional: the model also downloads automatically on first use.' }));
    container.appendChild(el('div', { class: 'btn-row' }, [button]));
    container.appendChild(bar);
    container.appendChild(status);
  }

  // ---------------------------------------------------------------
  // Keyboard shortcut — reads actual binding Chrome applied
  // ---------------------------------------------------------------
  async function getShortcut() {
    try {
      const commands = await chrome.commands.getAll();
      return commands.find((c) => c.name === 'toggle-recording')?.shortcut || '';
    } catch (e) {
      return '';
    }
  }

  async function mountShortcut(container) {
    container.textContent = '';
    const shortcut = await getShortcut();

    const chip = shortcut
      ? el('span', { class: 'chip ok' }, ['Bound to ', el('kbd', { text: shortcut })])
      : el('span', { class: 'chip warn', text: 'Not bound (another extension took Alt+Shift+D)' });

    const change = el('button', {
      type: 'button',
      class: 'secondary',
      text: shortcut ? 'Change shortcut' : 'Pick a shortcut'
    });
    change.addEventListener('click', () => chrome.runtime.sendMessage({ action: 'openShortcutSettings' }));

    container.appendChild(el('div', { class: 'btn-row', style: 'align-items:center; margin-top:0' }, [chip, change]));
    container.appendChild(
      el('p', { class: 'field-note', style: 'margin-top:10px' }, [
        'Focus any text box, press the shortcut, talk, press again. ',
        el('kbd', { text: 'Esc' }),
        ' discards a take.'
      ])
    );
    return shortcut;
  }

  // ---------------------------------------------------------------
  // Microphone test (checks real browser permission, no sync cache)
  // ---------------------------------------------------------------
  function mountMicTest(container) {
    container.textContent = '';
    const button = el('button', { type: 'button', class: 'icon-btn' }, [icon('mic'), 'Test microphone']);
    button.querySelector('.engine-emoji').removeAttribute('class');
    const status = el('div', { class: 'status' });
    const show = (text, kind) => {
      status.textContent = text;
      status.className = `status show ${kind || ''}`;
    };

    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'microphone' })
        .then((perm) => {
          if (perm.state === 'granted') {
            show('Microphone access is allowed for TalkType. Test again anytime.', 'ok');
          }
        })
        .catch(() => {});
    }

    button.addEventListener('click', async () => {
      show('Asking Chrome for microphone access…');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        stream.getTracks().forEach((t) => t.stop());
        show('✓ Microphone works. Chrome also asks once per site on first inline dictation.', 'ok');
      } catch (error) {
        if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
          const mac = navigator.platform.toUpperCase().includes('MAC');
          show(
            `Mic blocked. Open chrome://settings/content/microphone, find TalkType (${chrome.runtime.id}) and set it to Allow.${
              mac ? ' On macOS also check System Settings → Privacy & Security → Microphone for Chrome.' : ''
            }`,
            'err'
          );
        } else if (error.name === 'NotFoundError') {
          show('No microphone found. Connect one and try again.', 'err');
        } else {
          show(`Could not access microphone: ${error.message}`, 'err');
        }
      }
    });

    const settings = el('button', { type: 'button', class: 'secondary', text: 'Chrome mic settings' });
    settings.addEventListener('click', () => chrome.tabs.create({ url: 'chrome://settings/content/microphone' }));

    container.appendChild(el('div', { class: 'btn-row', style: 'margin-top:0' }, [button, settings]));
    container.appendChild(status);
  }

  window.TalkTypeSetup = {
    ENGINES,
    ICONS,
    icon,
    engineById,
    getKeyAccessor,
    el,
    toast,
    mountEnginePicker,
    mountKeyField,
    mountWords,
    mountOfflineModel,
    mountShortcut,
    mountMicTest,
    getShortcut,
    GEMINI_KEY_URL,
    GROQ_KEY_URL,
    DEEPGRAM_KEY_URL
  };
})();
