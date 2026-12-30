// Shared pointer/touch slide-to-delete helper with Undo toast support.

let toastEl = null;
let toastTimer = null;

function showUndoToast(label, onUndo) {
  if (!toastEl) {
    toastEl = document.createElement("div");
    toastEl.id = "undoToast";
    toastEl.className = "undo-toast";
    document.body.appendChild(toastEl);
  }
  toastEl.innerHTML = `<span>Deleted <b>${label}</b></span><button type="button" class="sm">Undo</button>`;
  toastEl.hidden = false;
  toastEl.querySelector("button").onclick = () => {
    clearTimeout(toastTimer);
    toastEl.hidden = true;
    onUndo?.();
  };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (toastEl) toastEl.hidden = true;
  }, 5000);
}

export function deleteRowWithUndo(tbody, tr, onAfterRemove) {
  if (!tbody || !tr) return;
  const nextSibling = tr.nextElementSibling;
  const firstInput = tr.querySelector("input");
  const label = firstInput?.value || `Row ${tr.rowIndex}`;
  tr.remove();
  onAfterRemove?.();
  showUndoToast(label, () => {
    tr.style.transform = "";
    tr.style.opacity = "";
    tr.classList.remove("swipe-del");
    if (nextSibling && nextSibling.parentNode === tbody) {
      tbody.insertBefore(tr, nextSibling);
    } else {
      tbody.appendChild(tr);
    }
    onAfterRemove?.();
  });
}

export function enableSlideToDelete(tbody, onAfterRemove) {
  let swipeRow = null;
  let swipeStartX = 0;
  let swipeDx = 0;

  tbody.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    const tr = e.target.closest("tr");
    if (!tr) return;
    swipeRow = tr;
    swipeStartX = e.clientX;
    swipeDx = 0;
  });

  window.addEventListener("pointermove", (e) => {
    if (!swipeRow) return;
    const dx = e.clientX - swipeStartX;
    if (dx < -10) {
      swipeDx = Math.max(dx, -140);
      swipeRow.classList.add("swiping");
      swipeRow.style.transform = `translateX(${swipeDx}px)`;
      swipeRow.classList.toggle("swipe-del", swipeDx <= -80);
    } else if (swipeDx < 0) {
      swipeDx = 0;
      swipeRow.style.transform = "";
      swipeRow.classList.remove("swipe-del");
    }
  });

  const endSwipe = () => {
    if (!swipeRow) return;
    const tr = swipeRow;
    const dx = swipeDx;
    swipeRow = null;
    swipeDx = 0;
    tr.classList.remove("swiping");
    if (dx <= -80) {
      const nextSibling = tr.nextElementSibling;
      const firstInput = tr.querySelector("input");
      const label = firstInput?.value || `Row ${tr.rowIndex}`;
      tr.style.transform = "translateX(-100%)";
      tr.style.opacity = "0";
      setTimeout(() => {
        tr.remove();
        onAfterRemove?.();
        showUndoToast(label, () => {
          tr.style.transform = "";
          tr.style.opacity = "";
          tr.classList.remove("swipe-del");
          if (nextSibling && nextSibling.parentNode === tbody) {
            tbody.insertBefore(tr, nextSibling);
          } else {
            tbody.appendChild(tr);
          }
          onAfterRemove?.();
        });
      }, 160);
    } else {
      tr.style.transform = "";
      tr.classList.remove("swipe-del");
    }
  };

  window.addEventListener("pointerup", endSwipe);
  window.addEventListener("pointercancel", endSwipe);
}
