/**
 * The overlay shown while a desk is being archived (desk-archive.js):
 * the desk's name, the step it is on, and a bar.
 *
 * It holds the app still as well as reporting. The archive is a copy of
 * the desk's folder taken file by file, and an internal desk's folder is
 * removed once the copy is made — so something typed while it runs could
 * land in a file already copied, and go with the folder. Pointer input
 * stops at the overlay; keys and text input are stopped at the window.
 *
 * Input is held from the first frame, but the overlay fades in on a short
 * delay (files-panel.css), so a small desk doesn't flash it.
 */

/** Left to macOS: quit, hide, minimise. Quitting is safe — the desk only
 *  leaves the app after its archive is written. */
const SYSTEM_KEYS = new Set(["q", "h", "m"]);

export function openArchiveProgress(deskName) {
  const overlay = document.createElement("div");
  overlay.className = "desk-archive-overlay desk-archive-progress";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.innerHTML = `
    <div class="desk-archive-modal">
      <div class="desk-archive-name"></div>
      <div class="desk-archive-track" role="progressbar" aria-valuemin="0" aria-valuemax="100">
        <div class="desk-archive-fill"></div>
      </div>
      <div class="desk-archive-meta">
        <span class="desk-archive-step" aria-live="polite"></span>
        <span class="desk-archive-detail"></span>
      </div>
    </div>`;
  const title = `Archiving “${deskName}”`;
  overlay.setAttribute("aria-label", title);
  overlay.querySelector(".desk-archive-name").textContent = title;
  const track = overlay.querySelector(".desk-archive-track");
  const fill = overlay.querySelector(".desk-archive-fill");
  const stepEl = overlay.querySelector(".desk-archive-step");
  const detailEl = overlay.querySelector(".desk-archive-detail");

  const hold = (e) => {
    if (e.metaKey && SYSTEM_KEYS.has(e.key?.toLowerCase())) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const held = ["keydown", "keyup", "beforeinput", "paste"];
  const focused = document.activeElement;
  focused?.blur?.();
  for (const type of held) window.addEventListener(type, hold, true);
  document.body.appendChild(overlay);

  return {
    /** `pct` 0–100. */
    set(step, pct, detail = "") {
      if (stepEl.textContent !== step) stepEl.textContent = step;
      detailEl.textContent = detail;
      fill.style.width = `${pct}%`;
      track.setAttribute("aria-valuenow", String(Math.round(pct)));
    },
    close() {
      for (const type of held) window.removeEventListener(type, hold, true);
      overlay.remove();
      if (focused?.isConnected && document.activeElement === document.body) focused.focus?.();
    },
  };
}
