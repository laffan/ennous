/**
 * What an export leaves out, for the Markdown export — the JS mirror of
 * the PDF path's hygiene passes (`typst_export/preprocess.rs`), driven by
 * the same choices in the export modal:
 *
 *   - stripComments  `%% … %%`, everything from a `---%` line to the end
 *                    of its document, and comments imported from Google
 *                    Docs (the commented prose stays).
 *   - stripFlags     `==FLAG==` / `==FLAG: body==`.
 *   - includeTabs    off drops the `---Tab name---` marker lines.
 *
 * Two differences from the PDF passes, because here the markdown itself
 * is the output rather than a step on the way to a page:
 *
 *   - Code is left alone. `if (a == b || c == d)` has a `==…==` run in it
 *     that is not a flag.
 *   - A comment, flag or marker that had a line to itself takes the line
 *     with it, so the file isn't left with gaps where they were.
 *
 * Takes the text with its project separators still in: a `---%` stops at
 * the end of its own document, and the separator is what marks that.
 */

import { parseTabMarkerPath } from "../editor/tabs.js";
import { stripCommentSyntax } from "../editor/comment-syntax.js";

const SEPARATOR_LINE = "---ennous-separator---";
const COMMENT_AFTER = "---%";

export function filterMarkdown(source, { stripComments = false, stripFlags = false, includeTabs = true } = {}) {
  if (!source) return source || "";
  const { text, restore } = maskCode(source);
  let out = text;
  if (stripComments) {
    out = stripCommentAfter(out);
    out = stripCommentSyntax(out);
    out = cut(out, commentRanges(out));
  }
  if (stripFlags) out = cut(out, flagRanges(out));
  if (!includeTabs) out = cut(out, tabMarkerRanges(out));
  return restore(out);
}

/** Join a project's documents: each separator line becomes a blank one. */
export function dropProjectSeparators(text) {
  return String(text || "").replace(/^---ennous-separator---$/gm, "");
}

/** Swap fenced blocks and inline code for placeholders the passes can't
 *  match. One inside a comment goes with the comment. */
function maskCode(source) {
  const held = [];
  const hold = (m) => `\uE000${held.push(m) - 1}\uE001`;
  const text = source
    .replace(/^([ \t]*)(`{3,}|~{3,})[^\n]*\n(?:[\s\S]*?\n)??[ \t]*\2[`~]*[ \t]*$/gm, hold)
    .replace(/(?<!`)(`+)(?!`)[^\n]*?[^`\n]\1(?!`)/g, hold);
  return {
    text,
    // Inline code is masked second, so nothing held contains a
    // placeholder made after it; one pass puts everything back.
    restore: (s) => s.replace(/\uE000(\d+)\uE001/g, (m, i) => held[Number(i)] ?? m),
  };
}

/** From a line holding `---%` to the end of its document. */
function stripCommentAfter(text) {
  const kept = [];
  let skipping = false;
  for (const line of text.split("\n")) {
    if (line.trim() === SEPARATOR_LINE) skipping = false;
    else if (line.includes(COMMENT_AFTER)) skipping = true;
    if (!skipping) kept.push(line);
  }
  return kept.join("\n");
}

/** `%% … %%`, across lines. `%%%` is the editor's "not a comment" escape,
 *  on either side; an opener with no close is left for the user to see. */
function commentRanges(text) {
  return [...text.matchAll(/(?<!%)%%(?!%)[\s\S]*?(?<!%)%%(?!%)/g)].map(rangeOf);
}

/** `==FLAG==`, on one line. */
function flagRanges(text) {
  return [...text.matchAll(/==[^=\n](?:(?!==)[^\n])*==/g)].map(rangeOf);
}

function tabMarkerRanges(text) {
  const out = [];
  let at = 0;
  for (const line of text.split("\n")) {
    if (parseTabMarkerPath(line)) out.push([at, at + line.length]);
    at += line.length + 1;
  }
  return out;
}

const rangeOf = (m) => [m.index, m.index + m[0].length];

/** Remove `ranges` (in order, not overlapping) and the space they leave:
 *  the line of one that had it to itself, and with it one of the blank
 *  lines either side; else one of the two spaces around it. */
function cut(text, ranges) {
  let out = "";
  let at = 0;
  for (let [start, end] of ranges) {
    if (start < at) continue;
    out += text.slice(at, start);
    const lineFrom = out.lastIndexOf("\n") + 1;
    const startsLine = !out.slice(lineFrom).trim();
    const lineTo = lineEnd(text, end);
    if (startsLine && !text.slice(end, lineTo).trim()) {
      out = out.slice(0, lineFrom);
      end = Math.min(lineTo + 1, text.length);
      const nextTo = lineEnd(text, end);
      const blankBefore = lineFrom === 0
        || !out.slice(out.lastIndexOf("\n", lineFrom - 2) + 1).trim();
      if (blankBefore && nextTo < text.length && !text.slice(end, nextTo).trim()) end = nextTo + 1;
    } else if (text[end] === " " && (startsLine || /[ \t]$/.test(out.slice(-1)))) {
      end += 1;
    }
    at = end;
  }
  return out + text.slice(at);
}

function lineEnd(text, from) {
  const i = text.indexOf("\n", from);
  return i < 0 ? text.length : i;
}
