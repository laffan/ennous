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
/* A click on an option does it, or opens its next step. An option that can't be undone asks once more. */
const EX = {
  internal: { tab: 'Make internal', title: 'Make “Channels” internal',
    message: 'An internal desk lives inside Ennous, not in a folder on disk.',
    options: [
      { label: 'Copy into Ennous', facts: [['The folder', 'Stays as it is'], ['Other devices', 'Keep using it']] },
      { label: 'Move into Ennous', facts: [['The folder', 'No longer a desk', 1], ['Other devices', 'Lose the desk', 1]],
        confirm: ['Move “Channels” into Ennous?', 'The folder stops being a desk, on this device and every other. This can’t be undone.'] }] },
  conflict: { tab: 'Edit conflict', title: '“Chapter 3” changed on another device', cancel: 'Decide later',
    message: 'Both devices edited it, and the edits overlap. Every version is kept in Versions, whichever you pick.',
    options: [
      { label: 'Keep both', facts: [['In “Chapter 3”', 'The other device’s edits'], ['Beside it', 'A copy of yours']] },
      { label: 'Keep mine', facts: [['In “Chapter 3”', 'Your edits'], ['Beside it', 'Nothing']] },
      { label: 'Use theirs', facts: [['In “Chapter 3”', 'The other device’s edits'], ['Beside it', 'Nothing']] }] },
  gone: { tab: 'Document gone', title: '“Notes” is gone from the desk folder', cancel: 'Decide later',
    message: 'Another device deleted or moved it while it had unsaved edits here. Your version is in Versions.',
    options: [
      { label: 'Save as a new document', line: 'Same place, same name.' },
      { label: 'Let it go', line: 'Nothing is written.' }] },
  project: { tab: 'Convert project', title: 'Convert “Essays”', message: 'Everything in it comes along, whichever you pick.',
    options: [
      { label: 'Make it a folder', facts: [['Documents', 'Stay where they are'], ['The project', 'Loses its joined view, order and numbering']] },
      { label: 'Make it a desk', facts: [['Documents', 'Copied into a new desk'], ['The project', 'Kept in this desk’s Archive']] },
      { label: 'Make it one document', facts: [['Documents', 'Become its tabs; their versions are deleted', 1], ['The project', 'Replaced; other files go in a folder beside it']],
        confirm: ['Convert “Essays” to a document?', 'Its documents become tabs, and their versions are deleted. This can’t be undone.'] }] },
};
const chev = '<svg viewBox="0 0 16 16" class="dc-chev" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
let ex = 'internal', step = 'ask', pick = 0, done = '';
const tabs = $('#dd-ex');
tabs.innerHTML = Object.entries(EX).map(([k, e]) => `<button type="button" data-v="${k}" aria-pressed="${k == ex}">${e.tab}</button>`).join('');

const option = (o, i) => {
  const body = o.facts ? `<dl class="dc-f">${o.facts.map(([k, v, warn]) => `<dt>${esc(k)}</dt><dd${warn ? ' class="warn"' : ''}>${esc(v)}</dd>`).join('')}</dl>`
    : `<span class="ui-help">${esc(o.line)}</span>`;
  return `<button type="button" class="dc" data-i="${i}"><span class="dc-l">${esc(o.label)}</span>${body}${chev}</button>`;
};
const draw = (focus) => {
  const e = EX[ex], o = e.options[pick], box = $('#m-dd');
  if (step == 'done') box.innerHTML = `<div class="ui-dialog dd"><p class="ui-help" style="margin:0">${esc(done)}</p><div class="ui-foot"><button type="button" class="ui-btn" data-again>Show it again</button></div></div>`;
  else if (step == 'confirm') box.innerHTML = `<div class="ui-dialog dd dd-c" role="alertdialog" aria-labelledby="dd-t"><h4 class="ui-title" id="dd-t">${esc(o.confirm[0])}</h4><p class="dd-m">${esc(o.confirm[1])}</p>
      <div class="ui-foot"><button type="button" class="ui-btn" data-back>Cancel</button><button type="button" class="ui-btn primary danger" data-go>${esc(o.label)}</button></div></div>`;
  else box.innerHTML = `<div class="ui-dialog dd" role="dialog" aria-labelledby="dd-t"><h4 class="ui-title" id="dd-t">${esc(e.title)}</h4><p class="dd-m">${esc(e.message)}</p>
      <div class="dc-list">${e.options.map(option).join('')}</div>
      ${e.help ? `<p class="ui-help dd-h">${esc(e.help)}</p>` : ''}
      <div class="ui-foot"><button type="button" class="ui-btn" data-cancel>${esc(e.cancel || 'Cancel')}</button></div></div>`;
  if (focus) (step == 'ask' ? $(`#m-dd .dc[data-i="${pick}"]`) : $('#m-dd .ui-foot .ui-btn'))?.focus({ preventScroll: true });
};
const go = (s, what = '') => { step = s; done = what; draw(true); };
tabs.addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b) return; ex = b.dataset.v; pick = 0; go('ask'); });
$('#m-dd').addEventListener('click', ev => {
  const e = EX[ex], t = ev.target;
  if (t.closest('[data-again]')) return go('ask');
  if (t.closest('[data-back]')) return go('ask');
  if (t.closest('[data-cancel]')) return go('done', e.cancel ? 'Nothing changed. Ennous will ask again later.' : 'Closed. Nothing changed.');
  if (t.closest('[data-go]')) return go('done', `Done: “${e.options[pick].label}”.`);
  const c = t.closest('.dc'); if (!c) return;
  pick = +c.dataset.i; const o = e.options[pick];
  if (o.confirm) go('confirm'); else go('done', `Done: “${o.label}”.`);
});
$('#m-dd').addEventListener('keydown', ev => {
  if (step == 'done') return;
  if (ev.key == 'Escape') { ev.preventDefault(); $(step == 'confirm' ? '#m-dd [data-back]' : '#m-dd [data-cancel]').click(); return; }
  if (step != 'ask' || !ev.target.closest('.dc') || !/^Arrow(Up|Down)$/.test(ev.key)) return;
  ev.preventDefault(); const n = EX[ex].options.length;
  pick = (pick + (ev.key == 'ArrowDown' ? 1 : n - 1)) % n; $(`#m-dd .dc[data-i="${pick}"]`).focus();
});
draw();
}
