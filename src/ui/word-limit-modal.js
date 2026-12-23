/**
 * "Set word count limit" — the small modal behind the command-palette
 * entry of that name.
 *
 * The field takes digits only, and the line under it says how many words
 * the document holds right now, which is the number being chosen
 * against.
 *
 * **The document's own count is the floor.** A cap under it would be a
 * cap the document is already past — nothing to write towards, every
 * key refused, and no way back other than deleting words that were
 * fine when they were written. The field refuses those numbers rather
 * than accepting one and leaving the user stuck in it, and the note
 * says which number it is refusing them for.
 *
 * Re-running the command on a doc that already has a cap opens the
 * dialog on it, with Remove limit beside the buttons (also its own
 * palette entry).
 */

import { row } from "./controls.js";
import { openDialog } from "./dialog.js";
import { getWordLimit, setWordLimit, wordLimitTargetFileId, normalizeWordLimit } from "../editor/word-limit-store.js";
import { countWords } from "../editor/plugins/word-count.js";

/** Digits only, and never a leading zero — the field's whole vocabulary. */
function sanitize(raw) {
  return raw.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "");
}

export function openWordLimitModal(state) {
  const fileId = wordLimitTargetFileId(state);
  if (!fileId) return;
  const existing = getWordLimit(state, fileId);
  const words = countWords(state.editor?.getContent?.() || "");
  const count = `${words.toLocaleString()} ${words === 1 ? "word" : "words"}`;

  const dialog = openDialog({
    title: "Word limit",
    className: "word-limit",
    width: 340,
    body: row({
      label: "Words",
      for: "word-limit-input",
      control: `<input class="ui-field" id="word-limit-input" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" placeholder="1000" value="${existing || ""}" />`,
      help: `This document has ${count}.`,
    }),
    buttons: [
      ...(existing ? [{ id: "remove", label: "Remove limit", kind: "quiet", start: true, run: () => { void setWordLimit(state, fileId, null); } }] : []),
      { id: "ok", label: "Set limit", kind: "primary", run: () => { void setWordLimit(state, fileId, normalizeWordLimit(input.value)); } },
    ],
  });

  const input = dialog.el.querySelector("input");
  const note = dialog.el.querySelector(".ui-help");
  const sync = () => {
    const limit = normalizeWordLimit(input.value);
    const tooLow = limit !== null && limit < words;
    dialog.button("ok").disabled = limit === null || tooLow;
    note.textContent = tooLow ? `Already ${count}. A limit can't be lower.` : `This document has ${count}.`;
    note.classList.toggle("invalid", tooLow);
  };
  sync();
  input.addEventListener("input", () => {
    const cleaned = sanitize(input.value);
    if (cleaned !== input.value) input.value = cleaned;
    sync();
  });

  // Selected, so re-running the command types over the current cap.
  // Synchronous, inside the gesture that opened it, so iOS raises the
  // keyboard.
  input.focus();
  input.select();
}
