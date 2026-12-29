//! iCloud desks — desks kept in Ennous's own iCloud container.
//!
//! An iCloud desk is a **local desk** (`desk_roots.rs`) whose folder is
//! `<container>/Documents/<Desk name>`. iCloud Drive carries the bytes,
//! and the reconcile, identity, conflict and recovery machinery is the
//! one every local desk has. What is particular to it is here: whether
//! this build and this device can have any, where the container is, and
//! finding a desk again when another device renamed its folder.
//!
//! **Who sees it.** Only a build signed for iCloud has a container, and
//! only those carry the container in `Info.plist` (`NSUbiquitousContainers`,
//! put there by the same step that adds the entitlements:
//! README-TECHNICAL, "iCloud builds"). Without it, and on every system
//! that isn't Apple's, [`status`] is `unsupported` and the frontend
//! shows nothing about iCloud anywhere.
//!
//! **Opening the container.** `URLForUbiquityContainerIdentifier:` does
//! two things: answers where the container is, and lets this process into
//! it (a sandboxed app can't read it before). It can take a while, so it
//! never runs on the main thread, and it has to run in every launch
//! before a desk in the container is read ([`open_for_launch`]).

use crate::desk_identity::{inspect_folder, peek_folder, FolderDesk, FolderPeek};
use crate::desk_paths::sanitize_segment;
use crate::desk_roots::load_entries;
use crate::desk_store::DeskStore;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

/// The container's folder under `Mobile Documents`: its identifier,
/// `iCloud.io.natelaffan.ennouswriter`, with the dots written as `~`.
/// `src/sync/icloud.js` tells an iCloud desk by the same name.
pub const CONTAINER_DIR: &str = "iCloud~io~natelaffan~ennouswriter";

/// How long a launch waits for the container before going on without it.
/// The frontend waits again, longer, before it reads the tree.
const LAUNCH_WAIT: Duration = Duration::from_secs(3);

#[derive(serde::Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Availability {
    /// Not an Apple system, or a build without iCloud: say nothing.
    Unsupported,
    /// The build has iCloud; the device is signed out, or iCloud Drive is
    /// off for Ennous.
    Off,
    Ready,
}

#[derive(serde::Serialize, Clone, Debug, PartialEq)]
pub struct Status {
    pub state: Availability,
}

/// True for a path inside Ennous's iCloud container, on any device and
/// whether or not the container is open. Told by name, so a desk is still
/// known for an iCloud desk while iCloud is off.
pub fn is_container_path(path: &Path) -> bool {
    let mut parts = path.components().map(|c| c.as_os_str());
    parts.any(|p| p == "Mobile Documents") && parts.next().is_some_and(|p| p == CONTAINER_DIR)
}

/// `<container>/Documents`, asked for once a launch: the answer is kept,
/// a failure isn't (the user may turn iCloud on while Ennous runs). Not on
/// the main thread.
pub fn documents_dir() -> Option<PathBuf> {
    static OPENED: Mutex<Option<PathBuf>> = Mutex::new(None);
    let mut opened = OPENED.lock().unwrap_or_else(|p| p.into_inner());
    if opened.is_none() && apple::build_has_container() {
        let docs = apple::container_path().map(|p| Path::new(&p).join("Documents"));
        *opened = docs.filter(|d| std::fs::create_dir_all(d).is_ok());
    }
    opened.clone()
}

/// What iCloud can do here, now. Not on the main thread.
pub fn status() -> Status {
    let state = if !apple::build_has_container() {
        Availability::Unsupported
    } else if apple::signed_in() && documents_dir().is_some() {
        Availability::Ready
    } else {
        Availability::Off
    };
    Status { state }
}

/// Open the container before anything reads a desk in it. Nothing happens
/// unless there is such a desk. Called on the main thread at launch, so
/// the asking is done on another and waited for only briefly.
pub fn open_for_launch(data_dir: &Path) {
    let roots = load_entries(&data_dir.join("desks"));
    if !roots.values().any(|e| is_container_path(Path::new(e.path()))) {
        return;
    }
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(documents_dir().is_some());
    });
    match rx.recv_timeout(LAUNCH_WAIT) {
        Ok(true) => {}
        Ok(false) => crate::activity_log::note("desks", "warn", "iCloud isn't available: its desks can't be read"),
        Err(_) => crate::activity_log::note("desks", "warn", "iCloud is slow to answer: the launch went on without it"),
    }
}

/// A folder in `documents` for a desk called `name` that nothing is using:
/// the name, or the first of "name (2)", "name (3)"… that is free.
pub fn free_folder(documents: &Path, name: &str) -> PathBuf {
    let base = sanitize_segment(name);
    let taken = |p: &Path| p.exists() || crate::desk_identity::awaiting_download(p);
    let mut path = documents.join(&base);
    let mut n = 2;
    while taken(&path) {
        path = documents.join(format!("{base} ({n})"));
        n += 1;
    }
    path
}

/// A desk in the container that isn't open on this device.
#[derive(serde::Serialize, Debug, PartialEq)]
pub struct Waiting {
    pub name: String,
    pub path: String,
    /// False while iCloud hasn't delivered what says which desk it is.
    pub ready: bool,
}

#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Moved {
    pub desk_id: String,
    pub from: String,
    pub path: String,
}

fn subfolders(dir: &Path) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = std::fs::read_dir(dir)
        .map(|entries| entries.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect())
        .unwrap_or_default();
    found.sort();
    found
}

/// One folder can be spelled `/private/var/…` or `/var/…` on iOS.
fn plain(path: &Path) -> String {
    let s = path.to_string_lossy();
    let s = s.trim_end_matches('/');
    s.strip_prefix("/private").filter(|r| r.starts_with('/')).unwrap_or(s).to_string()
}

impl DeskStore {
    /// The desks in `documents` this device doesn't have open. Folders
    /// that aren't desks are the user's own and aren't mentioned. For one
    /// iCloud has only listed so far, what says which desk it is gets
    /// asked for: on iOS nothing else would.
    pub fn icloud_desks_waiting(&self, documents: &Path) -> Vec<Waiting> {
        let open: HashSet<String> =
            load_entries(&self.desks_dir).values().map(|e| plain(Path::new(e.path()))).collect();
        subfolders(documents)
            .into_iter()
            .filter(|p| !open.contains(&plain(p)))
            .filter_map(|p| {
                let ready = match peek_folder(&p).ok()? {
                    FolderPeek::Desk => true,
                    FolderPeek::Pending => {
                        for rel in [".ennousdesk", ".ennous/tree.json", ".ennous/index.json"] {
                            if crate::desk_identity::awaiting_download(&p.join(rel)) {
                                apple::start_download(&p.join(rel));
                            }
                        }
                        false
                    }
                    FolderPeek::Empty | FolderPeek::Files { .. } => return None,
                };
                let name = p.file_name()?.to_string_lossy().into_owned();
                Some(Waiting { name, path: p.to_string_lossy().into_owned(), ready })
            })
            .collect()
    }

    /// Follow desks whose folder was renamed on another device.
    ///
    /// A desk is registered by path, and renaming it renames its folder,
    /// so the rename arrives here as a folder that is gone and one nobody
    /// knows. The folder says which desk it is (`.ennousdesk`), so a
    /// registration in the container whose folder is **gone** is pointed at
    /// the one folder carrying its id. Found by id only: with no such
    /// folder, or two, the registration stays as it is.
    pub fn follow_moved_icloud_desks(&self, documents: &Path) -> Vec<Moved> {
        let entries = load_entries(&self.desks_dir);
        let lost: Vec<(&String, &str)> = entries
            .iter()
            .map(|(id, e)| (id, e.path()))
            .filter(|(_, p)| is_inside(Path::new(p), documents) && !Path::new(p).is_dir())
            .collect();
        if lost.is_empty() {
            return Vec::new();
        }
        let open: HashSet<String> = entries.values().map(|e| plain(Path::new(e.path()))).collect();
        let unknown: Vec<(PathBuf, String)> = subfolders(documents)
            .into_iter()
            .filter(|p| !open.contains(&plain(p)))
            .filter_map(|p| match inspect_folder(&p) {
                FolderDesk::Desk(id) => Some((p, id)),
                _ => None,
            })
            .collect();
        let mut moved = Vec::new();
        for (id, from) in lost {
            let mut found = unknown.iter().filter(|(_, other)| other == id);
            let (Some((path, _)), None) = (found.next(), found.next()) else { continue };
            let path = path.to_string_lossy().into_owned();
            if crate::desk_roots::update_root(&self.desks_dir, id, &path, None).is_ok() {
                moved.push(Moved { desk_id: id.clone(), from: from.to_string(), path });
            }
        }
        moved
    }
}

/// Every file under `dir` that is only a name here, its bytes still in
/// iCloud: a `.<name>.icloud` placeholder, or a file marked dataless.
fn not_downloaded(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        let Ok(meta) = entry.metadata() else { continue };
        if meta.is_dir() {
            not_downloaded(&path, out);
        } else if let Some(real) = name.strip_prefix('.').and_then(|n| n.strip_suffix(".icloud")) {
            out.push(dir.join(real));
        } else if apple::is_dataless(&meta) {
            out.push(path);
        }
    }
}

/// Before a desk's files go from `from` into or out of iCloud: are they
/// all on this device? Moving or copying one that isn't would leave its
/// content behind, so then the move is refused, with everything missing
/// on its way. Anywhere else the move is what it always was.
pub fn check_downloaded(from: &Path, to: Option<&Path>) -> Result<(), String> {
    if !is_container_path(from) && !to.is_some_and(is_container_path) {
        return Ok(());
    }
    let mut missing = Vec::new();
    not_downloaded(from, &mut missing);
    if missing.is_empty() {
        return Ok(());
    }
    for path in &missing {
        apple::start_download(path);
    }
    let files = if missing.len() == 1 { "One of this desk's files isn't".into() } else { format!("{} of this desk's files aren't", missing.len()) };
    Err(format!("{files} on this device yet. Ennous has asked for the download: try again when it's done."))
}

/// Are this file's bytes on this device? No for one that isn't there.
pub fn is_here(file: &Path) -> bool {
    std::fs::metadata(file).is_ok_and(|m| !apple::is_dataless(&m))
}

/// Ask iCloud for a file. It arrives when it arrives.
pub fn start_download(file: &Path) {
    apple::start_download(file)
}

/// Beside `original`, the name the conflict pass knows as its other half
/// (`desk_conflicts::original_for_conflict`), not in use yet.
fn conflict_sibling(original: &Path) -> PathBuf {
    let stem = original.file_stem().unwrap_or_default().to_string_lossy();
    let ext = original.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    let named = |n: usize| {
        let copy = if n == 1 { "iCloud conflicted copy".to_string() } else { format!("iCloud conflicted copy {n}") };
        original.with_file_name(format!("{stem} ({copy}){ext}"))
    };
    (1..).map(named).find(|p| !p.exists()).unwrap_or_else(|| named(1))
}

/// Keep one losing version as a file beside the one that won, with the
/// time it was saved: which of the two is newer decides what the desk
/// shows. True once it is all on disk.
fn keep_version(original: &Path, version: &Path, saved: Option<std::time::SystemTime>) -> bool {
    let sibling = conflict_sibling(original);
    let kept = std::fs::copy(version, &sibling).and_then(|_| match saved {
        Some(at) => std::fs::File::options().write(true).open(&sibling)?.set_modified(at),
        None => Ok(()),
    });
    if kept.is_err() {
        let _ = std::fs::remove_file(&sibling);
    }
    kept.is_ok()
}

/// Bring iCloud's conflicts into the open. When two devices save one file
/// at once, iCloud shows one and tags the other as a conflict version of
/// it: no second file appears, so nothing would ever tell the user. Each
/// is written out as a conflicted copy, which is what other providers do
/// and what `adopt_conflicted_copies` folds in (both sides in Versions,
/// the newer on screen), and only then marked resolved.
pub fn surface_conflicts<'a>(root: &Path, files: impl Iterator<Item = &'a String>) {
    if !is_container_path(root) {
        return;
    }
    for rel in files {
        let file = root.join(rel);
        apple::settle_conflicts(&file, |version, saved| keep_version(&file, version, saved));
    }
}

fn is_inside(path: &Path, dir: &Path) -> bool {
    Path::new(&plain(path)).starts_with(plain(dir))
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
mod apple {
    use crate::commands::apple_objc::{describe_objc_exception, nsstring_from_str, nsstring_to_string};
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send};
    use std::panic::AssertUnwindSafe;
    use std::path::Path;
    use std::ptr::null_mut;
    use std::time::{Duration, SystemTime};

    /// Run `ask` in its own autorelease pool; an Objective-C exception is
    /// logged and reads as "no".
    fn asking<T: Default>(ask: impl FnOnce() -> T) -> T {
        let caught = objc2::rc::autoreleasepool(|_| unsafe { objc2::exception::catch(AssertUnwindSafe(ask)) });
        caught.unwrap_or_else(|e| {
            crate::activity_log::note("desks", "error", describe_objc_exception(e, "iCloud"));
            T::default()
        })
    }

    /// Does this build's Info.plist name an iCloud container?
    pub fn build_has_container() -> bool {
        static HAS: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
        *HAS.get_or_init(|| {
            asking(|| unsafe {
                let Ok(key) = nsstring_from_str("NSUbiquitousContainers") else { return false };
                let bundle: *mut AnyObject = msg_send![class!(NSBundle), mainBundle];
                let named: *mut AnyObject = msg_send![bundle, objectForInfoDictionaryKey: key];
                let _: () = msg_send![key, release];
                if named.is_null() {
                    return false;
                }
                let count: usize = msg_send![named, count];
                count > 0
            })
        })
    }

    /// Is someone signed in to iCloud, with iCloud Drive on? Quick.
    pub fn signed_in() -> bool {
        asking(|| unsafe {
            let files: *mut AnyObject = msg_send![class!(NSFileManager), defaultManager];
            let token: *mut AnyObject = msg_send![files, ubiquityIdentityToken];
            !token.is_null()
        })
    }

    /// Open the container and say where it is. Slow. A nil identifier is
    /// the first container in the entitlements, and there is one.
    pub fn container_path() -> Option<String> {
        asking(|| unsafe {
            let files: *mut AnyObject = msg_send![class!(NSFileManager), defaultManager];
            let url: *mut AnyObject =
                msg_send![files, URLForUbiquityContainerIdentifier: null_mut::<AnyObject>()];
            if url.is_null() {
                return None;
            }
            let path: *mut AnyObject = msg_send![url, path];
            nsstring_to_string(path)
        })
    }

    /// SF_DATALESS (sys/stat.h): the file is listed, its bytes aren't here.
    pub fn is_dataless(meta: &std::fs::Metadata) -> bool {
        #[cfg(target_os = "ios")]
        use std::os::ios::fs::MetadataExt;
        #[cfg(target_os = "macos")]
        use std::os::macos::fs::MetadataExt;
        meta.st_flags() & 0x4000_0000 != 0
    }

    /// Ask iCloud for a file. It arrives when it arrives.
    pub fn start_download(file: &Path) {
        asking(|| unsafe {
            let Ok(name) = nsstring_from_str(&file.to_string_lossy()) else { return };
            let url: *mut AnyObject = msg_send![class!(NSURL), fileURLWithPath: name];
            let _: () = msg_send![name, release];
            let files: *mut AnyObject = msg_send![class!(NSFileManager), defaultManager];
            let _: bool = msg_send![files,
                startDownloadingUbiquitousItemAtURL: url,
                error: null_mut::<*mut AnyObject>()
            ];
        })
    }

    #[link(name = "Foundation", kind = "framework")]
    extern "C" {
        static NSURLUbiquitousItemHasUnresolvedConflictsKey: *mut AnyObject;
    }

    /// Hand each conflict version of `file` to `keep`, with when it was
    /// saved, and mark it resolved if `keep` kept it. One that hasn't been
    /// downloaded can't be kept yet, and is there next time.
    pub fn settle_conflicts(file: &Path, keep: impl Fn(&Path, Option<SystemTime>) -> bool) {
        asking(|| unsafe {
            let Ok(name) = nsstring_from_str(&file.to_string_lossy()) else { return };
            let url: *mut AnyObject = msg_send![class!(NSURL), fileURLWithPath: name];
            let _: () = msg_send![name, release];
            // The cheap question first: nearly always no.
            let mut any: *mut AnyObject = null_mut();
            let known: bool = msg_send![url,
                getResourceValue: &mut any,
                forKey: NSURLUbiquitousItemHasUnresolvedConflictsKey,
                error: null_mut::<*mut AnyObject>()
            ];
            let conflicted: bool = known && !any.is_null() && msg_send![any, boolValue];
            if !conflicted {
                return;
            }
            let versions: *mut AnyObject =
                msg_send![class!(NSFileVersion), unresolvedConflictVersionsOfItemAtURL: url];
            if versions.is_null() {
                return;
            }
            let count: usize = msg_send![versions, count];
            for i in 0..count {
                let version: *mut AnyObject = msg_send![versions, objectAtIndex: i];
                let at: *mut AnyObject = msg_send![version, URL];
                if at.is_null() {
                    continue;
                }
                let path: *mut AnyObject = msg_send![at, path];
                let Some(path) = nsstring_to_string(path) else { continue };
                let date: *mut AnyObject = msg_send![version, modificationDate];
                let secs: f64 = if date.is_null() { 0.0 } else { msg_send![date, timeIntervalSince1970] };
                let saved = Duration::try_from_secs_f64(secs).ok().filter(|d| !d.is_zero());
                if keep(Path::new(&path), saved.map(|d| SystemTime::UNIX_EPOCH + d)) {
                    let _: () = msg_send![version, setResolved: true];
                    let _: bool = msg_send![version, removeAndReturnError: null_mut::<*mut AnyObject>()];
                }
            }
        })
    }
}

#[cfg(not(any(target_os = "macos", target_os = "ios")))]
mod apple {
    pub fn build_has_container() -> bool {
        false
    }
    pub fn signed_in() -> bool {
        false
    }
    pub fn container_path() -> Option<String> {
        None
    }
    pub fn is_dataless(_meta: &std::fs::Metadata) -> bool {
        false
    }
    pub fn start_download(_file: &std::path::Path) {}
    pub fn settle_conflicts(
        _file: &std::path::Path,
        _keep: impl Fn(&std::path::Path, Option<std::time::SystemTime>) -> bool,
    ) {
    }
}

#[cfg(test)]
#[path = "icloud_tests.rs"]
mod tests;
