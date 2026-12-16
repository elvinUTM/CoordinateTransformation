// Shared pointer/touch slide-to-delete helper for table bodies.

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
      tr.style.transform = "translateX(-100%)";
      tr.style.opacity = "0";
      setTimeout(() => {
        tr.remove();
        onAfterRemove?.();
      }, 160);
    } else {
      tr.style.transform = "";
      tr.classList.remove("swipe-del");
    }
  };

  window.addEventListener("pointerup", endSwipe);
  window.addEventListener("pointercancel", endSwipe);
}
