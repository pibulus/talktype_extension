# Changelog

## 1.10.0 — Groq Turbo, Gang hardening & CWS polish

### New
- **Turbo engine (Groq `whisper-large-v3-turbo`)**: sub-second, multilingual Whisper dictation with your own Groq key (generous free tier + ~4¢/hr after), custom vocabulary `prompt` hints, and automatic silence hallucination filtering.
- **5-engine bento layout**: Quick sits as a compact full-width top strip above a balanced 2×2 grid (Turbo, Cloud, Live, Private); `Bring your own` style spans cleanly below the 3×2 preset grid.
- **Multilingual Deepgram Nova-3**: switched Live mode from `en-US` to `language=multi` so English, Spanish, and mixed speech transcribe cleanly.
- **Try-first onboarding**: flipped the welcome tour so the live try-it box opens immediately above the fold on Quick mode, with optional engine upgrades tucked cleanly underneath (and zero empty "Nothing to plug in" card).
- **Per-site & global ghost mute**: toggle inline ghost buttons off for any site right from the popup (or globally in Settings) while keeping `Alt+Shift+D` and popup dictation active; Quick network errors (e.g. on Brave) now offer a 1-click switch to free offline Private mode.

### Fixed & hardened
- **Sealed key storage**: removed `storage-service.js` from webpage content scripts and locked `chrome.storage.local` to `TRUSTED_CONTEXTS`.
- **Least-privilege manifest**: dropped `<all_urls>` from `host_permissions` (keeping only explicit API origins: `api.groq.com`, `generativelanguage.googleapis.com`, `api.deepgram.com`) and gated trusted-only `background.js` messages (`sendToActiveTab`, `prepareOfflineModel`, `openOnboarding`, `openShortcutSettings`) behind `!sender.tab`.
- **macOS popup mic fix**: removed the broken `!isMac` bypass and cross-machine `storage.sync` `microphonePermission` cache so Cloud, Turbo, Live, and Private open the mic permission window cleanly on first run on macOS.
- **Rolling Gemini models**: replaced retired `gemini-3.1-flash-lite-preview` and old `gemini-3-flash-preview` with `gemini-flash-latest` + `gemini-flash-lite-latest` and explicit `thinkingBudget: 0` for fast ~1–2s transcription.
- **Ghost button positioning & visual fixes**: ghost now sits cleanly *inside* the right edge of text boxes instead of hanging outside, fixed the post-recording v1.8 pink-disc regression, moved all injected CSS into `styles.css` (zero inline `<style>` CSP failures, zero host-page `.progress-bar` / `@keyframes` clashes), fixed invalid `font: ... inherit` shorthands in toasts, and upgraded gradient CTAs to AAA espresso-on-peach contrast.
- **Chaos QA fixes**: fixed `<input type="email">` `setSelectionRange` crash, pending-prompt `Esc` hot-mic zombie, engine-switch mid-take protection, popup-close mid-transcription delivery via background worker, Quick flush race + interim fallback, Deepgram unexpected-disconnect handling, and serialized offline ONNX WASM inference queue.
- **Popup stability**: moved recording waveform below the main button (eliminates the 48px click jump), converted footer chips to keyboard-focusable `<button>`s, fixed the white bottom stripe, and capped history neatly under Chrome's 600px height limit.
- **Package sealing**: removed 50 dead `icon_black`/`icon_white` files (~720KB with foreign ImageMagick metadata), stripped the unreachable `cdn.jsdelivr.net` URL from vendored `transformers.web.min.js`, re-centered `ghost-128.png` to ~74% fill, and added automated pre-flight checks to `scripts/package.sh`.

## 1.9.0 — one mascot, one palette

### Redesigned
- **The real ghost.** Every icon, the popup, the welcome tour and the in-page button now use the same mascot as TalkType for Mac and talktype.app. The old speech-bubble ghost is gone.
- **Warm paper instead of pink wash.** Cream `#fff6e6`, warm ink `#1e1714` and one peach gradient, the same tokens the Mac app runs on. Cards are solid cream, not translucent white.
- **The ghost button lost its disc.** It used to sit in a tinted circle, which read as a muddy second outline on pale pages. Now the mascot stands on its own with a soft halo that brightens while listening.
- Marketing assets regenerated from the live UI (`store/`), including the store tiles and OG image.

### Under the hood
- `scripts/make-icons.mjs` renders the icon set from `icons/ghost.svg`, so the mascot has one source of truth.
- In-page button states (idle, hover, listening, processing) come from one paint function instead of five copies of a light/dark colour branch.

## 1.8.0 — Chrome Web Store ready

### New
- **Quick engine** — Chrome's built-in speech recognition. Zero setup, and the default on fresh installs, so TalkType works before you've read a word.
- **Welcome tour** on install: pick an engine, plug in a key if it needs one, try the real mic button right there, see your shortcut.
- **Your words** — custom vocabulary. Gemini gets it in the prompt, Deepgram nova-3 as keyterms.
- **Bring your own** output style — your own instructions applied after transcription.
- Live engine now covers popup recordings through Deepgram's prerecorded endpoint, so Live users never need a second key.
