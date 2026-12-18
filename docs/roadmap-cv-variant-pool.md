# Roadmap: CV Variant Pool & Automated Optimisation

Tracks GitHub Issue #11 (**CV variant pool generation**).

## Phase 1 — Tagged CV Pool & Manual Optimisation Recommendations (Current Slice)

Implemented directly in the Chrome MV3 extension with zero backend dependencies:

1. **Tagged CV Pool (`profile.cvPool`)**:
   - Users upload multiple CV PDFs/TXT/MD with a specialisation `label` and comma-separated `tags` (e.g. `java, spring, kafka`).
   - Existing single-CV profiles (`profile.cv`) migrate transparently into the pool.
   - Uploading a newer version for an entry replaces/deletes the old version's extracted text in storage, increments `version`, and updates `updatedAt`.
2. **Zero-Cost Job Matching + Manual Override**:
   - `CvPool.selectCvForJob` scores each CV variant against the job title and description using tags (with IT synonym expansion such as `k8s`/`kubernetes`, `ci/cd`/`github actions`, `jakarta ee`/`java ee`), label tokens, and title keyword overlap.
   - The draft view defaults to `Auto-match` and allows manual override via a dropdown + `Re-check CV` action.
3. **2026 IT Best-Practice Recommendations + Markdown Rewrite**:
   - Deterministic pre-checks (`CvPool.analyzeCvDeterministic`) evaluate standard ATS headings, length (1–2 page target), bullet metric density, generic cliché avoidance, and job-term coverage in milliseconds before calling the LLM.
   - The LLM assessment (`handleAnalyzeCv`) evaluates role foregrounding, `action + scope + metric` evidence, production ownership, and summary specificity, returning prioritised manual edit suggestions alongside the tailored Markdown CV rewrite.

---

## Phase 2 — Empirical JD Categorisation (<= 10 Categories, 80/20 Rule)

Goal: replace ad-hoc CV labels with an empirically validated taxonomy capped at `<= 10` categories covering ~80% of target IT job postings, treating industry domain (mining, healthcare, defence) as a 1-line summary/cover-letter overlay rather than a category multiplier.

1. **JD Corpus Export**:
   - Add an export action in Generation History (`chrome.storage.local`) to export saved job descriptions as JSONL (~100–200 postings).
2. **Feature Extraction**:
   - Extract per JD: normalised title, seniority, role mode (`build | operate | advise | lead | sell`), domain overlay, must-have skills, and customer-facing flag.
3. **Clustering & Taxonomy Validation**:
   - Run offline embedding + clustering (e.g., `scikit-learn` / `HDBSCAN`) over the exported JDs, label clusters with an LLM, and merge until `<= 10` categories remain.
   - Seed candidates to test: Java Backend, Architect / Tech Lead, Solution Consultant / Pre-Sales, Production Support / DevOps, Test Automation, Founding Engineer / AI-Assisted, Integration Engineer, Safety-Critical / High-Availability.
4. **Runtime Assignment & Monthly Drift Review**:
   - Assign incoming JDs by nearest centroid + LLM sanity check with confidence score; log low-confidence postings as outliers.
   - Monthly review rule: propose a new category when outliers exceed ~20% of recent JDs; merge two categories when selected achievements overlap > ~70%.

---

## Phase 3 — Atomic Evidence Pool & 4-Layer Optimisation Loop

Goal: stop maintaining multiple static documents manually; treat each CV variant as a deterministic view over a single source of truth.

1. **Data Model (`views, not documents`)**:
   - **Evidence Pool**: atomic achievements (`id`, `metric`, `tags` for category/skill/domain, `evidenceStatus: "stated by you"`, `source`), paired with roles, dates, and education.
   - **Category Profile (`<= 10`)**: headline, 3–4 line summary template, skill group ordering, bullet selection rules (3–4 per role), and target keyword set.
   - **Per-JD Tweaks**: restricted strictly to headline and skill ordering; the cover letter carries role-specific narrative.
   - **No-Fabrication Guardrail & Question Queue**: the LLM may reorder and rephrase pool entries but cannot invent facts; missing metrics are queued as questions for the user to supply real numbers.
2. **Four-Layer Quality Loop**:
   - **Layer A (Deterministic, every render)**: PDF `pdftotext`/`pypdf` round-trip check, single-column layout, standard ATS headings, page length (1 page <10 yrs; 2 pages senior), `action + scope + metric` bullet ratio, date consistency, and claim-to-evidence trace.
   - **Layer B (LLM Rubric Scoring)**: score relevance, specificity, sceptical hiring-manager credibility, and AI-engineering proof against a held-out JD set per category (regression-tested via `promptfoo`).
   - **Layer C (Bounded Improvement Proposals)**: accept LLM bullet rewrites/reorderings only when Layers A and B improve and every claim traces back to the evidence pool.
   - **Layer D (Outcome Tracking)**: log variant ID, response, and interview conversion per application as a slow tiebreaker.

---

## Phase 4 — Automated On-the-Fly CV PDF Generation (Monetisable Pro/SaaS Feature)

### Technical Architecture
- **Rendering Engine**: Adopt **RenderCV** (YAML + strict JSON Schema -> Typst/LaTeX -> ATS-clean single-column PDF) with round-trip `pdftotext` verification.
- **Execution Modes**:
  - *Companion local worker / CLI* for power users (Python 3.12+ + RenderCV running locally, invoked from the extension via native messaging or localhost bridge).
  - *Hosted Pro Cloud API* for mainstream extension users (stateless worker rendering RenderCV YAML to PDF in <2s, returning signed/streamed PDF directly inside the Chrome side panel).
- **Extension UX**:
  - Free tier stays local-only (BYO OpenRouter key, CV pool matching, manual edit recommendations, Markdown preview).
  - One-click **"Generate Tailored PDF"** button in the side panel renders an ATS-verified PDF tailored to the active job posting using the user's verified Evidence Pool and Category Profile.

### Monetisation & Product Notes
Why this is the strongest monetisable boundary in the product:
1. **High-friction pain point**: Users currently must copy Markdown/recommendations into Word/Google Docs/LaTeX, fix pagination/margins by hand, and re-export PDFs for every specialisation or application. One-click ATS-clean PDF export removes that bottleneck completely.
2. **Clean Free vs. Pro split**:
   - **Free (Local Extension)**: BYO OpenRouter key, tagged CV pool, auto-matching, deterministic 2026 checks, manual edit recommendations, Markdown export. Zero server cost to operate.
   - **Pro Subscription / Credit Pack**:
     - On-the-fly **RenderCV PDF generation** with guaranteed 1-page/2-page layout fit and `pdftotext` ATS parse check.
     - Hosted **Evidence Vault** (cross-device sync, missing-metric question queue, provenance tracking).
     - Automated **Weekly Variant Optimiser** (runs Layer B rubric scoring against held-out JDs and proposes diffed CV improvements).
     - **Application & Outcome Analytics** (variant response/interview tracking per category).
3. **Trust & Compliance Moats**:
   - Zero-fabrication guarantee (`claim-to-evidence` lineage) differentiates from generic AI resume wrappers that hallucinate metrics.
   - Strict PII handling (minimal retention or user-owned encrypted vault; never train shared models on user CVs).
