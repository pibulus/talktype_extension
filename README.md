# TalkType for Chrome

Talk into any text box on the web. Click the ghost, speak, done.

The same ghost lives in the Mac menu bar at [TalkType for Mac](https://talktype.app/mac).

TalkType drops a ghost mic button inside every text field across the web (Gmail, Slack, Notion, Discord, Reddit, Linear, forms, comment boxes). Hit record, speak, and the words land at the cursor without clobbering existing text. Local keys, zero accounts, no backend server in the middle.

<img src="store/screenshot-1-inline.png" width="800" alt="Mail compose window with TalkType ghost buttons inside each text field and a listening toast in the corner.">

## Five engines, your call

| Engine | How it works | Cost |
|---|---|---|
| **Quick** | Chrome's built-in speech recognition. Zero setup, install default. | Free |
| **Turbo (Groq)** | Groq `whisper-large-v3-turbo`. Sub-second speed, multilingual. | Free Groq key (~2 hrs/day free, then 4¢/hr) |
| **Cloud (Gemini)** | Gemini transcribes after stop (`gemini-flash-latest`). Six personality styles + custom instructions. | Free Gemini key |
| **Live (Deepgram)** | Deepgram Nova-3 (`language=multi`) streams words into the field while talking. | Deepgram key (~$200 free signup credit) |
| **Private (Whisper)** | Runs Whisper locally inside Chrome via WebAssembly. Audio never leaves the device. | Free. One ~96MB download, then offline. |

API keys stay in `chrome.storage.local` (`TRUSTED_CONTEXTS` — inaccessible to webpage content scripts), never sync, and only talk to their own provider.

## Features

- Attaches a ghost button inside inputs (including email/search/url), textareas, and rich editors (Gmail compose, Notion, ProseMirror, Quill, Draft, Lexical, Slate)
- Inserts at the cursor without overwriting existing text; keeps a clipboard backup
- Keyboard shortcut (`Alt+Shift+D` by default) starts/stops dictation in the focused field; `Esc` discards. Shows the actual binding Chrome applied and flags conflicts
- Injects on demand into tabs that were already open before install/update
- **Custom vocabulary**: names, brands, and slang passed to Groq (`prompt`), Gemini, and Deepgram (`keyterm`)
- **Custom style**: write custom post-transcription instructions on Cloud mode
- Toggleable WebAudio chirps on start, stop, and success
- Optional device-local history of the last 20 transcripts
- Welcome tour on install with a live try-it text box

## Output styles (Cloud engine)

| Style | Result |
|---|---|
| **Clean & Accurate** | Straight transcription with filler words trimmed. |
| **Surly Pirate** | Saltier, grumpier pirate prose. Arr. |
| **L33t Sp34k** | Num3r1c sub5t1tut10n5 and h4ck3r j4rg0n. |
| **Sparkle Pop** | SUPER bubbly with emojis and exclamation points. |
| **Code Whisperer** | Restructures rambling into tidy technical notes. |
| **Quill & Ink** | Ornate 19th-century Victorian prose. |
| **Bring your own** | Custom instructions applied after transcription. |

## Install locally

1. Grab the zip from [talktype.app/extension](https://talktype.app/extension) (or use `src/` from this repo)
2. Open `chrome://extensions/` and toggle **Developer mode**
3. Click **Load unpacked** → select `src/` (or the unzipped `talktype-extension` folder)
4. The welcome tour opens ready to talk on Quick mode. Plug in a Groq, Gemini, or Deepgram key anytime, or switch to Private for fully offline Whisper.

## Project structure

```
src/
  manifest.json        Extension manifest (MV3)
  background.js        Service worker: engine router, TRUSTED_CONTEXTS lock, shortcut, on-demand injection
  groq-service.js      Groq Whisper v3 Turbo backend (background-only)
  gemini-service.js    Gemini backend with rolling *-latest slugs + thinkingBudget: 0 (background-only)
  deepgram-live.js     Deepgram Nova-3 live WebSocket bridge + prerecorded fallback (background-only)
  offscreen.html/js    Offline Whisper engine (transformers.js in offscreen doc, serialized WASM queue)
  vendor/              Vendored transformers.js (CDN URL stripped) + asyncify ONNX WASM runtime
  content.js           Ghost buttons, text insertion, in-page toasts (zero key access)
  api-service.js       Page-side audio prep (16kHz mono WAV) + worker dispatch
  live-service.js      Page-side live audio Port streamer
  audio-service.js     MediaRecorder + popup permission helper
  sound-service.js     WebAudio chirps
  storage-service.js   Local keys + history (loaded ONLY in trusted extension views)
  popup.html/js        Toolbar popup
  options.html/js      Autosaving settings
  onboarding.html/js   Welcome tour opened on install
  setup-shared.js      Shared engine picker, key inputs, vocab, shortcut, mic test
  brand.css            Shared Soft Neo Toybrut tokens & extension page styles
  permission-fix.html/js  Standalone mic permission window for popup flow
  styles.css           Injected ghost button & toast styles (CSP-safe, tt-prefixed)
  icons/ghost/         Canonical mascot icons rendered from ghost.svg
scripts/
  package.sh           Pre-flight checks + builds dist/talktype-extension-<version>.zip
  e2e.mjs              Playwright fake-mic E2E smoke test
  screenshots.mjs      Regenerates 2x store screenshots & promo tiles in store/
  make-icons.mjs       Renders ghost PNGs from src/icons/ghost.svg
store/                 Store screenshots, promo tiles, OG image, website kit
PRIVACY.md             Privacy policy text for talktype.app/extension/privacy
CHROME_WEB_STORE.md    Listing copy, permission justifications, submission checklist
```

No bundler. Vanilla JS end to end.

## Development

- Load `src/` unpacked in `chrome://extensions/` and reload after edits
- `node scripts/e2e.mjs` runs headless Chromium fake-mic smoke tests (shortcut, Esc, inline click, email input, Groq routing, popup Smart Mode, live settings sync, idle style check)
- `node scripts/make-icons.mjs` regenerates `src/icons/ghost/*.png`
- `node scripts/screenshots.mjs` regenerates `store/*.png`
- `./scripts/package.sh` verifies sealing rules and outputs `dist/talktype-extension-<version>.zip`

## License

[MIT](LICENSE) — Made in Melbourne by Pablo Alvarado. Talk easy.
