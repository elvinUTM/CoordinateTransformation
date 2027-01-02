// Pro Waitlist modal (fake-door validation, 100% localStorage, no backend/payments).
// Exposes window.__mytransformWaitlist() in console for inspecting or downloading saved emails.

import { addWaitlistEmail, listWaitlistEmails, exportWaitlistJSON } from "../core/storage.js?v=19";

export function initProModal() {
  const el = (id) => document.getElementById(id);
  const openBtn = el("proBtn");
  const modal = el("proModal");
  const closeBtn = el("proCloseBtn");
  const form = el("proForm");
  const emailEl = el("proEmail");
  const statusEl = el("proStatus");

  function open() {
    if (!modal) return;
    modal.hidden = false;
    if (statusEl) statusEl.innerHTML = "";
    emailEl?.focus();
  }

  function close() {
    if (modal) modal.hidden = true;
  }

  openBtn?.addEventListener("click", open);
  closeBtn?.addEventListener("click", close);
  modal?.addEventListener("click", (e) => {
    if (e.target === modal) close();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modal && !modal.hidden) close();
  });

  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    try {
      const res = addWaitlistEmail(emailEl?.value || "", { source: "header_pro_modal" });
      if (statusEl) {
        statusEl.innerHTML = res.added
          ? `<span style="color:var(--ok);font-weight:600">Thank you — ${res.entry.email} is on the Pro waitlist. We will notify you when Pro launches.</span>`
          : `<span style="color:var(--ok);font-weight:600">${res.entry.email} is already on the Pro waitlist. Thank you for your interest.</span>`;
      }
      if (emailEl) emailEl.value = "";
    } catch (err) {
      if (statusEl) statusEl.innerHTML = `<span class="w">${err.message}</span>`;
    }
  });

  // Hidden helper for owner to inspect or export waitlist entries from browser DevTools
  globalThis.__mytransformWaitlist = (download = false) => {
    const list = listWaitlistEmails();
    console.table(list);
    if (download) {
      const blob = new Blob([exportWaitlistJSON()], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "mytransform-pro-waitlist.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    }
    return list;
  };
}
