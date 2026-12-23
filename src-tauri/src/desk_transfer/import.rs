//! Building desks from a zip (see desk_transfer.rs for what one may be).
//!
//! Each desk is unpacked into `desks/.importing/<newId>` — a dot folder,
//! which nothing that lists desks looks in — put in order there, and
//! renamed into `desks/` only when finished: `load_forest` takes in any
//! desk folder it finds, so a half-made one must never be in its sight.
//! In order:
//!
//! 1. **Hush names go** (`legacy.rs`): sidecars, file extensions, and in
//!    the last step the names inside files.
//! 2. **Tree and index are made to agree with the files.** A row with no
//!    file is dropped and counted; a file with no row gets one.
//! 3. **Images whose name another desk already uses** for a different
//!    picture are renamed — documents find images by name alone, in any
//!    desk, so the two would show each other's.
//! 4. **New ids throughout**, as an archive restore gives (`desk_dedupe`
//!    is why), and PDFs too, which that pass doesn't cover.
//! 5. **Every file is rewritten** to follow: ids, image names, Hush names.

use super::rewrite::{rename_images, replace_ids};
use super::{APP_ENTRY, PDF_DIR};
use crate::desk_archive::{reidentify_desk, walk_all};
use crate::desk_backup::{read_tree, PDFS_ENTRY};
use crate::desk_backup_restore::{copy_cached_pdf, remap_pdf_nodes, RestoredPdf};
use crate::desk_index::node_shape;
use crate::desk_paths::{collect_expected, file_key, walk_files};
use crate::desk_scan::{ensure_container_chain, new_node};
use crate::desk_store::DeskStore;
use crate::pdfs::{sanitize_id, PdfManager, PdfMeta};
use crate::TreeNode;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{Read, Seek};
use std::path::{Component, Path, PathBuf};
use std::time::Duration;

type BoxError = Box<dyn std::error::Error>;

const STAGING_DIR: &str = ".importing";

#[derive(serde::Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportedDesk {
    pub desk_id: String,
    pub name: String,
    pub files: usize,
    /// The desk was last written by Hush, and has been converted.
    pub from_hush: bool,
    /// Rows the desk listed whose files the zip doesn't have.
    pub missing: Vec<String>,
    pub pdfs: Vec<RestoredPdf>,
    /// `app.json`, with the desk's new ids in it.
    pub app: Value,
}

/// A zip whose entries have been given safe names.
struct Source<R> {
    zip: zip::ZipArchive<R>,
    /// Cleaned path → position in the zip. Files only.
    entries: Vec<(String, usize)>,
}

impl<R: Read + Seek> Source<R> {
    fn open(reader: R) -> Result<Self, BoxError> {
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
                entries.push((name.to_string(), i));
            }
        }
        Ok(Self { zip, entries })
    }

    /// The folders in the zip that are desks, outermost first. A desk is
    /// where its tree is; one inside another (or in a dot folder: an app
    /// backup's staging area) isn't one of its own.
    fn desk_roots(&self) -> Vec<String> {
        let mut found: Vec<&str> = self
            .entries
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

    fn read(&mut self, name: &str) -> Option<Vec<u8>> {
        let index = self.entries.iter().find(|(n, _)| n == name)?.1;
        let mut buf = Vec::new();
        self.zip.by_index(index).ok()?.read_to_end(&mut buf).ok()?;
        Some(buf)
    }

    fn read_json(&mut self, name: &str) -> Option<Value> {
        serde_json::from_slice(&self.read(name)?).ok()
    }

    fn unpack(&mut self, root: &str, dst: &Path) -> Result<(), BoxError> {
        for (name, index) in &self.entries {
            let Some(rel) = name.strip_prefix(root) else { continue };
            let out = dst.join(rel);
            if let Some(parent) = out.parent() {
                fs::create_dir_all(parent)?;
            }
            std::io::copy(&mut self.zip.by_index(*index)?, &mut File::create(&out)?)?;
        }
        Ok(())
    }
}

/// A relative path that stays inside the folder it is joined to, by either
/// platform's reading of it.
fn is_safe_rel(rel: &str) -> bool {
    !rel.is_empty()
        && !rel.contains('\0')
        && !rel.split(['/', '\\']).any(|seg| seg == "..")
        && Path::new(rel).components().all(|c| matches!(c, Component::Normal(_)))
}

/// Where a desk's companions (`pdfs.json`, `app.json`, …) are: beside the
/// `desk/` of an envelope, or at the top of an app-data backup, whose
/// desks are at `desks/<id>/`.
fn companions_of(root: &str) -> String {
    let segs: Vec<&str> = root.trim_end_matches('/').split('/').collect();
    let keep = match segs.as_slice() {
        [.., "desks", _] => segs.len() - 2,
        [.., "desk"] => segs.len() - 1,
        _ => return root.to_string(),
    };
    segs[..keep].iter().map(|s| format!("{}/", s)).collect()
}

/// A desk unpacked and put in order, not yet in `desks/`.
struct Prepared {
    dir: PathBuf,
    /// PDFs already in the app-wide cache, to take out again on failure.
    cached: Vec<String>,
    desk: ImportedDesk,
}

impl DeskStore {
    /// Build a new internal desk from each desk in the zip — all of them,
    /// or none and an error.
    pub fn import_desks<R: Read + Seek>(&self, reader: R) -> Result<Vec<ImportedDesk>, BoxError> {
        let mut source = Source::open(reader)?;
        let roots = source.desk_roots();
        if roots.is_empty() {
            return Err("There is no desk in that zip. Import Desk takes a desk exported from Ennous or Hush, \
                        a desk archive or backup, or a desk's folder compressed into a zip."
                .into());
        }
        let staging = self.desks_dir.join(STAGING_DIR);
        clear_abandoned(&staging);

        let mut ready: Vec<Prepared> = Vec::new();
        let mut taken: HashSet<String> = self
            .desk_ids_on_disk()
            .iter()
            .map(|id| crate::desk_recovery::desk_display_name(&self.desk_dir(id)).to_lowercase())
            .collect();
        let mut outcome = Ok(());
        for root in &roots {
            let new_id = uuid::Uuid::new_v4().to_string();
            let dir = staging.join(&new_id);
            let mut cached = Vec::new();
            match self.prepare(&mut source, root, &dir, &new_id, &mut taken, &mut cached) {
                Ok(desk) => ready.push(Prepared { dir, cached, desk }),
                Err(e) => {
                    self.discard(&dir, &cached);
                    outcome = Err(e);
                    break;
                }
            }
        }
        let mut done = Vec::new();
        for Prepared { dir, cached, desk } in ready {
            if outcome.is_ok() {
                outcome = fs::rename(&dir, self.desks_dir.join(&desk.desk_id)).map_err(Into::into);
            }
            if outcome.is_err() {
                self.discard(&dir, &cached);
                continue;
            }
            // The order file only settles where the desk is listed; an
            // unlisted desk is still found.
            let _ = self.append_to_order(&desk.desk_id);
            crate::activity_log::note(
                "desks",
                "info",
                format!(
                    "Imported desk \"{}\" as {} ({} files, {} PDFs, {} missing{})",
                    desk.name,
                    desk.desk_id,
                    desk.files,
                    desk.pdfs.len(),
                    desk.missing.len(),
                    if desk.from_hush { ", converted from Hush" } else { "" }
                ),
            );
            done.push(desk);
        }
        let _ = fs::remove_dir(&staging); // goes only when empty
        outcome.map(|_| done)
    }

    fn discard(&self, dir: &Path, cached: &[String]) {
        let _ = fs::remove_dir_all(dir);
        let cache = PdfManager::new(&self.data_dir());
        for id in cached {
            let _ = cache.delete(id);
        }
    }

    fn prepare<R: Read + Seek>(
        &self,
        source: &mut Source<R>,
        root: &str,
        dir: &Path,
        new_id: &str,
        taken: &mut HashSet<String>,
        cached: &mut Vec<String>,
    ) -> Result<ImportedDesk, BoxError> {
        source.unpack(root, dir)?;
        let from_hush = dir.join(crate::legacy::SIDECAR_DIR).exists() || dir.join(crate::legacy::DESK_FILE).exists();
        let renamed: HashMap<String, String> = crate::legacy::convert_desk_files(dir)?.into_iter().collect();
        let missing = settle_sidecars(dir, &renamed)?;
        let images = self.rename_clashing_images(dir)?;
        // Keyed by fileId and by the bytes of files about to change; the
        // store rebuilds it.
        let _ = fs::remove_file(dir.join(".ennous").join("hashes.json"));

        let mut ids = reidentify_desk(dir, new_id)?;
        let companions = companions_of(root);
        let pdfs = self.bring_pdfs(source, &companions, dir, &mut ids, cached)?;
        let files = rewrite_files(dir, &ids, &images)?;
        renew_meta(dir, new_id)?;

        let wanted = crate::desk_recovery::desk_display_name(dir);
        let mut name = wanted.clone();
        let mut n = 2;
        while !taken.insert(name.to_lowercase()) {
            name = format!("{} ({})", wanted, n);
            n += 1;
        }
        crate::desk_recovery::rename_restored_desk(dir, &name)?;

        let app = source
            .read_json(&format!("{}{}", companions, APP_ENTRY))
            .or_else(|| {
                // An app-data backup has the settings themselves, API keys
                // and all: only what an export would hold is taken.
                let s = source.read_json(&format!("{}settings.json", companions))?;
                Some(json!({ "styles": s.get("styles"), "stickies": s.get("stickyNotes"), "bookStyles": s.get("bookStyles") }))
            })
            .map(|v| v.to_string())
            .and_then(|s| serde_json::from_str(&crate::legacy::convert_text(&replace_ids(&s, &ids))).ok())
            .unwrap_or_else(|| json!({}));

        Ok(ImportedDesk { desk_id: new_id.to_string(), name, files, from_hush, missing, pdfs, app })
    }

    /// Give each PDF row a fresh id (project aliases follow their
    /// original) and find its bytes: in the zip, else in this device's
    /// cache — an archive or a backup carries none, but may well have come
    /// from here. What has none is downloaded by JS if it can be.
    fn bring_pdfs<R: Read + Seek>(
        &self,
        source: &mut Source<R>,
        companions: &str,
        dir: &Path,
        ids: &mut HashMap<String, String>,
        cached: &mut Vec<String>,
    ) -> Result<Vec<RestoredPdf>, BoxError> {
        let mut tree = read_tree(dir).ok_or("the desk's list of files can't be read")?;
        let mut rows = Vec::new();
        pdf_rows(&tree, &mut rows);
        if rows.is_empty() {
            return Ok(Vec::new());
        }
        let cache = PdfManager::new(&self.data_dir());
        let here: Option<Value> = cache.load_registry().ok().flatten().and_then(|s| serde_json::from_str(&s).ok());
        let listed: Vec<Value> = [
            source.read_json(&format!("{}{}", companions, PDFS_ENTRY)),
            source.read_json(&format!("{}files/pdfs/_registry.json", companions)),
            here,
        ]
        .into_iter()
        .flatten()
        .filter_map(|v| v.get("items").cloned())
        .collect();

        let mut out = Vec::new();
        let mut remap = HashMap::new();
        for (old, name, att_key) in rows {
            let fresh = uuid::Uuid::new_v4().to_string();
            cached.push(fresh.clone());
            let mut has_bytes = false;
            for folder in [PDF_DIR, "files/pdfs"] {
                let base = format!("{}{}/{}", companions, folder, sanitize_id(&old));
                let Some(bytes) = source.read(&format!("{}.pdf", base)) else { continue };
                cache.save(&fresh, &bytes)?;
                if let Some(cover) = source.read(&format!("{}.cover", base)) {
                    let _ = cache.save_cover(&fresh, &cover);
                }
                let meta = source.read(&format!("{}.meta.json", base));
                if let Some(mut meta) = meta.and_then(|b| serde_json::from_slice::<PdfMeta>(&b).ok()) {
                    meta.file_id = fresh.clone();
                    let _ = cache.save_meta(&fresh, &meta);
                }
                has_bytes = true;
                break;
            }
            let has_bytes = has_bytes || copy_cached_pdf(&cache, &old, &fresh);
            let mut entry = listed
                .iter()
                .find_map(|items| items.get(&old).filter(|e| e.is_object()).cloned())
                .unwrap_or_else(|| json!({ "title": name }));
            entry["fileId"] = fresh.clone().into();
            if entry.get("zoteroAttKey").and_then(|v| v.as_str()).unwrap_or("").is_empty() {
                entry["zoteroAttKey"] = att_key.unwrap_or_default().into();
            }
            out.push(RestoredPdf { file_id: fresh.clone(), entry, cached: has_bytes });
            remap.insert(old, fresh);
        }
        remap_pdf_nodes(&mut tree, &remap);
        write_tree(dir, &tree)?;
        ids.extend(remap);
        Ok(out)
    }

    /// Rename each image whose name is in use here for a different
    /// picture. Returns old name → new.
    fn rename_clashing_images(&self, dir: &Path) -> Result<HashMap<String, String>, BoxError> {
        let store = self.image_manager();
        let mut renamed = HashMap::new();
        let mut index = read_index(dir);
        let keys: Vec<String> = index.keys().cloned().collect();
        for name in keys {
            let rel = index[&name].clone();
            let path = dir.join(&rel);
            if rel != format!("Images/{}", name) {
                continue;
            }
            let Some(other) = store.find(&name) else { continue };
            let same = fs::metadata(&other)?.len() == fs::metadata(&path)?.len() && fs::read(&other)? == fs::read(&path)?;
            if same {
                continue;
            }
            let mut n = 2;
            let fresh = loop {
                let candidate = crate::desk_paths::numbered_variant(&name, n);
                if store.find(&candidate).is_none() && !dir.join("Images").join(&candidate).exists() {
                    break candidate;
                }
                n += 1;
            };
            fs::rename(&path, dir.join("Images").join(&fresh))?;
            index.remove(&name);
            index.insert(fresh.clone(), format!("Images/{}", fresh));
            renamed.insert(name, fresh);
        }
        if !renamed.is_empty() {
            write_index(dir, &index)?;
            let mut tree = read_tree(dir).ok_or("the desk's list of files can't be read")?;
            rename_image_rows(&mut tree, &renamed);
            write_tree(dir, &tree)?;
        }
        Ok(renamed)
    }
}

/// Folders an import left behind when the app quit part-way.
fn clear_abandoned(staging: &Path) {
    let Ok(rd) = fs::read_dir(staging) else { return };
    for entry in rd.flatten() {
        let age = entry.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok());
        if age.is_some_and(|a| a > Duration::from_secs(24 * 60 * 60)) {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}

fn read_index(dir: &Path) -> HashMap<String, String> {
    fs::read_to_string(dir.join(".ennous").join("index.json"))
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| serde_json::from_value(v.get("files")?.clone()).ok())
        .unwrap_or_default()
}

fn write_index(dir: &Path, files: &HashMap<String, String>) -> Result<(), BoxError> {
    let index = json!({ "format": "ennous-index", "version": 1, "files": files });
    Ok(crate::atomic::write_atomic_str(&dir.join(".ennous").join("index.json"), &serde_json::to_string_pretty(&index)?)?)
}

fn write_tree(dir: &Path, tree: &TreeNode) -> Result<(), BoxError> {
    Ok(crate::atomic::write_atomic_str(&dir.join(".ennous").join("tree.json"), &serde_json::to_string_pretty(tree)?)?)
}

/// Make the tree, the index and the files say the same thing: entries
/// follow files `renamed` from their Hush extensions; an id the index
/// lost is found where the tree puts it; rows with no file go (their names
/// are returned); files nothing names get a row.
fn settle_sidecars(dir: &Path, renamed: &HashMap<String, String>) -> Result<Vec<String>, BoxError> {
    let mut tree = read_tree(dir).ok_or("The desk in that zip is damaged: its list of files can't be read.")?;
    tree.node_type = "desk".to_string();
    drop_extensions(&mut tree);
    // Every desk has these four, and the files found below go into them.
    // An old tree may have one missing, or as a plain folder.
    for special in crate::desk_roots::desk_specials(&tree.id) {
        if tree.children.iter().any(|c| c.id == special.id) {
            continue;
        }
        let plain = tree.children.iter_mut().find(|c| {
            matches!(c.node_type.as_str(), "folder" | "project")
                && !c.id.starts_with("__")
                && c.name.eq_ignore_ascii_case(&special.name)
        });
        match plain {
            Some(folder) => {
                folder.id = special.id;
                folder.node_type = special.node_type;
            }
            None => tree.children.push(special),
        }
    }

    let mut index = read_index(dir);
    for rel in index.values_mut() {
        if let Some(now) = renamed.get(rel) {
            *rel = now.clone();
        }
    }
    // The paths are from outside, and every read and write goes by them.
    index.retain(|_, rel| is_safe_rel(rel) && !rel.starts_with('.') && dir.join(&*rel).is_file());

    // By inode as well as by name: a name can be spelt two ways (é) and
    // still be one file.
    let mut claimed: HashSet<(u64, u64)> = index.values().filter_map(|rel| file_key(&dir.join(rel))).collect();
    let mut names: HashSet<String> = index.values().cloned().collect();
    let mut claim = |rel: &str| {
        let fresh = file_key(&dir.join(rel)).is_none_or(|k| claimed.insert(k));
        names.insert(rel.to_string()) && fresh
    };
    let mut expected = HashMap::new();
    collect_expected(&tree.children, &mut Vec::new(), &mut expected, &mut HashSet::new());
    for (id, rel) in expected {
        if index.contains_key(&id) {
            continue;
        }
        let stem = rel.strip_suffix(".md").map(|s| [format!("{}.markdown", s), format!("{}.txt", s)]);
        let found = std::iter::once(rel).chain(stem.into_iter().flatten()).find(|r| dir.join(r).is_file());
        if let Some(rel) = found {
            if claim(&rel) {
                index.insert(id, rel);
            }
        }
    }
    let mut missing = Vec::new();
    drop_rows_without_files(&mut tree, &index, &mut missing);

    let mut on_disk = Vec::new();
    walk_files(dir, dir, &mut on_disk);
    on_disk.sort();
    for rel in on_disk {
        let Some((kind, name, segments)) = node_shape(&rel) else { continue };
        if !claim(&rel) {
            continue;
        }
        let id = match kind.as_str() {
            "image" if !index.contains_key(&name) => name.clone(),
            _ => uuid::Uuid::new_v4().to_string(),
        };
        ensure_container_chain(&mut tree, &segments).push(new_node(&kind, &name, Some(&id)));
        index.insert(id, rel);
    }
    write_index(dir, &index)?;
    write_tree(dir, &tree)?;
    Ok(missing)
}

/// A row named with its Hush extension would have the current one added
/// after it.
fn drop_extensions(node: &mut TreeNode) {
    for child in node.children.iter_mut() {
        if child.node_type == "notebook" || child.node_type == "stack" {
            let bare = child.name.rsplit_once('.').filter(|(_, e)| e.to_ascii_lowercase().starts_with("hush"));
            if let Some(stem) = bare.map(|(stem, _)| stem.to_string()) {
                child.name = stem;
            }
        }
        drop_extensions(child);
    }
}

fn drop_rows_without_files(node: &mut TreeNode, index: &HashMap<String, String>, missing: &mut Vec<String>) {
    node.children.retain(|c| {
        let backed = matches!(c.node_type.as_str(), "document" | "notebook" | "stack" | "image");
        let keep = !backed || c.file_id.as_ref().is_some_and(|id| index.contains_key(id));
        if !keep {
            missing.push(c.name.clone());
        }
        keep
    });
    for child in node.children.iter_mut() {
        drop_rows_without_files(child, index, missing);
    }
}

fn rename_image_rows(node: &mut TreeNode, renamed: &HashMap<String, String>) {
    for child in node.children.iter_mut() {
        if child.node_type == "image" {
            if let Some(fresh) = child.file_id.as_ref().and_then(|id| renamed.get(id)) {
                child.name = fresh.clone();
                child.file_id = Some(fresh.clone());
            }
        }
        rename_image_rows(child, renamed);
    }
}

/// Every PDF the tree names, aliases included, once: (fileId, name,
/// Zotero attachment key).
fn pdf_rows(node: &TreeNode, out: &mut Vec<(String, String, Option<String>)>) {
    for child in &node.children {
        if let (true, Some(id)) = (child.node_type == "pdf", &child.file_id) {
            if !out.iter().any(|(seen, _, _)| seen == id) {
                out.push((id.clone(), child.name.clone(), child.zotero_att_key.clone()));
            }
        }
        pdf_rows(child, out);
    }
}

/// Bring the text of every file up to date. Returns how many files of the
/// user's own the desk has.
fn rewrite_files(
    dir: &Path,
    ids: &HashMap<String, String>,
    images: &HashMap<String, String>,
) -> Result<usize, BoxError> {
    let mut entries = Vec::new();
    walk_all(dir, dir, &mut entries);
    let mut own = 0;
    for (rel, path) in entries {
        if !rel.starts_with('.') {
            own += 1;
        }
        let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
        let prose = matches!(ext.as_str(), "md" | "markdown" | "txt" | "snap");
        let data = matches!(ext.as_str(), "ennousstack" | "json") || rel == ".ennousdesk";
        let notebook = ext == "ennousnote";
        if !(prose || data || notebook) || rel == ".ennous/index.json" {
            continue;
        }
        let bytes = fs::read(&path)?;
        // One unreadable file is left as it came; the desk is still worth
        // having.
        let text = if notebook {
            let Ok(text) = crate::ennousnote::read_data_json(&bytes) else { continue };
            text
        } else {
            let Ok(text) = String::from_utf8(bytes.clone()) else { continue };
            text
        };
        let current = crate::legacy::convert_text(&text);
        let mut next = replace_ids(&current, ids);
        if prose {
            next = rename_images(&next, images).into_owned().into();
        }
        if next == text {
            continue;
        }
        if notebook {
            crate::atomic::write_atomic(&path, &crate::ennousnote::replace_data_json(&bytes, &next)?)?;
        } else {
            crate::atomic::write_atomic_str(&path, &next)?;
        }
    }
    Ok(own)
}

/// The desk's stickies and to-dos, in `.ennousdesk`, live in app-wide
/// lists once loaded: give them ids of their own, and the new desk.
fn renew_meta(dir: &Path, new_id: &str) -> Result<(), BoxError> {
    let path = dir.join(".ennousdesk");
    let mut doc: Value = serde_json::from_str(&fs::read_to_string(&path)?)?;
    for (list, desk_key) in [("stickies", "target"), ("todos", "deskId")] {
        let items = doc.get_mut("meta").and_then(|m| m.get_mut(list)).and_then(|v| v.as_array_mut());
        for item in items.into_iter().flatten().filter_map(|v| v.as_object_mut()) {
            item.insert("id".into(), uuid::Uuid::new_v4().to_string().into());
            item.insert(desk_key.into(), new_id.into());
        }
    }
    Ok(crate::atomic::write_atomic_str(&path, &serde_json::to_string_pretty(&doc)?)?)
}
