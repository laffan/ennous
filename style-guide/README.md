# Ennous style guide

These are the visual rules for every panel, bar, menu, popover and dialog in
Ennous. Follow them whenever you add or change interface. If a feature needs
something these rules and the shared layer don't cover, change the shared
layer (and this guide), not the feature.

The rules come from the interface proposal that unified the app's controls.
The shared layer that carries them out is already in the code, and the code
is the source of truth for exact values:

| What | Where |
| --- | --- |
| Tokens, containers and every control's look | `src/styles/ui.css` |
| Markup builders: `row`, `switchBox`, `slider`, `thinSlider`, `select`, `segmented`, `colorDots`, `numberField`, `button` | `src/ui/controls.js` |
| Popovers (`openPopover`) | `src/ui/popover.js` |
| Menus (`openMenu`) | `src/ui/menu.js` |
| Dialogs, confirms, notices, prompts (`openDialog`, `askConfirm`, `showNotice`, …) | `src/ui/dialog.js` |
| Contrast of secondary text per style | `src/ui/ui-inks.js` |
| Stacking heights (`--z-…`) | `src/styles/base.css` |
| How the layer works in detail | README-TECHNICAL.md, "Shared controls" |

## The interactive guide

`interactive/index.html` shows every rule below as a working mockup: the
Overview sidebar, zen bar, style editor, notebook toolbar and brush editors,
PDF bar, settings, both finds, the to-do list, decision dialogs and others, switchable between
four styles. Open it in a browser straight from the folder; it needs no build.
It is a picture of the rules, not code to copy: its `ui.css` is a standalone
copy with older class names, so build with `src/styles/ui.css` and
`src/ui/controls.js`, and where the page and the code differ, the code wins.

## Before you finish

Run `npm run check:ui`. It flags the system's `alert`/`confirm`/`prompt`,
hand-made checkboxes, sliders and menus, numeric `z-index` values and accent
blues. If a line really has to differ, say why on that line with
`ui-ok: <reason>`.

## The seven rules

1. **The interface is ink.** Controls use the active style's text colour
   (`--fg`) at a few fixed strengths. Colour is reserved for the user's
   content (flags, brushes, styles) and for destructive actions. There is no
   accent colour, and no blue.
2. **Each state has one look.** Selected is a 14% ink fill
   (`--ui-selected`), everywhere. On, amount and confirm are solid ink.
   Hover is a lighter fill (`--ui-hover`). Never mark selection with an
   outline, underline, left bar, raised tab or icon colour alone.
3. **Every setting is a row.** Label left, control right, help text under
   the label and inside the row's divider (`row()`, `.ui-row`). Help text
   wraps inside the label column and never runs under the control.
4. **There are five containers:** docked panel, popover, floating bar,
   dialog, settings window. Each has one radius, one shadow and one padding
   (`.ui-float`, `.ui-popover`, `.ui-bar`, `.ui-dialog`). Don't invent a
   sixth.
5. **Closing is predictable.** A popover or floating list closes on a click
   outside it or Escape, and has no close button. A docked panel has a close
   button. Cancel appears only when nothing applies until you confirm, and
   then sits beside a button that names the action ("Replace 14", "Delete",
   not "OK" or "Confirm").
6. **Labels are plain.** Sentence case, positive wording ("Use heading
   colour", not "Suppress colour"), no uppercase section titles, no jargon.
   A label says what the control does ("Size", not "Font").
7. **Lines divide, fills hold.** A hairline (`--ui-line`) only separates two
   things, and runs edge to edge; dividers in a bar run its full height.
   Anything you can type in or open is a fill (`--ui-field`) with no
   outline. Cells that belong together are joined and rounded only at the
   ends (`segmented()`). Colours are the exception: they are dots
   (`colorDots()`), and the chosen dot gets a ring clear of it.

## Tokens

Everything is derived from the active style's `--fg` and `--bg`, set on the
`.ui` container (not `:root`), so controls follow whatever style is on. Opt
in with `class="ui"`; nothing in the layer applies outside one. Use the
tokens; don't write raw greys, radii, shadows or font sizes.

| Token | Use |
| --- | --- |
| `--ui-ink` | Primary text, solid "on" states, primary buttons |
| `--ui-ink-2` | Secondary text and help. Its strength is computed per style so small text reaches 4.5:1; never use a fixed grey such as `#888` |
| `--ui-ink-3` | Disabled |
| `--ui-line` | Hairlines |
| `--ui-field` / `--ui-field-hover` | Fields, menus, buttons, segmented controls |
| `--ui-hover` | Hover |
| `--ui-selected` | Selected, everywhere |
| `--ui-track` | Slider and switch tracks, progress |
| `--ui-surface` | Floating surfaces (raised a little on dark styles) |
| `--ui-danger` | Destructive actions only |
| `--ui-radius`, `--ui-radius-float`, `--ui-radius-dialog` | 6, 10 and 12px |
| `--ui-row-height`, `--ui-control` | 32 and 22px; 44 and 34px on touch screens |
| `--ui-shadow-float`, `--ui-shadow-dialog` | The only two shadows |

Type: 13px system UI for controls, 12px for help, 15px semibold for titles
(`.ui-title`), 13px semibold for labels (`.ui-label`). Numbers that change
use tabular figures.

## Controls

Use the builder, not hand-made markup.

- **Buttons:** `button(label, { kind })`, kind `""`, `primary`, `quiet` or
  `danger`. A button is a fill with no outline.
  `quiet` is for secondary actions such as "Reset to defaults".
- **Icon buttons:** `.ui-icon-button`, 28px, ink-2 until hovered or pressed.
- **Switch:** `switchBox()` for on/off. No checkboxes.
- **Slider:** `slider()` with its value shown beside it. `thinSlider()` is
  the knobless compact version, only for places a full slider can't fit.
- **Choice of a few:** `segmented()`. Never underlined tabs. When a label alone
  doesn't say what an option does, give each a help line and they stack, as in
  New desk's "Where should desk files be stored?". What only one option needs
  is part of it: under its help line, in the same shading, with no label of
  its own (`more`). Import, under it, is the same control.
- **Choice of many:** `select()` or `openMenu()`.
- **Colour:** `colorDots()` for one of a set; `.ui-swatch` with the in-app
  picker (`ui/color-picker.js`) for any colour.
- **Lists** (sidebar, outline, settings navigation, menus): `.ui-list` rows.
- **Dialogs:** `openDialog()` and its helpers. Never the browser's `alert`,
  `confirm` or `prompt`. The page behind is dimmed by the shared backdrop;
  don't give a dialog a backdrop strength of its own.

## Decision dialogs

A dialog that asks for one of a few paths (`showChoiceModal` in
`src/ui/dialog.js`). Each option is the action itself: a short label, what it
does as a few matching facts, and a chevron. Click one and it happens. The
interactive guide shows four of them working.

- The title names the decision. The message says, in one sentence, what is
  true whichever you pick.
- Each option's label is the action in a few words ("Copy into Ennous"),
  not a sentence. The usual choice comes first.
- What differs sits under the label as at most three short facts, with the
  same names in every option, so the eye runs down one column:
  "The folder: Stays as it is" against "The folder: No longer a desk". If
  only one thing differs, it is one line under 60 characters. Never a
  paragraph inside a button.
- Advice that helps you choose but isn't a consequence goes in one help line
  under the options.
- Every option ends in a chevron, and clicking it does it, or opens its next
  step. Nothing is selected first, and there is no second button to find.
  Arrow keys move between options, Enter takes one, Escape cancels.
- The only button is Cancel, and it says what it does when it does more
  than close: "Decide later".
- A consequence that can't be undone is in `--ui-danger`. Its option opens a
  short confirmation (`askConfirm`) that names the action on a danger
  button, beside Cancel.

`showChoiceModal` draws this: each option takes `facts` (`{ name, value,
danger }`) or one `line`, and `confirm: { title, message }` for one that
can't be undone; the dialog takes `help` and `cancelLabel`. Its four
dialogs follow it: making a desk internal (`sync/desk-internalize.js`), the
two edit conflicts (`sync/doc-conflict.js`) and convert project
(`sidebar/files-panel-actions.js`).

It is for a choice that is the whole question. One setting among several, like
where a new desk's files are stored, is a stacked `segmented()` in the dialog
that has the others (`sidebar/new-desk-flow.js`), not a dialog before it.

## Patterns to keep

These came out of the proposal and apply wherever the same thing appears.

- Floating bars (zen, notebook, find) are the same `.ui-bar`, cut into cells
  by full-height dividers. A command's shortcut sits inside the bar with it.
- The PDF viewer's bar is docked in its own band under the pages, never
  floating over them. Pages are fitted to the space above it, and in a
  narrow pane the bar scrolls sideways and stays one row.
- A setting that appears in two places uses the same name and the same
  control in both.
- Flags are a coloured dot and text. A missing flag adds a tint of its own
  colour behind the text; it is the only flag with a fill.
- A button that acts on many things says how many: "Replace 14",
  "Replace 37 in 6 documents". "1 of 14", not "1/14".
- Anything that writes across the desk asks first, and the confirmation says
  what it will and won't touch.
- Hierarchy comes from indent and weight, not vertical rules or underlines.
- The active to-do is solid ink. It is the one place a fill marks a row,
  because only one can be active.
- Touch: targets follow Apple's 44pt guidance; the touch-screen token
  values above handle this for shared controls.
- The notebook's mini brush editor is the one deliberate exception to the
  shared sizes, because canvas matters more there than consistency. It
  still uses the shared colours and states.
