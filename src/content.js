// TalkType content script — attaches the ghost mic button to text inputs,
// coordinates dictation (Quick / Turbo / Cloud / Live / Private), and inserts
// transcripts cleanly at the cursor.

if (!globalThis.__talktypeContentLoaded) {
  globalThis.__talktypeContentLoaded = true;

  var isRecording = false;
  let isStartingRecording = false;
  let isProcessing = false;
  let recordingEngine = 'browser';
  let audioService = null;
  let maxRecordingTimer = null;
  let activeInput = null;
  let smartModeEnabled = true;
  let inlineButtonsEnabled = true;
  let disabledHosts = [];
  let liveSession = null;
  let quickSession = null;
  let lastKnownShortcut = '';

  const currentHost = location.hostname.replace(/^www\./, '').toLowerCase();
  const isOwnExtensionPage = location.protocol === 'chrome-extension:';

  function areInlineButtonsAllowed() {
    if (isOwnExtensionPage) return true;
    return inlineButtonsEnabled && !disabledHosts.includes(currentHost);
  }

  const MAX_RECORDING_MS = 5 * 60 * 1000;
  const ENGINE_KEY_NAMES = {
    groq: 'a Groq key',
    cloud: 'a Gemini key',
    live: 'a Deepgram key'
  };

  const INPUT_SELECTORS = [
    'input[type="text"]',
    'input[type="search"]',
    'input[type="email"]',
    'input[type="url"]',
    'input[type="tel"]',
    'input:not([type])',
    'textarea',
    '.Am.Al.editable',
    '[g_editable="true"]',
    'div[aria-label="Message Body"]',
    'div[aria-label="Message Text"]',
    'div[aria-label="Compose email"]',
    '[contenteditable="true"][data-lexical-editor="true"]',
    '[contenteditable="true"][data-slate-editor="true"]',
    '.ql-editor[contenteditable="true"]',
    '.ProseMirror[contenteditable="true"]',
    '.public-DraftEditor-content',
    '.DraftEditor-root [contenteditable="true"]',
    '.RichTextJSON-root [contenteditable="true"]',
    '.CodeMirror-code',
    '[role="textbox"]:not([aria-readonly="true"]):not([aria-disabled="true"])',
    '[contenteditable="true"][aria-multiline="true"]',
    '[contenteditable="true"][placeholder]',
    '[contenteditable="true"][data-placeholder]',
    '[contenteditable="true"][spellcheck="true"]',
    '[data-testid*="message-composer"]'
  ].join(',');

  function safeSendMessage(payload) {
    try {
      return chrome.runtime.sendMessage(payload).catch(() => null);
    } catch (e) {
      return Promise.resolve(null);
    }
  }

  function getActiveInput() {
    if (!activeInput || !activeInput.isConnected) {
      activeInput = null;
      return null;
    }
    return activeInput;
  }

  function adoptOrphanedButtons() {
    document.querySelectorAll('.talktype-button-wrapper').forEach((wrapper) => {
      const btn = wrapper.querySelector('.audio-to-text-mic-button');
      btn?.talkTypeResizeObserver?.disconnect();
      btn?.talkTypeMutationObserver?.disconnect();
      wrapper.remove();
    });
    document.querySelectorAll('[data-has-mic-button]').forEach((el) => {
      delete el.dataset.hasMicButton;
      if (el.dataset.originalPadding !== undefined) {
        el.style.paddingRight = el.dataset.originalPadding;
        delete el.dataset.originalPadding;
      }
    });
  }
  globalThis.adoptOrphanedButtons = adoptOrphanedButtons;

  function setButtonState(button, state = 'idle') {
    if (!button) return;
    button.classList.remove('tt-recording', 'tt-processing');
    if (state === 'recording') button.classList.add('tt-recording');
    else if (state === 'processing') button.classList.add('tt-processing');

    const indicator = button.querySelector('.audio-to-text-recording-indicator');
    if (indicator) {
      const show = state === 'recording';
      indicator.style.display = show ? 'block' : 'none';
      indicator.classList.toggle('tt-pulse', show);
    }
  }

  function resetRecordingIndicators() {
    document.querySelectorAll('.audio-to-text-mic-button').forEach((btn) => setButtonState(btn, 'idle'));
  }

  function findButtonForInput(inputElement) {
    for (const button of document.querySelectorAll('.audio-to-text-mic-button')) {
      if (button.talkTypeInputElement === inputElement) return button;
    }
    return null;
  }

  // Keep Smart Mode & inline-button preferences synced across open tabs live.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync') return;
    if (changes.smartModeEnabled) {
      smartModeEnabled = changes.smartModeEnabled.newValue !== false;
    }
    if (changes.inlineButtonsEnabled || changes.disabledHosts) {
      if (changes.inlineButtonsEnabled) {
        inlineButtonsEnabled = changes.inlineButtonsEnabled.newValue !== false;
      }
      if (changes.disabledHosts) {
        const next = changes.disabledHosts.newValue;
        disabledHosts = Array.isArray(next) ? next : [];
      }
      if (areInlineButtonsAllowed()) {
        if (document.body) {
          scanInputs(document.body);
          queueMicButtonReposition();
        }
      } else {
        adoptOrphanedButtons();
      }
    }
  });

  // ===================================================================
  // INITIALIZATION & INPUT DISCOVERY
  // ===================================================================

  function initializeExtensionCore() {
    if (!document.body || typeof window.AudioRecordingService === 'undefined') return;
    if (!chrome?.runtime?.sendMessage) return;

    audioService = new window.AudioRecordingService();

    chrome.storage.sync
      .get({ smartModeEnabled: true, inlineButtonsEnabled: true, disabledHosts: [] })
      .then((result) => {
        smartModeEnabled = result?.smartModeEnabled !== false;
        inlineButtonsEnabled = result?.inlineButtonsEnabled !== false;
        disabledHosts = Array.isArray(result?.disabledHosts) ? result.disabledHosts : [];
        if (areInlineButtonsAllowed()) scanInputs(document.body);
        initializeFocusTracking();
        observeDynamicInputs();
        initializeButtonTracking();

        safeSendMessage({ action: 'getSetupState' }).then((setup) => {
          if (setup?.shortcut) lastKnownShortcut = setup.shortcut;
        });
      })
      .catch(() => {});
  }

  function initializeFocusTracking() {
    document.addEventListener('focusin', (event) => {
      if (!isValidTextInputElement(event.target)) return;
      activeInput = event.target;
      if (smartModeEnabled) {
        safeSendMessage({
          action: 'activeInputChanged',
          hasActiveInput: true,
          inputInfo: {
            type: activeInput.tagName,
            id: activeInput.id || '(no id)',
            className: typeof activeInput.className === 'string' ? activeInput.className : ''
          }
        });
      }
    });

    document.addEventListener('focusout', (event) => {
      if (activeInput !== event.target) return;
      setTimeout(() => {
        if (activeInput !== event.target) return;
        if (!event.target.isConnected) {
          activeInput = null;
        } else if (!document.hasFocus()) {
          // Opening the toolbar popup blurs the page; keep the target for Smart Mode.
          return;
        } else {
          const focused = document.activeElement;
          const stillInside =
            focused === event.target ||
            (typeof event.target.contains === 'function' && event.target.contains(focused));
          if (stillInside) return;
          activeInput = null;
        }

        if (!activeInput && smartModeEnabled) {
          safeSendMessage({ action: 'activeInputChanged', hasActiveInput: false });
        }
      }, 100);
    });
  }

  function scanInputs(root) {
    if (!areInlineButtonsAllowed() || !root || typeof root.querySelectorAll !== 'function') return;
    const candidates = root.querySelectorAll(INPUT_SELECTORS);
    candidates.forEach((el) => {
      if (!el.dataset.hasMicButton && isValidTextInputElement(el)) {
        addMicrophoneToInput(el);
      }
    });
  }

  function observeDynamicInputs() {
    if (!document.body) return;
    let scanTimer = null;

    const scheduleScan = () => {
      if (scanTimer) clearTimeout(scanTimer);
      scanTimer = setTimeout(() => {
        scanTimer = null;
        if (!document.body) return;
        scanInputs(document.body);
        queueMicButtonReposition();
      }, 250);
    };

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === 'attributes') {
          scheduleScan();
          return;
        }
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          if (
            node.nodeName === 'INPUT' ||
            node.nodeName === 'TEXTAREA' ||
            node.hasAttribute?.('contenteditable') ||
            node.querySelector?.('input, textarea, [contenteditable="true"], [role="textbox"]')
          ) {
            scheduleScan();
            return;
          }
        }
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['contenteditable', 'type', 'role', 'aria-label', 'placeholder']
    });
  }

  function isValidTextInputElement(element) {
    if (!element || element.nodeType !== Node.ELEMENT_NODE) return false;
    if (element.dataset && element.dataset.talktypeIgnore !== undefined) return false;

    const computedStyle = window.getComputedStyle(element);
    if (
      computedStyle.display === 'none' ||
      computedStyle.visibility === 'hidden' ||
      parseFloat(computedStyle.opacity) < 0.1 ||
      element.offsetHeight === 0 ||
      element.offsetWidth === 0
    ) {
      return false;
    }

    const tagName = element.tagName.toLowerCase();
    if (tagName === 'input') {
      const inputType = (element.getAttribute('type') || 'text').toLowerCase();
      return (
        ['text', 'search', 'email', 'url', 'tel'].includes(inputType) &&
        !element.disabled &&
        !element.readOnly
      );
    }

    if (tagName === 'textarea') {
      return !element.disabled && !element.readOnly;
    }

    if (
      element.classList.contains('ql-editor') ||
      element.classList.contains('ProseMirror') ||
      element.classList.contains('public-DraftEditor-content') ||
      element.classList.contains('CodeMirror-code') ||
      element.getAttribute('data-lexical-editor') === 'true' ||
      (element.contentEditable === 'true' && element.getAttribute('data-slate-editor') === 'true') ||
      element.getAttribute('g_editable') === 'true'
    ) {
      return true;
    }

    if (element.isContentEditable) {
      const hasInteractive =
        element.onclick !== null ||
        element.querySelector('button, a, select, [role="button"], [role="menuitem"], [role="tab"]') !== null;
      if (hasInteractive) return false;

      const isTextbox =
        element.getAttribute('role') === 'textbox' ||
        element.getAttribute('aria-multiline') === 'true';
      const isLargeEnough = element.offsetWidth > 50 && element.offsetHeight > 20;
      const cls = typeof element.className === 'string' ? element.className.toLowerCase() : '';
      const hasTextClasses = /input|text|edit|field|area|compose|comment/.test(cls);
      const hasPlaceholder =
        element.getAttribute('placeholder') !== null ||
        element.getAttribute('data-placeholder') !== null;
      const ariaLabel = (element.getAttribute('aria-label') || '').toLowerCase();
      const hasTextLabel = /comment|text|write|input|compose|editor|post|message|reply|search/.test(ariaLabel);

      return isTextbox || hasTextClasses || hasTextLabel || hasPlaceholder || isLargeEnough;
    }

    if (
      element.getAttribute('role') === 'textbox' &&
      element.getAttribute('aria-readonly') !== 'true' &&
      element.getAttribute('aria-disabled') !== 'true'
    ) {
      return true;
    }

    return false;
  }

  function addMicrophoneToInput(inputElement) {
    if (!isValidTextInputElement(inputElement) || inputElement.dataset.hasMicButton) return;
    inputElement.dataset.hasMicButton = 'true';

    const micButton = document.createElement('button');
    micButton.type = 'button';
    micButton.className = 'audio-to-text-mic-button';
    micButton.title = 'TalkType: click to dictate';
    micButton.setAttribute('aria-label', 'Dictate with TalkType');
    micButton.talkTypeInputElement = inputElement;

    const ghostUrl = chrome.runtime.getURL('icons/ghost.svg');
    const img = document.createElement('img');
    img.src = ghostUrl;
    img.alt = '';
    img.onerror = () => {
      img.remove();
      micButton.textContent = '●';
    };
    micButton.appendChild(img);

    const indicator = document.createElement('span');
    indicator.className = 'audio-to-text-recording-indicator';
    micButton.appendChild(indicator);

    micButton.addEventListener('mousedown', (event) => event.preventDefault());

    micButton.onclick = async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!event.isTrusted || isStartingRecording || isProcessing) return;

      if (!isRecording && document.activeElement !== inputElement && !inputElement.contains(document.activeElement)) {
        inputElement.focus();
      }

      if (isRecording) {
        await stopRecording();
        return;
      }

      activeInput = inputElement;
      micButton.classList.add('tt-wiggle');
      setTimeout(() => micButton.classList.remove('tt-wiggle'), 450);

      isStartingRecording = true;
      try {
        await startRecording(inputElement, micButton);
      } finally {
        isStartingRecording = false;
      }
    };

    inputElement.addEventListener('focus', () => positionMicButton(inputElement, micButton));
    positionMicButton(inputElement, micButton);

    if (window.ResizeObserver) {
      const resizeObserver = new ResizeObserver(() => queueMicButtonReposition());
      resizeObserver.observe(inputElement);
      micButton.talkTypeResizeObserver = resizeObserver;
    }

    const visibilityObserver = new MutationObserver(() => queueMicButtonReposition());
    visibilityObserver.observe(inputElement, { attributes: true, attributeFilter: ['style', 'class'] });
    micButton.talkTypeMutationObserver = visibilityObserver;
  }

  // ===================================================================
  // BUTTON POSITIONING (inside the right edge of each text box)
  // ===================================================================

  function isElementHiddenOrLocked(el) {
    let cur = el;
    while (cur && cur !== document.documentElement) {
      if (cur.hasAttribute?.('inert') || cur.classList?.contains('locked')) return true;
      const st = window.getComputedStyle(cur);
      if (
        st.display === 'none' ||
        st.visibility === 'hidden' ||
        parseFloat(st.opacity) < 0.1 ||
        st.pointerEvents === 'none'
      ) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function measureButtonPlacement(inputElement) {
    const rect = inputElement.getBoundingClientRect();
    const style = window.getComputedStyle(inputElement);
    if (
      rect.width < 44 ||
      rect.height < 18 ||
      inputElement.disabled ||
      inputElement.readOnly ||
      rect.bottom < 0 ||
      rect.top > window.innerHeight ||
      rect.right < 0 ||
      rect.left > window.innerWidth ||
      isElementHiddenOrLocked(inputElement)
    ) {
      return { visible: false };
    }

    const tag = inputElement.tagName.toLowerCase();
    const isLarge = tag === 'textarea' || inputElement.isContentEditable || rect.height > 44;
    const inset = 6;
    const top = isLarge ? rect.top + inset : rect.top + (rect.height - 34) / 2;
    const right = Math.max(4, window.innerWidth - rect.right + inset);

    const needsPadding =
      (tag === 'input' || tag === 'textarea') &&
      !inputElement.dataset.originalPadding &&
      (parseInt(style.paddingRight, 10) || 0) < 42;

    return { visible: true, top, right, needsPadding, originalPadding: style.paddingRight };
  }

  function applyButtonPlacement(inputElement, micButton, placement) {
    let wrapper = micButton.parentElement;
    if (!wrapper || !wrapper.classList.contains('talktype-button-wrapper')) {
      wrapper = document.createElement('div');
      wrapper.className = 'talktype-button-wrapper';
      wrapper.appendChild(micButton);
      document.body.appendChild(wrapper);
    }

    if (!placement.visible) {
      wrapper.style.display = 'none';
      return;
    }

    wrapper.style.display = 'block';
    wrapper.style.top = `${Math.round(placement.top)}px`;
    wrapper.style.right = `${Math.round(placement.right)}px`;
    wrapper.style.left = 'auto';

    if (placement.needsPadding) {
      inputElement.dataset.originalPadding = placement.originalPadding || '0px';
      inputElement.style.paddingRight = '46px';
    }
  }

  function positionMicButton(inputElement, micButton) {
    const placement = measureButtonPlacement(inputElement);
    applyButtonPlacement(inputElement, micButton, placement);
  }

  let repositionQueued = false;

  function repositionAllMicButtons() {
    repositionQueued = false;
    const items = [];
    document.querySelectorAll('.talktype-button-wrapper').forEach((wrapper) => {
      const micButton = wrapper.querySelector('.audio-to-text-mic-button');
      const input = micButton?.talkTypeInputElement;
      if (!input || !input.isConnected) {
        micButton?.talkTypeResizeObserver?.disconnect();
        micButton?.talkTypeMutationObserver?.disconnect();
        wrapper.remove();
        return;
      }
      // Read phase first to avoid layout thrashing on scroll frames.
      items.push({ input, micButton, placement: measureButtonPlacement(input) });
    });

    items.forEach(({ input, micButton, placement }) => applyButtonPlacement(input, micButton, placement));
  }

  function queueMicButtonReposition() {
    if (repositionQueued) return;
    repositionQueued = true;
    requestAnimationFrame(repositionAllMicButtons);
  }

  function initializeButtonTracking() {
    window.addEventListener('scroll', queueMicButtonReposition, { capture: true, passive: true });
    window.addEventListener('resize', queueMicButtonReposition, { passive: true });

    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape' && (isRecording || isStartingRecording)) {
          event.preventDefault();
          event.stopPropagation();
          cancelRecording();
        }
      },
      true
    );
  }

  // ===================================================================
  // RECORDING LIFECYCLE
  // ===================================================================

  async function cancelRecording() {
    if (isStartingRecording) {
      audioService?.cancelStart();
      liveSession?.session?.cancel();
      isStartingRecording = false;
    }
    if (!isRecording) {
      resetRecordingIndicators();
      return;
    }

    isRecording = false;
    clearMaxRecordingTimer();

    if (quickSession) {
      const current = quickSession;
      quickSession = null;
      current.cancel();
    } else if (liveSession) {
      const current = liveSession;
      liveSession = null;
      try {
        current.session.cancel();
      } catch (e) {}
    } else {
      try {
        await audioService.stopRecording();
      } catch (e) {}
    }

    resetRecordingIndicators();
    window.TalkTypeSounds?.play('stop');
    showStatusNotification('Recording discarded', 'info');
  }

  function clearMaxRecordingTimer() {
    if (maxRecordingTimer) {
      clearTimeout(maxRecordingTimer);
      maxRecordingTimer = null;
    }
  }

  function armMaxRecordingTimer(limitMessage) {
    clearMaxRecordingTimer();
    maxRecordingTimer = setTimeout(() => {
      if (isRecording) {
        showStatusNotification(limitMessage, 'info');
        stopRecording();
      }
    }, MAX_RECORDING_MS);
  }

  function stopHint() {
    const parts = ['click the ghost'];
    if (lastKnownShortcut) parts.push(`press ${lastKnownShortcut}`);
    return `To finish: ${parts.join(' or ')} · Esc discards`;
  }

  async function startRecording(targetInput, micButton) {
    const setup = await safeSendMessage({ action: 'getSetupState' });
    if (setup?.shortcut) lastKnownShortcut = setup.shortcut;

    if (setup && !setup.engineReady) {
      resetRecordingIndicators();
      const need = ENGINE_KEY_NAMES[setup.engine] || 'an API key';
      showStatusNotification(`TalkType needs ${need} before transcribing.`, 'info', {
        action: { label: 'Open settings', onClick: () => safeSendMessage({ action: 'openOptions' }) }
      });
      return;
    }

    const engine = setup?.engine || 'browser';
    recordingEngine = engine;

    if (engine === 'live') {
      await startLiveRecording(targetInput, micButton);
      return;
    }
    if (engine === 'browser') {
      await startQuickRecording(targetInput, micButton);
      return;
    }

    await startBatchRecording(targetInput, micButton);
  }

  // ---- Batch engines: Turbo (Groq), Cloud (Gemini), Private (Offline Whisper) ----

  async function startBatchRecording(targetInput, micButton) {
    if (isRecording) return;

    if (!audioService) audioService = new window.AudioRecordingService();
    if (!audioService.isRecordingSupported()) {
      resetRecordingIndicators();
      showStatusNotification('Audio recording is not supported in this browser.', 'error');
      return;
    }

    if (navigator.permissions?.query) {
      try {
        const perm = await navigator.permissions.query({ name: 'microphone' });
        if (perm.state === 'denied') {
          resetRecordingIndicators();
          showStatusNotification(
            'Microphone blocked on this site. Click the site icon in the address bar and allow microphone access.',
            'error'
          );
          return;
        }
      } catch (e) {}
    }

    try {
      const started = await audioService.startRecording({ isPopup: false });
      if (!started) {
        resetRecordingIndicators();
        return;
      }

      isRecording = true;
      activeInput = targetInput;
      setButtonState(micButton, 'recording');
      window.TalkTypeSounds?.play('start');

      showStatusNotification('Listening…', 'recording', {
        hint: stopHint(),
        action: { label: 'Done', onClick: () => stopRecording() }
      });

      armMaxRecordingTimer('Reached the 5 minute limit. Transcribing now.');
    } catch (error) {
      isRecording = false;
      resetRecordingIndicators();
      window.TalkTypeSounds?.play('error');

      if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
        const isMac = navigator.platform.toUpperCase().includes('MAC');
        showStatusNotification(
          isMac
            ? 'Microphone access needed. Allow it in the address bar, or check System Settings → Privacy & Security → Microphone for Chrome.'
            : 'Microphone access needed. Click the site icon in the address bar and allow microphone access.',
          'error'
        );
      } else if (error.name === 'NotFoundError') {
        showStatusNotification('No microphone found. Connect a mic and try again.', 'error');
      } else {
        showStatusNotification(`Could not start recording: ${error.message}`, 'error');
      }
    }
  }

  // ---- Quick engine (Chrome built-in SpeechRecognition) ----

  async function startQuickRecording(targetInput, micButton) {
    if (isRecording) return;

    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      resetRecordingIndicators();
      showStatusNotification('Built-in speech recognition is unavailable here. Pick another engine.', 'error', {
        action: { label: 'Open settings', onClick: () => safeSendMessage({ action: 'openOptions' }) }
      });
      return;
    }

    isRecording = true;
    activeInput = targetInput;
    setButtonState(micButton, 'recording');

    const notification = showStatusNotification('Listening. Words land as spoken.', 'recording', {
      hint: stopHint(),
      caption: '…',
      action: { label: 'Done', onClick: () => stopRecording() }
    });
    const updateInterim = (text) => {
      const captionEl = notification?.querySelector('.talktype-notification-caption');
      if (captionEl && text) {
        captionEl.textContent = text.length > 140 ? '…' + text.slice(-140) : text;
      }
    };

    let fullTranscript = '';
    let lastInterim = '';
    let stopping = false;
    let started = false;
    let restartAttempts = 0;
    let resolveEnded = null;

    const rec = new Recognition();
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.lang = navigator.language || 'en-US';

    rec.onstart = () => {
      restartAttempts = 0;
      if (!started) {
        started = true;
        window.TalkTypeSounds?.play('start');
      }
    };

    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const text = (result[0]?.transcript || '').trim();
        if (!text) continue;
        if (result.isFinal) {
          fullTranscript = fullTranscript ? `${fullTranscript} ${text}` : text;
          lastInterim = '';
          const target = targetInput.isConnected ? targetInput : getActiveInput();
          if (target) {
            try {
              insertTextIntoInput(target, text + ' ');
            } catch (e) {}
          } else {
            updateInterim('Text field disappeared. Still listening; words will copy at the end.');
          }
        } else {
          interim += text + ' ';
        }
      }
      if (interim) {
        lastInterim = interim.trim();
        updateInterim(lastInterim);
      }
    };

    rec.onerror = (event) => {
      if (event.error === 'no-speech' || event.error === 'aborted') return;
      window.TalkTypeSounds?.play('error');
      if (event.error === 'network') {
        showStatusNotification(
          'Browser speech service is unreachable (common on Brave or offline). Switch to free offline Whisper?',
          'error',
          {
            timeout: 10000,
            action: {
              label: 'Switch to Private (offline)',
              onClick: async () => {
                await chrome.storage.sync.set({ transcriptionEngine: 'offline' });
                showStatusNotification(
                  'Switched to Private mode (free offline Whisper). Click the ghost to talk.',
                  'success'
                );
              }
            }
          }
        );
        abortQuickSession();
        return;
      }
      const message =
        event.error === 'not-allowed' || event.error === 'service-not-allowed'
          ? 'Microphone permission needed. Click the site icon in the address bar and allow microphone access.'
          : event.error === 'audio-capture'
            ? 'No microphone found. Connect one and try again.'
            : `Speech recognition error: ${event.error}`;
      showStatusNotification(message, 'error');
      abortQuickSession();
    };

    rec.onend = () => {
      if (!quickSession || quickSession.rec !== rec) return;
      if (stopping) {
        if (resolveEnded) resolveEnded();
        return;
      }
      if (isRecording) {
        restartAttempts += 1;
        if (restartAttempts > 3) {
          showStatusNotification('Speech recognition stopped unexpectedly.', 'error');
          abortQuickSession();
          return;
        }
        try {
          rec.start();
        } catch (e) {
          showStatusNotification('Speech recognition stopped unexpectedly.', 'error');
          abortQuickSession();
        }
      }
    };

    quickSession = {
      rec,
      targetInput,
      getTranscript: () => {
        if (!fullTranscript && lastInterim) return lastInterim;
        return fullTranscript;
      },
      flushUnfinalized: () => {
        if (!fullTranscript && lastInterim) {
          const target = targetInput.isConnected ? targetInput : getActiveInput();
          if (target) {
            try {
              insertTextIntoInput(target, lastInterim + ' ');
            } catch (e) {}
          }
        }
      },
      stop: () =>
        new Promise((resolve) => {
          stopping = true;
          resolveEnded = resolve;
          setTimeout(resolve, 1500);
          try {
            rec.stop();
          } catch (e) {
            resolve();
          }
        }),
      cancel: () => {
        stopping = true;
        try {
          rec.abort();
        } catch (e) {}
      }
    };

    try {
      rec.start();
      armMaxRecordingTimer('Reached the 5 minute limit. Wrapping up.');
    } catch (error) {
      showStatusNotification('Could not start speech recognition: ' + error.message, 'error');
      abortQuickSession();
    }
  }

  function abortQuickSession() {
    const current = quickSession;
    quickSession = null;
    isRecording = false;
    clearMaxRecordingTimer();
    current?.cancel();
    resetRecordingIndicators();
  }

  async function finishQuickRecording() {
    const current = quickSession;
    quickSession = null;
    if (!current) return;

    isProcessing = true;
    try {
      window.TalkTypeSounds?.play('stop');
      showStatusNotification('Finishing up…', 'processing');

      await current.stop();
      current.flushUnfinalized();
      resetRecordingIndicators();

      const transcript = current.getTranscript().trim();
      await finalizeStreamTranscript(transcript, current.targetInput);
    } finally {
      isProcessing = false;
    }
  }

  // ---- Live engine (Deepgram streaming) ----

  async function startLiveRecording(targetInput, micButton) {
    if (isRecording) return;
    if (typeof window.TalkTypeLiveSession === 'undefined') {
      resetRecordingIndicators();
      showStatusNotification('Live mode failed to load. Reload the tab and try again.', 'error');
      return;
    }

    let fullTranscript = '';
    let liveNotification = null;
    const updateInterim = (text) => {
      const captionEl = liveNotification?.querySelector('.talktype-notification-caption');
      if (captionEl && text) {
        captionEl.textContent = text.length > 140 ? '…' + text.slice(-140) : text;
      }
    };

    const session = new window.TalkTypeLiveSession({
      onInterim: updateInterim,
      onFinal: (text) => {
        fullTranscript = fullTranscript ? `${fullTranscript} ${text}` : text;
        const target = targetInput.isConnected ? targetInput : getActiveInput();
        if (target) {
          try {
            insertTextIntoInput(target, text + ' ');
          } catch (e) {}
        } else {
          updateInterim('Text field disappeared. Still listening; words will copy at the end.');
        }
      },
      onError: (message) => {
        window.TalkTypeSounds?.play('error');
        showStatusNotification(message, 'error');
        abortLiveSession();
      }
    });

    liveSession = { session, targetInput, getTranscript: () => fullTranscript };

    try {
      const started = await session.start();
      if (!started) {
        liveSession = null;
        resetRecordingIndicators();
        return;
      }

      isRecording = true;
      activeInput = targetInput;
      setButtonState(micButton, 'recording');
      window.TalkTypeSounds?.play('start');

      liveNotification = showStatusNotification('Listening. Words land as spoken.', 'recording', {
        hint: stopHint(),
        caption: '…',
        action: { label: 'Done', onClick: () => stopRecording() }
      });

      armMaxRecordingTimer('Reached the 5 minute limit. Wrapping up.');
    } catch (error) {
      if (session.cancelled) {
        abortLiveSession();
        return;
      }
      window.TalkTypeSounds?.play('error');
      if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
        showStatusNotification(
          'Microphone permission needed. Click the site icon in the address bar and allow microphone access.',
          'error'
        );
      } else if (error.name === 'NotFoundError') {
        showStatusNotification('No microphone found. Connect a mic and try again.', 'error');
      } else {
        showStatusNotification('Could not start live transcription: ' + error.message, 'error');
      }
      abortLiveSession();
    }
  }

  function abortLiveSession() {
    const current = liveSession;
    liveSession = null;
    isRecording = false;
    clearMaxRecordingTimer();
    try {
      current?.session?.cancel();
    } catch (e) {}
    resetRecordingIndicators();
  }

  async function finishLiveRecording() {
    const current = liveSession;
    liveSession = null;
    if (!current) return;

    isProcessing = true;
    try {
      window.TalkTypeSounds?.play('stop');
      showStatusNotification('Finishing up…', 'processing');

      try {
        await current.session.stop();
      } catch (e) {}

      resetRecordingIndicators();
      const transcript = current.getTranscript().trim();
      await finalizeStreamTranscript(transcript, current.targetInput);
    } finally {
      isProcessing = false;
    }
  }

  async function finalizeStreamTranscript(transcript, targetInput) {
    if (!transcript) {
      showStatusNotification('No speech detected.', 'info');
      return;
    }

    window.TalkTypeSounds?.play('success');
    safeSendMessage({
      action: 'saveHistory',
      text: transcript,
      style: 'standard',
      host: location.hostname
    });

    if (targetInput && targetInput.isConnected) {
      copyBackupToClipboard(transcript);
      showStatusNotification('Transcription complete!', 'success');
    } else {
      const copied = await copyBackupToClipboard(transcript);
      showStatusNotification(
        copied
          ? 'Text field disappeared. Transcript copied to clipboard.'
          : 'Text field disappeared and clipboard copy failed.',
        copied ? 'info' : 'error'
      );
    }
  }

  async function copyBackupToClipboard(text) {
    if (!document.hasFocus()) return false;
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      return false;
    }
  }

  // ---- Stop recording & process batch audio ----

  async function stopRecording() {
    if (!isRecording || isProcessing) return;

    isRecording = false;
    clearMaxRecordingTimer();

    if (quickSession) {
      await finishQuickRecording();
      return;
    }
    if (liveSession) {
      await finishLiveRecording();
      return;
    }
    if (!audioService) {
      resetRecordingIndicators();
      showStatusNotification('Audio service not ready. Reload the tab and try again.', 'error');
      return;
    }

    isProcessing = true;
    const currentInput = activeInput;
    const engineUsed = recordingEngine;
    const activeButton = currentInput ? findButtonForInput(currentInput) : null;

    try {
      window.TalkTypeSounds?.play('stop');
      setButtonState(activeButton, 'processing');
      showStatusNotification('Transcribing…', 'processing');

      const audioBlob = await audioService.stopRecording();
      const prefs = await chrome.storage.sync.get({ transcriptionStyle: 'standard' });
      const client = new window.GeminiApiService();
      client.setStyle(prefs?.transcriptionStyle || 'standard');

      const transcription = (
        await client.transcribeAudio(audioBlob, {
          engine: engineUsed,
          host: location.hostname
        })
      ).trim();

      if (!transcription) {
        showStatusNotification('No speech detected.', 'info');
        return;
      }

      if (currentInput && currentInput.isConnected) {
        insertTextIntoInput(currentInput, transcription);
        copyBackupToClipboard(transcription);
        window.TalkTypeSounds?.play('success');
        showStatusNotification('Transcription complete!', 'success');
      } else {
        const copied = await copyBackupToClipboard(transcription);
        window.TalkTypeSounds?.play(copied ? 'success' : 'error');
        showStatusNotification(
          copied
            ? 'Text field disappeared. Transcript copied to clipboard.'
            : 'Could not find the text field to insert into.',
          copied ? 'info' : 'error'
        );
      }
    } catch (error) {
      window.TalkTypeSounds?.play('error');
      showStatusNotification(error.message || 'Transcription failed.', 'error');
    } finally {
      isProcessing = false;
      resetRecordingIndicators();
    }
  }

  // ===================================================================
  // TOAST NOTIFICATIONS (styles live in src/styles.css)
  // ===================================================================

  function showStatusNotification(message, type = 'info', options = {}) {
    if (!document.body) return null;
    document.querySelectorAll('.audio-to-text-notification').forEach((existing) => existing.remove());

    const ICONS = { error: '!', success: '✓', recording: '●', processing: '◌', info: 'i', warning: '!' };

    const notification = document.createElement('div');
    notification.className = `audio-to-text-notification audio-to-text-notification-${type}`;
    notification.setAttribute('role', type === 'error' ? 'alert' : 'status');

    const iconElement = document.createElement('span');
    iconElement.className = 'talktype-notification-icon';
    iconElement.setAttribute('aria-hidden', 'true');
    iconElement.textContent = ICONS[type] || ICONS.info;
    notification.appendChild(iconElement);

    const body = document.createElement('div');
    body.className = 'talktype-notification-body';

    const messageElement = document.createElement('span');
    messageElement.className = 'talktype-notification-message';
    messageElement.textContent = message;
    body.appendChild(messageElement);

    if (options.hint) {
      const hintElement = document.createElement('span');
      hintElement.className = 'talktype-notification-hint';
      hintElement.textContent = options.hint;
      body.appendChild(hintElement);
    }

    if (options.caption !== undefined) {
      const captionElement = document.createElement('span');
      captionElement.className = 'talktype-notification-caption';
      captionElement.textContent = options.caption;
      body.appendChild(captionElement);
    }

    if (options.action) {
      const actionButton = document.createElement('button');
      actionButton.type = 'button';
      actionButton.className = 'talktype-notification-action';
      actionButton.textContent = options.action.label;
      actionButton.addEventListener('mousedown', (e) => e.preventDefault());
      actionButton.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        options.action.onClick();
      });
      body.appendChild(actionButton);
    }

    notification.appendChild(body);

    const dismiss = () => {
      if (!notification.isConnected) return;
      notification.classList.remove('talktype-in');
      setTimeout(() => notification.remove(), 300);
    };

    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'talktype-notification-close';
    closeButton.setAttribute('aria-label', 'Dismiss');
    closeButton.textContent = '✕';
    closeButton.addEventListener('mousedown', (e) => e.preventDefault());
    closeButton.addEventListener('click', dismiss);
    notification.appendChild(closeButton);

    document.body.appendChild(notification);
    requestAnimationFrame(() => notification.classList.add('talktype-in'));

    if (type !== 'recording' && type !== 'processing') {
      setTimeout(dismiss, options.timeout || 5500);
    }

    return notification;
  }
  globalThis.showStatusNotification = showStatusNotification;
  globalThis.stopHint = stopHint;

  // ===================================================================
  // MESSAGE HANDLER (popup + keyboard command)
  // ===================================================================

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (!request || typeof request !== 'object') return false;

    if (request.action === 'checkActiveInput') {
      const focused = document.activeElement;
      const selectedInput =
        getActiveInput() || (isValidTextInputElement(focused) ? focused : null);
      if (selectedInput) activeInput = selectedInput;

      const hasActiveInput = selectedInput !== null && smartModeEnabled;
      sendResponse({
        hasActiveInput,
        inputInfo: hasActiveInput
          ? {
              type: selectedInput.tagName,
              id: selectedInput.id || '(no id)',
              className: typeof selectedInput.className === 'string' ? selectedInput.className : ''
            }
          : null,
        host: location.hostname.replace(/^www\./, '')
      });
      return false;
    }

    if (request.action === 'insertTranscription') {
      const success = insertTranscriptionIntoActiveInput(request.text || '');
      sendResponse({ success });
      return false;
    }

    if (request.action === 'toggleRecording') {
      if (typeof request.shortcut === 'string') lastKnownShortcut = request.shortcut;
      if (isStartingRecording) {
        sendResponse({ success: false, state: 'starting' });
      } else if (isProcessing) {
        sendResponse({ success: false, state: 'processing' });
      } else if (isRecording) {
        stopRecording();
        sendResponse({ success: true, state: 'stopping' });
      } else {
        const focused = document.activeElement;
        const target = getActiveInput() || (isValidTextInputElement(focused) ? focused : null);
        if (!target) {
          showStatusNotification('Click into a text field, then press the shortcut again.', 'info');
          sendResponse({ success: false, state: 'no-input' });
        } else {
          activeInput = target;
          isStartingRecording = true;
          startRecording(target, findButtonForInput(target)).finally(() => {
            isStartingRecording = false;
          });
          sendResponse({ success: true, state: 'starting' });
        }
      }
      return false;
    }

    return false;
  });

  // ===================================================================
  // TEXT INSERTION (inputs, textareas, React/Vue, contenteditable)
  // ===================================================================

  function ensureSelectionInside(targetInput) {
    const sel = window.getSelection();
    if (!sel) return;
    if (sel.rangeCount > 0 && targetInput.contains(sel.anchorNode)) return;
    const range = document.createRange();
    range.selectNodeContents(targetInput);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function insertTextIntoInput(targetInput, text) {
    if (!targetInput.isConnected) {
      throw new Error('The text field is no longer on the page.');
    }

    targetInput.focus();

    if (targetInput.isContentEditable) {
      ensureSelectionInside(targetInput);
      const ok = document.execCommand('insertText', false, text);
      if (!ok) {
        // Fallback when execCommand is blocked: insert a text node at caret.
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
          const range = sel.getRangeAt(0);
          range.deleteContents();
          const node = document.createTextNode(text);
          range.insertNode(node);
          range.setStartAfter(node);
          range.collapse(true);
          sel.removeAllRanges();
          sel.addRange(range);
        } else {
          targetInput.appendChild(document.createTextNode(text));
        }
        targetInput.dispatchEvent(
          new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text })
        );
      }
      return;
    }

    if (targetInput.tagName === 'INPUT' || targetInput.tagName === 'TEXTAREA') {
      let start = targetInput.value.length;
      let end = targetInput.value.length;
      try {
        if (typeof targetInput.selectionStart === 'number') {
          start = targetInput.selectionStart;
          end = targetInput.selectionEnd ?? start;
        }
      } catch (e) {
        // <input type="email"> throws on selectionStart/End in Chromium; append cleanly.
      }

      const before = targetInput.value.substring(0, start);
      const after = targetInput.value.substring(end);
      const spacer =
        start === end && before.length > 0 && !before.endsWith(' ') && !before.endsWith('\n')
          ? ' '
          : '';
      const nextValue = before + spacer + text + after;

      // React/Vue intercept the instance's `value` setter; use the native prototype setter.
      const proto =
        targetInput.tagName === 'TEXTAREA'
          ? window.HTMLTextAreaElement.prototype
          : window.HTMLInputElement.prototype;
      const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (nativeSetter) {
        nativeSetter.call(targetInput, nextValue);
      } else {
        targetInput.value = nextValue;
      }

      const newPos = before.length + spacer.length + text.length;
      targetInput.dispatchEvent(
        new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text })
      );
      targetInput.dispatchEvent(new Event('change', { bubbles: true }));

      try {
        if (typeof targetInput.setSelectionRange === 'function') {
          targetInput.setSelectionRange(newPos, newPos);
        }
      } catch (e) {
        // <input type="email"> does not support setSelectionRange.
      }
      return;
    }

    document.execCommand('insertText', false, text);
    targetInput.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function insertTranscriptionIntoActiveInput(text) {
    const focused = document.activeElement;
    const targetInput =
      getActiveInput() || (isValidTextInputElement(focused) ? focused : null);

    if (!targetInput) {
      showStatusNotification('Click into a text box first.', 'info');
      return false;
    }

    try {
      insertTextIntoInput(targetInput, text);
      showStatusNotification('Inserted.', 'success');
      return true;
    } catch (e) {
      showStatusNotification('Could not insert text: ' + e.message, 'error');
      return false;
    }
  }

  adoptOrphanedButtons();
  initializeExtensionCore();
}
