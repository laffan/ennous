//! Folder access that outlives a launch, for the sandboxed (Mac App
//! Store) build.
//!
//! Inside the App Sandbox a folder the user picks in an open panel is
//! reachable only until the app quits. To reach it again next launch the
//! app has to keep a **security-scoped bookmark** for it, made while the
//! access is still granted, and resolve that bookmark (then call
//! `startAccessingSecurityScopedResource`) before anything touches the
//! folder.
//!
//! Ennous persists picked folders in three places — local desk roots
//! (`desk_roots.rs`), Local Folder mounts (`settings.local_sync_folders`)
//! and desk backup folders (`desk_backup.rs`). Each of those already has
//! an optional `bookmark` field, but there it means the *iOS* bookmark,
//! and a bookmarked entry gets iOS behaviour (no file watcher, reconcile
//! on foreground). So macOS keeps its bookmarks here instead, keyed by
//! path, in `{data_dir}/scoped-access.json`:
//!
//! - [`remember`] is called wherever one of those paths is saved. It
//!   makes a bookmark if the path has none yet. The save happens right
//!   after the user picked the folder, so access is still held.
//! - [`restore_all`] runs first thing in `run()`, before the desk store
//!   or any watcher reads a folder, and re-opens every remembered path
//!   for the life of the process.
//!
//! Outside the sandbox (the direct-download build, iOS, other desktops)
//! both are no-ops: the folders are reachable without any of this.
//!
//! Not handled here: a path saved by a build that wasn't sandboxed has no
//! bookmark, so after moving to the App Store build it stays unreachable
//! until the user picks it again.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

const STORE_FILE: &str = "scoped-access.json";

/// True inside the macOS App Sandbox. The system sets
/// `APP_SANDBOX_CONTAINER_ID` for every sandboxed process.
pub fn is_sandboxed() -> bool {
    cfg!(target_os = "macos") && std::env::var_os("APP_SANDBOX_CONTAINER_ID").is_some()
}

/// The user's real home folder. Sandboxed, `$HOME` (and so
/// `dirs::home_dir`) is the app's container,
/// `~/Library/Containers/<bundle id>/Data`; the real home is the part in
/// front of `/Library/Containers/`.
pub fn user_home() -> Option<PathBuf> {
    let home = dirs::home_dir()?;
    if is_sandboxed() {
        let s = home.to_string_lossy();
        if let Some(i) = s.find("/Library/Containers/") {
            return Some(PathBuf::from(&s[..i]));
        }
    }
    Some(home)
}

fn store_path() -> PathBuf {
    crate::get_data_dir().join(STORE_FILE)
}

fn load() -> BTreeMap<String, String> {
    std::fs::read_to_string(store_path())
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| serde_json::from_value(v.get("bookmarks")?.clone()).ok())
        .unwrap_or_default()
}

fn save(map: &BTreeMap<String, String>) {
    let doc = serde_json::json!({ "format": "ennous-scoped-access", "version": 1, "bookmarks": map });
    if let Ok(text) = serde_json::to_string_pretty(&doc) {
        if let Err(e) = crate::atomic::write_atomic_str(&store_path(), &text) {
            eprintln!("scoped-access: couldn't save bookmarks: {e}");
        }
    }
}

fn lock() -> std::sync::MutexGuard<'static, ()> {
    static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    LOCK.lock().unwrap_or_else(|p| p.into_inner())
}

/// Keep a bookmark for `path` so the next launch can reach it. Call it
/// when a user-picked folder is saved. Does nothing outside the sandbox,
/// for the app's own iCloud container (opened every launch, icloud.rs),
/// or when the path already has one.
pub fn remember(path: &Path) {
    if !is_sandboxed() || crate::icloud::is_container_path(path) {
        return;
    }
    let key = path.to_string_lossy().into_owned();
    let _guard = lock();
    let mut map = load();
    if map.contains_key(&key) {
        return;
    }
    match mac::bookmark_for(&key) {
        Ok(b64) => {
            map.insert(key, b64);
            save(&map);
        }
        Err(e) => crate::activity_log::note_detail(
            "sandbox",
            "warn",
            "Couldn't keep access to a folder for the next launch",
            serde_json::json!({ "path": key, "error": e }),
        ),
    }
}

/// Re-open every remembered folder for the life of the process. Run it
/// before anything reads a desk or a Local Folder. Returns how many
/// were opened.
pub fn restore_all() -> usize {
    if !is_sandboxed() {
        return 0;
    }
    let _guard = lock();
    let mut map = load();
    let mut opened = 0;
    let mut changed = false;
    for (key, b64) in map.clone() {
        match mac::open_bookmark(&b64) {
            Ok(opened_at) => {
                opened += 1;
                if let Some(fresh) = opened_at.refreshed {
                    map.insert(key.clone(), fresh);
                    changed = true;
                }
                if opened_at.path != key {
                    // The folder was moved or renamed outside Ennous. Access
                    // follows it, but the saved path doesn't; say so.
                    crate::activity_log::note_detail(
                        "sandbox",
                        "warn",
                        "A remembered folder has moved",
                        serde_json::json!({ "was": key, "now": opened_at.path }),
                    );
                }
            }
            Err(e) => crate::activity_log::note_detail(
                "sandbox",
                "error",
                "Couldn't re-open a folder from the last launch",
                serde_json::json!({ "path": key, "error": e }),
            ),
        }
    }
    if changed {
        save(&map);
    }
    opened
}

#[cfg(target_os = "macos")]
mod mac {
    use base64::Engine;
    use objc2::runtime::{AnyObject, Bool};
    use objc2::{class, msg_send};
    use std::ffi::c_void;
    use std::ptr::null_mut;

    // NSURLBookmarkCreationOptions / NSURLBookmarkResolutionOptions.
    const CREATE_WITH_SECURITY_SCOPE: usize = 1 << 11;
    const RESOLVE_WITHOUT_UI: usize = 1 << 8;
    const RESOLVE_WITH_SECURITY_SCOPE: usize = 1 << 10;

    pub struct Opened {
        pub path: String,
        /// A new bookmark, when the system said the old one was stale.
        pub refreshed: Option<String>,
    }

    unsafe fn file_url(path: &str) -> Result<*mut AnyObject, String> {
        let s = crate::commands::apple_objc::nsstring_from_str(path)?;
        let url: *mut AnyObject = msg_send![class!(NSURL), fileURLWithPath: s, isDirectory: Bool::YES];
        let _: () = msg_send![s, release];
        if url.is_null() { Err("no file URL for the path".into()) } else { Ok(url) }
    }

    unsafe fn bookmark_data(url: *mut AnyObject) -> Result<String, String> {
        let mut err: *mut AnyObject = null_mut();
        let data: *mut AnyObject = msg_send![
            url,
            bookmarkDataWithOptions: CREATE_WITH_SECURITY_SCOPE,
            includingResourceValuesForKeys: null_mut::<AnyObject>(),
            relativeToURL: null_mut::<AnyObject>(),
            error: &mut err
        ];
        if data.is_null() {
            return Err(crate::commands::apple_objc::describe_nserror(err, "bookmark refused"));
        }
        let len: usize = msg_send![data, length];
        let bytes: *const c_void = msg_send![data, bytes];
        if bytes.is_null() || len == 0 {
            return Err("empty bookmark".into());
        }
        let slice = std::slice::from_raw_parts(bytes as *const u8, len);
        Ok(base64::engine::general_purpose::STANDARD.encode(slice))
    }

    pub fn bookmark_for(path: &str) -> Result<String, String> {
        objc2::rc::autoreleasepool(|_| unsafe { bookmark_data(file_url(path)?) })
    }

    pub fn open_bookmark(b64: &str) -> Result<Opened, String> {
        let raw = base64::engine::general_purpose::STANDARD
            .decode(b64)
            .map_err(|e| format!("bad bookmark: {e}"))?;
        objc2::rc::autoreleasepool(|_| unsafe {
            let data: *mut AnyObject = msg_send![
                class!(NSData),
                dataWithBytes: raw.as_ptr() as *const c_void,
                length: raw.len()
            ];
            let mut stale = Bool::NO;
            let mut err: *mut AnyObject = null_mut();
            let url: *mut AnyObject = msg_send![
                class!(NSURL),
                URLByResolvingBookmarkData: data,
                options: RESOLVE_WITH_SECURITY_SCOPE | RESOLVE_WITHOUT_UI,
                relativeToURL: null_mut::<AnyObject>(),
                bookmarkDataIsStale: &mut stale,
                error: &mut err
            ];
            if url.is_null() {
                return Err(crate::commands::apple_objc::describe_nserror(err, "bookmark didn't resolve"));
            }
            let ok: Bool = msg_send![url, startAccessingSecurityScopedResource];
            if !ok.as_bool() {
                return Err("the system refused access".into());
            }
            // Held for the life of the process: never stopped, never
            // released, so the autorelease pool can't take it away.
            let _: *mut AnyObject = msg_send![url, retain];
            let ns_path: *mut AnyObject = msg_send![url, path];
            let path = crate::commands::apple_objc::nsstring_to_string(ns_path).unwrap_or_default();
            let refreshed = if stale.as_bool() { bookmark_data(url).ok() } else { None };
            Ok(Opened { path, refreshed })
        })
    }
}

#[cfg(not(target_os = "macos"))]
mod mac {
    pub struct Opened {
        pub path: String,
        pub refreshed: Option<String>,
    }
    pub fn bookmark_for(_path: &str) -> Result<String, String> {
        Err("security-scoped bookmarks are macOS only".into())
    }
    pub fn open_bookmark(_b64: &str) -> Result<Opened, String> {
        Err("security-scoped bookmarks are macOS only".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn outside_the_sandbox_nothing_happens() {
        // The test process isn't sandboxed on any platform CI runs on.
        assert!(!is_sandboxed());
        assert_eq!(restore_all(), 0);
        remember(Path::new("/nowhere/in/particular"));
        assert!(user_home().is_some());
    }
}
