# TalkType Chrome Extension: Privacy Policy

_Last updated: December 2026. Published at https://talktype.app/extension/privacy and referenced from the Chrome Web Store listing._

TalkType turns voice into text inside any text box on the web. There are no TalkType accounts, no analytics, no telemetry, and no TalkType server in the middle. This page explains exactly what leaves the computer, when, and where it goes.

## The short version

- The microphone only turns on while recording is active. Recording starts and stops manually.
- Where audio goes depends on the chosen engine:
  - **Quick** (install default): Chrome's built-in speech recognition. Chrome sends audio to Google's speech service; TalkType never sees it and no API key is used.
  - **Turbo (Groq)**: audio is sent directly from Chrome to Groq (`api.groq.com`, `whisper-large-v3-turbo`) using a personal Groq API key.
  - **Cloud (Gemini)**: audio is sent directly from Chrome to Google's Gemini API (`generativelanguage.googleapis.com`) using a personal Gemini API key.
  - **Live (Deepgram)**: audio streams directly from Chrome to Deepgram (`api.deepgram.com`, `nova-3`) using a personal Deepgram API key.
  - **Private (Whisper)**: audio never leaves the device. A Whisper model runs locally inside Chrome.
- API keys are stored only in Chrome's device-local extension storage (`chrome.storage.local`, restricted to trusted extension contexts). Keys are never synced across devices and never sent anywhere except to the provider they belong to.
- TalkType never sees audio, transcripts, or API keys. There is no TalkType backend for the extension.

## What data is processed

| Data | Where it goes | Retained? |
|---|---|---|
| Microphone audio | Google via Chrome speech service (Quick), Groq with a personal key (Turbo), Google Gemini with a personal key (Cloud), Deepgram with a personal key (Live), or nowhere (Private) | Not by TalkType. Provider retention follows the chosen provider's own policy. |
| Transcribed text | Inserted into the active text box and copied to the clipboard as backup (when focused) | Only when **Keep recent transcripts** is enabled (off by default): the last 20 stay in device-local `chrome.storage.local` and can be cleared anytime from the popup. |
| Groq / Gemini / Deepgram API keys | Chrome `storage.local` on this device only (`TRUSTED_CONTEXTS`, inaccessible to webpage content scripts) | Until removed. Never synced, never sent to TalkType. |
| Preferences (engine, style, custom style instructions, custom vocabulary, sounds, history toggle, insert toggle, inline button toggle, muted site hostnames, offline model choice) | Chrome `storage.sync` | Synced by Chrome across signed-in Chrome profiles if Chrome Sync is enabled. Contains no API keys and no transcripts. |
| Whisper model files (Private engine) | Downloaded once from the Hugging Face Hub into Chrome's local cache | Until Chrome clears cache or the extension is uninstalled. |

## Third parties

- **Google speech service via Chrome**: used by Quick through Chrome's Web Speech API. Governed by Google Chrome's privacy policy.
- **Groq API** (`api.groq.com`): used only with the Turbo engine and a personal Groq key. See Groq's privacy policy and terms.
- **Google Gemini API** (`generativelanguage.googleapis.com`): used only with the Cloud engine and a personal Gemini key. See Google's [Gemini API terms](https://ai.google.dev/gemini-api/terms) and privacy policy.
- **Deepgram** (`api.deepgram.com`): used only with the Live engine and a personal Deepgram key. See Deepgram's privacy policy.
- **Hugging Face Hub** (`huggingface.co`): used only with the Private engine to download Whisper model weights on first use. No audio is ever sent there.

TalkType has no relationship with these providers beyond calling their public APIs directly from Chrome using the user's own credentials.

## Permissions and why each is requested

- **Content scripts on web pages (`http://*/*`, `https://*/*`)**: places the ghost dictation button inside text fields and inserts transcripts at the cursor. TalkType does not read or collect page content beyond detecting text inputs.
- **Host permissions (`api.groq.com`, `generativelanguage.googleapis.com`, `api.deepgram.com`)**: lets the background service worker send audio directly to the chosen provider with the personal API key kept isolated from web pages.
- **Storage / unlimitedStorage**: keeps preferences, local API keys, optional local transcript history, and the offline Whisper model cache.
- **Offscreen document (`offscreen`)**: hosts the offline Whisper WASM engine in an isolated background page.
- **Scripting + activeTab**: injects the content script on demand into tabs that were already open before TalkType was installed or updated, strictly on an explicit keyboard shortcut or toolbar click.
- **Microphone**: Chrome asks per site on first inline dictation, and once for the extension origin when using the toolbar popup.

## What TalkType does not do

- No accounts, sign-ups, or email collection.
- No analytics, crash reporting, or usage tracking.
- No ads, no selling or sharing of data.
- No remote executable code. All logic runs from the files shipped inside the extension package.

## Controls

- Switch to **Private** at any time to keep audio strictly on-device.
- Clear a key in Settings to delete it from local storage immediately.
- Turn off **Keep recent transcripts** and click **Clear** in the popup to erase stored history.
- Uninstalling the extension removes all locally stored data.

## Contact

Questions: reach Pablo Alvarado at pibulus@gmail.com or https://talktype.app.
