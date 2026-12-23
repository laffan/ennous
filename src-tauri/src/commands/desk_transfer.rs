//! Export Desk / Import Desk commands (see desk_transfer.rs). Off the
//! main thread: a desk with PDFs takes seconds to zip.

use crate::desk_store::DeskStore;
use crate::desk_transfer::{ExportInfo, ImportedDesk};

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

/// Build new internal desks from a zip: `{ path }` on the desktop, the
/// file's bytes as a raw body on the iPad, where the picker gives no path.
#[tauri::command]
pub async fn desk_import(request: tauri::ipc::Request<'_>) -> Result<Vec<ImportedDesk>, String> {
    enum Source {
        Path(String),
        Bytes(Vec<u8>),
    }
    let source = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => Source::Bytes(bytes.clone()),
        tauri::ipc::InvokeBody::Json(args) => {
            Source::Path(args.get("path").and_then(|v| v.as_str()).ok_or("desk_import: no path")?.to_string())
        }
    };
    tauri::async_runtime::spawn_blocking(move || {
        match source {
            Source::Path(path) => std::fs::File::open(path)
                .map_err(Into::into)
                .and_then(|f| store().import_desks(std::io::BufReader::new(f))),
            Source::Bytes(bytes) => store().import_desks(std::io::Cursor::new(bytes)),
        }
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
