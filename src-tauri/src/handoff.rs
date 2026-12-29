//! Items sent from Ennous Jot, for the desks it can't write to.
//!
//! Jot puts an item for an iCloud desk straight into the desk's `Inbox/`,
//! and the reconcile takes it in like any file another device wrote. A
//! desk inside Ennous, or in a folder the user picked, is out of its
//! reach; for those there is a mailbox both apps can open:
//!
//! ```text
//! <Ennous's container>/Handoff/desks/<deviceId>.json         Ennous writes
//!                      Handoff/outbox/<sendId>/request.json  Jot writes
//!                                              body.md
//!                                              cow-1f2e3d4c.png
//! ```
//!
//! Each device lists the desks only it has. Jot leaves an item addressed
//! to one desk on one device, and that device files it and deletes the
//! folder. On a Mac there is a second mailbox in the data folder, for
//! builds without iCloud. `HANDOFF.md` has the format; the other end is
//! `src-tauri/core/src/handoff.rs` in Jot.
//!
//! **Nothing is written for someone without Jot**: Jot makes the mailbox
//! folder, and until there is one all of this does nothing.
//!
//! **Nothing is taken in part.** iCloud delivers a folder's files one at
//! a time and in any order. The request names each file with its hash,
//! and the item waits until every one is here and matches.

use crate::atomic::write_atomic;
use crate::desk_paths::sanitize_segment;
use crate::desk_store::DeskStore;
use crate::icloud;
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const VERSION: u32 = 1;

/// Jot stops offering the desks of a device it hasn't heard of for long
/// (one that was wiped keeps its list for ever), so the list is written
/// again now and then even when nothing changed.
const SAY_AGAIN_MS: u64 = 24 * 60 * 60 * 1000;

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug, PartialEq)]
pub struct DeskName {
    pub id: String,
    pub name: String,
}

#[derive(serde::Serialize, serde::Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct DeviceDesks {
    version: u32,
    device_id: String,
    device_name: String,
    #[serde(default)]
    seen: u64,
    desks: Vec<DeskName>,
}

#[derive(serde::Deserialize)]
struct FileHash {
    name: String,
    sha256: String,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request {
    version: u32,
    device_id: String,
    desk_id: String,
    /// "doc" or "notebook".
    kind: String,
    title: String,
    body: FileHash,
    #[serde(default)]
    images: Vec<FileHash>,
}

/// An item that is now in a desk's Inbox.
#[derive(serde::Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Arrived {
    pub desk_id: String,
    pub title: String,
    pub kind: String,
}

/// The mailboxes Jot has made. Not on the main thread: it opens the
/// container.
pub fn mailboxes(data_dir: &Path) -> Vec<PathBuf> {
    let in_icloud = icloud::documents_dir().and_then(|d| d.parent().map(|c| c.join("Handoff")));
    let here = cfg!(desktop).then(|| data_dir.join("handoff"));
    in_icloud.into_iter().chain(here).filter(|m| m.is_dir()).collect()
}

/// This device's name in the mailbox, the same one Jot works out, so it
/// can tell "on this iPad" from another. Hashed: it goes into a synced file.
pub fn device_id() -> Option<String> {
    device::hardware_id().map(|id| sha256(format!("ennous-handoff:{id}").as_bytes())[..16].to_string())
}

pub fn device_name() -> String {
    device::name().filter(|n| !n.trim().is_empty()).unwrap_or_else(|| "Another device".into())
}

fn sha256(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

/// List `desks` as the ones only this device has.
pub fn publish(mailbox: &Path, me: &str, name: &str, desks: &[DeskName], now: u64) -> Result<(), String> {
    let file = mailbox.join("desks").join(format!("{me}.json"));
    let said = fs::read(&file).ok().and_then(|b| serde_json::from_slice::<DeviceDesks>(&b).ok());
    let nothing_new = match &said {
        Some(s) => s.version == VERSION && s.device_name == name && s.desks == desks && now < s.seen + SAY_AGAIN_MS,
        None => desks.is_empty(),
    };
    if nothing_new {
        return Ok(());
    }
    let list = DeviceDesks { version: VERSION, device_id: me.into(), device_name: name.into(), seen: now, desks: desks.to_vec() };
    fs::create_dir_all(mailbox.join("desks")).map_err(|e| e.to_string())?;
    let json = serde_json::to_vec_pretty(&list).map_err(|e| e.to_string())?;
    write_atomic(&file, &json).map_err(|e| e.to_string())
}

/// The bytes of `dir/name` if they are on this device. If they aren't,
/// iCloud is asked for them: on iOS nothing else would.
fn here(dir: &Path, name: &str) -> Option<Vec<u8>> {
    let file = dir.join(name);
    if icloud::is_here(&file) {
        return fs::read(&file).ok();
    }
    icloud::start_download(&file);
    None
}

fn is_plain_name(name: &str) -> bool {
    !name.is_empty() && !name.starts_with('.') && !name.contains(['/', '\\', ':']) && !name.contains(char::is_control)
}

/// Folders already taken in this run. One that can't be deleted must not
/// be filed again at every look.
static TAKEN: Mutex<Option<HashSet<PathBuf>>> = Mutex::new(None);

/// File what has been left for this device: into the desk it is for, or
/// `instead` when that desk is gone. `desks` is every desk open here.
pub fn take(mailbox: &Path, me: &str, store: &DeskStore, desks: &[DeskName], instead: Option<&str>) -> Vec<Arrived> {
    // Held throughout: two windows looking at once would file it twice.
    let mut taken = TAKEN.lock().unwrap_or_else(|p| p.into_inner());
    let taken = taken.get_or_insert_with(HashSet::new);
    let mut folders: Vec<PathBuf> = fs::read_dir(mailbox.join("outbox"))
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| !e.file_name().to_string_lossy().starts_with('.') && e.path().is_dir())
        .map(|e| e.path())
        .collect();
    // Send ids start with the time, so this is the order they were sent in.
    folders.sort();
    let mut arrived = Vec::new();
    for folder in folders {
        if taken.contains(&folder) {
            let _ = fs::remove_dir_all(&folder);
            continue;
        }
        match file_one(&folder, me, store, desks, instead) {
            Ok(Some(item)) => {
                arrived.push(item);
                if fs::remove_dir_all(&folder).is_err() {
                    taken.insert(folder);
                }
            }
            Ok(None) => {}
            Err(e) => crate::activity_log::note("desks", "error", format!("Couldn't take in an item from Jot: {e}")),
        }
    }
    arrived
}

/// `None` for one that isn't for this device, or isn't all here yet.
fn file_one(
    folder: &Path,
    me: &str,
    store: &DeskStore,
    desks: &[DeskName],
    instead: Option<&str>,
) -> Result<Option<Arrived>, String> {
    let Some(json) = here(folder, "request.json") else { return Ok(None) };
    let request: Request = serde_json::from_slice(&json).map_err(|e| e.to_string())?;
    if request.device_id != me || request.version != VERSION {
        return Ok(None);
    }
    let ext = match request.kind.as_str() {
        "doc" => "md",
        "notebook" => "ennousnote",
        _ => return Err(format!("a {} isn't known here", request.kind)),
    };
    let open = |id: &&str| desks.iter().any(|d| d.id == *id) && store.tree_path(id).is_file();
    let Some(desk_id) = Some(request.desk_id.as_str()).filter(open).or(instead.filter(open)) else {
        return Err(format!("the desk for “{}” isn't here", request.title));
    };

    // Ask for every file that is missing, not one a look.
    let mut waiting = false;
    let mut files = Vec::new();
    for file in std::iter::once(&request.body).chain(&request.images) {
        if !is_plain_name(&file.name) {
            return Err("a file in it has a name that can't be used".into());
        }
        match here(folder, &file.name).filter(|b| sha256(b) == file.sha256) {
            Some(bytes) => files.push((&file.name, bytes)),
            None => waiting = true,
        }
    }
    if waiting {
        return Ok(None);
    }

    let root = store.desk_dir(desk_id);
    let write = |to: &Path, bytes: &[u8]| {
        fs::create_dir_all(to.parent().unwrap_or(&root)).and_then(|_| write_atomic(to, bytes)).map_err(|e| e.to_string())
    };
    // The images go first: a Doc must never be there without them.
    for (name, bytes) in &files[1..] {
        let to = root.join("Images").join(name);
        if !to.exists() {
            write(&to, bytes)?;
        }
    }
    let (to, there) = free_path(&root.join("Inbox"), &request.title, ext, &files[0].1);
    if !there {
        write(&to, &files[0].1)?;
    }
    let title = to.file_stem().unwrap_or_default().to_string_lossy().into_owned();
    Ok(Some(Arrived { desk_id: desk_id.to_string(), title, kind: request.kind }))
}

/// A name nothing has in `dir`: the title, or "title 2", "title 3"… True
/// with it when the file is there already with these very bytes, which is
/// what a quit between filing an item and deleting it leaves behind. Not
/// "title (2)", which the reconcile reads as a collision of one document.
fn free_path(dir: &Path, title: &str, ext: &str, bytes: &[u8]) -> (PathBuf, bool) {
    let base = sanitize_segment(title);
    let mut n = 1;
    loop {
        let name = if n == 1 { format!("{base}.{ext}") } else { format!("{base} {n}.{ext}") };
        let path = dir.join(name);
        if !path.exists() && !crate::desk_identity::awaiting_download(&path) {
            return (path, false);
        }
        if fs::read(&path).is_ok_and(|b| b == bytes) {
            return (path, true);
        }
        n += 1;
    }
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
mod device {
    use crate::commands::apple_objc::nsstring_to_string;
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send};

    /// identifierForVendor is one value for every app of one developer on
    /// one device.
    #[cfg(target_os = "ios")]
    pub fn hardware_id() -> Option<String> {
        objc2::rc::autoreleasepool(|_| unsafe {
            let device: *mut AnyObject = msg_send![class!(UIDevice), currentDevice];
            let id: *mut AnyObject = msg_send![device, identifierForVendor];
            if id.is_null() {
                return None;
            }
            let s: *mut AnyObject = msg_send![id, UUIDString];
            nsstring_to_string(s)
        })
    }

    /// "iPad" or "iPhone": iOS gives no app the name its owner gave it.
    #[cfg(target_os = "ios")]
    pub fn name() -> Option<String> {
        objc2::rc::autoreleasepool(|_| unsafe {
            let device: *mut AnyObject = msg_send![class!(UIDevice), currentDevice];
            let s: *mut AnyObject = msg_send![device, name];
            nsstring_to_string(s)
        })
    }

    #[cfg(target_os = "macos")]
    pub fn hardware_id() -> Option<String> {
        extern "C" {
            fn gethostuuid(id: *mut u8, wait: *const [i64; 2]) -> i32;
        }
        let mut id = [0u8; 16];
        let wait = [1i64, 0];
        (unsafe { gethostuuid(id.as_mut_ptr(), &wait) } == 0)
            .then(|| id.iter().map(|b| format!("{b:02x}")).collect())
    }

    /// The name in System Settings → General → About.
    #[cfg(target_os = "macos")]
    pub fn name() -> Option<String> {
        objc2::rc::autoreleasepool(|_| unsafe {
            let host: *mut AnyObject = msg_send![class!(NSHost), currentHost];
            let s: *mut AnyObject = msg_send![host, localizedName];
            nsstring_to_string(s)
        })
    }
}

#[cfg(not(any(target_os = "macos", target_os = "ios")))]
mod device {
    pub fn hardware_id() -> Option<String> {
        None
    }
    pub fn name() -> Option<String> {
        None
    }
}

#[cfg(test)]
#[path = "handoff_tests.rs"]
mod tests;
