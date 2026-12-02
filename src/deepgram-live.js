// Deepgram live bridge — runs ONLY in the background service worker.
// Content scripts stream audio chunks over a Port; WebSocket + API key stay here.

const DEEPGRAM_LIVE_URL = 'wss://api.deepgram.com/v1/listen';
const DEEPGRAM_PRERECORDED_URL = 'https://api.deepgram.com/v1/listen';
const KEEPALIVE_INTERVAL_MS = 8000;
const DEEPGRAM_TIMEOUT_MS = 30 * 1000;
const MAX_BUFFERED_AUDIO_CHUNKS = 120;
const MAX_CHUNK_BASE64_LEN = 2 * 1024 * 1024;
const MAX_CONCURRENT_LIVE_SESSIONS = 2;

let activeLiveSessions = 0;

function appendKeyterms(params, customVocabulary) {
  globalThis.TalkTypeGemini.normalizeVocabulary(customVocabulary).forEach((word) =>
    params.append('keyterm', word)
  );
  return params;
}

function buildDeepgramLiveUrl(customVocabulary = '') {
  // language=multi handles English, Spanish, and mixed speech cleanly on nova-3.
  const params = new URLSearchParams({
    model: 'nova-3',
    language: 'multi',
    smart_format: 'true',
    interim_results: 'true',
    punctuate: 'true',
    endpointing: '600',
    utterance_end_ms: '1000',
    vad_events: 'true',
    numerals: 'true',
    filler_words: 'false'
  });
  appendKeyterms(params, customVocabulary);
  return `${DEEPGRAM_LIVE_URL}?${params.toString()}`;
}

function base64ToArrayBuffer(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'talktype-live') return;
  if (port.sender?.id !== chrome.runtime.id) {
    port.disconnect();
    return;
  }

  let socket = null;
  let keepAliveTimer = null;
  let ended = false;
  let stopPending = false;
  let counted = false;
  const pendingChunks = [];

  const post = (message) => {
    try {
      port.postMessage(message);
    } catch (e) {
      // Port already disconnected.
    }
  };

  const cleanup = () => {
    if (keepAliveTimer) {
      clearInterval(keepAliveTimer);
      keepAliveTimer = null;
    }
    if (socket) {
      const closingSocket = socket;
      socket = null;
      try {
        closingSocket.close();
      } catch (e) {
        // Already closed.
      }
    }
    if (counted) {
      counted = false;
      activeLiveSessions = Math.max(0, activeLiveSessions - 1);
    }
    pendingChunks.length = 0;
  };

  port.onMessage.addListener(async (msg) => {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'start') {
      if (socket || ended) return;

      if (activeLiveSessions >= MAX_CONCURRENT_LIVE_SESSIONS) {
        post({ type: 'error', message: 'Another live dictation session is already open.' });
        return;
      }

      const apiKey = await globalThis.TalkTypeStorage.getDeepgramApiKey();
      if (!apiKey) {
        post({
          type: 'error',
          message: 'Missing Deepgram API key. Add it in extension settings first.'
        });
        return;
      }
      const { customVocabulary } = await chrome.storage.sync.get({ customVocabulary: '' });

      if (ended) return;

      try {
        activeLiveSessions += 1;
        counted = true;
        socket = new WebSocket(buildDeepgramLiveUrl(customVocabulary), ['token', apiKey]);
      } catch (e) {
        cleanup();
        post({ type: 'error', message: 'Could not open the live transcription connection.' });
        return;
      }

      socket.onopen = () => {
        if (ended || !socket) {
          cleanup();
          return;
        }
        pendingChunks.forEach((chunk) => socket.send(chunk));
        pendingChunks.length = 0;

        if (stopPending) {
          // User stopped a quick take while the socket was still handshaking —
          // flush the buffered audio, then ask Deepgram for final words.
          socket.send(JSON.stringify({ type: 'CloseStream' }));
          return;
        }

        keepAliveTimer = setInterval(() => {
          if (socket && socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 'KeepAlive' }));
          }
        }, KEEPALIVE_INTERVAL_MS);
        post({ type: 'open' });
      };

      socket.onmessage = (event) => {
        let data = null;
        try {
          data = JSON.parse(event.data);
        } catch (e) {
          return;
        }
        if (data.type !== 'Results') return;
        const text = data.channel?.alternatives?.[0]?.transcript || '';
        if (!text) return;
        post({ type: data.is_final ? 'final' : 'interim', text });
      };

      socket.onerror = () => {
        post({
          type: 'error',
          message: 'Live transcription connection failed. Check your Deepgram key and network.'
        });
      };

      socket.onclose = () => {
        cleanup();
        post({ type: 'closed' });
      };
      return;
    }

    if (msg.type === 'audio' && typeof msg.chunk === 'string') {
      if (ended || msg.chunk.length > MAX_CHUNK_BASE64_LEN) return;
      let buffer;
      try {
        buffer = base64ToArrayBuffer(msg.chunk);
      } catch (e) {
        return;
      }
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(buffer);
      } else if (!ended && pendingChunks.length < MAX_BUFFERED_AUDIO_CHUNKS) {
        pendingChunks.push(buffer);
      }
      return;
    }

    if (msg.type === 'stop') {
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'CloseStream' }));
      } else if (socket && socket.readyState === WebSocket.CONNECTING) {
        stopPending = true;
      } else {
        ended = true;
        cleanup();
        post({ type: 'closed' });
      }
      return;
    }

    if (msg.type === 'cancel') {
      ended = true;
      cleanup();
    }
  });

  port.onDisconnect.addListener(() => {
    ended = true;
    cleanup();
  });
});

function base64ToBlob(base64, mimeType) {
  return new Blob([base64ToArrayBuffer(base64)], { type: mimeType || 'audio/wav' });
}

async function transcribePrerecorded({ audioBase64, mimeType }) {
  const apiKey = await globalThis.TalkTypeStorage.getDeepgramApiKey();
  if (!apiKey) {
    throw new Error('Missing Deepgram API key. Add it in extension settings first.');
  }
  if (!audioBase64 || typeof audioBase64 !== 'string') {
    throw new Error('No audio received for transcription.');
  }

  const { customVocabulary } = await chrome.storage.sync.get({ customVocabulary: '' });
  const params = appendKeyterms(
    new URLSearchParams({
      model: 'nova-3',
      language: 'multi',
      smart_format: 'true',
      punctuate: 'true',
      numerals: 'true',
      filler_words: 'false'
    }),
    customVocabulary
  );

  let response;
  try {
    response = await fetch(`${DEEPGRAM_PRERECORDED_URL}?${params.toString()}`, {
      method: 'POST',
      headers: {
        Authorization: `Token ${apiKey}`,
        'Content-Type': mimeType || 'audio/wav'
      },
      body: base64ToBlob(audioBase64, mimeType),
      signal: AbortSignal.timeout(DEEPGRAM_TIMEOUT_MS)
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new Error('Deepgram timed out. Check your connection and try again.');
    }
    throw new Error('Could not reach Deepgram. Check your connection and try again.');
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error('Deepgram rejected the API key. Check it in extension settings.');
    }
    if (response.status === 402) {
      throw new Error('Deepgram reports this key is out of credit.');
    }
    if (response.status === 429) {
      throw new Error('Deepgram is rate-limiting this key right now. Try again in a moment.');
    }
    const detail = await response.text().catch(() => '');
    throw new Error(`Deepgram transcription failed (${response.status})${detail ? ': ' + detail.slice(0, 120) : ''}`);
  }

  const data = await response.json();
  const text = data?.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim();
  if (!text) {
    throw new Error('No speech detected.');
  }
  return text;
}

globalThis.TalkTypeDeepgram = { transcribePrerecorded };
