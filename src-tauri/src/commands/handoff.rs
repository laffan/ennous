//! Items from Ennous Jot (`handoff.rs`).

use crate::desk_store::DeskStore;
use crate::handoff::{self, Arrived, DeskName};
use std::time::{SystemTime, UNIX_EPOCH};

/// List `offered` for Jot, the desks it can't reach by itself, and file
/// what it has left here. `desks` is every desk open on this device, and
/// `active` the one for an item whose own desk is gone. The caller
/// reconciles the desks that got something.
#[tauri::command]
pub async fn handoff_look(
    desks: Vec<DeskName>,
    offered: Vec<DeskName>,
    active: Option<String>,
) -> Result<Vec<Arrived>, String> {
    let look = move || {
        let data_dir = crate::get_data_dir();
        let mailboxes = handoff::mailboxes(&data_dir);
        let Some(me) = handoff::device_id().filter(|_| !mailboxes.is_empty()) else { return Vec::new() };
        let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
        let name = handoff::device_name();
        let store = DeskStore::new(&data_dir);
        let mut arrived = Vec::new();
        for mailbox in &mailboxes {
            if let Err(e) = handoff::publish(mailbox, &me, &name, &offered, now) {
                crate::activity_log::note("desks", "warn", format!("Couldn't list this device's desks for Jot: {e}"));
            }
            arrived.extend(handoff::take(mailbox, &me, &store, &desks, active.as_deref()));
        }
        arrived
    };
    tauri::async_runtime::spawn_blocking(look).await.map_err(|e| e.to_string())
}
