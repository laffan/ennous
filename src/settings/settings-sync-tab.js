/**
 * Settings Sync tab bindings — extracted from settings-window.js.
 * Sub-tabs: Desks (where each is kept), Recovery (local-desk snapshots),
 * Folder access (debug, iOS) and the sync Log. Dropbox sync was removed — see LOCAL-DESKS-PLANNING.md; folder-
 * based desks replace it. The Google Docs sub-tab went with the Google
 * Docs integration.
 */

/**
 * Bind all Sync tab UI controls.
 * @param {Function} saveSetting - Async function to persist a setting key/value.
 * @param {Object} settings - Current settings object (mutated in place).
 * @param {Function} render - Re-render the settings UI.
 */
export function bindSyncTab(saveSetting, settings, render) {

  // Sub-tab nav switching (Desks / Recovery / Log).
  document.querySelectorAll("#sync-subtabs [data-value]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.value;
      const { setSyncSubTab } = await import("./settings-tabs-sync.js");
      setSyncSubTab(id);
      render();
      document.querySelector(`#sync-subtabs [data-value="${id}"]`)?.focus();
    });
  });

  // ===== Desks sub-tab =====
  import("./settings-tabs-desks.js").then((m) => m.bindDesksSubTab()).catch(() => {});

  // ===== Folder access (debug) sub-tab =====
  import("./settings-tabs-icloud.js").then((m) => m.bindICloudSubTab()).catch(() => {});

  // ===== Recovery (local-desk snapshots) sub-tab =====
  import("./settings-tabs-recovery.js").then((m) => m.bindRecoverySubTab()).catch(() => {});

  // ===== Log sub-tab =====
  const clearSyncLogBtn = document.getElementById("sync-clear-log");
  if (clearSyncLogBtn) {
    clearSyncLogBtn.addEventListener("click", async () => {
      await saveSetting("syncLog", []);
      render();
    });
  }
}
