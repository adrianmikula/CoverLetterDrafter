# Cover Letter Drafter

A minimal Chrome extension (Manifest V3, no build step) that drafts tailored
cover letters from the job posting on the current page.

## How it works

1. **Setup (first run):** enter an OpenRouter API key, pick a (free) model,
   upload your CV (PDF/TXT/MD), add experience/project documents and past
   cover letters you actually wrote (PDF/TXT/MD, multiple files — the
   drafter learns your phrasing, structure, and tone from them, so each
   draft sounds like you wrote it), and optionally add personalisation
   notes.
   Everything is parsed locally and stored in `chrome.storage.local` —
   never leaves your browser except to OpenRouter.
2. **Draft:** on any job posting page, click the extension icon (opens the
   side panel) and hit "Draft cover letter". A content script extracts the
   page text, sends it plus your profile to OpenRouter, and shows the
   letter. If extraction fails — or proactively — paste the job text into
   the "Paste job description instead" box.
3. **Refine:** type feedback ("shorter", "more emphasis on X") and hit
   Regenerate — the previous draft + feedback are sent back for a rewrite.
   Copy or download the result as `.txt`.

## Install (developer mode)

1. `chrome://extensions` → enable **Developer mode**
2. **Load unpacked** → select this folder
3. Click the extension icon, fill in the setup form

## Plans & usage

- **Currently free and unlimited** for everyone while the extension finds
  users. Generations are still counted in `chrome.storage.local` under the
  `usage` key (resets monthly) — that data informs the freemium decision.
- **Freemium later**: set `FREE_MONTHLY_GENERATIONS` in `entitlement.js` to a
  number to cap free-tier generations per calendar month; `profile.plan =
  'pro'` unlocks unlimited. The upgrade button points at
  `Entitlement.PRO_UPGRADE_URL` — swap that constant for the SaaS URL when
  it exists.
- Enforcement is client-side and therefore soft (a determined user can edit
  extension storage). That's intentional for now: the authoritative check
  will live on the SaaS backend described in issue #12.

## Notes

- **CV parsing is local**: `pdfjs-dist` (legacy ESM build) is bundled in
  `vendor/` and text is extracted in the popup — the CV never leaves your
  machine as a file, only the extracted text is sent to OpenRouter.
  TXT/MD files are read as plain text. Scanned/image-only PDFs won't work
  (no OCR). To update pdfjs: `npm install pdfjs-dist@<version>` and copy
  `legacy/build/pdf.min.mjs` + `pdf.worker.min.mjs` into `vendor/`.
- **Free models** on OpenRouter rotate; the default is `openrouter/free`,
  which auto-selects a live free model. Check
  <https://openrouter.ai/models?q=free> and edit the Model field if needed.
- Page extraction is heuristic — it prefers `article`/`main`/common job-board
  containers and strips nav/footer boilerplate. On unusual pages it falls back
  to the whole page text (truncated at ~20k chars). If extraction misses the
  posting, use the paste box in the draft view as a fallback.
- API key is stored in plain text in `chrome.storage.local` (standard for
  MV3 extensions). Don't sync this profile to other machines.

## Files

- `manifest.json` — MV3 manifest
- `popup.html/css/js` — UI (setup form + draft view)
- `background.js` — service worker: page-text extraction injection, OpenRouter
  API calls, prompt construction
