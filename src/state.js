// Состояние бота хранится в state/state.json и коммитится обратно в репозиторий после каждого запуска.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function emptyState() {
  return {
    offset: 0,
    slots: {},
    attempts: {},
    drafts: {},
    queue: [],
    used: { plain: [], scam: [] },
    recentMovers: [],
    alerts: {},
    ath: {},
    counters: {},
    lastAlertCheck: null,
    lastPlanDate: null,
    newsUsed: [],
    lastEndings: [],
    settings: { paused: false, auto: null, alerts: true },
    nextId: 1,
  };
}

export function normalizeState(s) {
  const base = emptyState();
  const out = { ...base, ...(s || {}) };
  out.used = { ...base.used, ...(s?.used || {}) };
  out.settings = { ...base.settings, ...(s?.settings || {}) };
  return out;
}

export function loadState(path) {
  try {
    return normalizeState(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return emptyState();
  }
}

export function saveState(path, state) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(state, null, 1) + '\n');
}

// Чистим старое, чтобы файл не рос бесконечно
export function pruneState(state, now = new Date()) {
  const cutoff = now.getTime() - 14 * 864e5;
  const dateCut = new Date(cutoff).toISOString().slice(0, 10);
  for (const k of Object.keys(state.slots)) if (k.slice(0, 10) < dateCut) delete state.slots[k];
  for (const k of Object.keys(state.attempts)) if (k.slice(0, 10) < dateCut) delete state.attempts[k];
  for (const k of Object.keys(state.counters)) if (k.slice(0, 10) < dateCut) delete state.counters[k];
  for (const [id, d] of Object.entries(state.drafts)) {
    if (Date.parse(d.createdAt) < now.getTime() - 4 * 864e5) delete state.drafts[id];
  }
  state.recentMovers = state.recentMovers.filter((m) => Date.parse(m.at) > now.getTime() - 3 * 864e5);
  state.newsUsed = (state.newsUsed || []).filter((m) => Date.parse(m.at) > now.getTime() - 2 * 864e5);
  state.lastEndings = (state.lastEndings || []).slice(-5);
  for (const map of [state.alerts, state.ath]) {
    for (const [id, at] of Object.entries(map)) if (Date.parse(at) < cutoff) delete map[id];
  }
}
