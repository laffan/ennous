//! iCloud desk commands (`icloud.rs`). Making, moving and joining one are
//! the local-desk commands (`desks.rs`), given a folder in the container;
//! these say whether there is a container and what is in it. All of them
//! run off the main thread, since opening the container can take a while.

use tauri::{AppHandle, State};

use crate::desk_store::DeskStore;
use crate::icloud::{self, Moved, Status, Waiting};
use crate::AppState;

const NO_ICLOUD: &str = "iCloud isn't available on this device right now.";

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

/// Whether desks can be kept in iCloud here: "unsupported" (not Apple's, or
/// a build without iCloud; nothing about it is shown), "off" or "ready".
#[tauri::command]
pub async fn icloud_status() -> Result<Status, String> {
    blocking(|| Ok(icloud::status())).await
}

/// A free folder in the container for a desk called `name`, to pass to
/// `desk_make_local` or `desk_move_local_root`.
#[tauri::command]
pub async fn icloud_desk_folder(name: String) -> Result<String, String> {
    blocking(move || {
        let documents = icloud::documents_dir().ok_or(NO_ICLOUD)?;
        Ok(icloud::free_folder(&documents, &name).to_string_lossy().into_owned())
    })
    .await
}

/// The desks in iCloud this device doesn't have open.
#[tauri::command]
pub async fn icloud_desks_waiting() -> Result<Vec<Waiting>, String> {
    blocking(|| {
        let documents = icloud::documents_dir().ok_or(NO_ICLOUD)?;
        Ok(DeskStore::new(&crate::get_data_dir()).icloud_desks_waiting(&documents))
    })
    .await
}

/// Point desks whose folder another device renamed at where it is now, and
/// watch it there. Returns the ones that moved.
#[tauri::command]
pub async fn icloud_follow_moved_desks(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<Moved>, String> {
    let moved = blocking(|| {
        let documents = icloud::documents_dir().ok_or(NO_ICLOUD)?;
        Ok(DeskStore::new(&crate::get_data_dir()).follow_moved_icloud_desks(&documents))
    })
    .await?;
    for desk in &moved {
        state.desk_watch_manager.unwatch(&desk.desk_id);
        crate::commands::desks::rearm_after_relocate(&app, &state, &desk.desk_id);
        crate::activity_log::note(
            "desks",
            "info",
            format!("Desk {} was renamed on another device: {}", desk.desk_id, desk.path),
        );
    }
    Ok(moved)
}
