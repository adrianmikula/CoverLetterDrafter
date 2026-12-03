# Agent Instructions — CoverLetterDrafter

Chrome MV3 extension (vanilla JS, no build step) that drafts tailored cover
letters from the job posting on the current tab via OpenRouter.

## Project layout

- `manifest.json` — MV3 manifest (`storage`, `unlimitedStorage`, `activeTab`,
  `scripting`; OpenRouter host permission)
- `popup.html` / `popup.css` / `popup.js` — setup form (API key, model, CV
  upload, experience context) + draft/refine UI
- `background.js` — service worker: page-text extraction via
  `chrome.scripting.executeScript`, OpenRouter API calls, prompt construction
- `vendor/` — bundled `pdfjs-dist` legacy ESM build for local PDF CV parsing
- `README.md` — install & usage notes

## Coding agents: required skills

Before designing, refactoring, or auditing non-trivial changes in this repo,
consult the following skills from the **AgentSkills** collection. They are
Claude/agent skills (`SKILL.md` files) checked out locally at
`/home/adrian/Source/AgentSkills-main/` — if that repo is not present on the
machine, fetch the equivalent file from GitHub
(`https://github.com/adrianmikula/AgentSkills`, branch `main`) using the raw
URL pattern:

```
https://raw.githubusercontent.com/adrianmikula/AgentSkills/main/<path>
```

| Skill | Local path | GitHub path | When to use |
|---|---|---|---|
| agent-orchestrator | `.agents/skills/agent-orchestrator/SKILL.md` | same | Delegating work to subagents, managing multi-step or parallel tasks, resource/cost-aware orchestration |
| code-conventions-aligner | `code-conventions-aligner/Skill.md` (note: capital-S `Skill.md`, top-level dir, not under `.agents/skills/`) | same | Applying/enforcing shared naming, error-handling, config, git, and doc conventions across projects |
| optimise-agentic-coding | `.agents/skills/optimise-agentic-coding/SKILL.md` | same | Making the repo faster/safer for AI-assisted coding: lint/test velocity, command catalogue, agent workflows, env-var docs |
| upstream-reference | `.agents/skills/upstream-reference/SKILL.md` | same | Before designing or auditing critical logic (e.g. the LLM prompt/request flow, message passing between popup ↔ service worker ↔ page) — align with proven upstream patterns instead of inventing |

Note: the skill is named `code-conventions-aligner` (there is no
`codebase-conventions-aligner`).

### How to apply them

1. Read the relevant `SKILL.md` fully before starting the task it covers.
2. Follow its instructions literally; where it references sibling files
   (e.g. `resources/`), resolve them relative to the skill directory using
   whichever source (local checkout or GitHub raw) you used.
3. For `agent-orchestrator`: prefer delegating independent subtasks to
   background subagents and optimize for cost (free models) over speed.
4. For `upstream-reference`: when touching the OpenRouter integration or the
   extension messaging flow, check mature upstream implementations
   (e.g. official `chrome-extensions` samples, OpenRouter API docs/examples)
   and align contracts rather than guessing.

## Conventions for this repo

- Plain MV3 JavaScript — no framework, no bundler, no transpile step. Keep it
  that way unless the user asks otherwise.
- The extraction function passed to `chrome.scripting.executeScript` must stay
  fully self-contained (no closure references — Chrome serializes it).
- Never commit API keys or user profile data. Profile lives in
  `chrome.storage.local` at runtime only.
- Keep `vendor/` binaries in sync with `package.json`'s `pdfjs-dist` version.
