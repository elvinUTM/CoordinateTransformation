// Pure client-side storage helpers for Local Projects & Pro Waitlist (fake door).
// Accepts an injectable storage object (defaulting to globalThis.localStorage) for deterministic unit tests.

const PROJECTS_KEY = "mytransform_projects_v1";
const WAITLIST_KEY = "mytransform_pro_waitlist_v1";

function getStore(store) {
  if (store) return store;
  try {
    return globalThis.localStorage || null;
  } catch (_) {
    return null;
  }
}

function readJson(key, fallback, store) {
  const s = getStore(store);
  if (!s) return fallback;
  try {
    const raw = s.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (_) {
    return fallback;
  }
}

function writeJson(key, val, store) {
  const s = getStore(store);
  if (!s) return false;
  try {
    s.setItem(key, JSON.stringify(val));
    return true;
  } catch (_) {
    return false;
  }
}

// --- Local Projects ---

export function listProjects(store) {
  const arr = readJson(PROJECTS_KEY, [], store);
  return Array.isArray(arr) ? arr : [];
}

export function saveProject(project, store) {
  const name = String(project?.name ?? "").trim();
  if (!name) throw new Error("Project name is required.");
  const items = listProjects(store);
  const id = project.id || `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  const record = {
    id,
    name,
    updatedAt: now,
    convert: project.convert || null,
    bulk: project.bulk || null
  };
  const existingIdx = items.findIndex((p) => p.id === id || p.name.toLowerCase() === name.toLowerCase());
  if (existingIdx >= 0) {
    record.id = items[existingIdx].id;
    items[existingIdx] = record;
  } else {
    items.unshift(record);
  }
  writeJson(PROJECTS_KEY, items, store);
  return record;
}

export function loadProject(id, store) {
  return listProjects(store).find((p) => p.id === id) || null;
}

export function deleteProject(id, store) {
  const items = listProjects(store).filter((p) => p.id !== id);
  writeJson(PROJECTS_KEY, items, store);
  return items;
}

// --- Pro Waitlist (Fake Door, Local Only) ---

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email ?? "").trim());
}

export function listWaitlistEmails(store) {
  const arr = readJson(WAITLIST_KEY, [], store);
  return Array.isArray(arr) ? arr : [];
}

export function addWaitlistEmail(email, meta = {}, store) {
  const cleaned = String(email ?? "").trim().toLowerCase();
  if (!isValidEmail(cleaned)) {
    throw new Error("Please enter a valid email address.");
  }
  const items = listWaitlistEmails(store);
  const existing = items.find((item) => item.email === cleaned);
  if (existing) {
    return { added: false, entry: existing, total: items.length };
  }
  const entry = {
    email: cleaned,
    joinedAt: new Date().toISOString(),
    source: meta.source || "header_pro_modal"
  };
  items.push(entry);
  writeJson(WAITLIST_KEY, items, store);
  return { added: true, entry, total: items.length };
}

export function exportWaitlistJSON(store) {
  return JSON.stringify(listWaitlistEmails(store), null, 2);
}
