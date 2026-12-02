// Groq transcription backend (whisper-large-v3-turbo) — runs ONLY in the
// background service worker. Keys live in chrome.storage.local (TRUSTED_CONTEXTS)
// and never enter content-script worlds.

const GROQ_TRANSCRIPTION_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const GROQ_MODEL = 'whisper-large-v3-turbo';
const GROQ_TIMEOUT_MS = 30 * 1000;
const GROQ_RATE_LIMIT_COOLDOWN_MS = 30 * 1000;

// Whisper occasionally hallucinates stock subtitles on silence or tiny clicks.
const GROQ_HALLUCINATION_RE =
  /^(?:thank you(?: for watching| so much)?\.?|thanks for watching\.?|subtitles by .*|amara\.org.*|you\.?|\.+|\s*\[(?:blank_audio|music|silence)\]\s*)$/i;

let groqRateLimitUntil = 0;

function groqBase64ToBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function formatGroqSegments(text, segments) {
  const raw = String(text || '').trim();
  if (!raw || GROQ_HALLUCINATION_RE.test(raw)) return '';
  if (!Array.isArray(segments) || segments.length <= 1) return raw;

  const blocks = [];
  let current = [];
  let wordCount = 0;
  let lastEnd = null;

  for (const seg of segments) {
    const piece = String(seg?.text || '').trim();
    if (!piece || GROQ_HALLUCINATION_RE.test(piece)) continue;
    const pause =
      typeof seg.start === 'number' && typeof lastEnd === 'number' ? seg.start - lastEnd : 0;
    const prevText = current[current.length - 1] || '';
    const endsSentence = /[.?!]["')\]]?$/.test(prevText);
    if (
      current.length > 0 &&
      endsSentence &&
      ((pause >= 1.5 && wordCount >= 25) || wordCount >= 110)
    ) {
      blocks.push(current.join(' '));
      current = [piece];
      wordCount = piece.split(/\s+/).filter(Boolean).length;
    } else {
      current.push(piece);
      wordCount += piece.split(/\s+/).filter(Boolean).length;
    }
    if (typeof seg.end === 'number') lastEnd = seg.end;
  }
  if (current.length > 0) blocks.push(current.join(' '));
  return blocks.join('\n\n') || raw;
}

function humanizeGroqError(status, detail) {
  if (status === 401 || status === 403) {
    return 'Groq rejected the API key. Check it in extension settings.';
  }
  if (status === 413) {
    return 'Recording is too large for one Groq request. Try a shorter take.';
  }
  if (status === 429) {
    return 'Groq is rate-limiting this key right now. Try again in a moment.';
  }
  if (status >= 500) {
    return 'Groq is having a moment. Try again shortly.';
  }
  return `Groq transcription failed (${status})${detail ? ': ' + detail.slice(0, 120) : ''}`;
}

async function transcribe({ audioBase64, mimeType }) {
  if (Date.now() < groqRateLimitUntil) {
    throw new Error('Groq is rate-limiting this key. Cooling down for a moment.');
  }

  const apiKey = await globalThis.TalkTypeStorage.getGroqApiKey();
  if (!apiKey) {
    throw new Error('Missing Groq API key. Add it in extension settings first.');
  }
  if (!audioBase64 || typeof audioBase64 !== 'string') {
    throw new Error('No audio received for transcription.');
  }

  const mime = (typeof mimeType === 'string' && mimeType) || 'audio/wav';
  const rawExt = mime.split('/')[1]?.split(';')[0]?.replace(/^x-/, '') || 'wav';
  const ext = rawExt === 'mpeg' ? 'mp3' : rawExt;
  const bytes = groqBase64ToBytes(audioBase64);
  const uploadFile = new File([bytes], `speech.${ext}`, { type: mime });

  const { customVocabulary } = await chrome.storage.sync.get({ customVocabulary: '' });
  const terms = globalThis.TalkTypeGemini.normalizeVocabulary(customVocabulary);

  const form = new FormData();
  form.append('file', uploadFile);
  form.append('model', GROQ_MODEL);
  form.append('response_format', 'verbose_json');
  form.append('temperature', '0');
  if (terms.length > 0) {
    form.append('prompt', terms.join(', '));
  }

  let response;
  try {
    response = await fetch(GROQ_TRANSCRIPTION_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(GROQ_TIMEOUT_MS)
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new Error('Groq timed out. Check your connection and try again.');
    }
    throw new Error('Could not reach Groq. Check your connection and try again.');
  }

  if (!response.ok) {
    if (response.status === 429) {
      groqRateLimitUntil = Date.now() + GROQ_RATE_LIMIT_COOLDOWN_MS;
    }
    const errBody = await response.json().catch(() => ({}));
    const detail = errBody?.error?.message || errBody?.message || '';
    throw new Error(humanizeGroqError(response.status, detail));
  }

  const data = await response.json();
  const text = formatGroqSegments(data?.text, data?.segments);
  if (!text) {
    throw new Error('No speech detected.');
  }
  return text;
}

globalThis.TalkTypeGroq = { transcribe };
