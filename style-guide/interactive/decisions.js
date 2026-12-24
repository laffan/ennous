/* The section menu in the top bar, and the decision dialog mockup. */
{
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/* ---- Jump to a section ---- */
const jump = $('#jump'), parts = $$('section.band[id]').map(s => [s.id, s.querySelector('h2')?.textContent || s.id]);
jump.innerHTML = '<option value="">Sections</option>' + parts.map(([id, t]) => `<option value="${id}">${esc(t)}</option>`).join('');
jump.addEventListener('change', () => { const el = document.getElementById(jump.value); if (el) el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); });
const seen = new Map(), watch = new IntersectionObserver(es => {
  for (const e of es) seen.set(e.target.id, e.isIntersecting ? e.intersectionRatio : 0);
  const best = [...seen].filter(([, r]) => r > 0).sort((a, b) => b[1] - a[1])[0];
  jump.value = best ? best[0] : '';
}, { rootMargin: '-80px 0px -40% 0px', threshold: [0, .1, .3, .6] });
parts.forEach(([id]) => watch.observe(document.getElementById(id)));

/* ---- Decision dialogs ---- */
/* kind "act": picking selects, the main button does it. kind "next": a click opens the next step. */
const EX = {
  internal: { tab: 'Make internal', kind: 'act', title: 'Make “Channels” internal',
    message: 'An internal desk lives inside Ennous, not in a folder on disk.',
    options: [
      { label: 'Copy into Ennous', facts: [['The folder', 'Stays as it is'], ['Other devices', 'Keep using it']] },
      { label: 'Move into Ennous', facts: [['The folder', 'No longer a desk', 1], ['Other devices', 'Lose the desk', 1]] }] },
  conflict: { tab: 'Edit conflict', kind: 'act', title: '“Chapter 3” changed on another device', cancel: 'Decide later',
    message: 'Both devices edited it, and the edits overlap. Every version is kept in Versions, whichever you pick.',
    options: [
      { label: 'Keep both', facts: [['In “Chapter 3”', 'The other device’s edits'], ['Beside it', 'A copy of yours']] },
      { label: 'Keep mine', facts: [['In “Chapter 3”', 'Your edits'], ['Beside it', 'Nothing']] },
      { label: 'Use theirs', facts: [['In “Chapter 3”', 'The other device’s edits'], ['Beside it', 'Nothing']] }] },
  gone: { tab: 'Document gone', kind: 'act', title: '“Notes” is gone from the desk folder', cancel: 'Decide later',
    message: 'Another device deleted or moved it while it had unsaved edits here. Your version is in Versions.',
    options: [
      { label: 'Save as a new document', line: 'Same place, same name.' },
      { label: 'Let it go', line: 'Nothing is written.' }] },
  desk: { tab: 'New desk', kind: 'next', title: 'New desk', message: 'Where should this desk live?',
    help: 'To share a desk with another device, choose the folder that device already syncs, in iCloud Drive, Dropbox or Syncthing.',
    options: [
      { label: 'Inside Ennous', line: 'The usual choice. You name it next.' },
      { label: 'In a folder on disk…', line: 'The folder becomes the desk, files and all.' }] },
};
const chev = '<svg viewBox="0 0 16 16" class="dc-chev" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
let ex = 'internal', pick = 0, done = '';
const tabs = $('#dd-ex');
tabs.innerHTML = Object.entries(EX).map(([k, e]) => `<button type="button" data-v="${k}" aria-pressed="${k == ex}">${e.tab}</button>`).join('');

const option = (o, i, e) => {
  const body = o.facts ? `<dl class="dc-f">${o.facts.map(([k, v, warn]) => `<dt>${esc(k)}</dt><dd${warn ? ' class="warn"' : ''}>${esc(v)}</dd>`).join('')}</dl>`
    : `<span class="ui-help">${esc(o.line)}</span>`;
  const on = e.kind == 'act' && i == pick;
  return `<button type="button" class="dc${on ? ' sel' : ''}" role="${e.kind == 'act' ? 'radio' : 'button'}"${e.kind == 'act' ? ` aria-checked="${on}"` : ''} data-i="${i}"><span class="dc-l">${esc(o.label)}</span>${body}${e.kind == 'next' ? chev : ''}</button>`;
};
const draw = (focus) => {
  const e = EX[ex], o = e.options[pick], warn = e.kind == 'act' && o.facts?.some(f => f[2]);
  $('#m-dd').innerHTML = done ? `<div class="ui-dialog dd"><p class="ui-help" style="margin:0">${esc(done)}</p><div class="ui-foot"><button type="button" class="ui-btn" data-again>Show it again</button></div></div>`
    : `<div class="ui-dialog dd" role="dialog" aria-labelledby="dd-t"><h4 class="ui-title" id="dd-t">${esc(e.title)}</h4><p class="dd-m">${esc(e.message)}</p>
      <div class="dc-list"${e.kind == 'act' ? ' role="radiogroup" aria-labelledby="dd-t"' : ''}>${e.options.map((o, i) => option(o, i, e)).join('')}</div>
      ${e.help ? `<p class="ui-help dd-h">${esc(e.help)}</p>` : ''}
      <div class="ui-foot"><button type="button" class="ui-btn" data-cancel>${esc(e.cancel || 'Cancel')}</button>${e.kind == 'act' ? `<button type="button" class="ui-btn primary${warn ? ' danger' : ''}" data-go>${esc(o.label)}</button>` : ''}</div></div>`;
  if (focus) $(`#m-dd .dc[data-i="${pick}"]`)?.focus();
};
const finish = (what) => { done = what; draw(); $('#m-dd [data-again]')?.focus(); };
tabs.addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b) return; ex = b.dataset.v; pick = 0; done = ''; draw(); });
$('#m-dd').addEventListener('click', ev => {
  const e = EX[ex];
  if (ev.target.closest('[data-again]')) { done = ''; draw(true); return; }
  if (ev.target.closest('[data-cancel]')) { finish(e.cancel ? 'Nothing changed. Ennous will ask again later.' : 'Closed. Nothing changed.'); return; }
  if (ev.target.closest('[data-go]')) { finish(`Chose “${e.options[pick].label}”.`); return; }
  const c = ev.target.closest('.dc'); if (!c) return;
  pick = +c.dataset.i;
  if (e.kind == 'next') finish(`Opens the next step for “${e.options[pick].label}”.`); else draw(true);
});
$('#m-dd').addEventListener('keydown', ev => {
  const e = EX[ex]; if (done) return;
  if (ev.key == 'Escape') { ev.preventDefault(); $('#m-dd [data-cancel]').click(); return; }
  if (!ev.target.closest('.dc')) return;
  const n = e.options.length;
  if (ev.key == 'ArrowDown' || ev.key == 'ArrowUp') {
    ev.preventDefault(); pick = (pick + (ev.key == 'ArrowDown' ? 1 : n - 1)) % n;
    if (e.kind == 'act') draw(true); else $(`#m-dd .dc[data-i="${pick}"]`).focus();
  } else if (ev.key == 'Enter' && e.kind == 'act') { ev.preventDefault(); $('#m-dd [data-go]').click(); }
});
draw();
}
