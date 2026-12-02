// Toolbar popup: one button. Records here, transcribes via background.js,
// inserts into the focused text field on the active tab, and copies to clipboard.

(function () {
  const MAX_RECORDING_MS = 2 * 60 * 1000;
  const ENGINES = {
    browser: { label: 'Quick' },
    groq: {
      label: 'Turbo',
      provider: 'Groq',
      keyUrl: 'https://console.groq.com/keys',
      hint: 'Free tier at Groq Console (2 hrs/day free). Or switch to Quick or Private.'
    },
    cloud: {
      label: 'Cloud',
      provider: 'Gemini',
      keyUrl: 'https://aistudio.google.com/app/apikey',
      hint: 'Free key from Google. Or switch to Quick or Private mode.'
    },
    live: {
      label: 'Live',
      provider: 'Deepgram',
      keyUrl: 'https://console.deepgram.com/signup',
      hint: 'Free signup with ~$200 credit. Or switch to Quick or Private mode.'
    },
    offline: { label: 'Private' }
  };

  const $ = (id) => document.getElementById(id);

  const audioService = new AudioRecordingService();
  let isRecording = false;
  let isStarting = false;
  let recordingEngine = 'browser';
  let autoStopTimer = null;
  let tickTimer = null;
  let startedAt = 0;
  let setup = { engine: 'browser', engineReady: false, shortcut: '' };
  let smartModeEnabled = true;
  let inlineButtonsEnabled = true;
  let disabledHosts = [];
  let pageTarget = null; // { tabId, hasActiveInput, inputInfo, host, isWebPage }
  let lastTranscript = '';
  let quick = null;

  function setStatus(kind, text) {
    const pill = $('status');
    pill.className = `status-pill ${kind}`;
    $('status-text').textContent = text;
  }

  let toastTimer = null;
  function toast(text) {
    const node = $('toast');
    node.textContent = text;
    node.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('show'), 1500);
  }

  function showError(message, { offerPrivate = false } = {}) {
    const node = $('error');
    node.textContent = message;
    node.style.display = message ? 'block' : 'none';
    $('switch-private').style.display = offerPrivate ? 'inline-flex' : 'none';
  }

  function setRecordButton(mode) {
    const button = $('record');
    const label = $('record-label');
    button.classList.remove('stop');
    button.disabled = false;
    if (mode === 'recording') {
      button.classList.add('stop');
      label.textContent = 'Done. Transcribe';
    } else if (mode === 'processing') {
      button.disabled = true;
      label.textContent = 'Transcribing…';
    } else {
      button.disabled = !setup.engineReady;
      label.textContent = 'Start talking';
    }
  }

  function formatTime(ms) {
    const s = Math.floor(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function renderTarget() {
    const node = $('target');
    if (!setup.engineReady) {
      node.replaceChildren();
      return;
    }

    const arrow = document.createElement('span');
    arrow.className = 'arrow';
    arrow.textContent = '→';

    const where = document.createElement('span');
    if (smartModeEnabled && pageTarget?.hasActiveInput) {
      where.appendChild(document.createTextNode('Lands in the text box on '));
      const b = document.createElement('b');
      b.textContent = pageTarget.host || 'this page';
      where.appendChild(b);
    } else {
      where.appendChild(document.createTextNode('Copies to clipboard (click a text box on the page first to insert there)'));
    }

    node.replaceChildren(arrow, where);
  }

  async function refreshSetup() {
    setup = (await chrome.runtime.sendMessage({ action: 'getSetupState' }).catch(() => null)) || setup;
    const engineId = ENGINES[setup.engine] ? setup.engine : 'browser';
    const meta = ENGINES[engineId];

    $('engine-chip').textContent = meta.label;

    const shortcutChip = $('shortcut-chip');
    shortcutChip.replaceChildren();
    if (setup.shortcut) {
      shortcutChip.className = 'chip-btn';
      const kbd = document.createElement('kbd');
      kbd.textContent = setup.shortcut;
      shortcutChip.appendChild(kbd);
      shortcutChip.title = 'Press in any text box to dictate. Click to change.';
    } else {
      shortcutChip.className = 'chip-btn warn';
      shortcutChip.textContent = 'No shortcut';
      shortcutChip.title = 'Another extension took Alt+Shift+D. Click to pick one.';
    }

    const setupCard = $('setup');
    if (setup.engineReady) {
      setupCard.style.display = 'none';
      if (!isRecording) $('record').disabled = false;
    } else {
      setupCard.style.display = 'block';
      // Never lock the Stop button if a recording is already underway.
      if (!isRecording) $('record').disabled = true;
      $('setup-title').textContent = `${meta.label} needs a ${meta.provider || 'API'} key`;
      $('setup-text').textContent = meta.hint || 'Paste an API key in Settings, or switch to Quick or Private.';
      $('setup-key').onclick = () =>
        chrome.tabs.create({ url: meta.keyUrl || ENGINES.cloud.keyUrl });
    }
    renderTarget();
  }

  function renderSiteToggle() {
    const row = $('site-toggle');
    const host = (pageTarget?.host || '').toLowerCase();
    if (!host || !pageTarget?.isWebPage || !inlineButtonsEnabled) {
      row.classList.remove('show');
      return;
    }
    $('site-host').textContent = host;
    $('site-ghosts').checked = !disabledHosts.includes(host);
    row.classList.add('show');
  }

  async function refreshPageTarget() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
    let host = '';
    let isWebPage = false;
    try {
      if (tab?.url) {
        const parsed = new URL(tab.url);
        isWebPage = parsed.protocol === 'http:' || parsed.protocol === 'https:';
        host = parsed.hostname.replace(/^www\./, '').toLowerCase();
      }
    } catch (e) {
      host = '';
    }
    const response = await chrome.runtime
      .sendMessage({ action: 'sendToActiveTab', payload: { action: 'checkActiveInput' } })
      .catch(() => null);
    const resolvedHost = (response?.host || host).toLowerCase();
    if (response?.host && !tab?.url) isWebPage = true;
    pageTarget = {
      tabId: tab?.id ?? null,
      hasActiveInput: Boolean(response?.hasActiveInput),
      inputInfo: response?.inputInfo || null,
      host: resolvedHost,
      isWebPage
    };
    renderTarget();
    renderSiteToggle();
  }

  // ---------------------------------------------------------------
  // Recording
  // ---------------------------------------------------------------
  async function startRecording() {
    if (isRecording || isStarting || !setup.engineReady) return;
    isStarting = true;
    showError('');

    try {
      if (!audioService.isRecordingSupported()) {
        throw new Error('This browser cannot record audio. Chrome or Edge is required.');
      }

      recordingEngine = setup.engine || 'browser';

      if (recordingEngine === 'browser') {
        const allowed = await audioService.ensurePopupMicPermission();
        if (!allowed) {
          const error = new Error(
            'Allow the microphone in the window that just opened, then hit Start talking again.'
          );
          error.name = 'NeedsPermission';
          throw error;
        }
        await startQuick();
      } else {
        await audioService.startRecording({ isPopup: true });
      }

      isRecording = true;
      startedAt = Date.now();
      window.TalkTypeSounds?.play('start');

      setStatus('recording', 'Listening');
      setRecordButton('recording');
      $('listening').classList.add('show');
      $('result').style.display = 'none';
      $('timer').textContent = '0:00';
      tickTimer = setInterval(() => {
        $('timer').textContent = formatTime(Date.now() - startedAt);
      }, 500);
      autoStopTimer = setTimeout(() => {
        if (isRecording) stopRecording();
      }, MAX_RECORDING_MS);
    } catch (error) {
      handleStartError(error);
    } finally {
      isStarting = false;
    }
  }

  function handleStartError(error) {
    window.TalkTypeSounds?.play('error');
    setStatus('error', 'Mic issue');
    if (error.name === 'NeedsPermission') {
      showError(error.message);
    } else if (error.name === 'QuickNetworkError') {
      showError(error.message, { offerPrivate: true });
    } else if (
      error.name === 'NotAllowedError' ||
      error.name === 'PermissionDeniedError' ||
      /permission/i.test(error.message)
    ) {
      showError('Chrome blocked the mic for TalkType. Open Settings → Microphone to fix it.');
    } else if (error.name === 'NotFoundError') {
      showError('No microphone found.');
    } else {
      showError(error.message || 'Could not start recording.');
    }
  }

  async function stopRecording() {
    if (!isRecording) return;
    isRecording = false;
    clearTimeout(autoStopTimer);
    clearInterval(tickTimer);
    $('listening').classList.remove('show');

    setStatus('processing', 'Transcribing');
    setRecordButton('processing');
    window.TalkTypeSounds?.play('stop');

    try {
      const { transcriptionStyle } = await chrome.storage.sync.get({ transcriptionStyle: 'standard' });

      let transcript = '';
      let inserted = false;

      if (quick) {
        transcript = await stopQuick();
        lastTranscript = transcript.trim();
        if (lastTranscript) {
          await window.TalkTypeStorage
            .appendTranscriptToHistory({ text: lastTranscript, style: 'standard', host: 'popup' })
            .catch(() => {});
          if (smartModeEnabled && pageTarget?.hasActiveInput) {
            const response = await chrome.runtime
              .sendMessage({
                action: 'sendToActiveTab',
                payload: { action: 'insertTranscription', text: lastTranscript }
              })
              .catch(() => null);
            inserted = Boolean(response?.success);
          }
        }
      } else {
        const audioBlob = await audioService.stopRecording();
        const api = new GeminiApiService();
        api.setStyle(transcriptionStyle);
        // Pass insertTabId so closing the popup mid-flight still inserts the text & logs history.
        const insertTabId =
          smartModeEnabled && pageTarget?.hasActiveInput && Number.isInteger(pageTarget?.tabId)
            ? pageTarget.tabId
            : null;
        const result = await api.transcribeAudio(audioBlob, {
          engine: recordingEngine,
          host: 'popup',
          insertTabId,
          returnMeta: true
        });
        transcript = result.text || '';
        inserted = result.inserted;
        lastTranscript = transcript.trim();
      }

      if (!lastTranscript) {
        setStatus('ready', 'Ready');
        setRecordButton('idle');
        showError('No speech detected. Try again a touch closer to the mic.');
        return;
      }

      try {
        await navigator.clipboard.writeText(lastTranscript);
      } catch (e) {}

      window.TalkTypeSounds?.play('success');
      showResult(lastTranscript, inserted);
      renderHistory();
      setStatus('ready', inserted ? 'Inserted' : 'Copied');
      toast(inserted ? 'Inserted + copied' : 'Copied to clipboard');
      setTimeout(() => {
        if (!isRecording) setStatus('ready', 'Ready');
      }, 2500);
    } catch (error) {
      window.TalkTypeSounds?.play('error');
      setStatus('error', 'Failed');
      showError(error.message || 'Transcription failed.');
    } finally {
      if (!isRecording) setRecordButton('idle');
    }
  }

  function failRecording(error) {
    isRecording = false;
    clearTimeout(autoStopTimer);
    clearInterval(tickTimer);
    $('listening').classList.remove('show');
    setRecordButton('idle');
    window.TalkTypeSounds?.play('error');
    setStatus('error', 'Stopped');
    showError(error.message || 'Recording stopped.', {
      offerPrivate: error.name === 'QuickNetworkError'
    });
  }

  function showResult(text, inserted) {
    $('result-text').textContent = text;
    $('result').style.display = 'block';
    $('insert').style.display = !inserted && pageTarget?.hasActiveInput ? 'inline-flex' : 'none';
  }

  // ---------------------------------------------------------------
  // Quick engine — Chrome built-in recognition inside the popup
  // ---------------------------------------------------------------
  function startQuick() {
    return new Promise((resolve, reject) => {
      const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!Recognition) {
        reject(new Error('Built-in speech recognition is unavailable here. Pick another engine in Settings.'));
        return;
      }

      const rec = new Recognition();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = navigator.language || 'en-US';

      let finals = '';
      let lastInterim = '';
      let started = false;
      let stopping = false;
      let restartAttempts = 0;
      let onDone = null;

      const collect = () => (finals || lastInterim).trim();

      rec.onstart = () => {
        restartAttempts = 0;
        if (!started) {
          started = true;
          resolve();
        }
      };

      rec.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = (result[0]?.transcript || '').trim();
          if (!text) continue;
          if (result.isFinal) {
            finals = finals ? `${finals} ${text}` : text;
            lastInterim = '';
          } else {
            interim += text + ' ';
          }
        }
        if (interim) lastInterim = interim.trim();
        $('result').style.display = 'block';
        $('result-text').textContent = `${finals} ${interim}`.trim();
      };

      rec.onerror = (event) => {
        if (event.error === 'no-speech' || event.error === 'aborted') return;
        const error = new Error(
          event.error === 'network'
            ? 'Browser speech service is unreachable (common on Brave or offline).'
            : event.error === 'audio-capture'
              ? 'No microphone found.'
              : `Speech recognition error: ${event.error}`
        );
        if (event.error === 'network') error.name = 'QuickNetworkError';
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          error.name = 'NotAllowedError';
        }
        stopping = true;
        quick = null;
        if (!started) {
          reject(error);
          return;
        }
        try {
          rec.abort();
        } catch (e) {}
        failRecording(error);
      };

      rec.onend = () => {
        if (stopping) {
          if (onDone) onDone(collect());
          return;
        }
        if (isRecording) {
          restartAttempts += 1;
          if (restartAttempts > 3) {
            quick = null;
            failRecording(new Error('Speech recognition stopped unexpectedly.'));
            return;
          }
          try {
            rec.start();
          } catch (e) {
            quick = null;
            failRecording(new Error('Speech recognition stopped unexpectedly.'));
          }
        }
      };

      quick = {
        stop: () =>
          new Promise((done) => {
            stopping = true;
            onDone = done;
            setTimeout(() => done(collect()), 1500);
            try {
              rec.stop();
            } catch (e) {
              done(collect());
            }
          }),
        abort: () => {
          stopping = true;
          try {
            rec.abort();
          } catch (e) {}
        }
      };

      try {
        rec.start();
      } catch (error) {
        quick = null;
        reject(error);
      }
    });
  }

  async function stopQuick() {
    const current = quick;
    quick = null;
    return current ? current.stop() : '';
  }

  // ---------------------------------------------------------------
  // History (capped cleanly so Chrome's 600px popup ceiling stays calm)
  // ---------------------------------------------------------------
  async function renderHistory() {
    const section = $('history');
    const list = $('history-list');
    const { historyEnabled } = await chrome.storage.sync.get({ historyEnabled: false });
    if (!historyEnabled) {
      section.style.display = 'none';
      return;
    }
    const history = await window.TalkTypeStorage.getTranscriptHistory();
    if (!history.length) {
      section.style.display = 'none';
      return;
    }

    const resultVisible = $('result').style.display !== 'none';
    const maxItems = resultVisible ? 3 : 5;

    list.textContent = '';
    history.slice(0, maxItems).forEach((entry) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'history-item';
      item.title = 'Click to copy';
      if (entry.host && entry.host !== 'popup') {
        const host = document.createElement('span');
        host.className = 'host';
        host.textContent = entry.host;
        item.appendChild(host);
      }
      item.appendChild(document.createTextNode(entry.text));
      item.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(entry.text);
          toast('Copied');
        } catch (e) {
          toast('Could not copy');
        }
      });
      list.appendChild(item);
    });
    section.style.display = 'block';
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const prefs = await chrome.storage.sync.get({
      smartModeEnabled: true,
      inlineButtonsEnabled: true,
      disabledHosts: []
    });
    smartModeEnabled = prefs?.smartModeEnabled !== false;
    inlineButtonsEnabled = prefs?.inlineButtonsEnabled !== false;
    disabledHosts = Array.isArray(prefs?.disabledHosts) ? prefs.disabledHosts : [];

    await refreshSetup();
    refreshPageTarget();
    renderHistory();

    $('switch-private').addEventListener('click', async () => {
      await chrome.storage.sync.set({ transcriptionEngine: 'offline' });
      showError('');
      await refreshSetup();
      setStatus('ready', 'Private');
      toast('Switched to Private (offline)');
    });

    $('site-ghosts').addEventListener('change', async () => {
      const host = (pageTarget?.host || '').toLowerCase();
      if (!host) return;
      const showOnSite = $('site-ghosts').checked;
      const next = showOnSite
        ? disabledHosts.filter((h) => h !== host)
        : Array.from(new Set([...disabledHosts, host])).slice(-200);
      disabledHosts = next;
      await chrome.storage.sync.set({ disabledHosts: next });
      toast(showOnSite ? `Ghosts on for ${host}` : `Ghosts hidden on ${host}`);
    });

    $('record').addEventListener('click', () => (isRecording ? stopRecording() : startRecording()));
    $('copy').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(lastTranscript);
        toast('Copied');
      } catch (e) {
        toast('Could not copy');
      }
    });
    $('insert').addEventListener('click', async () => {
      const response = await chrome.runtime
        .sendMessage({
          action: 'sendToActiveTab',
          payload: { action: 'insertTranscription', text: lastTranscript }
        })
        .catch(() => null);
      if (response?.success) {
        toast('Inserted');
        $('insert').style.display = 'none';
      } else {
        toast('Click a text box on the page first');
      }
    });
    $('clear-history').addEventListener('click', async () => {
      await window.TalkTypeStorage.clearTranscriptHistory();
      renderHistory();
    });
    $('setup-open').addEventListener('click', () => chrome.runtime.sendMessage({ action: 'openOnboarding' }));
    $('open-options').addEventListener('click', () => chrome.runtime.openOptionsPage());
    $('engine-chip').addEventListener('click', () => chrome.runtime.openOptionsPage());
    $('shortcut-chip').addEventListener('click', () => chrome.runtime.sendMessage({ action: 'openShortcutSettings' }));

    document.addEventListener('keydown', (e) => {
      if (e.key === ' ' && document.activeElement === document.body) {
        e.preventDefault();
        $('record').click();
      }
    });

    chrome.runtime.onMessage.addListener((message) => {
      if (message?.action === 'updateSmartModeStatus') {
        pageTarget = {
          ...(pageTarget || {}),
          hasActiveInput: Boolean(message.hasActiveInput),
          inputInfo: message.inputInfo || null
        };
        renderTarget();
      }
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      if (changes.transcriptionEngine || changes.smartModeEnabled) {
        if (changes.smartModeEnabled) smartModeEnabled = changes.smartModeEnabled.newValue !== false;
        refreshSetup();
      }
      if (changes.inlineButtonsEnabled) {
        inlineButtonsEnabled = changes.inlineButtonsEnabled.newValue !== false;
        renderSiteToggle();
      }
      if (changes.disabledHosts) {
        disabledHosts = Array.isArray(changes.disabledHosts.newValue)
          ? changes.disabledHosts.newValue
          : [];
        renderSiteToggle();
      }
      if (changes.historyEnabled) renderHistory();
    });
  });

  window.addEventListener('pagehide', () => {
    audioService.stopStreamTracks();
    if (quick) quick.abort();
  });
})();
