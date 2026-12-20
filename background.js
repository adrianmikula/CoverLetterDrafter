const DEFAULT_MODEL = 'openrouter/free';

const CvPool = typeof importScripts === 'function'
  ? (importScripts('cv-pool.js'), globalThis.CvPool)
  : require('./cv-pool.js');

const Entitlement = typeof importScripts === 'function'
  ? (importScripts('entitlement.js'), globalThis.Entitlement)
  : require('./entitlement.js');

try {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
} catch (_) {}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'getJobText') {
    handleGetJobText(msg.tabId).then(sendResponse).catch((err) => {
      sendResponse({ ok: false, error: String(err && err.message ? err.message : err) });
    });
    return true;
  }
  if (msg.type === 'matchCv') {
    handleMatchCv(msg).then(sendResponse).catch((err) => {
      sendResponse({ ok: false, error: String(err && err.message ? err.message : err) });
    });
    return true;
  }
  if (msg.type === 'generateCoverLetter') {
    handleGenerate(msg).then(sendResponse).catch((err) => {
      sendResponse({ ok: false, error: String(err && err.message ? err.message : err) });
    });
    return true;
  }
  if (msg.type === 'analyzeGaps') {
    handleAnalyzeGaps(msg).then(sendResponse).catch((err) => {
      sendResponse({ ok: false, error: String(err && err.message ? err.message : err) });
    });
    return true;
  }
  if (msg.type === 'analyzeCv') {
    handleAnalyzeCv(msg).then(sendResponse).catch((err) => {
      sendResponse({ ok: false, error: String(err && err.message ? err.message : err) });
    });
    return true;
  }
  if (msg.type === 'getQuota') {
    handleGetQuota().then(sendResponse).catch((err) => {
      sendResponse({ ok: false, error: String(err && err.message ? err.message : err) });
    });
    return true;
  }
});

// Injected into the page — must be fully self-contained.
function pageExtractionFunc() {
  const BLOCKED = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'CANVAS', 'IFRAME',
    'NAV', 'HEADER', 'FOOTER', 'ASIDE', 'FORM', 'BUTTON',
  ]);

  const clone = document.body.cloneNode(true);
  clone.querySelectorAll('*').forEach((el) => {
    if (BLOCKED.has(el.tagName) || el.closest('nav, header, footer, aside, form')) {
      el.remove();
    }
  });
  clone.querySelectorAll('[aria-hidden="true"], [hidden]').forEach((el) => el.remove());

  const candidates = [
    'article', 'main', '[role="main"]',
    '.job-description', '#job-description',
    '.description', '.content',
  ];
  let best = '';
  for (const sel of candidates) {
    const el = clone.querySelector(sel);
    if (el) {
      const text = el.innerText.trim();
      if (text.length > best.length) best = text;
    }
  }
  if (!best) best = clone.innerText.trim();

  best = best.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

  const MAX = 20000;
  return {
    title: document.title,
    url: location.href,
    text: best.slice(0, MAX),
    truncated: best.length > MAX,
  };
}

async function handleGetJobText(tabId) {
  const [result] = await chrome.scripting.executeScript({
    target: { tabId },
    func: pageExtractionFunc,
  });
  const data = result && result.result;
  if (!data || !data.text || data.text.length < 100) {
    return { ok: false, error: 'Could not find job description text on this page. Try selecting the text manually.' };
  }
  return { ok: true, job: data };
}

function summarizeSelection(selection) {
  if (!selection || !selection.cv) return null;
  return {
    id: selection.cv.id,
    label: selection.cv.label,
    name: selection.cv.name,
    version: selection.cv.version,
    tags: selection.cv.tags,
    mode: selection.mode,
    matchedTags: selection.matchedTags,
    reason: selection.reason,
  };
}

async function handleMatchCv({ job, selectedCvId } = {}) {
  const { profile } = await chrome.storage.local.get('profile');
  const selection = CvPool.selectCvForJob(profile || {}, job || {}, selectedCvId);
  return {
    ok: true,
    selectedCv: summarizeSelection(selection),
    candidates: selection.candidates,
  };
}

async function handleGenerate({ job, style, feedback, currentLetter, selectedCvId }) {
  const { profile, usage } = await chrome.storage.local.get(['profile', 'usage']);
  if (!profile || !profile.apiKey) {
    return { ok: false, error: 'No API key configured. Click the gear icon to set up your profile.' };
  }

  // Soft client-side quota — real enforcement arrives with the SaaS backend.
  const planStatus = Entitlement.usageStatus(profile, usage);
  if (!planStatus.allowed) {
    return {
      ok: false,
      code: 'plan_limit',
      error: `Free plan limit reached (${planStatus.limit} generations/month). Upgrade to Pro for unlimited drafts.`,
      plan: planStatus,
    };
  }

  const messages = buildMessages(profile, job, style, feedback, currentLetter, selectedCvId);
  const result = await openRouterChat(profile, messages, 0.7);
  if (!result.ok) return result;

  const letter = (result.content || '').trim();
  if (!letter) {
    const model = result.model || profile.model || DEFAULT_MODEL;
    return {
      ok: false,
      error: `"${model}" returned an empty response. Try again, or pick a specific model in settings instead of openrouter/free.`,
    };
  }

  const nextUsage = Entitlement.recordGeneration(usage);
  await chrome.storage.local.set({ usage: nextUsage });
  return { ok: true, letter, plan: Entitlement.usageStatus(profile, nextUsage) };
}

// Shared OpenRouter chat call: fetch + timeout + error normalization.
// Returns { ok:true, content, model } or { ok:false, error, code, retryAfter }.
async function openRouterChat(profile, messages, temperature) {
  const body = {
    model: profile.model || DEFAULT_MODEL,
    messages,
    temperature,
  };

  let res;
  try {
    res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${profile.apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://github.com/cover-letter-drafter',
        'X-Title': 'Cover Letter Drafter',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000),
    });
  } catch (err) {
    if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      return {
        ok: false,
        error: 'Request timed out — the model took too long to respond. Try again, or switch to a faster model.',
        code: 408,
        retryAfter: null,
      };
    }
    return {
      ok: false,
      error: `Network error reaching OpenRouter: ${err && err.message ? err.message : err}. Check your connection.`,
      code: null,
      retryAfter: null,
    };
  }

  const data = await res.json().catch(() => ({}));

  if (data.error || !res.ok) {
    return { ok: false, ...openRouterError(res, data.error) };
  }

  const message = data.choices && data.choices[0] ? data.choices[0].message : null;
  const content = extractMessageText(message);
  const model = data.model || null;

  return { ok: true, content, model };
}

// OpenRouter message content can be a string or an array of parts
// ({type:'text',text}, {type:'output_text',text}, or raw strings).
function extractMessageText(message) {
  const content = message ? message.content : null;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        return '';
      })
      .join('');
  }
  return '';
}

// Second LLM pass: find job requirements the candidate can't evidence well.
async function handleAnalyzeGaps({ job, letter, selectedCvId }) {
  const { profile } = await chrome.storage.local.get('profile');
  if (!profile || !profile.apiKey) {
    return { ok: false, error: 'No API key configured.' };
  }

  const ctx = buildContextSections(profile, job, selectedCvId);
  const jobSection = jobSectionFor(job);

  const messages = [
    {
      role: 'system',
      content: 'You are a blunt but constructive career coach. You audit cover letters against job descriptions and candidate profiles. You output ONLY valid JSON.',
    },
    {
      role: 'user',
      content: [
        `Audit this cover letter draft against the job description and the candidate's profile documents.`,
        `Identify areas where the job requires experience, skills, or examples that the candidate has NOT provided, or only provided weak/brief evidence for.`,
        `Judge evidence across ALL candidate context (CV, experience docs, past cover letters) AND the letter itself — an area is only "missing" if nothing in the profile supports it.`,
        `Return ONLY a JSON object, no markdown fences, no commentary:`,
        `{"gaps":[{"area":"short label, e.g. '5+ years Kubernetes'","severity":"missing"|"weak","detail":"one sentence: what's absent or thin"}]}`,
        `severity "missing" = no relevant experience or examples anywhere in the profile.`,
        `severity "weak" = some relevant evidence exists but it is thin, brief, or not demonstrated with a concrete example.`,
        `Max 8 gaps, most important first. If the letter covers everything well, return {"gaps":[]}.`,
        `## Candidate context\n${ctx.join('\n\n') || '(no context provided)'}`,
        jobSection,
        `## Cover letter draft\n${letter}`,
      ].join('\n\n'),
    },
  ];

  const result = await openRouterChat(profile, messages, 0.2);
  if (!result.ok) return result;

  const parsed = parseGapsJson(result.content);
  if (!parsed) {
    return { ok: false, error: 'Could not parse the gap analysis response.' };
  }
  return { ok: true, gaps: parsed };
}

// Second LLM pass (x2): select the best CV variant (or manual override), run
// deterministic 2026 IT best-practice checks, assess fit + manual edit
// recommendations, and generate a tailored Markdown CV when needed.
async function handleAnalyzeCv({ job, selectedCvId }) {
  const { profile } = await chrome.storage.local.get('profile');
  const selection = CvPool.selectCvForJob(profile || {}, job, selectedCvId);
  const cv = selection.cv;
  if (!cv || !cv.text) {
    return { ok: true, skipped: true };
  }
  if (!profile || !profile.apiKey) {
    return { ok: false, error: 'No API key configured.' };
  }

  const deterministic = CvPool.analyzeCvDeterministic(cv.text, job);
  const selectedCv = summarizeSelection(selection);

  const assessmentResult = await openRouterChat(
    profile,
    buildCvAssessmentMessages(profile, job, cv, deterministic),
    0.2
  );
  if (!assessmentResult.ok) return assessmentResult;

  const assessment = parseCvAssessmentJson(assessmentResult.content);
  if (!assessment) {
    return { ok: false, error: 'Could not parse the CV assessment response.' };
  }
  if (!assessment.needsImprovement) {
    return {
      ok: true,
      needsImprovement: false,
      summary: assessment.summary,
      issues: assessment.issues,
      deterministic,
      selectedCv,
    };
  }

  const rewriteResult = await openRouterChat(
    profile,
    buildCvRewriteMessages(profile, job, assessment, cv),
    0.3
  );
  if (!rewriteResult.ok) {
    // Keep the assessment — the rewrite is best-effort on top of it.
    return {
      ok: true,
      needsImprovement: true,
      summary: assessment.summary,
      issues: assessment.issues,
      deterministic,
      selectedCv,
      markdown: null,
      rewriteError: rewriteResult.error,
    };
  }

  let markdown = (rewriteResult.content || '').trim();
  // Strip markdown code fences if the model wrapped the CV in them.
  markdown = markdown.replace(/^```(?:markdown|md)?\s*/i, '').replace(/\s*```$/, '').trim();

  return {
    ok: true,
    needsImprovement: true,
    summary: assessment.summary,
    issues: assessment.issues,
    deterministic,
    selectedCv,
    markdown: markdown || null,
  };
}

function jobSectionFor(job) {
  return job.source === 'pasted'
    ? `## Job description (pasted by user)\nTitle: ${job.title}\n\n${job.text}`
    : `## Job posting (from ${job.url})\nTitle: ${job.title}\n\n${job.text}`;
}

function formatDeterministicSummary(report) {
  if (!report || !Array.isArray(report.checks) || !report.checks.length) return '';
  return report.checks
    .map((c) => `- [${c.status.toUpperCase()}] ${c.label}: ${c.detail}`)
    .join('\n');
}

function buildCvAssessmentMessages(profile, job, cvEntry, deterministicReport) {
  const cv = cvEntry || CvPool.selectCvForJob(profile, job).cv || profile.cv;
  const detReport = deterministicReport || CvPool.analyzeCvDeterministic(cv.text, job);
  const detSummary = formatDeterministicSummary(detReport);
  const fileName = cv.name || 'uploaded file';
  const cvHeading = cv.label && cv.label !== CvPool.defaultLabelFromName(fileName)
    ? `## CV / Resume (${fileName}) — ${cv.label}`
    : `## CV / Resume (${fileName})`;

  return [
    {
      role: 'system',
      content: 'You are a blunt but constructive IT career coach and CV editor. You audit CVs against job descriptions using 2026 IT hiring best practices and give concrete manual edit recommendations. You output ONLY valid JSON.',
    },
    {
      role: 'user',
      content: [
        `Assess whether this CV is well-tailored to the job description and meets 2026 IT resume best practices.`,
        `Evaluate against these criteria:`,
        `1. Role relevance & foregrounding: key requirements, skills, and domain keywords are prominent rather than buried under unrelated noise.`,
        `2. Evidence over keywords: achievement bullets follow action + scope + measurable outcome (metrics/scale/latency/reliability) and demonstrate production ownership that AI cannot fake.`,
        `3. Specific 3-4 line summary: opens with concrete capabilities for this specialisation, avoiding generic fluff ("results-driven", "team player").`,
        `4. ATS & length discipline: standard headings ("Summary", "Experience", "Skills", "Education"), single-column structure, 1 page (<10 yrs) or max 2 pages (senior).`,
        `needsImprovement should be true when the user should manually edit/reorder/trim/strengthen their CV PDF for this role or specialisation.`,
        `Return ONLY a JSON object, no markdown fences, no commentary:`,
        `{"needsImprovement":bool,"summary":"one or two sentence verdict","issues":[{"area":"short label","priority":"high"|"medium"|"low","detail":"what is wrong","suggestion":"concrete manual edit to make in the CV PDF"}]}`,
        `Max 6 issues, highest impact first. Never invent facts — if metrics are missing, tell the user what real number/outcome to add.`,
        detSummary ? `## Automated 2026 pre-checks\n${detSummary}` : null,
        `${cvHeading}\n${cv.text}`,
        jobSectionFor(job),
      ].filter(Boolean).join('\n\n'),
    },
  ];
}

function buildCvRewriteMessages(profile, job, assessment, cvEntry) {
  const cv = cvEntry || CvPool.selectCvForJob(profile, job).cv || profile.cv;
  const notes = [
    assessment.summary ? `Verdict: ${assessment.summary}` : null,
    ...(assessment.issues || []).map((i) => `- ${i.area}: ${i.detail}${i.suggestion ? ` (Fix: ${i.suggestion})` : ''}`),
  ].filter(Boolean).join('\n');

  return [
    {
      role: 'system',
      content: 'You are an expert CV editor. You rewrite CVs as truthful, focused Markdown documents tailored to a specific job. You NEVER fabricate facts.',
    },
    {
      role: 'user',
      content: [
        `Rewrite the following CV as a tailored Markdown CV for this job description.`,
        `STRICT RULES — never break these:`,
        `- Use ONLY facts already present in the CV: reorder sections, select the most relevant experience, rephrase, and emphasise. NEVER invent experience, employers, dates, degrees, skills, projects, or metrics.`,
        `- Mirror the job's keywords and phrasing ONLY where the CV already supports them truthfully.`,
        `- Preserve the candidate's name, contact details, and education basics exactly.`,
        `- If a job requirement is not supported by the CV, leave it out — do not fabricate to cover it.`,
        `- Use standard ATS headings (Summary, Experience, Skills, Education) and target 1–2 pages with strong action-oriented bullets.`,
        `Output ONLY the Markdown CV — no preamble, no commentary, no code fences.`,
        jobSectionFor(job),
        `## Assessment notes (what to fix)\n${notes || '(none)'}`,
        `## Original CV\n${cv.text}`,
      ].join('\n\n'),
    },
  ];
}

function parseCvAssessmentJson(content) {
  if (!content) return null;
  let text = content.trim();
  // Strip markdown code fences if the model added them.
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    const obj = JSON.parse(text);
    if (!obj || typeof obj !== 'object') return null;
    const issues = Array.isArray(obj.issues) ? obj.issues : [];
    return {
      needsImprovement: obj.needsImprovement === true,
      summary: typeof obj.summary === 'string' ? obj.summary : '',
      issues: issues
        .filter((i) => i && typeof i.area === 'string')
        .slice(0, 6)
        .map((i) => {
          const out = {
            area: i.area,
            detail: typeof i.detail === 'string' ? i.detail : '',
          };
          if (i.priority === 'high' || i.priority === 'medium' || i.priority === 'low') {
            out.priority = i.priority;
          }
          if (typeof i.suggestion === 'string' && i.suggestion.trim()) {
            out.suggestion = i.suggestion.trim();
          }
          return out;
        }),
    };
  } catch (_) {
    return null;
  }
}

function parseGapsJson(content) {
  if (!content) return null;
  let text = content.trim();
  // Strip markdown code fences if the model added them.
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    const obj = JSON.parse(text);
    const gaps = Array.isArray(obj.gaps) ? obj.gaps : [];
    return gaps
      .filter((g) => g && typeof g.area === 'string')
      .slice(0, 8)
      .map((g) => ({
        area: g.area,
        severity: g.severity === 'missing' ? 'missing' : 'weak',
        detail: typeof g.detail === 'string' ? g.detail : '',
      }));
  } catch (_) {
    return null;
  }
}

function openRouterError(res, err) {
  const code = (err && err.code) || res.status || null;
  const retryAfterHeader = res.headers && res.headers.get ? res.headers.get('Retry-After') : null;
  const retryAfter = retryAfterHeader !== null ? Number(retryAfterHeader) : null;

  let message;
  if (err && err.message) {
    message = err.message;
  } else {
    message = `HTTP ${code || 'unknown'}`;
  }

  if (code === 401) {
    message = 'Invalid API key. Check your key in the profile settings.';
  } else if (code === 402) {
    message = 'Insufficient credits, or the free daily request cap was reached.';
  } else if (code === 429) {
    message = retryAfter !== null && !Number.isNaN(retryAfter)
      ? `Rate limited. Try again in ~${retryAfter} s.`
      : 'Rate limited. Try again in a moment.';
  } else if (code === 503) {
    message = 'The chosen model is currently unavailable. Try the model "openrouter/free" which auto-selects an available model.';
  }

  return { error: message, code, retryAfter: retryAfter !== null && !Number.isNaN(retryAfter) ? retryAfter : null };
}

async function handleGetQuota() {
  const { profile } = await chrome.storage.local.get('profile');
  if (!profile || !profile.apiKey) {
    return { ok: false, error: 'No API key configured. Click the gear icon to set up your profile.' };
  }

  const res = await fetch('https://openrouter.ai/api/v1/key', {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${profile.apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://github.com/cover-letter-drafter',
      'X-Title': 'Cover Letter Drafter',
    },
    signal: AbortSignal.timeout(15000),
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok || data.error) {
    return { ok: false, ...openRouterError(res, data.error) };
  }

  const d = data.data || data;
  const quota = {};
  if (d.limit !== undefined) quota.limit = d.limit;
  if (d.limit_remaining !== undefined) quota.limit_remaining = d.limit_remaining;
  if (d.usage !== undefined) quota.usage = d.usage;
  if (d.is_free_tier !== undefined) quota.is_free_tier = d.is_free_tier;
  if (d.free_model_daily_requests !== undefined) quota.free_model_daily_requests = d.free_model_daily_requests;
  if (!Object.keys(quota).length) quota.raw = d;
  return { ok: true, quota };
}

function buildContextSections(profile, job, selectedCvId) {
  const ctx = [];
  const selection = CvPool.selectCvForJob(profile, job, selectedCvId);
  const cv = selection.cv;
  if (cv && cv.text) {
    const tagInfo = cv.tags && cv.tags.length ? ` [${cv.tags.join(', ')}]` : '';
    ctx.push(`## CV / Resume (${cv.name || 'uploaded file'}${tagInfo})\n${cv.text}`);
  }
  if (Array.isArray(profile.docs) && profile.docs.length) {
    const docs = profile.docs
      .map((d) => `### ${d.name}\n${d.text}`)
      .join('\n\n');
    ctx.push(`## Experience, projects & examples of work\n${docs}`);
  }
  if (Array.isArray(profile.letters) && profile.letters.length) {
    const letters = profile.letters
      .map((d) => `### ${d.name}\n${d.text}`)
      .join('\n\n');
    ctx.push(`## Past cover letters (writing-style examples)\n${letters}`);
  }
  if (profile.personalization) {
    ctx.push(`## Personalisation notes\n${profile.personalization}`);
  }
  return ctx;
}

function buildMessages(profile, job, style, feedback, currentLetter, selectedCvId) {
  const ctx = buildContextSections(profile, job, selectedCvId);

  const userContent = [
    `Write a cover letter for the following job posting. ` +
    `Use ONLY facts present in the candidate context — never invent experience, metrics, or credentials. ` +
    `Tailor the letter to the specific role: mirror its language, address its requirements, and pick the most relevant experience/projects. ` +
    `Keep it to 3-4 short paragraphs (under ~350 words), professional but warm, first person. ` +
    `If past cover letters are provided, use them only as style and structure references — never copy their wording or reuse their content. ` +
    `Do not include a date, a subject line, or placeholders like [Your Name]. ` +
    `Output ONLY the cover letter text — no preamble, no commentary, no markdown headers.`,
    style ? `## Style preferences\n${style}` : null,
    `## Candidate context\n${ctx.join('\n\n') || '(no context provided)'}`,
    job.source === 'pasted'
      ? `## Job description (pasted by user)\nTitle: ${job.title}\n\n${job.text}`
      : `## Job posting (from ${job.url})\nTitle: ${job.title}\n\n${job.text}`,
  ];

  if (currentLetter && feedback) {
    userContent.push(
      `## Previous draft\n${currentLetter}\n\n` +
      `## Revision request\n${feedback}\n\n` +
      `Rewrite the cover letter incorporating this feedback. Output ONLY the revised letter.`
    );
  } else if (feedback) {
    userContent.push(`## Additional instructions\n${feedback}`);
  }

  return [
    {
      role: 'system',
      content: 'You are an expert career coach and ghostwriter. You write concise, compelling, truthful cover letters.',
    },
    { role: 'user', content: userContent.filter(Boolean).join('\n\n') },
  ];
}

// Exported for Node-based unit tests; undefined in the extension context.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    DEFAULT_MODEL,
    buildContextSections,
    buildMessages,
    parseGapsJson,
    openRouterError,
    extractMessageText,
    openRouterChat,
    handleMatchCv,
    handleGenerate,
    handleAnalyzeGaps,
    handleAnalyzeCv,
    buildCvAssessmentMessages,
    buildCvRewriteMessages,
    parseCvAssessmentJson,
    jobSectionFor,
  };
}
