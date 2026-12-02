# Chrome Web Store: Submission Kit

Everything needed for the developer dashboard, in form order. Copy-paste ready.

## Package

```bash
./scripts/package.sh          # -> dist/talktype-extension-<version>.zip
```

The zip contains only `src/` (`manifest.json` at zip root) and enforces pre-flight checks (no `<all_urls>` host permission, no `cdn.jsdelivr.net`, no `storage-service.js` in content scripts, no debug flags, no legacy icons).

Test fresh: open `chrome://extensions`, toggle **Developer mode**, drag the zip in or click **Load unpacked** → `src/`.

## Store listing

**Name** (45 max): `TalkType: Voice to Text Anywhere`

**Summary** (132 max):
`Talk into any text box on the web. Built-in, Groq, Gemini, Deepgram live, or offline Whisper. Local keys, no account.`

**Category:** Productivity → Tools
**Language:** English

**Description:**

```
TalkType places a tiny ghost mic inside every text box on the web. Click it, speak, and the words land right at the cursor. Gmail, Slack, Notion, Discord, Reddit, Linear, forms, comment boxes: anything typable becomes dictatable.

FIVE ENGINES, YOUR CALL
• Quick: Chrome's built-in speech recognition. Zero setup; works the second TalkType installs.
• Turbo (Groq): Whisper v3 Turbo via Groq. Sub-second speed and multilingual accuracy with a free Groq key (2 hrs/day free, then ~4¢/hr).
• Cloud (Gemini): Google Gemini transcribes after stop, with six personality styles (Clean & Accurate, Surly Pirate, L33t Sp34k, Sparkle Pop, Code Whisperer, Quill & Ink) plus custom instructions. Uses a free Gemini key.
• Live (Deepgram): Deepgram Nova-3 streams multilingual words into the field while speaking. Uses a personal Deepgram key (~$200 free signup credit).
• Private (Whisper): Runs Whisper locally inside Chrome. One-time download, then voice audio never leaves the device. No key, no internet required.

BUILT TO STAY OUT OF THE WAY
• Custom vocabulary for names, brands, and slang (used by Turbo, Cloud, and Live)
• Custom output style instructions on Cloud mode
• Inserts at the cursor without overwriting existing text; keeps a clipboard backup
• Keyboard shortcut (Alt+Shift+D by default) starts and stops dictation in the focused field; Esc discards
• Soft WebAudio chirps on start, stop, and success (toggleable)
• Optional on-device history of the last 20 transcripts
• Works in standard inputs, textareas, and rich editors (Gmail compose, Notion, Slack, ProseMirror, Quill, Draft, Lexical, Slate)

LOCAL KEYS. ZERO MIDDLEMAN.
TalkType has no backend server. API keys stay in Chrome's device-local storage (isolated from web pages) and go straight to the provider chosen. No account, no analytics, no telemetry. Pick Private mode and zero bytes leave the machine.

MORE FROM TALKTYPE
• TalkType for Mac (https://mac.talktype.app): same ghost in the macOS menu bar for Slack, Notes, Mail, VS Code, and every desktop app. One-time purchase, zero subscription.
• TalkType Web Studio (https://talktype.app): phone dictation, voice memo file transcription, 4-word encrypted cross-device sync, and cloud hours without managing API keys.

Made in Melbourne by Pablo Alvarado. Talk easy.
https://talktype.app/extension
```

**Icon:** `src/icons/ghost/ghost-128.png` (centered ~74% fill)
**Small promo tile (440×280):** `store/promo-small.png`
**Marquee promo tile (1400×560):** `store/promo-marquee.png`
**Screenshots (1280×800), in order:**
1. `store/screenshot-1-inline.png` (Talk into any text box)
2. `store/screenshot-2-popup.png` (One button. Any text box.)
3. `store/screenshot-3-engines.png` (Five engines. Your call.)
4. `store/screenshot-4-styles.png` (Six personalities. Or write your own.)
5. `store/screenshot-5-private.png` (Local keys. Zero middleman.)

Regenerate store imagery anytime with `node scripts/screenshots.mjs`. Landing page assets and meta tags are in `store/WEBSITE_KIT.md`.

## Privacy tab

**Single purpose description:**
`Dictate into any text field on the web: records voice on request, transcribes with the chosen engine (browser built-in, Groq, Gemini, Deepgram, or local offline Whisper), and inserts text at the cursor.`

**Permission justifications:**

| Permission | Justification |
|---|---|
| `storage` | Stores preferences in sync storage, device-local API keys in `storage.local` (`TRUSTED_CONTEXTS`), and optional local transcript history. |
| `unlimitedStorage` | Private mode caches a 96–251MB Whisper model in the browser cache for offline transcription. |
| `offscreen` | Hosts the offline Whisper WASM engine in an offscreen document because service workers cannot run it. |
| `scripting` + `activeTab` | After install or update, tabs open beforehand lack the content script. On an explicit keyboard shortcut or popup action, TalkType injects the content script into the active tab only so dictation works without reloading tabs. |
| Content script `http://*/*`, `https://*/*` | Places the ghost dictation button inside text fields on whichever web page the user chooses to dictate into. |
| Host `api.groq.com` | Turbo engine: sends recorded audio from the background service worker to Groq Whisper using the user's own Groq key. |
| Host `generativelanguage.googleapis.com` | Cloud engine: sends recorded audio from the background service worker to Gemini using the user's own Gemini key. |
| Host `api.deepgram.com` | Live engine: streams or sends audio from the background service worker to Deepgram using the user's own Deepgram key. |

**Remote code:** No. All executable JavaScript and WASM runtime files ship inside the extension package (no CDN script loads). Private mode downloads only static model weight data files from Hugging Face Hub.

**Data usage disclosures:**
- Audio or voice data: *Yes, transmitted directly to the user-chosen provider (Google via Chrome speech service, Groq, Google Gemini, or Deepgram) or processed locally on-device in Private mode.* Not sold, not used for unrelated purposes, not for creditworthiness.
- Authentication information: *User's own API keys, stored locally in `chrome.storage.local` (`TRUSTED_CONTEXTS`) only.*
- Website content: *Text is inserted into text fields; page content is not collected.*

**Privacy policy URL:** `https://talktype.app/extension/privacy` (sync live page with `PRIVACY.md` before submitting!).

## Distribution

- Visibility: Public
- Regions: All
- Pricing: Free (providers' own free tiers/pricing apply to personal API keys; TalkType charges nothing)

## Pre-flight checklist

- [ ] `PRIVACY.md` synced live at `https://talktype.app/extension/privacy`
- [ ] `talktype.app/extension` updated to match v1.10.0 zip (and swapped to Web Store CTA once approved)
- [ ] Fresh-profile test of `dist/talktype-extension-1.10.0.zip`: install → tour opens → inline ghost + popup mic on macOS → `Alt+Shift+D` works
- [ ] Test on a tab open *before* install: shortcut injects and inserts cleanly
- [ ] Smoke-test all five engines (Quick, Turbo/Groq, Cloud/Gemini, Live/Deepgram, Private/Whisper)
- [ ] Bump `version` in `src/manifest.json` before every resubmission
