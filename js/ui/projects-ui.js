// Minimal Local Projects manager (localStorage only, no accounts/cloud).
// Saves and restores Convert inputs + system selections + Bulk conversion table.

import { listProjects, saveProject, loadProject, deleteProject } from "../core/storage.js?v=19";

export function initProjectsUI({ singleConv, bulkTable }) {
  const el = (id) => document.getElementById(id);
  const openBtn = el("projBtn");
  const modal = el("projModal");
  const closeBtn = el("projCloseBtn");
  const listEl = el("projList");
  const nameEl = el("projName");
  const saveModalBtn = el("projSaveConfirm");
  const statusEl = el("projStatus");

  function renderList() {
    if (!listEl) return;
    const items = listProjects();
    if (!items.length) {
      listEl.innerHTML = '<p class="note">No saved local projects yet. Enter a name above and click Save current workspace.</p>';
      return;
    }
    listEl.innerHTML = items
      .map((p) => {
        const rowsCount = p.bulk?.rows?.filter((r) => r[1] || r[2]).length || 0;
        const dt = new Date(p.updatedAt).toLocaleString();
        return `<div class="proj-item">
          <div class="proj-meta">
            <b>${p.name}</b>
            <small>${p.convert?.src || "geo"} → ${p.convert?.dst || "rso"} · ${rowsCount} bulk row(s) · ${dt}</small>
          </div>
          <div class="proj-actions">
            <button class="sm" data-open="${p.id}" type="button">Open</button>
            <button class="g sm" data-del="${p.id}" type="button">Delete</button>
          </div>
        </div>`;
      })
      .join("");
  }

  function open(focusInput = false) {
    if (!modal) return;
    renderList();
    if (statusEl) statusEl.textContent = "";
    modal.hidden = false;
    if (focusInput) nameEl?.focus();
  }

  function close() {
    if (modal) modal.hidden = true;
  }

  function handleSave() {
    try {
      const name = (nameEl?.value || "").trim();
      const rec = saveProject({
        name,
        convert: singleConv?.getState?.() || null,
        bulk: bulkTable?.getState?.() || null
      });
      if (nameEl) nameEl.value = "";
      if (statusEl) statusEl.innerHTML = `<span style="color:var(--ok);font-weight:600">Saved project "${rec.name}" locally.</span>`;
      renderList();
    } catch (err) {
      if (statusEl) statusEl.innerHTML = `<span class="w">${err.message}</span>`;
    }
  }

  openBtn?.addEventListener("click", () => open(false));
  el("saveProjConv")?.addEventListener("click", () => open(true));
  el("saveProjBulk")?.addEventListener("click", () => open(true));
  closeBtn?.addEventListener("click", close);
  saveModalBtn?.addEventListener("click", handleSave);
  nameEl?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") handleSave();
  });

  modal?.addEventListener("click", (e) => {
    if (e.target === modal) close();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modal && !modal.hidden) close();
  });

  listEl?.addEventListener("click", (e) => {
    const openId = e.target.closest("[data-open]")?.dataset.open;
    if (openId) {
      const proj = loadProject(openId);
      if (proj) {
        if (proj.convert) singleConv?.applyState?.(proj.convert, true);
        if (proj.bulk) bulkTable?.applyState?.(proj.bulk);
        if (statusEl) statusEl.innerHTML = `<span style="color:var(--ok);font-weight:600">Loaded "${proj.name}".</span>`;
        setTimeout(close, 350);
      }
      return;
    }
    const delId = e.target.closest("[data-del]")?.dataset.del;
    if (delId) {
      deleteProject(delId);
      renderList();
      if (statusEl) statusEl.textContent = "Project deleted.";
    }
  });
}
