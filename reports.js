// reports.js — in-game bug reports with credit rewards.
// Reports land in GitHub Issues on the game repo (label `bug-report`).
// The maintainer labels an issue `bug-confirmed` (pays REWARD_CONFIRMED CR)
// or `bug-fixed` (pays REWARD_FIXED CR, supersedes confirmed). The reporter's
// game polls the labeled issues, matches the Report ID embedded in the body
// and pays the difference automatically — once per report.
//
// Two submit modes:
//  - With REPORT_TOKEN (a token with ONLY public-repo rights) the game files
//    the issue directly via the API.
//  - Without a token the form opens GitHub's prefilled "new issue" page in a
//    new tab (the player submits it while logged into GitHub). Reward syncing
//    works in both modes because the Report ID lives in the issue body.

import { Skins } from './skins.js';

const REPO = 'NoahNachtigall/siege-protocol';
// Paste a classic PAT with only the `public_repo` scope (or a fine-grained
// token limited to this repo with Issues: Read & Write) to enable one-click
// filing. Anyone reading the page source could use it to open spam issues on
// this public repo — rotate it whenever you like. Empty = prefill mode.
export const REPORT_TOKEN = '';

const LABEL = 'bug-report';
export const REWARD_CONFIRMED = 250;
export const REWARD_FIXED = 1000;
const STORE_KEY = 'siege-bugreports-v1';
const BUILD = '2026-12-31';

const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newId() {
  let s = '';
  for (let i = 0; i < 8; i++) s += ID_ALPHABET[Math.floor(Math.random() * ID_ALPHABET.length)];
  return s;
}

function loadList() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveList(list) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(list)); } catch { /* storage unavailable */ }
}

function contextLine() {
  let quality = '?';
  try { quality = (JSON.parse(localStorage.getItem('siege_settings')) || {}).quality || '?'; } catch { /* noop */ }
  return `Build ${BUILD} · quality ${quality}`;
}

export const Reports = {
  rewards() {
    return { confirmed: REWARD_CONFIRMED, fixed: REWARD_FIXED };
  },

  list() {
    return loadList();
  },

  async submit(description, steps) {
    const id = newId();
    const entry = { id, description: String(description || '').trim(), steps: String(steps || '').trim(), at: Date.now(), status: 'pending', claimed: 0 };
    const list = loadList();
    list.unshift(entry);
    saveList(list);

    const title = `[bug] ${entry.description.slice(0, 70)}`;
    const body = [
      `Report ID: ${id}`,
      '',
      '**What happened**',
      entry.description || '—',
      '',
      '**Steps / more context**',
      entry.steps || '—',
      '',
      `**Auto context**`,
      contextLine(),
      '',
      '---',
      `Maintainer: label \`bug-confirmed\` to pay ${REWARD_CONFIRMED} CR, \`bug-fixed\` to pay ${REWARD_FIXED} CR. The reporter's game claims it automatically.`,
    ].join('\n');

    if (REPORT_TOKEN) {
      const r = await fetch(`https://api.github.com/repos/${REPO}/issues`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${REPORT_TOKEN}`,
          'Content-Type': 'application/json',
          Accept: 'application/vnd.github+json',
        },
        body: JSON.stringify({ title, body, labels: [LABEL] }),
      });
      if (!r.ok) {
        entry.status = 'failed';
        saveList(list);
        throw new Error(`GitHub rejected the report (${r.status}).`);
      }
      const issue = await r.json();
      entry.issue = issue.number;
      saveList(list);
      return entry;
    }

    const url = `https://github.com/${REPO}/issues/new?labels=${encodeURIComponent(LABEL)}&title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
    window.open(url, '_blank', 'noopener');
    return entry;
  },

  // Match local reports against labeled issues and pay any reward delta.
  // Returns credits earned during this sync (0 when nothing changed).
  async sync() {
    const list = loadList();
    if (!list.length) return 0;
    let issues;
    try {
      const r = await fetch(`https://api.github.com/repos/${REPO}/issues?labels=${encodeURIComponent(LABEL)}&state=all&per_page=100`);
      if (!r.ok) return 0;
      issues = await r.json();
    } catch {
      return 0;
    }
    const byId = new Map();
    for (const iss of issues) {
      const m = /Report ID:\s*([A-Z2-9]{8})/.exec(iss.body || '');
      if (!m) continue;
      const names = (iss.labels || []).map((l) => l.name);
      byId.set(m[1], names.includes('bug-fixed') ? 'fixed' : names.includes('bug-confirmed') ? 'confirmed' : 'pending');
    }
    let earned = 0;
    let dirty = false;
    for (const entry of list) {
      const status = byId.get(entry.id) || (entry.issue ? 'pending' : 'pending');
      entry.status = status;
      const target = status === 'fixed' ? REWARD_FIXED : status === 'confirmed' ? REWARD_CONFIRMED : 0;
      if (target > entry.claimed) {
        Skins.addCredits(target - entry.claimed);
        earned += target - entry.claimed;
        entry.claimed = target;
        dirty = true;
      }
    }
    if (dirty) saveList(list);
    return earned;
  },
};