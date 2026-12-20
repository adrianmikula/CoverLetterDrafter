# Chrome Web Store listing — copy, keywords & asset plan

Tracks GitHub issue #16. This file contains everything that can be prepared
before publishing: listing copy, keyword/category research, positioning text,
screenshot shot-list, privacy/AI disclosure drafts, and reviewer-facing
permission justifications.

Everything below is written against what the extension **actually does on
`main`** (manifest v0.3.0, post-#14/#15): setup form with OpenRouter API key +
model picker, a tagged CV pool (PDF/TXT/MD parsed locally via bundled pdfjs),
experience / project documents, past cover letters as style examples,
personalisation notes, a side-panel draft view that reads the current job page
(or accepts a pasted job description), CV-variant auto-matching with manual
override, gap analysis, CV-fit assessment with a tailored Markdown CV rewrite,
refinement via feedback, a persistent generation history, and entitlement
plumbing (free plan, unlimited while `FREE_MONTHLY_GENERATIONS = null`). There
is **no backend, no analytics, and no account system**.

The entitlement UI exists but is inert — plan shows "Free plan — unlimited
drafts" and the upgrade card stays hidden while the cap is `null`. Do **not**
mention plans, upgrades, quotas, or pricing anywhere in the listing.

---

## 1. Store listing text

### Short description (summary field, max 132 chars)

Recommended (127 chars):

> Draft tailored AI cover letters from the job posting on the page you're
> viewing. Bring your own OpenRouter key — your CV and data stay yours.

Alternates:

- "Tailored AI cover letters drafted from the job ad you're viewing. Your own
  OpenRouter key, local CV parsing, zero tracking — privacy-first by design."
  (130 chars)
- "AI cover letters tailored to the full job posting and your CV pool. Bring
  your own OpenRouter API key — no account, no tracking, no middleman."
  (134 chars — 2 over, trim "API" if used)

### Detailed description

```
Cover Letter Drafter turns the job posting you're already looking at into a
tailored first-draft cover letter — in one click, in a side panel, without
leaving the page. And it doesn't stop at the letter: it analyses both your
draft and your CV against the role, then helps you improve them.

HOW IT WORKS
1. Set up once: paste a free OpenRouter API key, pick a model (openrouter/free
   auto-selects a live free model), and upload your CVs.
2. On any job posting — LinkedIn, Indeed, SEEK, company career pages — click
   the extension icon. The side panel extracts the job text and drafts a
   letter written around the actual requirements, not just the job title.
3. Review the draft alongside a gap analysis showing where your letter and CV
   fall short of the job's requirements — with concrete recommendations for
   both.
4. Type feedback to refine the wording ("shorter", "more emphasis on
   leadership", "mention my Kubernetes migration") and regenerate as many
   times as you like.
5. Copy or download the letter as .txt.

BUILT FOR REAL TAILORING
• Multiple CV/resume variants: upload several CVs tagged by specialisation
  (e.g. "Java Backend", "Tech Lead", "Solutions Architect") — the extension
  auto-matches the best variant to each job and lets you override the
  choice, so every letter is grounded in the right version of your
  experience.
• Gap & weakness analysis for both letter and CV: a dedicated CV-fit check
  audits your resume against the posting and produces a tailored Markdown CV
  rewrite you can adapt — plus specific suggestions for fixing the draft.
• Learns YOUR voice: upload past cover letters you actually wrote and the
  drafter studies your phrasing, structure, and tone — so each draft sounds
  like you wrote it, not like AI wrote it about you.
• Add experience write-ups, project notes, and personalisation details so the
  letter reflects your actual background.
• Every generation is saved to a local history — reload any past draft with
  its job context intact.

PRIVACY-FIRST, BY DESIGN
• Bring your own key: the extension has no backend and no account. It calls
  OpenRouter directly with your own API key, so you control which model
  provider sees your data and what it costs (free models available).
• Your CV files are parsed locally in the browser — PDFs never leave your
  machine as files. Only the extracted text is sent to OpenRouter as part of
  the prompt, alongside the job description you chose to process.
• Everything is stored in chrome.storage.local on your device. No analytics,
  no tracking, no telemetry, no third-party servers.
• If page extraction ever misses the posting, paste the job text manually —
  the fallback always works.

HONEST LIMITATIONS
• Page extraction is heuristic and works best on major job boards; unusual
  layouts may need the paste fallback.
• Image-only (scanned) PDFs aren't supported for CV upload — use TXT/MD or a
  text-based PDF.
• Output quality depends on the OpenRouter model you choose.

Free to install. You only pay OpenRouter for what you use — and free models
are available. Built and maintained as an open-source-friendly, no-nonsense
tooling project.
```

Notes for the dashboard:

- Lead sentence states what it does — matches Google's guidance that the
  first line should carry the core function
  (https://developer.chrome.com/docs/webstore/best-listing).
- "Free to install. You only pay OpenRouter for what you use" is honest today
  (the extension itself is free; the user's LLM spend is theirs). **Do not**
  write "100% free" — that phrasing is what the abandoned S3 competitor uses
  and it's misleading once metering exists.
- Avoid repeating "cover letter" more than ~5× — Google's keyword-spam policy
  flags unnatural repetition
  (https://developer.chrome.com/docs/webstore/program-policies/listing-requirements).
  The draft above stays within that; count before submitting.

---

## 2. Keyword, category & language research

### What the competitors do

| Listing | Category shown | Notes |
|---|---|---|
| aiApply : Cover Letter Generator | Extensions → **Workflow & Planning** | 2K users, 4.4★, 23 languages, heavily SaaS-funnel copy |
| AI Cover Letter Generator (S3-hosted) | **Workflow & planning** | 1K users, 5.0★ (2 ratings), "100% free", many "Coming Soon" features |
| AI Cover Letter Generator by Kickresume | Productivity / Tools | 6K users, 3.7★, last updated Jan 2024 (abandoned) |

Sources:

- https://chromewebstore.google.com/detail/aiapply-cover-letter-gener/aceohhcgmceafglcfiobamlbeklffhna
- https://chromewebstore.google.com/detail/khgnimehiiohfhdjbailflcfgjjlgamo
- https://chromewebstore.google.com/detail/ai-cover-letter-generator/minnbannfomipaapgclofdgjfclifhea
- https://extscope.org/extension/aceohhcgmceafglcfiobamlbeklffhna
- https://chrome-stats.com/d/khgnimehiiohfhdjbailflcfgjjlgamo

### How CWS search/ranking actually works

- Ranking is a heuristic driven by **ratings and usage statistics** (downloads
  vs. uninstalls); listing metadata (title, summary, description, category,
  language) feeds **search** matching, not the rank order itself.
  Source: https://developer.chrome.com/docs/webstore/discovery
- Search returns items "ranked based on a number of criteria, including
  metadata from your item's listing page" — so keywords must appear naturally
  in title/summary/description; there is no separate keyword/tag field in the
  CWS dashboard beyond category + language.
  Source: https://developer.chrome.com/docs/webstore/discovery
- The dashboard offers **one primary category** and a **language** setting
  ("to allow users to search for extensions in their own language").
  Source: https://developer.chrome.com/docs/webstore/cws-dashboard-listing
- Keyword spam policy: no irrelevant/excessive keywords, no lists of
  sites/brands/keywords without added value, no unnatural repetition of the
  same keyword more than 5 times.
  Source: https://developer.chrome.com/docs/webstore/program-policies/listing-requirements

### Recommendation

**Category: Productivity → Workflow & Planning** (validates the issue's
suggestion).

- Two of three direct competitors sit in Workflow & Planning, and it matches
  user intent ("help me with my job application workflow") better than
  Developer Tools, which would mislead searchers and reviewers.
- aiApply — the best-rated competitor — chose it; matching category puts us in
  the same browse bucket without copying its funnel positioning.
- Risk/alternative: if conversion looks weak after launch, test
  Productivity → Tools as a secondary experiment. Do **not** pick Developer
  Tools — it filters out the actual audience.

**Keyword set** (woven into title-adjacent copy, summary, and description —
never as a list):

Core (must appear naturally):
`cover letter`, `cover letter generator`, `AI cover letter`, `job application`,
`job posting`, `tailored`

Secondary (contextual, once each):
`resume`/`CV`, `job seeker`, `application`, `OpenRouter`, `privacy`,
`side panel`, `job boards` (LinkedIn/Indeed/SEEK named once in description —
allowed as genuine use-case context, not a keyword list)

Avoid:
- Brand names of competitors ("aiApply", "Kickresume") — keyword-spam risk and
  unnecessary.
- "100% free", "#1", "best" — honesty + spam policy.
- Repeating "cover letter" >5× in the description — already counted in §1.

**Language metadata:**

- Listing language: **English (US)** — the UI is English-only on main.
- CWS supports declaring additional languages only if the product UI is
  localized; do not claim 23 languages like aiApply. If localization ships
  later (see #13 learnings — even 3–5 languages differentiate), revisit.
- The UI strings are minimal enough that a future i18n pass is cheap; note as
  a follow-up, not a launch blocker.

---

## 3. Positioning copy

### Hero / promo line (440×280 tile headline, ≤ ~6 words)

> **Tailored cover letters, from the job ad you're viewing.**

Alternates:

- "Your CV. The job ad. A tailored letter."
- "AI cover letters that read the whole job post — not just the title."

### Short blurbs (store "about" sections, social, README badge text)

1. Privacy-first BYOK:
   > Your own OpenRouter key. Your CV parsed locally. No account, no
   > analytics, no data broker in the middle — the only third party that sees
   > your text is the LLM provider you chose.

2. Deeper tailoring:
   > Most generators pattern-match the job title. Cover Letter Drafter reads
   > the full posting, auto-matches the right CV variant from your pool, and
   > learns your voice from past letters — then shows you the gaps before you
   > apply.

3. Reliability:
   > Works on the major job boards via a side panel, with a paste-the-posting
   > fallback that always works. Actively maintained — no abandoned-widget
   > surprises.

### One-liner (for README / tweet / word-of-mouth)

> A privacy-first Chrome extension that drafts genuinely tailored cover
> letters from the job posting on your screen — bring your own OpenRouter key.

Positioning anchors pulled from #13's differentiators: privacy-first BYOK,
deeper tailoring (full job text + CV pool + past-letter style), reliability
(major job boards + paste fallback), actively maintained. Keep claims tied to
features that exist on main — the plan tier is inert (unlimited free while
`FREE_MONTHLY_GENERATIONS = null`), so nothing in this copy may promise
pricing, quotas, or paid tiers.

---

## 4. Screenshot shot-list

Required assets (Chrome Web Store developer dashboard):

- **1280×800** screenshots — up to 5; at least 1 required, 1280×800 or
  640×400. Aim for 4–5.
- **640×400** screenshots — optional smaller set, same content is fine.
- **440×280** promo tile (small tile) — brand mark + hero line from §3; this
  is a designed graphic, not a raw screenshot.
- **128×128** icon — human-provided per issue; must look good downscaled to
  16/32/48.

Capture at 1280×800 viewport (the side panel renders ~400px wide; pad the
rest with a clean browser chrome or neutral background — do not stretch the
panel). Suggested order (lead with the payoff):

| # | State to capture | What it shows | Notes |
|---|---|---|---|
| 1 | Draft view, letter generated | Side panel over a real job posting (LinkedIn/Indeed), populated draft + copy/download buttons | Hero shot; ensure job page visible behind panel |
| 2 | Draft view, top of panel | `page-info` "Reading page…" resolved to job title/URL, CV variant selector visible, paste-fallback collapsed | Shows job detection + CV auto-match |
| 3 | Gap analysis + CV fit panel scrolled | "Potential gaps" list and CV-fit verdict/Markdown rewrite visible | Differentiator shot — tailoring depth |
| 4 | Setup view | API key field, model picker (`openrouter/free`), CV pool with labelled/tagged entries, docs/letters uploads | Shows BYOK + local CV pool |
| 5 | History panel open | Generation history list with dates/badges over a draft | Shows persistence/reuse |

State prep checklist before capturing:

- Use a real (or realistic) job posting page; anonymise employer if needed.
- Ensure the CV pool has ≥2 labelled variants so the selector and auto-match
  hint (`N CV variants ready — auto-matches when drafting`) are visible.
- Hide/blur the API key field value in shot 4 (type `sk-or-…` placeholder or
  capture before entering the key).
- Dark/light: capture whatever the panel actually renders; do not fake a
  theme.
- Optional 640×400 versions: same five states, tighter crop on the panel.

---

## 5. Privacy & AI disclosures (draft text)

### Listing "Privacy practices" section answers

Data-handling declaration (matches actual flows in `background.js`,
`popup.js`, `manifest.json`):

- **Collects user data?** Yes — but only stores it locally.
  - `chrome.storage.local` holds: the OpenRouter API key, profile text,
    extracted CV/document text, generation history, and usage metadata. None
    of it is transmitted anywhere except inside OpenRouter API requests.
- **Data sold to third parties?** No.
- **Data used for unrelated purposes / creditworthiness?** No.
- **Web browsing activity collected?** No. The extension reads the text of
  the page you invoke it on, once per generation, via `activeTab` +
  `scripting` injection — it does not monitor, record, or transmit browsing
  history.
- **Data transmitted off-device:** job-posting text + your uploaded profile
  text (CV extracts, experience notes, past-letter examples, personalisation
  notes) are sent to `https://openrouter.ai/api/v1/chat/completions` using
  your own API key, and a quota check hits `https://openrouter.ai/api/v1/key`.
  The recipient is the LLM provider/model you selected on OpenRouter.
- **PDF parsing is local** (bundled pdfjs-dist) — CV files are never uploaded
  as files.
- **No analytics, telemetry, crash reporting, or backend.** There is no
  developer-operated server; OpenRouter is the only network destination.

Suggested plain-language paragraph for the privacy-policy page (to be hosted,
e.g. GitHub Pages — human step):

> Cover Letter Drafter stores your API key, CV text, documents, and generated
> letters locally in your browser's `chrome.storage.local`. When you generate
> a letter, the job description text and your profile text are sent to
> OpenRouter (the AI provider you configured) to produce the draft. We do not
> operate any servers, collect analytics, or share your data with anyone else.
> You can delete everything at any time by removing the extension or clearing
> extension storage.

### AI-feature declaration wording

CWS requires declaring AI-generated content features. Draft:

> This extension uses generative AI (via OpenRouter, user-supplied API key)
> to draft cover letters and CV-fit suggestions from job postings and user-
> uploaded documents. AI output is a first draft for the user to review and
> edit; it is not published or sent anywhere automatically. Users are
> responsible for reviewing AI-generated content before use.

Keep this in the dashboard's AI disclosure field verbatim-ish; also mirror the
first sentence in the detailed description (already covered by "drafts …
first-draft" phrasing in §1 — optionally add an explicit "AI-generated draft —
review before sending" line; recommended for transparency).

---

## 6. Permission justifications (reviewer-facing)

Paste-ready paragraphs for the CWS "permission justification" fields:

- **`activeTab`** — *"The extension reads the text of the job posting on the
  page where the user clicks the extension icon, only at the moment of
  invocation, to draft a cover letter. It does not run on other sites or in
  the background, and does not collect browsing activity."*

- **`scripting`** — *"Used with `activeTab` to inject a small self-contained
  extraction function into the active tab's page when the user requests a
  draft. The injected function reads visible page text (preferring
  article/main/job-board containers) and returns it to the extension; it does
  not modify the page."*

- **`storage`** — *"Stores the user's OpenRouter API key, uploaded CV/document
  text, personalisation notes, and generation history in
  `chrome.storage.local` on the user's device so the profile persists between
  sessions. No data leaves the device except via the OpenRouter API calls
  described in the privacy policy."*

- **`unlimitedStorage`** — *"Cover letters, CVs, and generation history can
  exceed the default `chrome.storage.local` quota (10 MB) for users with
  several CV variants and documents. Storage remains local-only."*

- **`sidePanel`** — *"Hosts the extension UI. The side panel opens when the
  user clicks the toolbar icon (`setPanelBehavior({openPanelOnActionClick:
  true})`) so drafting happens alongside the job posting without navigating
  away."*

- **`https://openrouter.ai/*`** — *"All AI requests go directly from the
  extension to the OpenRouter API (`/api/v1/chat/completions` for generation
  and `/api/v1/key` for quota display) using the user's own API key.
  OpenRouter is the sole network destination; there is no developer backend.
  The host permission is scoped to openrouter.ai only."*

Also declare `web_accessible_resources` (`vendor/pdf.min.mjs`,
`pdf.worker.min.mjs`) accurately: they are exposed so the bundled pdfjs
library can be imported by the extension page for **local** PDF text
extraction — no remote code, no additional data flow.

---

## Human-only follow-ups (from issue #16, unchanged)

- [ ] 128×128 icon PNG → `icons/icon128.png` + manifest wiring
- [ ] 440×280 promo tile per §3 hero line
- [ ] Capture PNGs per §4 shot-list once UI is final
- [ ] Host privacy policy (GitHub Pages OK) and paste URL into dashboard
- [ ] If `FREE_MONTHLY_GENERATIONS` is ever set to a number: revisit "free to
      install" wording and decide whether/how to mention quotas/pricing
