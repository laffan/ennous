/**
 * The questions asked before a desk changes where it is kept, said the
 * same from Settings (its own window on a desktop) as from the desk menus
 * and the command palette. Nothing here touches a desk: desk-storage.js
 * does the work.
 */
import { askConfirm, showChoiceModal } from "../ui/dialog.js";

/** Before a desk kept in `from` ("app" or "folder") goes into iCloud. */
export const askToMoveToICloud = (name, from) => askConfirm({
  title: `Move “${name}” to iCloud?`,
  message: from === "folder"
    ? "Its files move out of the folder into iCloud. It can be opened on every device signed in to your iCloud account; anything else using the folder loses the desk."
    : "Its files move into iCloud. It can be opened on every device signed in to your iCloud account, and they all edit the same desk.",
  confirmLabel: "Move to iCloud",
});

/** Before a desk in iCloud goes into a folder. */
export const askToLeaveICloud = (name) => askConfirm({
  title: `Move “${name}” out of iCloud?`,
  message: "Its files move into the folder you choose next. Your other devices lose the desk, unless that folder is synced to them too.",
  confirmLabel: "Choose a folder",
  danger: true,
});

/** Before a desk in iCloud is closed on this device only. */
export const askToCloseHere = (name) => askConfirm({
  title: `Close “${name}” on this device?`,
  message: "It stays in iCloud and on your other devices. You can open it here again.",
  confirmLabel: "Close here",
});

/** "copy" or "move", or null to leave the desk in the `place` ("folder" or
 *  "icloud") it has. */
export function askHowToInternalize(name, place) {
  const cloud = place === "icloud";
  const there = cloud ? "The desk in iCloud" : "The folder";
  return new Promise((resolve) => showChoiceModal({
    title: `Make “${name}” internal`,
    message: `An internal desk lives inside Ennous on this device, not in ${cloud ? "iCloud" : "a folder on disk"}.`,
    options: [
      {
        id: "copy",
        label: "Copy into Ennous",
        facts: [{ name: there, value: "Stays as it is" }, { name: "Other devices", value: "Keep using it" }],
      },
      {
        id: "move",
        label: "Move into Ennous",
        facts: [
          { name: there, value: cloud ? "Removed" : "No longer a desk", danger: true },
          { name: "Other devices", value: "Lose the desk", danger: true },
        ],
        confirm: {
          title: `Move “${name}” into Ennous?`,
          message: `${cloud ? "It is taken out of iCloud," : "The folder stops being a desk,"} on this device and every other. This can't be undone.`,
        },
      },
    ],
    onPick: resolve,
    onCancel: () => resolve(null),
  }));
}
