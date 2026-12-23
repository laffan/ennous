//! Reading data written while the app was called Hush.
//!
//! Every on-disk name moved from `hush` to `ennous`: the app data folder
//! (`com.hush.app`), a desk's `.hush/` sidecar folder and `.hushdesk`
//! identity file, the `.hushnote` / `.hushstack` / `.hushproject` /
//! `.husharchive` extensions and the `"format"` tag inside notebooks,
//! stacks and projects. Ennous writes only the new names. What it finds
//! under the old ones is renamed in place where it owns the folder (the
//! data folder, a desk's sidecars) and otherwise simply accepted on read.
//! A desk brought in with Import Desk is a copy Ennous owns outright, so
//! there everything is converted (`convert_desk_files`, `convert_text`).

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

/// The data folder's name under Hush (`dirs::data_dir()/com.hush.app`).
pub const DATA_DIR: &str = "com.hush.app";
/// A desk's sidecar folder under Hush (now `.ennous`).
pub const SIDECAR_DIR: &str = ".hush";
/// A desk's identity file under Hush (now `.ennousdesk`).
pub const DESK_FILE: &str = ".hushdesk";
/// The desk-archive extension under Hush (now `ennousarchive`).
pub const ARCHIVE_EXT: &str = "husharchive";

/// The current name for a file extension Hush used, or `ext` unchanged.
/// Takes and returns the extension without its dot, any case.
pub fn current_ext(ext: &str) -> String {
    let lower = ext.to_ascii_lowercase();
    match lower.as_str() {
        "hushnote" => "ennousnote".into(),
        "hushstack" => "ennousstack".into(),
        "hushproject" => "ennousproject".into(),
        "husharchive" => "ennousarchive".into(),
        _ => lower,
    }
}

/// True for a desk-archive extension, old or new.
pub fn is_archive_ext(ext: &str) -> bool {
    ext == crate::desk_archive::ARCHIVE_EXT || ext == ARCHIVE_EXT
}

/// True when a file name ends in a desk-archive extension, old or new.
pub fn is_archive_name(name: &str) -> bool {
    name.rsplit_once('.').is_some_and(|(_, ext)| is_archive_ext(ext))
}

/// Move the Hush data folder to `new` the first time Ennous runs. Does
/// nothing once `new` exists, so a folder Ennous has written is never
/// replaced by an older one.
pub fn migrate_data_dir(new: &Path) {
    let Some(parent) = new.parent() else { return };
    let old = parent.join(DATA_DIR);
    if new.exists() || !old.is_dir() {
        return;
    }
    if let Err(e) = fs::rename(&old, new) {
        eprintln!("could not move {} to {}: {}", old.display(), new.display(), e);
    }
}

fn migrated() -> &'static Mutex<HashSet<PathBuf>> {
    static SEEN: OnceLock<Mutex<HashSet<PathBuf>>> = OnceLock::new();
    SEEN.get_or_init(|| Mutex::new(HashSet::new()))
}

/// Rename a desk folder's Hush sidecars (`.hush/`, `.hushdesk`) to the
/// Ennous names, once per folder per launch.
///
/// Each one moves only when the new name is free, so a folder that
/// already carries Ennous sidecars keeps them. An identity file iCloud
/// hasn't delivered yet (`..hushdesk.icloud`) is left alone: renaming a
/// placeholder isn't safe, and `inspect_folder` reports the folder as
/// pending until it arrives, after which the next call moves it.
pub fn migrate_desk_folder(root: &Path) {
    if let Ok(seen) = migrated().lock() {
        if seen.contains(root) {
            return;
        }
    }
    let mut done = true;
    for (old, new) in [(SIDECAR_DIR, ".ennous"), (DESK_FILE, ".ennousdesk")] {
        let (from, to) = (root.join(old), root.join(new));
        if from.exists() && !to.exists() {
            if fs::rename(&from, &to).is_err() {
                done = false;
            }
        } else if crate::desk_identity::awaiting_download(&from) {
            done = false;
        }
    }
    if done {
        if let Ok(mut seen) = migrated().lock() {
            seen.insert(root.to_path_buf());
        }
    }
}

/// A desk's identity file under the Hush name is still waiting on iCloud.
pub fn desk_file_pending(root: &Path) -> bool {
    crate::desk_identity::awaiting_download(&root.join(DESK_FILE))
        || crate::desk_identity::awaiting_download(&root.join(SIDECAR_DIR).join("tree.json"))
}

/// Convert a whole desk folder's file names: whatever `.hush/` still
/// holds joins `.ennous/`, and every `.hushnote` / `.hushstack` /
/// `.hushproject` takes its current extension. Returns old → new
/// desk-relative path for each file renamed, for the caller's index.
///
/// Only for a folder Ennous owns — a synced folder may still be in use
/// by a device running Hush.
pub fn convert_desk_files(root: &Path) -> std::io::Result<Vec<(String, String)>> {
    // Both names at once (a folder shared by a Hush and an Ennous
    // device): the current sidecars win, and what only the old folder
    // has — version history, mostly — moves across.
    migrate_desk_folder(root);
    let (old, new) = (root.join(SIDECAR_DIR), root.join(".ennous"));
    if old.is_dir() {
        let mut left = Vec::new();
        crate::desk_archive::walk_all(&old, &old, &mut left);
        for (rel, from) in left {
            let to = new.join(&rel);
            if to.exists() {
                continue;
            }
            if let Some(parent) = to.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::rename(&from, &to)?;
        }
        fs::remove_dir_all(&old)?;
    }
    let _ = fs::remove_file(root.join(DESK_FILE));

    let mut files = Vec::new();
    crate::desk_paths::walk_files(root, root, &mut files);
    let mut renamed = Vec::new();
    for rel in files {
        let Some((stem, ext)) = rel.rsplit_once('.') else { continue };
        let now = current_ext(ext);
        if now == ext.to_ascii_lowercase() || now == crate::desk_archive::ARCHIVE_EXT {
            continue;
        }
        let wanted = format!("{}.{}", stem, now);
        let mut to = wanted.clone();
        let mut n = 2;
        while root.join(&to).exists() {
            to = crate::desk_paths::numbered_variant(&wanted, n);
            n += 1;
        }
        fs::rename(root.join(&rel), root.join(&to))?;
        renamed.push((rel, to));
    }
    Ok(renamed)
}

/// The Hush names a file's text can carry, and what each is now: the
/// `"format"` tag of a notebook, stack or project, the app's own link
/// schemes, and the line that joins a project's documents.
const TEXT_NAMES: [(&str, &str); 12] = [
    ("\"format\":\"hushnote\"", "\"format\":\"ennousnote\""),
    ("\"format\": \"hushnote\"", "\"format\": \"ennousnote\""),
    ("\"format\":\"hushstack\"", "\"format\":\"ennousstack\""),
    ("\"format\": \"hushstack\"", "\"format\": \"ennousstack\""),
    ("\"format\":\"hushproject\"", "\"format\":\"ennousproject\""),
    ("\"format\": \"hushproject\"", "\"format\": \"ennousproject\""),
    ("hush-pdf://", "ennous-pdf://"),
    ("hush-nb://", "ennous-nb://"),
    ("hush-pin://", "ennous-pin://"),
    ("hush-section://", "ennous-section://"),
    ("hushwriter://", "ennouswriter://"),
    ("---hush-separator---", "---ennous-separator---"),
];

/// `text` with the names above brought up to date. Prose that merely
/// mentions Hush is left alone.
pub fn convert_text(text: &str) -> std::borrow::Cow<'_, str> {
    let mut out = std::borrow::Cow::Borrowed(text);
    if text.contains("hush") {
        for (old, new) in TEXT_NAMES {
            if out.contains(old) {
                out = out.replace(old, new).into();
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn desk_sidecars_move_to_the_new_names() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("desk");
        fs::create_dir_all(root.join(".hush")).unwrap();
        fs::write(root.join(".hush/tree.json"), "{}").unwrap();
        fs::write(root.join(".hushdesk"), r#"{"id":"d1"}"#).unwrap();
        migrate_desk_folder(&root);
        assert!(root.join(".ennous/tree.json").exists());
        assert!(root.join(".ennousdesk").exists());
        assert!(!root.join(".hush").exists());
        assert!(!root.join(".hushdesk").exists());
    }

    #[test]
    fn existing_new_sidecars_win() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("desk");
        fs::create_dir_all(root.join(".hush")).unwrap();
        fs::create_dir_all(root.join(".ennous")).unwrap();
        fs::write(root.join(".ennous/tree.json"), "new").unwrap();
        migrate_desk_folder(&root);
        assert_eq!(fs::read_to_string(root.join(".ennous/tree.json")).unwrap(), "new");
        assert!(root.join(".hush").exists());
    }

    #[test]
    fn data_dir_moves_once() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join(DATA_DIR)).unwrap();
        fs::write(dir.path().join(DATA_DIR).join("settings.json"), "{}").unwrap();
        let new = dir.path().join("io.natelaffan.ennouswriter");
        migrate_data_dir(&new);
        assert!(new.join("settings.json").exists());
        assert!(!dir.path().join(DATA_DIR).exists());
    }

    #[test]
    fn extensions_map_to_current_names() {
        assert_eq!(current_ext("hushnote"), "ennousnote");
        assert_eq!(current_ext("HushStack"), "ennousstack");
        assert_eq!(current_ext("md"), "md");
        assert!(is_archive_name("x.husharchive"));
        assert!(is_archive_name("x.ennousarchive"));
        assert!(!is_archive_name("x.zip"));
    }
}
