const DEFAULT_MODEL = 'openrouter/free';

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
  if (msg.type === 'generateCoverLetter') {
    handleGenerate(msg).then(sendResponse).catch((err) => {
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

async function handleGenerate({ job, style, feedback, currentLetter }) {
  const { profile } = await chrome.storage.local.get('profile');
  if (!profile || !profile.apiKey) {
    return { ok: false, error: 'No API key configured. Click the gear icon to set up your profile.' };
  }

  const messages = buildMessages(profile, job, style, feedback, currentLetter);

  const body = {
    model: profile.model || DEFAULT_MODEL,
    messages,
    temperature: 0.7,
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

  const letter = data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content
    : '';

  if (!letter.trim()) {
    return { ok: false, error: 'Model returned an empty response. Try a different model.' };
  }

  return { ok: true, letter: letter.trim() };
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

function buildMessages(profile, job, style, feedback, currentLetter) {
  const ctx = [];
  if (profile.cv && profile.cv.text) {
    ctx.push(`## CV / Resume (${profile.cv.name || 'uploaded file'})\n${profile.cv.text}`);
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
