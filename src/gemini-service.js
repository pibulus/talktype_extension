// Gemini transcription backend — runs ONLY in the background service worker.
// Uses rolling *-latest slugs so retired previews never strand installed builds,
// with thinkingBudget: 0 so transcription stays fast (~1-2s) and predictable.

const GEMINI_TRANSCRIPTION_MODELS = [
  'gemini-flash-latest',
  'gemini-flash-lite-latest'
];

const GEMINI_TIMEOUT_MS = 45 * 1000;
const RATE_LIMIT_COOLDOWN_MS = 30 * 1000;
let rateLimitCooldownUntil = 0;

function getGenerateEndpoint(modelId) {
  return `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent`;
}

const TRANSCRIPTION_PROMPTS = {
  standard:
    'Generate a faithful transcript of the speech in this audio. Preserve the speaker meaning, use natural punctuation and capitalization, remove filler words only when they are clearly non-semantic, and do not summarize. Return only the transcription text with no preamble, labels, markdown, or commentary.',
  surlyPirate:
    'Transcribe this audio file accurately, but rewrite it in the style of a surly pirate. Use pirate slang, expressions, and attitude. Arr! Return only the pirate-style transcription, no additional text.',
  leetSpeak:
    'Tr4n5cr1b3 th15 4ud10 f1l3 4ccur4t3ly, but c0nv3rt 1t 1nt0 l33t 5p34k. U53 num3r1c 5ub5t1tut10n5 (3=e, 4=a, 1=i, 0=o, 5=s, 7=t) 4nd h4ck3r j4rg0n wh3n p0551bl3. R3turn 0nly th3 l33t 5p34k tr4n5cr1pt10n, n0 4dd1t10n4l t3xt.',
  sparklePop:
    "OMG!!! Transcribe this audio file like TOTALLY accurately, but make it SUPER bubbly and enthusiastic!!! Use LOTS of emojis, exclamation points, and teen slang!!!! Sprinkle in words like 'literally,' 'totally,' 'sooo,' 'vibes,' and 'obsessed'!!! Add sparkle emojis, hearts, and rainbow emojis throughout!!! Make it EXTRA and over-the-top excited!!!",
  codeWhisperer:
    'Transcribe this audio file accurately and completely, but reformat it into clear, structured, technical language suitable for a coding note or specification. Remove redundancies, organize thoughts logically, use precise technical terminology, and structure content with clear sections. Return only the optimized, programmer-friendly transcription.',
  quillAndInk:
    'Transcribe this audio file with the eloquence and stylistic flourishes of a 19th century Victorian novelist, in the vein of Jane Austen or Charles Dickens. Employ elaborate sentences, period-appropriate vocabulary, literary devices, and a generally formal and ornate prose style. The transcription should maintain the original meaning but transform the manner of expression entirely.'
};

const STYLE_CONFIGS = {
  standard: { temperature: 0.2, topP: 0.9, topK: 40, maxOutputTokens: 8192 },
  surlyPirate: { temperature: 0.7, topP: 0.9, topK: 40, maxOutputTokens: 8192 },
  leetSpeak: { temperature: 0.3, topP: 0.9, topK: 20, maxOutputTokens: 8192 },
  sparklePop: { temperature: 0.8, topP: 0.9, topK: 40, maxOutputTokens: 8192 },
  codeWhisperer: { temperature: 0.15, topP: 0.95, topK: 20, maxOutputTokens: 8192 },
  quillAndInk: { temperature: 0.7, topP: 0.9, topK: 40, maxOutputTokens: 8192 }
};

function getGenerationConfig(style, { includeThinkingBudget = true } = {}) {
  const styleConfig = STYLE_CONFIGS[style] || STYLE_CONFIGS.standard;
  const config = {
    ...styleConfig,
    responseMimeType: 'text/plain'
  };
  if (includeThinkingBudget) {
    config.thinkingConfig = { thinkingBudget: 0 };
  }
  return config;
}

function shouldTryFallback(error) {
  const rawMessage = (error.rawMessage || error.message || '').toLowerCase();
  return (
    error.status === 403 ||
    error.status === 404 ||
    error.status === 429 ||
    error.status >= 500 ||
    rawMessage.includes('model') ||
    rawMessage.includes('not found') ||
    rawMessage.includes('not supported') ||
    rawMessage.includes('unavailable')
  );
}

function humanizeApiError(status, message) {
  const lower = String(message || '').toLowerCase();

  if (lower.includes('api key not valid') || lower.includes('api_key_invalid') || (status === 400 && lower.includes('api key'))) {
    return 'Invalid Gemini API key. Check the key in extension settings.';
  }
  if (status === 400) {
    return `Gemini could not process this audio clip (${String(message || 'bad request').slice(0, 120)}).`;
  }
  if (status === 403 || lower.includes('permission')) {
    return 'Gemini rejected this request. Check API access and billing for the key.';
  }
  if (status === 429 || lower.includes('quota') || lower.includes('rate limit')) {
    return 'Gemini is rate-limiting this key right now. Try again in a moment.';
  }
  if (status >= 500) {
    return 'Gemini is having a moment. Try again shortly.';
  }
  return `Transcription failed: ${message}`;
}

function cleanTranscriptionText(text) {
  let cleaned = String(text || '').trim();
  const fenceMatch = cleaned.match(/^```[a-z]*\s*\n([\s\S]*?)\n?\s*```$/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }
  return cleaned;
}

// Shared by Gemini, Groq, and Deepgram. Strips control chars, deduplicates,
// and caps UTF-8 byte length so every provider stays well inside token limits.
function normalizeVocabulary(text, maxBytes = 400) {
  if (typeof text !== 'string' || !text.trim()) return [];
  const raw = text.split(/[\n,]/).slice(0, 100);
  const result = [];
  const seen = new Set();
  const encoder = new TextEncoder();
  let bytes = 0;

  for (const value of raw) {
    const term = value
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!term) continue;
    const size = encoder.encode(term).length;
    const key = term.toLocaleLowerCase();
    if (!size || size > 80 || seen.has(key) || bytes + size + 1 > maxBytes) continue;
    result.push(term);
    seen.add(key);
    bytes += size + 1;
    if (result.length >= 50) break;
  }
  return result;
}

function buildPrompt(style, { customStylePrompt = '', customVocabulary = '' } = {}) {
  const custom = typeof customStylePrompt === 'string' ? customStylePrompt.trim() : '';
  let prompt;
  if (style === 'custom' && custom) {
    prompt =
      'Transcribe the speech in this audio accurately, then apply these instructions to the result: ' +
      custom +
      ' Return only the final text with no preamble, labels, markdown, or commentary.';
  } else {
    prompt = TRANSCRIPTION_PROMPTS[style] || TRANSCRIPTION_PROMPTS.standard;
  }

  const words = normalizeVocabulary(customVocabulary);
  if (words.length) {
    prompt += ` The speaker may use these names and terms; spell them exactly like this when they occur: ${words.join(', ')}.`;
  }
  return prompt;
}

async function callGenerate(modelId, apiKey, prompt, audioBase64, mimeType, style, includeThinkingBudget) {
  let response;
  try {
    response = await fetch(getGenerateEndpoint(modelId), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              { inline_data: { mime_type: mimeType, data: audioBase64 } }
            ]
          }
        ],
        generationConfig: getGenerationConfig(style, { includeThinkingBudget })
      }),
      signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS)
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new Error('Gemini timed out. Check your connection and try again.');
    }
    throw new Error('Could not reach Gemini. Check your connection and try again.');
  }

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    const message = errorData.error?.message || `Status ${response.status}`;
    const error = new Error(humanizeApiError(response.status, message));
    error.status = response.status;
    error.rawMessage = message;
    error.modelId = modelId;
    throw error;
  }

  const data = await response.json();
  const parts = data.candidates?.[0]?.content?.parts || [];
  // Filter out thought parts if a rolling alias ever emits thinking text.
  const textPart = parts.find((p) => typeof p?.text === 'string' && !p.thought) || parts[0];
  const text = textPart?.text;
  if (!text) {
    throw new Error('No transcription returned. The audio may be too short or unclear.');
  }
  return cleanTranscriptionText(text);
}

async function transcribeWithModel(modelId, apiKey, audioBase64, mimeType, style, extras) {
  const prompt = buildPrompt(style, extras);
  try {
    return await callGenerate(modelId, apiKey, prompt, audioBase64, mimeType, style, true);
  } catch (error) {
    // If a future rolling model rejects thinkingBudget: 0 with 400, retry once without it.
    if (error.status === 400 && /thinking/i.test(error.rawMessage || '')) {
      return callGenerate(modelId, apiKey, prompt, audioBase64, mimeType, style, false);
    }
    throw error;
  }
}

async function transcribe({ audioBase64, mimeType, style = 'standard' }) {
  if (Date.now() < rateLimitCooldownUntil) {
    throw new Error('Gemini is rate-limiting this key. Cooling down for a moment.');
  }

  const apiKey = await globalThis.TalkTypeStorage.getApiKey();
  if (!apiKey) {
    throw new Error('Missing Gemini API key. Add it in extension settings first.');
  }
  if (!audioBase64 || typeof audioBase64 !== 'string') {
    throw new Error('No audio received for transcription.');
  }

  const extras = await chrome.storage.sync.get({ customStylePrompt: '', customVocabulary: '' });

  let lastError = null;
  let sawRateLimit = false;
  for (const [index, modelId] of GEMINI_TRANSCRIPTION_MODELS.entries()) {
    try {
      const result = await transcribeWithModel(modelId, apiKey, audioBase64, mimeType, style, extras);
      rateLimitCooldownUntil = 0;
      return result;
    } catch (error) {
      lastError = error;
      if (error.status === 429) sawRateLimit = true;
      if (index === GEMINI_TRANSCRIPTION_MODELS.length - 1 || !shouldTryFallback(error)) {
        if (sawRateLimit) rateLimitCooldownUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
        throw error;
      }
    }
  }

  if (sawRateLimit) rateLimitCooldownUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
  throw lastError || new Error('Transcription failed.');
}

globalThis.TalkTypeGemini = {
  transcribe,
  normalizeVocabulary,
  parseVocabulary: normalizeVocabulary
};
