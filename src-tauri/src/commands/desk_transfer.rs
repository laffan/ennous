//! Export Desk / Import Desk commands (see desk_transfer.rs). Off the
//! main thread: a desk with PDFs takes seconds to zip.

use crate::desk_store::DeskStore;
use crate::desk_transfer::{ExportInfo, ImportPeek, ImportedDesk};

fn store() -> DeskStore {
    DeskStore::new(&crate::get_data_dir())
}

/// Zip a desk to the path the save dialog gave. `app` is what the app's
/// settings hold about the desk, gathered by JS.
#[tauri::command]
pub async fn desk_export(desk_id: String, path: String, app: serde_json::Value) -> Result<ExportInfo, String> {
    tauri::async_runtime::spawn_blocking(move || {
        store().export_desk(&desk_id, std::path::Path::new(&path), &app).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The same zip as raw bytes, for the iPad's share sheet.
#[tauri::command]
pub async fn desk_export_bytes(desk_id: String, app: serde_json::Value) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || store().export_desk_bytes(&desk_id, &app).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
        .map(tauri::ipc::Response::new)
}

/// What the New desk dialog's Import was given: `{ path }`, of a zip or a
/// folder, or on the iPad, whose picker gives no path to a zip, its bytes
/// as a raw body.
enum Picked {
    Path(std::path::PathBuf),
    Bytes(Vec<u8>),
}

fn picked(request: &tauri::ipc::Request<'_>) -> Result<Picked, String> {
    match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => Ok(Picked::Bytes(bytes.clone())),
        tauri::ipc::InvokeBody::Json(args) => {
            Ok(Picked::Path(args.get("path").and_then(|v| v.as_str()).ok_or("import: no path")?.into()))
        }
    }
}

/// The desks an import would make.
#[tauri::command]
pub async fn desk_import_peek(request: tauri::ipc::Request<'_>) -> Result<ImportPeek, String> {
    let picked = picked(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        match picked {
            Picked::Path(path) => crate::desk_transfer::peek_path(&path),
            Picked::Bytes(bytes) => crate::desk_transfer::peek_zip(std::io::Cursor::new(bytes)),
        }
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Build new internal desks from it.
#[tauri::command]
pub async fn desk_import(request: tauri::ipc::Request<'_>) -> Result<Vec<ImportedDesk>, String> {
    let picked = picked(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        match picked {
            Picked::Path(path) => store().import_path(&path),
            Picked::Bytes(bytes) => store().import_desks(std::io::Cursor::new(bytes)),
        }
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
