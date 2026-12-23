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

import { openDialog } from "../ui/dialog.js";

/** Left to macOS: quit, hide, minimise. Quitting is safe — the desk only
 *  leaves the app after its archive is written. */
const SYSTEM_KEYS = new Set(["q", "h", "m"]);

export function openArchiveProgress(deskName) {
  const { el, close } = openDialog({
    title: `Archiving “${deskName}”`, className: "desk-archiving", width: 400, hold: true,
    body: `<div class="ui-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i></i></div>
      <p class="ui-help"><span aria-live="polite"></span><span></span></p>`,
  });
  const track = el.querySelector(".ui-progress");
  const [stepEl, detailEl] = el.querySelectorAll("p span");

  const hold = (e) => {
    if (e.metaKey && SYSTEM_KEYS.has(e.key?.toLowerCase())) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const held = ["keydown", "keyup", "beforeinput", "paste"];
  const focused = document.activeElement;
  focused?.blur?.();
  for (const type of held) window.addEventListener(type, hold, true);

  return {
    /** `pct` 0–100. */
    set(step, pct, detail = "") {
      if (stepEl.textContent !== step) stepEl.textContent = step;
      detailEl.textContent = detail;
      track.style.setProperty("--p", `${pct}%`);
      track.setAttribute("aria-valuenow", String(Math.round(pct)));
    },
    close() {
      for (const type of held) window.removeEventListener(type, hold, true);
      close();
      if (focused?.isConnected && document.activeElement === document.body) focused.focus?.();
    },
  };
}
