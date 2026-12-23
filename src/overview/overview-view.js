/**
 * The Overview's View popover: what it shows, and at what size. It opens
 * beside the panel rather than over it, so each change is seen as it is
 * made.
 */
import { openPopover } from "../ui/popover.js";
import { installSliderFill, row, slider, switchBox } from "../ui/controls.js";

const SHOWN = [
  ["overviewShowParagraphs", "Paragraph text"],
  ["overviewShowNumbers", "Section numbers"],
  ["overviewShowComments", "Comments"],
  ["overviewShowFlags", "Flags"],
  ["overviewShowFlagTypes", "Show type", "flags"],
  ["overviewWrapFlagText", "Wrap long flags", "flags"],
];
const SIZES = [
  ["overviewBodyFontSize", "Paragraph", 1, 12, 0.5],
  ["overviewHeadingFontSize", "Heading", 8, 20, 1],
  ["overviewFlagFontSize", "Flag", 8, 18, 1],
  ["overviewLineGap", "Line gap", 0, 8, 0.5],
];

/** `settings()` reads the values as they are; `onShown` / `onSize` follow
 *  a change to a switch or a slider. */
export function openOverviewView(anchor, panel, state, { settings, onShown, onSize }) {
  const s = settings();
  const offFor = (needs) => needs === "flags" && !settings().overviewShowFlags;
  const popover = openPopover(anchor, `
    <h2 class="ui-label">View</h2>
    ${SHOWN.map(([key, label, needs]) => row({
      label, for: key,
      className: needs ? `is-sub${offFor(needs) ? " is-off" : ""}` : "",
      control: switchBox(key, s[key], { disabled: offFor(needs), "data-needs": needs }),
    })).join("")}
    <h2 class="ui-label overview-view-sizes">Sizes</h2>
    ${SIZES.map(([key, label, min, max, step]) => row({
      label, for: key, control: slider({ id: key, min, max, step, value: s[key], text: `${s[key]}px` }),
    })).join("")}`, { label: "Overview view options", className: "overview-view", beside: panel });
  if (!popover) return;
  installSliderFill(popover.el);

  popover.el.addEventListener("input", ({ target }) => {
    const isSwitch = target.type === "checkbox";
    const value = isSwitch ? target.checked : parseFloat(target.value);
    state.settings[target.id] = value;
    state.updateSettings({ [target.id]: value });
    if (!isSwitch) {
      target.nextElementSibling.textContent = `${value}px`;
      onSize();
      return;
    }
    for (const box of popover.el.querySelectorAll("[data-needs]")) {
      box.disabled = offFor(box.dataset.needs);
      box.closest(".ui-row").classList.toggle("is-off", box.disabled);
    }
    onShown();
  });
}
