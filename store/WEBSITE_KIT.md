# Website kit: talktype.app/extension

Assets and copy for `https://talktype.app/extension` and `https://talktype.app/extension/privacy`.

## Files

| File | Size | Use |
|---|---|---|
| `og-image.png` | 1200×630 | `og:image` / `twitter:image` for `talktype.app/extension` |
| `promo-marquee.png` | 1400×560 | Store marquee tile; optional landing page hero band |
| `promo-small.png` | 440×280 | Chrome Web Store small promo tile |
| `screenshot-1..5.png` | 1280×800 | Store screenshots; reuse on landing page as feature strip |
| `../src/icons/ghost/ghost-512.png` | 512 | High-res mascot / favicon source |

## `<head>` for talktype.app/extension

```html
<title>TalkType for Chrome: talk into any text box</title>
<meta name="description" content="Voice to text in any text box on the web. Zero-setup built-in dictation, Groq Whisper v3 Turbo, Gemini styles, Deepgram live streaming, or offline Whisper. Local keys, no account.">
<link rel="canonical" href="https://talktype.app/extension">

<meta property="og:type" content="website">
<meta property="og:site_name" content="TalkType">
<meta property="og:title" content="TalkType for Chrome: talk into any text box">
<meta property="og:description" content="Say it messy, get it clean. Voice to text in any text box on the web. Local keys, zero accounts, no server in the middle.">
<meta property="og:url" content="https://talktype.app/extension">
<meta property="og:image" content="https://talktype.app/og/extension.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="TalkType ghost beside the words: Say it messy, get it clean. Voice to text in any text box.">

<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="TalkType for Chrome: talk into any text box">
<meta name="twitter:description" content="Say it messy, get it clean. Voice to text anywhere on the web. Local keys, zero accounts.">
<meta name="twitter:image" content="https://talktype.app/og/extension.png">

<meta name="theme-color" content="#fff6e6">
```

Structured data:

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  "name": "TalkType for Chrome",
  "applicationCategory": "BrowserApplication",
  "operatingSystem": "Chrome",
  "offers": { "@type": "Offer", "price": "0", "priceCurrency": "USD" },
  "description": "Voice to text in any text box on the web. Built-in speech, Groq Whisper v3 Turbo, Gemini styles, Deepgram live streaming, or local offline Whisper.",
  "url": "https://talktype.app/extension",
  "author": { "@type": "Person", "name": "Pablo Alvarado" }
}
</script>
```

## Landing page copy

**Hero**

> # Talk into any text box.
> Say it messy, get it clean. A little ghost sits inside every text field on the web. Click it, speak, and the words land at the cursor.
>
> [Add to Chrome: free]   _Works on install. Zero accounts._

**Feature highlights**

> **Zero setup.** Install, click the ghost, talk. Chrome's built-in speech kicks in immediately.
>
> **Fast BYOK cloud.** Plug in a free Groq key for sub-second Whisper v3 Turbo, Gemini for six personality styles, or Deepgram for live streaming. Keys stay local on the device.
>
> **Fully private offline.** Whisper runs inside Chrome. One download, then voice audio never leaves the machine.

**Feature strip** (use the five store screenshots in order)

1. Talk into any text box. Gmail, Notion, Slack, Discord, Reddit, Linear, comment boxes, forms.
2. One button. Any text box. Or press `Alt+Shift+D` from the keyboard; `Esc` discards.
3. Five engines. Your call. Quick, Turbo (Groq), Cloud (Gemini), Live (Deepgram), Private (Whisper).
4. Six personalities. Or write your own. Clean & Accurate for work, Surly Pirate for Slack.
5. Local keys. Zero middleman. No accounts, no analytics, and Private mode keeps every byte on-device.

**The TalkType family (cross-product funnel band)**

> - **TalkType for Chrome** — Free. Ghost button in every browser text box; Quick, Groq Turbo, Gemini styles, Deepgram Live, or offline Whisper.
> - **TalkType for Mac** — A$29 one-time (`https://mac.talktype.app`). Same ghost in your macOS menu bar for Slack, Notes, Mail, VS Code, and every desktop app. Zero subscription.
> - **TalkType Studio + Passport** — Free web app + A$59/yr Passport (`https://talktype.app`, zero auto-renew). Phone dictation, voice memo drops, 4-word E2EE sync, 50h cloud without API keys, and includes TalkType for Mac.

**Privacy page**

Publish `../PRIVACY.md` at `https://talktype.app/extension/privacy`. The Chrome Web Store listing and extension Settings both link there.

## Alt text for screenshots

1. "A mail compose window with the TalkType ghost button inside each text field and a listening toast in the corner."
2. "The TalkType popup showing the Start talking button, target page line, recent transcripts, engine chip, shortcut, and settings."
3. "Five engine tiles: Quick across the top, with Turbo (Groq), Cloud (Gemini), Live (Deepgram), and Private (Whisper) in a 2x2 grid below."
4. "Output style options: Clean & Accurate, Surly Pirate, L33t Sp34k, Sparkle Pop, Code Whisperer, Quill & Ink, and Bring your own."
5. "Private engine settings showing the offline Whisper model selector and local download button."
