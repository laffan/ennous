//! What an import copies from: a zip, or a folder on disk. Either way it
//! is a list of safe relative names and where each one's bytes are, so
//! `import.rs` needn't know which it has.
//!
//! A folder can be a desk already (a local desk's), or a desk zip or app
//! data backup that has been unpacked (Safari unpacks what it downloads);
//! those read exactly as the zip would. Any other folder is a **plain**
//! one, and is dressed up as an export: its files under `desk/`, with a
//! tree that holds nothing but the built-in folders and its PDFs. Putting
//! the tree in step with the files, which every import does, gives the
//! rest their rows.
//!
//! The folder is only ever read. It may be somebody's synced folder, or
//! another desk.

use super::{ImportPeek, PDF_DIR};
use crate::desk_scan::{kind_for_rel, new_node};
use crate::TreeNode;
use serde_json::{json, Value};
use std::fs::{self, File};
use std::io::{Read, Seek};
use std::path::{Component, Path, PathBuf};

type BoxError = Box<dyn std::error::Error>;

/// Where an entry's bytes are.
enum Place {
    Zip(usize),
    Disk(PathBuf),
    /// Written for the import: a plain folder's sidecars.
    Made(Vec<u8>),
}

pub(super) struct Source<R> {
    zip: Option<zip::ZipArchive<R>>,
    /// Safe path → its bytes. Files only.
    entries: Vec<(String, Place)>,
    /// The desks in it, as path prefixes.
    pub roots: Vec<String>,
    /// A folder that wasn't a desk.
    pub plain: bool,
    /// The names of what a plain folder has that Ennous can't open.
    pub skipped: Vec<String>,
    /// Files iCloud hasn't put on this device yet.
    pending: Vec<PathBuf>,
}

impl<R: Read + Seek> Source<R> {
    pub fn open(reader: R) -> Result<Self, BoxError> {
        let mut zip = zip::ZipArchive::new(reader)
            .map_err(|e| format!("Ennous can't read that file as a zip ({}).", e))?;
        let mut entries = Vec::new();
        for i in 0..zip.len() {
            let entry = zip.by_index_raw(i)?;
            if entry.encrypted() {
                return Err("That zip is password-protected. Unlock it, then import it again.".into());
            }
            if entry.is_dir() {
                continue;
            }
            // The Finder writes UTF-8 names without the flag that says so,
            // and by the book they'd be read as CP437: "Café.md" would no
            // longer be the file the desk's index names.
            let name = match std::str::from_utf8(entry.name_raw()) {
                Ok(s) => s.to_string(),
                Err(_) => entry.name()?.into_owned(),
            };
            let name = name.strip_prefix("./").unwrap_or(&name);
            let junk = |s: &str| s == "__MACOSX" || s == ".DS_Store" || s.starts_with("._");
            if is_safe_rel(name) && !name.split('/').any(junk) {
                entries.push((name.to_string(), Place::Zip(i)));
            }
        }
        let roots = desk_roots(&entries);
        if roots.is_empty() {
            return Err("There is no desk in that zip. Import takes a desk backup, a desk exported from Ennous or \
                        Hush, an archived desk, or a desk's folder compressed into a zip."
                .into());
        }
        Ok(Self { zip: Some(zip), entries, roots, plain: false, skipped: Vec::new(), pending: Vec::new() })
    }

    pub fn read(&mut self, name: &str) -> Option<Vec<u8>> {
        match &self.entries.iter().find(|(n, _)| n == name)?.1 {
            Place::Disk(path) => fs::read(path).ok(),
            Place::Made(bytes) => Some(bytes.clone()),
            Place::Zip(index) => {
                let mut buf = Vec::new();
                self.zip.as_mut()?.by_index(*index).ok()?.read_to_end(&mut buf).ok()?;
                Some(buf)
            }
        }
    }

    pub fn read_json(&mut self, name: &str) -> Option<Value> {
        serde_json::from_slice(&self.read(name)?).ok()
    }

    pub fn unpack(&mut self, root: &str, dst: &Path) -> Result<(), BoxError> {
        for (name, place) in &self.entries {
            let Some(rel) = name.strip_prefix(root) else { continue };
            let out = dst.join(rel);
            if let Some(parent) = out.parent() {
                fs::create_dir_all(parent)?;
            }
            match (place, &mut self.zip) {
                (Place::Zip(index), Some(zip)) => {
                    std::io::copy(&mut zip.by_index(*index)?, &mut File::create(&out)?)?;
                }
                (Place::Disk(path), _) => copy_file(path, &out)?,
                (Place::Made(bytes), _) => fs::write(&out, bytes)?,
                (Place::Zip(_), None) => unreachable!("a zip's entry without its zip"),
            }
        }
        Ok(())
    }

    /// Refuse, rather than leave out, what iCloud hasn't delivered.
    pub fn check_delivered(&self) -> Result<(), BoxError> {
        match self.pending.len() {
            0 => Ok(()),
            1 => Err("A file in that folder hasn't been downloaded from iCloud yet. Download it, then try again.".into()),
            n => Err(format!(
                "{} files in that folder haven't been downloaded from iCloud yet. Download them, then try again.",
                n
            )
            .into()),
        }
    }

    pub fn peek(&mut self) -> ImportPeek {
        let desks = self.roots.clone().iter().map(|root| self.desk_name(root)).collect();
        ImportPeek {
            desks,
            pending: self.pending.iter().map(|p| p.to_string_lossy().into_owned()).collect(),
        }
    }

    fn desk_name(&mut self, root: &str) -> String {
        [".ennousdesk", ".ennous/tree.json", ".hushdesk", ".hush/tree.json"]
            .iter()
            .find_map(|f| self.read_json(&format!("{}{}", root, f))?.get("name")?.as_str().map(str::to_string))
            .unwrap_or_else(|| "Untitled desk".to_string())
    }
}

impl Source<File> {
    pub fn folder(path: &Path) -> Result<Self, BoxError> {
        let mut entries = Vec::new();
        let mut pending = Vec::new();
        walk(path, "", &mut entries, &mut pending)?;
        entries.sort_by(|a, b| a.0.cmp(&b.0));
        // Old versions of a file may stay behind, as in an export.
        pending.retain(|(rel, _)| is_sidecar(rel) || !is_hidden(rel));
        let entries: Vec<(String, Place)> = entries.into_iter().map(|(n, p)| (n, Place::Disk(p))).collect();

        // The folder has to *be* the desk, or the unpacked zip: a folder
        // that has a desk somewhere inside it is a folder of files.
        let has = |name: &str| entries.iter().any(|(n, _)| n == name);
        let roots: Vec<String> = desk_roots(&entries)
            .into_iter()
            .filter(|root| match root.trim_end_matches('/').split('/').collect::<Vec<_>>().as_slice() {
                [""] => true,
                ["desk"] => has("archive.json"),
                ["desks", _] => has("settings.json"),
                _ => false,
            })
            .collect();
        // A desk still on its way looks like any folder, and mustn't be
        // copied as one.
        if roots.is_empty() && !pending.iter().any(|(rel, _)| is_sidecar(rel)) {
            return Self::plain_folder(path, entries, pending);
        }
        let pending = pending.into_iter().map(|(_, p)| p).collect();
        Ok(Self { zip: None, entries, roots, plain: false, skipped: Vec::new(), pending })
    }

    fn plain_folder(
        path: &Path,
        files: Vec<(String, Place)>,
        pending: Vec<(String, PathBuf)>,
    ) -> Result<Self, BoxError> {
        let is_pdf = |rel: &str| rel.to_ascii_lowercase().ends_with(".pdf");
        let wanted = |rel: &str| kind_for_rel(rel).is_some() || is_pdf(rel);

        let desk_id = uuid::Uuid::new_v4().to_string();
        let mut entries = Vec::new();
        let mut pdfs = new_node("folder", "PDFs", None);
        pdfs.id = format!("__pdfs__:{}", desk_id);
        let mut skipped = Vec::new();
        for (rel, place) in files {
            if is_hidden(&rel) {
                continue;
            }
            if !wanted(&rel) {
                skipped.push(rel.rsplit('/').next().unwrap_or(&rel).to_string());
            } else if is_pdf(&rel) {
                let id = uuid::Uuid::new_v4().to_string();
                let stem = Path::new(&rel).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
                pdfs.children.push(new_node("pdf", &stem, Some(&id)));
                entries.push((format!("{}/{}.pdf", PDF_DIR, id), place));
            } else {
                entries.push((format!("desk/{}", rel), place));
            }
        }
        let pending: Vec<PathBuf> = pending.into_iter().filter(|(rel, _)| wanted(rel)).map(|(_, p)| p).collect();
        if entries.is_empty() && pending.is_empty() {
            return Err("There is nothing in that folder Ennous can open.".into());
        }

        let name = path.file_name().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "Untitled desk".into());
        let mut children = crate::desk_roots::desk_specials(&desk_id);
        if !pdfs.children.is_empty() {
            children.push(pdfs);
        }
        let tree = TreeNode {
            id: desk_id.clone(),
            name: name.clone(),
            node_type: "desk".to_string(),
            children,
            ..Default::default()
        };
        let created_at = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
        let meta = json!({ "format": "ennous-desk", "version": 1, "id": desk_id, "name": name, "createdAt": created_at });
        entries.push(("desk/.ennous/tree.json".into(), Place::Made(serde_json::to_vec(&tree)?)));
        entries.push(("desk/.ennousdesk".into(), Place::Made(meta.to_string().into_bytes())));
        Ok(Self { zip: None, entries, roots: vec!["desk/".into()], plain: true, skipped, pending })
    }
}

/// The folders among `entries` that are desks, outermost first. A desk is
/// where its tree is; one inside another (or in a dot folder: an app
/// backup's staging area) isn't one of its own.
fn desk_roots(entries: &[(String, Place)]) -> Vec<String> {
    let mut found: Vec<&str> = entries
        .iter()
        .filter_map(|(name, _)| {
            [".ennous/tree.json", ".hush/tree.json"]
                .iter()
                .find_map(|t| name.strip_suffix(t))
                .filter(|root| root.is_empty() || root.ends_with('/'))
        })
        .filter(|root| !root.split('/').any(|seg| seg.starts_with('.')))
        .collect();
    found.sort_by_key(|r| r.len());
    let mut roots: Vec<String> = Vec::new();
    for root in found {
        if !roots.iter().any(|r| root.starts_with(r.as_str())) {
            roots.push(root.to_string());
        }
    }
    roots
}

/// A relative path that stays inside the folder it is joined to, by either
/// platform's reading of it.
pub(super) fn is_safe_rel(rel: &str) -> bool {
    !rel.is_empty()
        && !rel.contains('\0')
        && !rel.split(['/', '\\']).any(|seg| seg == "..")
        && Path::new(rel).components().all(|c| matches!(c, Component::Normal(_)))
}

fn is_hidden(rel: &str) -> bool {
    rel.split('/').any(|seg| seg.starts_with('.'))
}

/// One of the files that say a folder is a desk, and what is in it.
fn is_sidecar(rel: &str) -> bool {
    matches!(
        rel,
        ".ennousdesk" | ".ennous/tree.json" | ".ennous/index.json" | ".hushdesk" | ".hush/tree.json" | ".hush/index.json"
    )
}

/// Every file under `dir`, dotfiles too, and the placeholders of those
/// iCloud is holding (`.<name>.icloud`), under the names they will have.
/// Links aren't followed: one that points back up would never end. A
/// subfolder that can't be read is an error, not a gap in the copy.
fn walk(
    dir: &Path,
    prefix: &str,
    files: &mut Vec<(String, PathBuf)>,
    pending: &mut Vec<(String, PathBuf)>,
) -> Result<(), BoxError> {
    let listing = fs::read_dir(dir).map_err(|e| format!("Ennous can't read the folder “{}” ({}).", dir.display(), e))?;
    for entry in listing {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        let kind = entry.file_type()?;
        if kind.is_dir() {
            walk(&entry.path(), &format!("{}{}/", prefix, name), files, pending)?;
        } else if kind.is_file() && name != ".DS_Store" && !name.starts_with("._") {
            match name.strip_prefix('.').and_then(|s| s.strip_suffix(".icloud")).filter(|s| !s.is_empty()) {
                Some(real) => pending.push((format!("{}{}", prefix, real), dir.join(real))),
                None => files.push((format!("{}{}", prefix, name), entry.path())),
            }
        }
    }
    Ok(())
}

/// Copy a file with its date: the Archive files by it, and the lists of
/// recent work go by it.
fn copy_file(from: &Path, to: &Path) -> Result<(), BoxError> {
    fs::copy(from, to).map_err(|e| format!("Ennous can't copy “{}” ({}).", from.display(), e))?;
    if let Ok(modified) = fs::metadata(from).and_then(|m| m.modified()) {
        let _ = File::options().write(true).open(to).and_then(|f| f.set_modified(modified));
    }
    Ok(())
}
