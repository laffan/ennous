/**
 * Desk-scoped (and cross-desk: Courier and cards, the focus timer, the wall clock, writing progress) command palette entries — split out of
 * `command-palette-commands.js` to keep that file under the 700-line cap.
 *
 * `buildDeskCommands(ctx)` returns the same command descriptors
 * `buildCommands` builds inline for everything else; the caller spreads
 * them into its list in place. `ctx` carries the pieces the entries need
 * from the parent scope: the shared icon set, the platform flags, the
 * desk picker, and the "which node is open right now" resolver.
 */

import { getDeskRatchet, setDeskShowName } from "./state/state-desks.js";
import { deskIconName, deskShowsName } from "./ui/custom-icons.js";
import { toggleDeskRatchet } from "./state/state-modes.js";
import { getTimer, isTimerRunning, deleteTimer } from "./timer/timer-store.js";
import { toggleClock, getClock } from "./clock/clock-store.js";
import { hasCardsToSend, sendSurfaceCardsToInbox } from "./cards/card-inbox.js";
import { hasSelectedCards, copySelectedCards } from "./cards/card-copy.js";
import { currentProjectNode } from "./progress/progress-data.js";
import { openSettingsWindow } from "./settings/settings-ui.js";
import { canRenameDesk, deskPlace, icloudReady } from "./sync/icloud.js";

// Stopwatch — a round face with a crown and a single hand.
const timerIcon = `<svg viewBox="0 0 24 24"><circle cx="12" cy="13.5" r="7.5"/><path d="M10 3 H14 M12 3 V6 M12 13.5 V9.5 M17.8 7.7 L19.3 6.2"/></svg>`;
// Progress — a month's bars.
const progressIcon = `<svg viewBox="0 0 24 24"><path d="M4 20 H20 M7 17 V12 M11 17 V7 M15 17 V10 M19 17 V5"/></svg>`;
// Desk Dashboard — a 2 × 2 grid of cards.
const dashboardIcon = `<svg viewBox="0 0 24 24"><rect x="4" y="4" width="6.5" height="6.5" rx="1.25"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.25"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.25"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.25"/></svg>`;
// Wall clock — a plain face with two hands.
const clockIcon = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7 V12 L15.5 14"/></svg>`;

export function buildDeskCommands({ state, icons, typeIcons, desktop, ipad, enterDeskPicker, currentFileTreeNodeId }) {
  const multiDesk = (s) => (s.settings?.desks || []).length >= 2;
  return [
    // Desk Ratchet — the timed Ratchet session's rules with no clock,
    // applied to every Doc in the desk and remembered between sessions.
    // One row whose label reads the current state rather than a pair of
    // start / stop entries, and `shared` context so it can be turned
    // off from a notebook (which the mode never touched anyway).
    { id: "desk-ratchet", section: "Desks", icon: icons.ratchet, shortcutKey: null, ctx: "shared",
      label: getDeskRatchet(state) ? "Stop Desk ratchet mode" : "Start Desk ratchet mode",
      action: (s) => toggleDeskRatchet(s) },
    // While it is on, its way out is also pinned with the other running
    // modes at the top of the palette.
    { id: "desk-ratchet-off", section: "Active Modes", icon: icons.ratchet, shortcutKey: null, ctx: "shared",
      label: "Disable Desk Ratchet mode", keywords: "ratchet forward only stop end turn off",
      hiddenIf: (s) => !getDeskRatchet(s),
      action: (s) => toggleDeskRatchet(s) },
    // The desk switcher. Its old name stays searchable, and "open desk" /
    // "go to desk" find it. (The shortcut that used to open it opens the
    // Desk Dashboard now.)
    { id: "desk-switch", section: "Desks", label: "Open Desk Switcher", icon: icons.desk, shortcutKey: null, ctx: "shared",
      keywords: "switch desks change go to open desk picker choose select jump",
      hiddenIf: (s) => !multiDesk(s),
      keepOpen: true,
      action: (s, p) => enterDeskPicker(p, s) },
    // Every desk as a card: icon and name, YOU ARE HERE, recent edits
    // (sidebar/desk-dashboard.js). Also the sidebar footer's grid button
    // and "Dashboard" in the desk switcher.
    { id: "desk-dashboard", section: "Desks", label: "View Desk Dashboard", icon: dashboardIcon, shortcutKey: "shortcutSwitchDesks", ctx: "shared",
      keywords: "desks overview grid all desks summary home",
      hiddenIf: (s) => !multiDesk(s),
      action: async (s) => (await import("./sidebar/desk-dashboard.js")).openDeskDashboard(s) },
    // A tiny-icons glyph the desk switcher shows in place of the desk's
    // name; the picker's Reset puts the name back (sidebar/change-icon.js).
    { id: "desk-icon", section: "Desks", label: "Change Desk Icon", icon: icons.desk, shortcutKey: null, ctx: "shared",
      keywords: "desk icon glyph symbol emblem picture",
      hiddenIf: (s) => !s.getActiveDesk?.(),
      action: async (s) => (await import("./sidebar/change-icon.js")).changeDeskIcon(s) },
    // With an icon in the corner the desk's name is hidden by default;
    // this puts it back beside the icon, and takes it away again. One
    // row whose label reads the current state, like Desk ratchet.
    { id: "desk-name-toggle", section: "Desks", icon: icons.desk, shortcutKey: null, ctx: "shared",
      label: deskShowsName(state, state.getActiveDesk?.()?.id) ? "Hide Desk Name" : "View Desk Name",
      keywords: "desk name icon show label title corner switcher",
      hiddenIf: (s) => !deskIconName(s, s.getActiveDesk?.()?.id),
      action: (s) => {
        const id = s.getActiveDesk?.()?.id;
        if (id) void setDeskShowName(s, id, !deskShowsName(s, id));
      } },
    // Asks where the desk's files are kept as well as its name, so it is
    // also the way to turn a folder into a desk, or to join the one another
    // device keeps there: what "Use Local Folder as Desk" was for, which
    // still finds it. See sidebar/new-desk-flow.js.
    { id: "desk-new", section: "Desks", label: "New desk", icon: icons.desk, shortcutKey: null, ctx: "shared",
      keywords: "create add use local folder as desk open adopt existing icloud dropbox syncthing sync between devices",
      action: async (s) => { await (await import("./sidebar/new-desk-flow.js")).startNewDeskFlow(s); } },
    { id: "desk-send", section: "Desks", label: "Send this file to another desk", icon: icons.desk, shortcutKey: null, ctx: "shared",
      hiddenIf: (s) => !multiDesk(s) || !currentFileTreeNodeId(s),
      action: async (s) => {
        const id = currentFileTreeNodeId(s);
        if (!id) return;
        const m = await import("./sidebar/send-to-desk-modal.js");
        m.openSendToDeskModal(s, id, "send");
      } },
    { id: "desk-copy", section: "Desks", label: "Copy this file to another desk", icon: icons.desk, shortcutKey: null, ctx: "shared",
      hiddenIf: (s) => !multiDesk(s) || !currentFileTreeNodeId(s),
      action: async (s) => {
        const id = currentFileTreeNodeId(s);
        if (!id) return;
        const m = await import("./sidebar/send-to-desk-modal.js");
        m.openSendToDeskModal(s, id, "copy");
      } },
    // Two-column planner: pick material out of every *other* desk, drop
    // it into the active desk's tree, then copy the whole batch at once.
    { id: "desk-copy-files", section: "Desks", label: "Copy Files from other Desks", icon: icons.desk, shortcutKey: null, ctx: "shared",
      hiddenIf: (s) => !multiDesk(s),
      action: async (s) => {
        const m = await import("./sidebar/copy-from-desks-modal.js");
        m.openCopyFromDesksModal(s);
      } },
    // Where each desk is kept, and what is in iCloud but not open here.
    { id: "desk-storage", section: "Desks", label: "Where Desks Are Kept", icon: icons.desk, shortcutKey: null, ctx: "shared",
      keywords: `sync settings storage location folder dropbox syncthing devices${icloudReady() ? " icloud open" : ""}`,
      hiddenIf: () => !desktop && !ipad,
      action: (s) => openSettingsWindow(s, { tab: "sync", subTab: "desks" }) },
    { id: "desk-move-icloud", section: "Desks", label: "Move Desk to iCloud…", icon: icons.desk, shortcutKey: null, ctx: "shared",
      keywords: "sync devices ipad mac cloud store",
      hiddenIf: (s) => !icloudReady() || !s.getActiveDesk?.() || deskPlace(s, s.getActiveDesk().id) === "icloud",
      action: async (s) => (await import("./sync/desk-storage.js")).moveDeskToICloud(s, s.getActiveDesk().id) },
    // Local desks: move the active desk's folder out of app data / back
    // in, or reveal it.
    { id: "desk-make-local", section: "Desks", label: "Make Desk Local…", icon: icons.desk, shortcutKey: null, ctx: "shared",
      hiddenIf: (s) => (!desktop && !ipad) || !s.getActiveDesk?.() || !!s.deskRoots?.[s.getActiveDesk()?.id],
      action: async (s) => {
        const desk = s.getActiveDesk();
        if (desk) await (await import("./sync/desk-roots.js")).makeDeskLocal(s, desk.id);
      } },
    // Asks whether to copy the folder in (leaving it for other devices)
    // or move its files in — see sync/desk-internalize.js.
    { id: "desk-make-internal", section: "Desks", label: "Convert Local Desk to Internal", icon: icons.desk, shortcutKey: null, ctx: "shared",
      keywords: "make desk internal local folder copy move back",
      hiddenIf: (s) => (!desktop && !ipad) || !s.deskRoots?.[s.getActiveDesk?.()?.id],
      action: async (s) => {
        const desk = s.getActiveDesk();
        if (desk) await (await import("./sync/desk-internalize.js")).convertLocalDeskToInternal(s, desk.id);
      } },
    // A local desk is named by its folder, so renaming one renames the
    // folder. Not a picked one on iOS: renaming a folder writes to its
    // parent directory, which iOS's security scope over the folder itself
    // does not cover — Move Local Folder is the iPad's answer.
    { id: "desk-rename-local", section: "Desks", label: "Rename Desk and Folder…", icon: icons.desk, shortcutKey: null, ctx: "shared",
      keywords: "rename local desk folder typo name",
      hiddenIf: (s) => (!desktop && !ipad) || !s.deskRoots?.[s.getActiveDesk?.()?.id] || !canRenameDesk(s, s.getActiveDesk().id),
      action: async (s) => {
        const desk = s.getActiveDesk?.();
        if (!desk) return;
        const { showPromptModal, showNotice, errorText } = await import("./ui/dialog.js");
        showPromptModal({
          title: "Rename desk and its folder",
          note: "This desk lives in a folder on disk; the folder is renamed to match.",
          label: "Name",
          initialValue: desk.name || "",
          confirmLabel: "Rename",
          onConfirm: async (name) => {
            try { await s.renameDesk(desk.id, name); }
            catch (e) { void showNotice("Couldn't rename the desk", errorText(e)); }
          },
        });
      } },
    // Saving the folder in the wrong place used to be unfixable from
    // inside Ennous; this is the way out. The files are censused before
    // and after, and a move that loses one is rolled back.
    { id: "desk-move-folder", section: "Desks", label: "Move Local Folder…", icon: icons.desk, shortcutKey: null, ctx: "shared",
      keywords: "move local desk folder relocate elsewhere location",
      hiddenIf: (s) => (!desktop && !ipad) || !s.deskRoots?.[s.getActiveDesk?.()?.id],
      action: async (s) => {
        const desk = s.getActiveDesk?.();
        if (desk) await (await import("./sync/desk-relocate.js")).moveLocalDeskFolder(s, desk.id);
      } },
    { id: "desk-reveal-folder", section: "Desks", label: "Reveal Desk Folder", icon: icons.desk, shortcutKey: null, ctx: "shared",
      hiddenIf: (s) => !desktop || !s.deskRoots?.[s.getActiveDesk?.()?.id],
      action: async (s) => {
        const desk = s.getActiveDesk();
        if (desk) await (await import("./sync/desk-roots.js")).revealDeskRoot(s, desk.id);
      } },
    { id: "desk-convert-folder", section: "Desks", label: "Convert folder to desk", icon: icons.desk, shortcutKey: null, ctx: "shared",
      keepOpen: true,
      action: async (s, p) => (await import("./state/state-desks-ops.js")).enterConvertFolderPicker(p, s, { typeIcons, fallbackIcon: icons.desk }) },
    { id: "desk-collapse", section: "Desks", label: "Collapse desk into folder", icon: icons.desk, shortcutKey: null, ctx: "shared",
      keepOpen: true,
      hiddenIf: (s) => !multiDesk(s),
      action: async (s, p) => (await import("./state/state-desks-ops.js")).enterCollapseDeskPicker(p, s, { fallbackIcon: icons.desk }) },
    // Archiving replaces deleting a desk, so there has to be somewhere to
    // find what was archived — and to build a new desk back out of it.
    // Courier is normally triple-tapped Shift; the palette entry is the
    // way in without a hardware keyboard.
    { id: "courier", section: "Create", label: "Courier — send a quick note", icon: icons.sticky, shortcutKey: null, ctx: "shared",
      keywords: "send note sticky append triple shift",
      action: async (s) => (await import("./courier/courier-sheet.js")).openCourier(s) },
    // Every card in the document or notebook in front of the user, to the
    // CARDS notebook in the Inbox — where Courier's cards go.
    { id: "send-cards-to-inbox", section: "Create", label: "Send Cards to Inbox", icon: icons.sticky, shortcutKey: null, ctx: "shared",
      keywords: "cards CARDS notebook inbox collect move",
      hiddenIf: (s) => !hasCardsToSend(s),
      action: (s) => { void sendSurfaceCardsToInbox(s); } },
    // The words of the cards selected on a canvas, for pasting elsewhere.
    { id: "copy-card-content", section: "Create", label: "Copy card content", icon: icons.sticky, shortcutKey: null, ctx: "shared",
      keywords: "cards clipboard text copy selected",
      hiddenIf: (s) => !hasSelectedCards(s),
      action: (s) => { void copySelectedCards(s); } },
    // Focus timer — one at a time, shared by every desk, so `shared`
    // context. Start is hidden while one runs (Delete first); a finished
    // timer can simply be replaced. Delete sits with the turn-offs at the
    // top of the palette for as long as there is a timer to delete.
    { id: "timer-start", section: "Writing", label: "Start timer", icon: timerIcon, shortcutKey: null, ctx: "shared",
      keywords: "focus pomodoro countdown break session clock",
      hiddenIf: (s) => isTimerRunning(s),
      action: async (s) => (await import("./timer/timer-sheet.js")).openTimerSheet(s) },
    { id: "timer-delete", section: "Active Modes", label: "Cancel timer", icon: timerIcon, shortcutKey: null, ctx: "shared",
      keywords: "turn off delete stop clear focus pomodoro countdown alarm",
      hiddenIf: (s) => !getTimer(s),
      action: (s) => deleteTimer(s) },
    // The wall clock is app-wide, like the timer: the toggle outlives a
    // desk switch (clock/clock-store.js).
    { id: "clock-toggle", section: "View", label: "Toggle clock", icon: clockIcon, shortcutKey: null, ctx: "shared",
      keywords: "wall analog time alarm show hide",
      action: (s) => toggleClock(s) },
    { id: "clock-hide", section: "Active Modes", label: "Hide clock", icon: clockIcon, shortcutKey: null, ctx: "shared",
      keywords: "wall analog time turn off close",
      hiddenIf: (s) => !getClock(s).visible,
      action: (s) => toggleClock(s) },
    // Words added per day, out of version history — for the project the
    // open document belongs to, or the whole desk (progress/).
    { id: "progress-project", section: "Writing", label: "Show Project Progress", icon: progressIcon, shortcutKey: null, ctx: "shared",
      keywords: "words written calendar graph tally daily stats history",
      hiddenIf: (s) => !currentProjectNode(s),
      action: async (s) => (await import("./progress/progress-modal.js")).openProgressModal(s, "project") },
    { id: "progress-desk", section: "Writing", label: "Show Desk Progress", icon: progressIcon, shortcutKey: null, ctx: "shared",
      keywords: "words written calendar graph tally daily stats history",
      action: async (s) => (await import("./progress/progress-modal.js")).openProgressModal(s, "desk") },
    { id: "desk-archives", section: "Desks", label: "View archived desks", icon: icons.desk, shortcutKey: null, ctx: "shared",
      action: async (s) => {
        const m = await import("./sidebar/desk-archive.js");
        await m.openArchivedDesksModal(s);
      } },
    // A whole desk as one zip, for another device or another person
    // (sidebar/desk-transfer.js, desk_transfer.rs), and back: a new desk
    // with Import already on.
    { id: "desk-export", section: "Desks", label: "Export Desk", icon: icons.export, shortcutKey: null, ctx: "shared",
      keywords: "save zip share send desk download copy",
      hiddenIf: (s) => !(desktop || ipad) || !s.getActiveDesk?.(),
      action: async (s) => (await import("./sidebar/desk-transfer.js")).exportDesk(s) },
    { id: "desk-import", section: "Desks", label: "Import Desk", icon: icons.desk, shortcutKey: null, ctx: "shared",
      keywords: "open zip folder backup copy hush husharchive ennousarchive archive load desk migrate",
      hiddenIf: () => !(desktop || ipad),
      action: async (s) => { await (await import("./sidebar/new-desk-flow.js")).startNewDeskFlow(s, { importing: true }); } },
    // Desk backups — hourly zips of the active desk into a folder the
    // user chose (sync/desk-backups.js, desk_backup.rs). A desk with no
    // folder yet asks for one first.
    { id: "desk-backup-now", section: "Desks", label: "Backup Desk Now", icon: icons.desk, shortcutKey: null, ctx: "shared",
      keywords: "back up save snapshot zip copy desk backup",
      hiddenIf: (s) => !(desktop || ipad) || !s.getActiveDesk?.(),
      action: async (s) => (await import("./sidebar/desk-backup-browser.js")).backupActiveDeskNow(s) },
    { id: "desk-backup-recover", section: "Desks", label: "Recover Desk Version", icon: icons.desk, shortcutKey: null, ctx: "shared",
      keywords: "restore backup history previous older version desk recover",
      hiddenIf: (s) => !(desktop || ipad) || !s.getActiveDesk?.(),
      action: async (s) => (await import("./sidebar/desk-backup-browser.js")).openRecoverDeskVersion(s) },
    { id: "desk-backup-folder", section: "Desks", label: "Desk Backup Folder…", icon: icons.desk, shortcutKey: null, ctx: "shared",
      keywords: "backups settings turn off on change location desk backup",
      hiddenIf: (s) => !(desktop || ipad) || !s.getActiveDesk?.(),
      action: async (s) => (await import("./sidebar/desk-backup-browser.js")).editDeskBackupFolder(s) },
  ];
}
