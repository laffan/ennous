/**
 * Start timer — what the command palette's "Start timer" opens. The task;
 * a Timer for a length, or an Alarm for a clock time (the next time the
 * clock reads it, today or tomorrow); the warmup, which is a break before
 * the work begins (the store calls it the lead-in); breaks; then a
 * timeline of the session laid out from the current time — the warmup and
 * each break drawn at their real length, re-laid on every change (and
 * every few seconds, since "now" moves) — and its summary line. Start
 * replaces any timer already there: there is only ever one
 * (timer-store.js).
 */

import { escAttr, numberField, row, segmented, switchBox } from "../ui/controls.js";
import { openDialog } from "../ui/dialog.js";
import { lastValues, startTimer, breakTimes, formatClock, nextOccurrence } from "./timer-store.js";

const MINUTE = 60 * 1000;
/** How far ahead of now an alarm starts out. */
const ALARM_DEFAULT_AHEAD = 120 * MINUTE;
/** The least room between two timeline labels on one row, in px. */
const LABEL_GAP = 6;
/** The height of one row of timeline labels, in px. */
const LABEL_ROW = 14;
const MAX_LENGTH = 24 * 60 - 1;
const MAX_BREAK_EVERY = 600;
const MAX_BREAK_LENGTH = 60;
const MAX_LEAD_IN = 120;

const clampInt = (raw, max, min = 0) => {
  const n = parseInt(raw, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
};
const pad = (n) => String(n).padStart(2, "0");

export function openTimerSheet(state) {
  const last = lastValues(state);
  let mode = last.mode === "alarm" ? "alarm" : "timer";
  const seed = new Date(Date.now() + ALARM_DEFAULT_AHEAD);
  const minutes = (label, id, value, step, extra) => row({ label, for: `timer-${id}`, control: numberField({ id: `timer-${id}`, value, unit: "min", attrs: { "data-step": step } }), ...extra });

  const dialog = openDialog({
    title: "New session",
    className: "timer-dialog",
    width: 460,
    head: segmented({ options: [["timer", "Timer"], ["alarm", "Alarm"]], value: mode, label: "Timer or alarm" }),
    onClose: () => clearInterval(clock),
    body: `
      <input class="ui-field" id="timer-task" type="text" placeholder="What, specifically, are you working on?" aria-label="Task" autocomplete="off" spellcheck="false" />
      ${minutes("Length", "length", clampInt(clampInt(last.hours, 23) * 60 + clampInt(last.minutes, 59), MAX_LENGTH), 5)}
      ${row({ label: "Until", for: "timer-until", control: `<input class="ui-field" id="timer-until" type="time" value="${pad(seed.getHours())}:${pad(seed.getMinutes())}" />` })}
      ${minutes("Warmup", "lead-in", clampInt(last.leadIn, MAX_LEAD_IN), 1)}
      ${row({ label: "Breaks", for: "timer-breaks", control: switchBox("timer-breaks", !last.breakNever) })}
      ${minutes("Break length", "break-length", clampInt(last.breakLength, MAX_BREAK_LENGTH, 1), 1, { className: "is-sub" })}
      ${minutes("Every", "break-every", clampInt(last.breakEvery, MAX_BREAK_EVERY, 1), 5, { className: "is-sub" })}
      <div class="timer-timeline" aria-hidden="true">
        <div class="timer-track"><div class="timer-rule"></div></div>
        <div class="timer-labels"></div>
      </div>
      <p class="ui-help timer-summary" aria-live="polite"></p>`,
    buttons: [{ id: "ok", label: "Start", kind: "primary", run: () => { start(); } }],
  });
  const { el } = dialog;
  const $ = (id) => el.querySelector(`#timer-${id}`);
  const rowOf = (id) => $(id).closest(".ui-row");
  const trackEl = el.querySelector(".timer-track");
  const labelsEl = el.querySelector(".timer-labels");
  const summaryEl = el.querySelector(".timer-summary");

  const length = () => clampInt($("length").value, MAX_LENGTH);
  const until = () => $("until").value.split(":").map((n) => parseInt(n, 10));
  /** Minutes between breaks, 0 when there are none. */
  const breakEvery = () => ($("breaks").checked ? clampInt($("break-every").value, MAX_BREAK_EVERY, 1) : 0);
  const breakLength = () => clampInt($("break-length").value, MAX_BREAK_LENGTH, 1);
  const leadIn = () => clampInt($("lead-in").value, MAX_LEAD_IN);

  /** The session's length from `now`: the minutes typed for a timer, the
   *  time left until the clock reads the alarm for an alarm. */
  function durationFrom(now) {
    if (mode === "timer") return length() * MINUTE;
    const [h, m] = until();
    return Number.isFinite(h) && Number.isFinite(m) ? nextOccurrence(h, m, now) - now : 0;
  }

  function sync() {
    rowOf("length").hidden = mode !== "timer";
    rowOf("until").hidden = mode !== "alarm";
    for (const id of ["break-length", "break-every"]) rowOf(id).hidden = !$("breaks").checked;
    renderTimeline();
  }

  /** Lay the session out from the current time: the warmup and every
   *  break drawn along the rule at their real length — blue, and the
   *  text colour — and a time under each (see `stackLabels`). */
  function renderTimeline() {
    const now = Date.now();
    const durationMs = durationFrom(now);
    const empty = durationMs <= 0;
    dialog.button("ok").disabled = empty;
    el.querySelector(".timer-timeline").classList.toggle("is-empty", empty);
    for (const t of trackEl.querySelectorAll(".timer-tick, .timer-span")) t.remove();
    if (empty) {
      labelsEl.innerHTML = "";
      summaryEl.textContent = mode === "timer" ? "Set a length to begin." : "Set a time to begin.";
      return;
    }
    const end = now + durationMs;
    const leadMs = Math.min(leadIn() * MINUTE, durationMs);
    const leadEnd = now + leadMs;
    const breaks = breakTimes(now, durationMs, breakEvery() * MINUTE, leadMs);
    const at = (t) => (t - now) / durationMs;
    const breakMs = breakLength() * MINUTE;

    const spans = [
      ...(leadMs > 0 ? [{ from: now, to: leadEnd, kind: "lead" }] : []),
      ...breaks.map((t) => ({ from: t, to: Math.min(t + breakMs, end), kind: "break" })),
    ];
    for (const { from, to, kind } of spans) {
      const el = document.createElement("span");
      el.className = `timer-span timer-span-${kind}`;
      el.style.left = `${at(from) * 100}%`;
      el.style.width = `${(at(to) - at(from)) * 100}%`;
      trackEl.appendChild(el);
    }
    const endTick = document.createElement("span");
    endTick.className = "timer-tick timer-tick-end";
    endTick.style.left = "100%";
    trackEl.appendChild(endTick);

    // Now, the finish, the end of the warmup and the start of every
    // break each get their time.
    const labels = [
      { t: now, kind: "now" },
      ...(leadMs > 0 && leadEnd < end ? [{ t: leadEnd, kind: "lead" }] : []),
      ...breaks.map((t) => ({ t, kind: "break" })),
      { t: end, kind: "end" },
    ];
    labelsEl.innerHTML = labels.map((l) =>
      `<span class="timer-label timer-label-${l.kind}" style="left:${at(l.t) * 100}%">${escAttr(formatClock(l.t, { period: false }))}</span>`).join("");
    stackLabels();

    const n = breaks.length;
    const tomorrow = new Date(end).toDateString() !== new Date(now).toDateString();
    const lead = leadMs > 0 ? `${Math.round(leadMs / MINUTE)} min warmup · ` : "";
    const brk = n ? `${n} break${n === 1 ? "" : "s"} of ${breakLength()} min · ` : "";
    summaryEl.textContent = `${lead}${brk}done at ${formatClock(end)}${tomorrow ? " tomorrow" : ""}`;
  }

  /** Close-set breaks (an alarm's long session, a short break interval)
   *  have times too wide to sit side by side, so a label that would run
   *  into one already placed drops to the next row down rather than
   *  being left out. Now and the finish are placed first, on the top row. */
  function stackLabels() {
    const els = [...labelsEl.querySelectorAll(".timer-label")];
    const order = [els[0], els[els.length - 1], ...els.slice(1, -1)].filter(Boolean);
    const rows = [];
    for (const el of order) {
      const { left, right } = el.getBoundingClientRect();
      let row = rows.findIndex((placed) =>
        placed.every((p) => left >= p.right + LABEL_GAP || right <= p.left - LABEL_GAP));
      if (row === -1) { row = rows.length; rows.push([]); }
      rows[row].push({ left, right });
      el.style.top = `${row * LABEL_ROW}px`;
    }
    labelsEl.style.height = `${16 + Math.max(0, rows.length - 1) * LABEL_ROW}px`;
  }

  function start() {
    const now = Date.now();
    const durationMs = durationFrom(now);
    const [alarmHour, alarmMinute] = until();
    void startTimer(state, {
      task: $("task").value,
      mode,
      durationMs,
      breakEvery: breakEvery(),
      breakLength: breakLength(),
      leadIn: leadIn(),
      last: {
        ...(mode === "alarm" ? { alarmHour, alarmMinute } : { hours: Math.floor(length() / 60), minutes: length() % 60 }),
        breakNever: !$("breaks").checked,
        breakEvery: clampInt($("break-every").value, MAX_BREAK_EVERY, 1),
        breakLength: breakLength(),
        leadIn: leadIn(),
      },
    }, now);
  }

  el.addEventListener("input", sync);
  el.querySelector(".ui-segmented").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    mode = b.dataset.value;
    for (const x of b.parentElement.children) x.setAttribute("aria-pressed", String(x === b));
    sync();
  });

  // "Now" moves while it is up; keep the timeline honest.
  const clock = setInterval(renderTimeline, 15000);
  sync();
  $("task").focus();
}
