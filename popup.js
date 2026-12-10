const $ = (id) => document.getElementById(id);

const els = {
  setupView: $('setup-view'),
  draftView: $('draft-view'),
  apiKey: $('api-key'),
  model: $('model'),
  cvFile: $('cv-file'),
  cvStatus: $('cv-status'),
  docsFile: $('docs-file'),
  docsList: $('docs-list'),
  lettersFile: $('letters-file'),
  lettersList: $('letters-list'),
  personalization: $('personalization'),
  saveBtn: $('save-profile'),
  saveStatus: $('save-status'),
  editProfile: $('edit-profile'),
  pageInfo: $('page-info'),
  quotaInfo: $('quota-info'),
  pasteJob: $('paste-job'),
  output: $('draft-output'),
  error: $('draft-error'),
  spinner: $('spinner'),
  gapAnalysis: $('gap-analysis'),
  gapList: $('gap-list'),
  cvFit: $('cv-fit'),
  cvFitVerdict: $('cv-fit-verdict'),
  cvFitIssues: $('cv-fit-issues'),
  cvFitResult: $('cv-fit-result'),
  cvFitMarkdown: $('cv-fit-markdown'),
  cvFitCopyBtn: $('cv-fit-copy'),
  cvFitDownloadBtn: $('cv-fit-download'),
  feedbackWrap: $('feedback-wrap'),
  feedback: $('feedback'),
  style: $('style'),
  clearBtn: $('clear-btn'),
  generateBtn: $('generate-btn'),
  copyBtn: $('copy-btn'),
  downloadBtn: $('download-btn'),
  historyBtn: $('history-btn'),
  historyPanel: $('history-panel'),
  historyList: $('history-list'),
  historyClose: $('history-close'),
};

let cvData = null;        // { kind: 'text', name, text }
let docsList = [];        // [{ name, text }] — experience/projects/examples
let lettersList = [];     // [{ name, text }] — past cover letters (style examples)
let currentLetter = '';
let lastJob = null;
let restoredJob = null;  // job loaded from history — reused by generate() until Clear
let cvMarkdown = '';   // tailored Markdown CV recommended by CV-fit analysis
let currentStyle = '';   // tone/style preference (lives in setup view)
let pdfjsLib = null;

const HISTORY_KEY = 'history';
const HISTORY_LIMIT = 50;

async function getPdfjs() {
  if (!pdfjsLib) {
    pdfjsLib = await import(chrome.runtime.getURL('vendor/pdf.min.mjs'));
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      chrome.runtime.getURL('vendor/pdf.worker.min.mjs');
  }
  return pdfjsLib;
}

async function extractPdfText(dataUrl) {
  const lib = await getPdfjs();
  const binary = atob(dataUrl.split(',')[1]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const pdf = await lib.getDocument({ data: bytes }).promise;
  const pages = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    pages.push(content.items.map((it) => it.str).join(' '));
  }
  return pages.join('\n\n');
}

const MAX_FILE_CHARS = 12000;

// Read a .pdf/.txt/.md file and return its text content.
async function fileToText(file) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

  let text;
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    text = await extractPdfText(dataUrl);
  } else {
    text = atob(dataUrl.split(',')[1] || '');
  }
  text = (text || '').trim();
  if (!text) throw new Error('No text could be extracted (scanned PDF?)');
  return text.slice(0, MAX_FILE_CHARS);
}

init();

async function init() {
  const { profile } = await chrome.storage.local.get('profile');
  if (!profile || !profile.apiKey) {
    showSetup(profile || {});
  } else {
    showDraft(profile);
  }
}

function showSetup(profile = {}) {
  els.setupView.classList.remove('hidden');
  els.draftView.classList.add('hidden');
  els.apiKey.value = profile.apiKey || '';
  els.model.value = profile.model || '';
  els.personalization.value = profile.personalization || profile.extras || '';
  els.style.value = profile.style || '';
  cvData = profile.cv || null;
  docsList = Array.isArray(profile.docs) ? profile.docs : [];
  lettersList = Array.isArray(profile.letters) ? profile.letters : [];
  updateCvStatus();
  renderFileList(els.docsList, docsList);
  renderFileList(els.lettersList, lettersList);
}

function showDraft(profile) {
  els.setupView.classList.add('hidden');
  els.draftView.classList.remove('hidden');
  currentStyle = profile.style || '';
  resetDraftState();
  refreshQuota();
}

function resetDraftState() {
  currentLetter = '';
  lastJob = null;
  restoredJob = null;
  els.output.textContent = '';
  els.output.classList.add('hidden');
  els.error.textContent = '';
  els.error.classList.add('hidden');
  els.spinner.classList.add('hidden');
  els.feedback.value = '';
  els.feedbackWrap.classList.add('hidden');
  els.gapAnalysis.classList.add('hidden');
  els.gapList.innerHTML = '';
  els.cvFit.classList.add('hidden');
  els.cvFitVerdict.textContent = '';
  els.cvFitIssues.innerHTML = '';
  els.cvFitResult.classList.add('hidden');
  els.cvFitMarkdown.value = '';
  cvMarkdown = '';
  els.pasteJob.value = '';
  els.copyBtn.classList.add('hidden');
  els.downloadBtn.classList.add('hidden');
  els.generateBtn.textContent = 'Draft cover letter';
  els.generateBtn.disabled = false;
  els.pageInfo.textContent = 'Ready.';
}

async function refreshQuota() {
  try {
    const resp = await chrome.runtime.sendMessage({ type: 'getQuota' });
    if (!resp || !resp.ok || !resp.quota) { els.quotaInfo.textContent = ''; return; }
    const q = resp.quota;
    const fmdr = q.free_model_daily_requests;
    let text = '';
    if (fmdr && typeof fmdr === 'object') {
      const remaining = fmdr.remaining ?? fmdr.remaining_requests ?? fmdr.limit_remaining;
      const limit = fmdr.limit ?? fmdr.daily_limit;
      if (remaining !== undefined && limit !== undefined) {
        text = `Free requests left today: ${remaining}/${limit}`;
      } else if (remaining !== undefined) {
        text = `Free requests left today: ${remaining}`;
      }
    }
    if (!text && q.limit_remaining !== undefined) {
      text = `Credits remaining: ${q.limit_remaining}${q.limit !== undefined ? ` / ${q.limit}` : ''}`;
    }
    els.quotaInfo.textContent = text;
  } catch (_) {
    // Quota display is best-effort — stay silent on failure.
  }
}

// ---------- Setup ----------

els.cvFile.addEventListener('change', async () => {
  const file = els.cvFile.files[0];
  if (!file) { cvData = null; updateCvStatus(); return; }

  els.cvStatus.textContent = `Reading ${file.name}…`;
  try {
    const text = await fileToText(file);
    cvData = { kind: 'text', name: file.name, text };
  } catch (err) {
    cvData = null;
    els.cvStatus.textContent = `Error: ${err.message || err}`;
    els.cvStatus.style.color = '#dc2626';
    return;
  }
  els.cvStatus.style.color = '';
  updateCvStatus();
});

function updateCvStatus() {
  els.cvStatus.textContent = cvData
    ? `${cvData.name} — ${Math.round(cvData.text.length / 1024)} KB of text extracted`
    : 'No file selected.';
}

// ---------- Multi-file lists (experience docs / past cover letters) ----------

function renderFileList(container, list) {
  container.innerHTML = '';
  list.forEach((item, i) => {
    const row = document.createElement('div');
    row.className = 'file-item';
    const label = document.createElement('span');
    label.textContent = `${item.name} — ${Math.round(item.text.length / 1024)} KB`;
    const remove = document.createElement('button');
    remove.className = 'link file-remove';
    remove.textContent = '✕';
    remove.title = 'Remove';
    remove.addEventListener('click', () => {
      list.splice(i, 1);
      renderFileList(container, list);
    });
    row.append(label, remove);
    container.appendChild(row);
  });
}

async function ingestFiles(input, list, container) {
  const errors = [];
  for (const file of input.files) {
    try {
      const text = await fileToText(file);
      list.push({ name: file.name, text });
    } catch (err) {
      errors.push(`${file.name}: ${err.message || err}`);
    }
  }
  input.value = '';  // allow re-selecting the same file later
  renderFileList(container, list);
  for (const msg of errors) {
    const row = document.createElement('div');
    row.className = 'file-item error';
    row.textContent = msg;
    container.appendChild(row);
  }
}

els.docsFile.addEventListener('change', () =>
  ingestFiles(els.docsFile, docsList, els.docsList));
els.lettersFile.addEventListener('change', () =>
  ingestFiles(els.lettersFile, lettersList, els.lettersList));

els.saveBtn.addEventListener('click', async () => {
  const apiKey = els.apiKey.value.trim();
  if (!apiKey) {
    els.saveStatus.textContent = 'API key is required.';
    els.saveStatus.style.color = '#dc2626';
    return;
  }

  const profile = {
    apiKey,
    model: els.model.value.trim() || 'openrouter/free',
    cv: cvData,
    docs: docsList,
    letters: lettersList,
    personalization: els.personalization.value.trim(),
    style: els.style.value.trim(),
  };

  await chrome.storage.local.set({ profile });
  els.saveStatus.textContent = 'Saved.';
  els.saveStatus.style.color = '#16a34a';
  setTimeout(() => showDraft(profile), 400);
});

els.editProfile.addEventListener('click', async () => {
  const { profile } = await chrome.storage.local.get('profile');
  showSetup(profile || {});
});

// ---------- Draft ----------

els.generateBtn.addEventListener('click', async () => {
  await generate();
});

els.copyBtn.addEventListener('click', () => {
  navigator.clipboard.writeText(currentLetter).then(() => {
    els.copyBtn.textContent = 'Copied!';
    setTimeout(() => { els.copyBtn.textContent = 'Copy'; }, 1500);
  });
});

els.downloadBtn.addEventListener('click', () => {
  const blob = new Blob([currentLetter], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'cover-letter.txt';
  a.click();
  URL.revokeObjectURL(url);
});

els.clearBtn.addEventListener('click', resetDraftState);

// ---------- Generation history ----------

els.historyBtn.addEventListener('click', async () => {
  els.historyPanel.classList.toggle('hidden');
  if (!els.historyPanel.classList.contains('hidden')) {
    await renderHistory();
  }
});
els.historyClose.addEventListener('click', () => {
  els.historyPanel.classList.add('hidden');
});

// One entry per job: key = job URL + normalized title.
function historyKey(job) {
  const title = (job.title || '').replace(/\s+/g, ' ').trim().toLowerCase();
  return `${job.url || ''}|${title}`;
}

async function loadHistory() {
  const data = await chrome.storage.local.get(HISTORY_KEY);
  return Array.isArray(data[HISTORY_KEY]) ? data[HISTORY_KEY] : [];
}

// Upsert the current generation under its job key and cap the list.
// Pass { letter, cv } to update only those fields; omit to just touch updatedAt.
async function saveHistoryEntry({ letter, cv } = {}) {
  if (!lastJob) return;
  const history = await loadHistory();
  const key = historyKey(lastJob);
  const now = Date.now();
  let entry = history.find((e) => e.key === key);
  if (!entry) {
    entry = {
      key,
      title: lastJob.title,
      url: lastJob.url,
      createdAt: now,
      job: {
        title: lastJob.title,
        url: lastJob.url,
        text: lastJob.text,
        truncated: lastJob.truncated,
        source: lastJob.source,
      },
    };
    history.push(entry);
  }
  entry.updatedAt = now;
  if (letter !== undefined) entry.letter = letter;
  if (cv !== undefined) entry.cv = cv;
  history.sort((a, b) => b.updatedAt - a.updatedAt);
  const trimmed = history.slice(0, HISTORY_LIMIT);
  await chrome.storage.local.set({ [HISTORY_KEY]: trimmed });
}

function formatHistoryDate(ts) {
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    });
  } catch (_) {
    return '';
  }
}

async function renderHistory() {
  els.historyList.innerHTML = '';
  const history = await loadHistory();
  if (!history.length) {
    const empty = document.createElement('div');
    empty.className = 'history-empty';
    empty.textContent = 'No saved generations yet — draft a letter first.';
    els.historyList.appendChild(empty);
    return;
  }
  for (const entry of history) {
    const btn = document.createElement('button');
    btn.className = 'history-item';
    btn.type = 'button';

    const main = document.createElement('span');
    main.className = 'history-item-main';
    const title = document.createElement('span');
    title.className = 'history-item-title';
    title.textContent = entry.title || entry.url || 'Untitled job';
    const meta = document.createElement('span');
    meta.className = 'history-item-meta';
    meta.textContent = formatHistoryDate(entry.updatedAt || entry.createdAt);
    main.append(title, meta);

    const badges = document.createElement('span');
    badges.className = 'history-item-badges';
    if (entry.letter) {
      const b = document.createElement('span');
      b.className = 'history-badge';
      b.textContent = 'letter';
      badges.appendChild(b);
    }
    if (entry.cv) {
      const b = document.createElement('span');
      b.className = 'history-badge';
      b.textContent = 'CV';
      badges.appendChild(b);
    }

    btn.append(main, badges);
    btn.addEventListener('click', () => restoreHistoryEntry(entry));
    els.historyList.appendChild(btn);
  }
}

function restoreHistoryEntry(entry) {
  // Restore the job description so Regenerate / analyses keep working.
  // restoredJob makes generate() reuse this job (same history key) instead
  // of re-extracting whatever tab happens to be active.
  restoredJob = entry.job ? { ...entry.job } : null;
  lastJob = restoredJob ? { ...restoredJob } : null;

  currentLetter = entry.letter || '';
  els.output.textContent = currentLetter;
  els.output.classList.toggle('hidden', !currentLetter);
  els.copyBtn.classList.toggle('hidden', !currentLetter);
  els.downloadBtn.classList.toggle('hidden', !currentLetter);
  els.generateBtn.textContent = currentLetter ? 'Regenerate' : 'Draft cover letter';
  els.generateBtn.disabled = false;
  els.pageInfo.textContent = lastJob
    ? `Loaded: ${String(lastJob.title || '').slice(0, 80)}`
    : 'Loaded from history.';
  els.error.textContent = '';
  els.error.classList.add('hidden');
  els.feedback.value = '';
  els.feedbackWrap.classList.toggle('hidden', !currentLetter);

  // Restore the tailored CV markdown if one was saved.
  cvMarkdown = entry.cv || '';
  els.cvFitMarkdown.value = cvMarkdown;
  els.cvFitResult.classList.toggle('hidden', !cvMarkdown);
  els.cvFit.classList.toggle('hidden', !cvMarkdown);
  els.cvFitVerdict.textContent = '';
  els.cvFitIssues.innerHTML = '';

  // Gap analysis is not persisted — clear it.
  els.gapAnalysis.classList.add('hidden');
  els.gapList.innerHTML = '';

  els.historyPanel.classList.add('hidden');
}

// Persist tone/style preference whenever it changes.
els.style.addEventListener('change', async () => {
  currentStyle = els.style.value.trim();
  const { profile } = await chrome.storage.local.get('profile');
  if (profile) {
    profile.style = currentStyle;
    await chrome.storage.local.set({ profile });
  }
});

async function generate() {
  clearError();
  els.generateBtn.disabled = true;
  els.generateBtn.textContent = 'Working…';
  els.spinner.classList.remove('hidden');

  try {
    // 1. Grab job description — from the pasted textarea if provided,
    //    otherwise extract it from the active tab.
    els.pageInfo.textContent = 'Reading page…';
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const pasted = els.pasteJob.value.trim();

    if (pasted) {
      restoredJob = null;  // pasting a new job overrides any restored history entry
      lastJob = {
        title: pasted.replace(/\s+/g, ' ').slice(0, 80) || 'Pasted job description',
        url: (tab && tab.url) || 'pasted',
        text: pasted.slice(0, 20000),
        truncated: pasted.length > 20000,
        source: 'pasted',
      };
      els.pageInfo.textContent = 'Using pasted job description — generating…';
    } else if (restoredJob) {
      // Reuse the job loaded from history so regenerating updates the same entry.
      lastJob = restoredJob;
      els.pageInfo.textContent = 'Using job from history — generating…';
    } else {
      if (!tab) throw new Error('No active tab found.');
      const jobResp = await withTimeout(
        chrome.runtime.sendMessage({ type: 'getJobText', tabId: tab.id }),
        30000,
        'Timed out extracting the job description from the page.'
      );
      if (!jobResp || !jobResp.ok) throw new Error((jobResp && jobResp.error) || 'Could not extract job description.');

      lastJob = jobResp.job;
      els.pageInfo.textContent =
        `Page: ${lastJob.title.slice(0, 80)}${lastJob.truncated ? ' (truncated)' : ''} — generating…`;
    }

    // 2. Generate / revise.
    const genResp = await withTimeout(
      chrome.runtime.sendMessage({
        type: 'generateCoverLetter',
        job: lastJob,
        style: currentStyle || undefined,
        feedback: els.feedback.value.trim() || undefined,
        currentLetter: currentLetter || undefined,
      }),
      150000,
      'Timed out waiting for the extension service worker. Try again.'
    );
    if (!genResp || !genResp.ok) {
      const err = new Error((genResp && genResp.error) || 'Unknown error — no response from the service worker.');
      err.retryAfter = genResp && genResp.retryAfter;
      throw err;
    }

    currentLetter = genResp.letter;
    els.output.textContent = currentLetter;
    els.output.classList.remove('hidden');
    els.feedbackWrap.classList.remove('hidden');
    els.copyBtn.classList.remove('hidden');
    els.downloadBtn.classList.remove('hidden');
    els.generateBtn.textContent = 'Regenerate';
    els.pageInfo.textContent = lastJob.source === 'pasted'
      ? 'Using pasted job description'
      : `Page: ${lastJob.title.slice(0, 80)}`;

    // Persist the generation to history (one entry per job).
    saveHistoryEntry({ letter: currentLetter }).catch(() => {});

    // 3. Second LLM passes — gap analysis + CV fit (non-blocking for the letter itself).
    runGapAnalysis();
    runCvFit();
  } catch (err) {
    const retry = err.retryAfter ? ` (retry in ~${err.retryAfter}s)` : '';
    showError((err.message || String(err)) + retry);
    els.pageInfo.textContent = 'Ready.';
    els.generateBtn.textContent = currentLetter ? 'Regenerate' : 'Draft cover letter';
  } finally {
    els.spinner.classList.add('hidden');
    els.generateBtn.disabled = false;
  }
}

async function runGapAnalysis() {
  els.gapList.innerHTML = '';
  const pending = document.createElement('li');
  pending.className = 'gap-item';
  pending.innerHTML = '<span class="gap-spinner"></span><span class="gap-detail">Analyzing gaps…</span>';
  els.gapList.appendChild(pending);
  els.gapAnalysis.classList.remove('hidden');

  try {
    const resp = await withTimeout(
      chrome.runtime.sendMessage({ type: 'analyzeGaps', job: lastJob, letter: currentLetter }),
      150000,
      'Timed out waiting for gap analysis.'
    );
    if (!resp || !resp.ok || !Array.isArray(resp.gaps)) {
      els.gapAnalysis.classList.add('hidden');
      return;
    }
    els.gapList.innerHTML = '';
    renderGaps(resp.gaps);
  } catch (_) {
    // Gap analysis is best-effort — hide on failure.
    els.gapAnalysis.classList.add('hidden');
  }
}

function renderGaps(gaps) {
  if (!gaps.length) {
    const li = document.createElement('li');
    li.className = 'gap-item';
    li.innerHTML = '<span class="gap-dot" style="background:#16a34a"></span><span>No obvious gaps found.</span>';
    els.gapList.appendChild(li);
  } else {
    for (const g of gaps) {
      const li = document.createElement('li');
      li.className = 'gap-item';
      const dot = document.createElement('span');
      dot.className = `gap-dot ${g.severity === 'missing' ? 'red' : 'yellow'}`;
      const text = document.createElement('span');
      const area = document.createElement('span');
      area.className = 'gap-area';
      area.textContent = g.area;
      text.appendChild(area);
      if (g.detail) {
        const detail = document.createElement('span');
        detail.className = 'gap-detail';
        detail.textContent = ` — ${g.detail}`;
        text.appendChild(detail);
      }
      li.append(dot, text);
      els.gapList.appendChild(li);
    }
  }
  els.gapAnalysis.classList.remove('hidden');
}

async function runCvFit() {
  els.cvFitVerdict.textContent = '';
  els.cvFitIssues.innerHTML = '';
  els.cvFitResult.classList.add('hidden');
  els.cvFitMarkdown.value = '';
  cvMarkdown = '';

  try {
    const resp = await withTimeout(
      chrome.runtime.sendMessage({ type: 'analyzeCv', job: lastJob }),
      240000,
      'Timed out waiting for CV fit analysis.'
    );
    if (!resp || !resp.ok || resp.skipped) {
      els.cvFit.classList.add('hidden');
      return;
    }
    renderCvFit(resp);
  } catch (_) {
    // CV fit analysis is best-effort — hide on failure.
    els.cvFit.classList.add('hidden');
  }
}

function renderCvFit(resp) {
  els.cvFitVerdict.textContent = resp.summary || (resp.needsImprovement
    ? 'Your CV could be better focused on this job.'
    : 'Your CV looks well-focused on this job.');

  if (Array.isArray(resp.issues) && resp.issues.length) {
    for (const issue of resp.issues) {
      const li = document.createElement('li');
      li.className = 'cv-fit-issue';
      const area = document.createElement('span');
      area.className = 'cv-fit-area';
      area.textContent = issue.area;
      li.appendChild(area);
      if (issue.detail) {
        const detail = document.createElement('span');
        detail.className = 'cv-fit-detail';
        detail.textContent = ` — ${issue.detail}`;
        li.appendChild(detail);
      }
      els.cvFitIssues.appendChild(li);
    }
  }

  if (resp.needsImprovement && resp.markdown) {
    cvMarkdown = resp.markdown;
    els.cvFitMarkdown.value = cvMarkdown;
    els.cvFitResult.classList.remove('hidden');
    // Persist the tailored CV alongside the letter in history.
    saveHistoryEntry({ cv: cvMarkdown }).catch(() => {});
  }
  els.cvFit.classList.remove('hidden');
}

els.cvFitCopyBtn.addEventListener('click', () => {
  navigator.clipboard.writeText(cvMarkdown).then(() => {
    els.cvFitCopyBtn.textContent = 'Copied!';
    setTimeout(() => { els.cvFitCopyBtn.textContent = 'Copy'; }, 1500);
  });
});

els.cvFitDownloadBtn.addEventListener('click', () => {
  const blob = new Blob([cvMarkdown], { type: 'text/markdown' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'cv-tailored.md';
  a.click();
  URL.revokeObjectURL(url);
});

function withTimeout(promise, ms, message) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => {
      const err = new Error(message);
      err.timedOut = true;
      reject(err);
    }, ms)),
  ]);
}

function showError(msg) {
  els.error.textContent = msg;
  els.error.classList.remove('hidden');
}

function clearError() {
  els.error.textContent = '';
  els.error.classList.add('hidden');
}
