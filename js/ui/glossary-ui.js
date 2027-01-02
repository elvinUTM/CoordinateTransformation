// Tiny accessible "?" glossary popover helper (zero dependencies).
import { GLOSSARY } from "../data/glossary.js?v=21";

export function glossaryBtnHTML(key) {
  const entry = GLOSSARY[key];
  if (!entry) return "";
  return `<button type="button" class="q-tip" data-term="${key}" aria-label="What is ${entry.term}?">?</button>`;
}

export function initGlossaryTooltips() {
  let pop = null;
  let activeBtn = null;

  function hide() {
    if (pop) pop.hidden = true;
    activeBtn = null;
  }

  document.addEventListener("click", (e) => {
    const btn = e.target.closest(".q-tip");
    if (!btn) {
      if (pop && !pop.contains(e.target)) hide();
      return;
    }
    e.stopPropagation();
    const key = btn.dataset.term;
    const entry = GLOSSARY[key];
    if (!entry) return;
    if (activeBtn === btn && pop && !pop.hidden) {
      hide();
      return;
    }
    if (!pop) {
      pop = document.createElement("div");
      pop.className = "glossary-pop";
      pop.setAttribute("role", "tooltip");
      document.body.appendChild(pop);
    }
    pop.innerHTML = `<b>${entry.term}</b><p>${entry.en}</p>`;
    pop.hidden = false;
    activeBtn = btn;

    const r = btn.getBoundingClientRect();
    const popW = Math.min(280, window.innerWidth - 24);
    pop.style.width = `${popW}px`;
    const left = Math.max(12, Math.min(window.innerWidth - popW - 12, r.left - popW / 2 + r.width / 2));
    const top = Math.min(window.innerHeight - 130, r.bottom + 8);
    pop.style.left = `${left}px`;
    pop.style.top = `${Math.max(12, top)}px`;
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hide();
  });
}
