/* commands/backup.rs
 *
 * Bundles the user's Ennous data directory into a single .zip, for the
 * "Backup App Data" command palette entry. On the desktop the frontend
 * asks for the destination first (tauri-plugin-dialog) and the zip is
 * written there. iOS can't do that: its save dialog leaves an empty
 * placeholder and returns a `file://` URL that isn't ours to write to.
 * There the zip is built in the temp folder, and the finished file is
 * handed to the Files picker, which moves it to where the user picks.
 *
 * Versions are excluded — the backup is meant to capture authored
 * content + settings + Zotero / sync metadata so a user can restore on
 * another machine without dragging along the snapshots.db rolling
 * history.
 *
 * Progress is reported via a `backup-progress` event whose payload is
 * `{ processed: u64, total: u64, currentFile: String }` so the modal
 * can render a progress bar without polling.
 */

use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Emitter};
use zip::write::SimpleFileOptions;
use zip::CompressionMethod;

#[derive(serde::Serialize)]
pub struct BackupResult {
    pub path: String,
    pub bytes: u64,
    pub file_count: u64,
    /// Files that couldn't be opened, and so aren't in the zip.
    pub skipped: u64,
}

#[derive(serde::Serialize, Clone)]
struct BackupProgress {
    processed: u64,
    total: u64,
    #[serde(rename = "currentFile")]
    current_file: String,
}

/// Recursively collect a list of (absolute_path, archive_relative_path)
/// pairs under `root`, skipping the snapshots database and any temp /
/// lock files that aren't useful in a portable backup.
fn collect_files(root: &Path) -> std::io::Result<Vec<(PathBuf, String)>> {
    let mut out = Vec::new();
    let root = root.to_path_buf();
    let mut stack = vec![root.clone()];
    while let Some(dir) = stack.pop() {
        let entries = match std::fs::read_dir(&dir) {
            Ok(e) => e,
            Err(_) => continue,
        };
        for entry in entries.flatten() {
            let p = entry.path();
            // Skip versions / snapshot history per spec.
            if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                if name == "snapshots.db" || name == "snapshots.db-journal" {
                    continue;
                }
                if name.ends_with(".tmp") || name.ends_with(".bak") {
                    continue;
                }
                // The Zotero sync's raw caches and download journals
                // (zotero_sync.rs): large, and downloaded again on demand.
                if name.starts_with("zotero_library_") || name.starts_with("zotero_sync_checkpoint_") {
                    continue;
                }
                // Desk-folder era: per-desk version history lives under
                // .ennous/versions/, unplaced history under
                // .versions-unplaced/, and retired desks under .deleted/.
                // All are excluded so the archive stays authored content.
                if p.is_dir() {
                    let parent_is_ennous = p
                        .parent()
                        .and_then(|d| d.file_name())
                        .and_then(|n| n.to_str())
                        == Some(".ennous");
                    if (name == "versions" && parent_is_ennous)
                        || name == ".versions-unplaced"
                        || name == ".deleted"
                    {
                        continue;
                    }
                }
            }
            if p.is_dir() {
                stack.push(p);
            } else if p.is_file() {
                let rel = p.strip_prefix(&root).unwrap_or(&p);
                let rel_str = rel.to_string_lossy().replace('\\', "/");
                out.push((p, rel_str));
            }
        }
    }
    Ok(out)
}

/// Zip everything under `root` that belongs in a backup into `dest`.
/// `progress` hears of each file before it is packed.
fn write_backup(
    root: &Path,
    dest: &Path,
    mut progress: impl FnMut(u64, u64, &str),
) -> Result<BackupResult, String> {
    let files = collect_files(root).map_err(|e| format!("scan data dir: {e}"))?;
    let total = files.len() as u64;

    let f = File::create(dest).map_err(|e| format!("create zip: {e}"))?;
    let mut zip = zip::ZipWriter::new(f);
    let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    let mut bytes: u64 = 0;
    let mut skipped: u64 = 0;
    for (idx, (abs, rel)) in files.iter().enumerate() {
        progress(idx as u64, total, rel);
        // Opened before its entry is started: a file that can't be read
        // is left out and counted, not packed as an empty one.
        let Ok(mut input) = File::open(abs) else {
            skipped += 1;
            continue;
        };
        zip.start_file(rel, opts).map_err(|e| format!("zip start: {e}"))?;
        let mut buf = [0u8; 64 * 1024];
        loop {
            let n = input.read(&mut buf).map_err(|e| format!("read {rel}: {e}"))?;
            if n == 0 {
                break;
            }
            zip.write_all(&buf[..n]).map_err(|e| format!("zip write: {e}"))?;
            bytes += n as u64;
        }
    }
    zip.finish().map_err(|e| format!("zip finalize: {e}"))?;
    progress(total, total, "");

    Ok(BackupResult {
        path: dest.to_string_lossy().to_string(),
        bytes,
        file_count: total - skipped,
        skipped,
    })
}

/// `destination` is the full path the user chose. Without one (iOS), the
/// zip is built first, under `file_name`, and then the Files picker asks
/// where it goes. `None` when the user called that off.
#[tauri::command]
pub async fn backup_app_data(
    app: AppHandle,
    file_name: String,
    destination: Option<String>,
) -> Result<Option<BackupResult>, String> {
    let data_dir = crate::get_data_dir();
    if !data_dir.exists() {
        return Err("Ennous data directory does not exist".to_string());
    }
    let progress = |processed: u64, total: u64, file: &str| {
        // A no-op when nothing listens (headless test, etc.).
        let _ = app.emit(
            "backup-progress",
            BackupProgress { processed, total, current_file: file.to_string() },
        );
    };
    let Some(destination) = destination else {
        return hand_over(&app, &data_dir, &file_name, progress);
    };

    let dest_path = PathBuf::from(&destination);
    if !dest_path.is_absolute() {
        return Err(format!("the destination isn't a full path: {destination}"));
    }
    if let Some(parent) = dest_path.parent() {
        if !parent.exists() {
            std::fs::create_dir_all(parent).map_err(|e| format!("create destination dir: {e}"))?;
        }
    }
    write_backup(&data_dir, &dest_path, progress).map(Some)
}

/// Build the zip in the temp folder and let the user move it out.
#[cfg(target_os = "ios")]
fn hand_over(
    app: &AppHandle,
    data_dir: &Path,
    file_name: &str,
    progress: impl FnMut(u64, u64, &str),
) -> Result<Option<BackupResult>, String> {
    let name = Path::new(file_name).file_name().ok_or("the backup has no name")?;
    // Its own folder, emptied first and last: a backup is as big as the
    // app's data, and one that was interrupted would sit there unseen.
    let staging = std::env::temp_dir().join("ennous-app-data-backup");
    let _ = std::fs::remove_dir_all(&staging);
    std::fs::create_dir_all(&staging).map_err(|e| format!("create temp dir: {e}"))?;
    let staged = staging.join(name);
    let moved = write_backup(data_dir, &staged, progress).and_then(|result| {
        let path = tauri_plugin_icloud_folder::export_file(app, &staged)?;
        Ok(path.map(|path| BackupResult { path, ..result }))
    });
    // Once moved the file is no longer here to delete.
    let _ = std::fs::remove_dir_all(&staging);
    moved
}

#[cfg(not(target_os = "ios"))]
fn hand_over(
    _app: &AppHandle,
    _data_dir: &Path,
    _file_name: &str,
    _progress: impl FnMut(u64, u64, &str),
) -> Result<Option<BackupResult>, String> {
    Err("no destination was chosen".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packs_authored_content_and_leaves_history_out() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("data");
        for (path, body) in [
            ("settings.json", "{}"),
            ("desks/Essays/On Slowness.md", "A small room."),
            ("desks/Essays/.ennous/versions/v1", "old"),
            ("snapshots.db", "old"),
        ] {
            let abs = root.join(path);
            std::fs::create_dir_all(abs.parent().unwrap()).unwrap();
            std::fs::write(abs, body).unwrap();
        }
        // Listed as a file, and gone or unreadable when it is opened.
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let locked = root.join("locked.md");
            std::fs::write(&locked, "secret").unwrap();
            std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).unwrap();
        }

        let dest = dir.path().join("out.zip");
        let mut last = (0, 0);
        let result = write_backup(&root, &dest, |done, total, _| last = (done, total)).unwrap();

        let mut zip = zip::ZipArchive::new(File::open(&dest).unwrap()).unwrap();
        let mut names: Vec<String> = zip.file_names().map(|n| n.unwrap().into_owned()).collect();
        names.sort();
        // Root, in a container, can open the locked file.
        if result.skipped > 0 {
            assert_eq!(names, ["desks/Essays/On Slowness.md", "settings.json"]);
        }
        assert_eq!(names.len() as u64, result.file_count);
        assert!(!names.iter().any(|n| n.contains("versions") || n.contains("snapshots")));
        assert_eq!(last.0, last.1);
        let mut body = String::new();
        zip.by_name("desks/Essays/On Slowness.md").unwrap().read_to_string(&mut body).unwrap();
        assert_eq!(body, "A small room.");
    }
}
