//! Writing a desk out (see desk_transfer.rs for what an export holds).

use super::rewrite::image_names;
use super::{APP_ENTRY, PDF_DIR};
use crate::desk_archive::{walk_all, write_desk_envelope};
use crate::desk_backup::{desk_pdfs, read_tree, PDFS_ENTRY};
use crate::desk_store::DeskStore;
use crate::images::ImageManager;
use crate::pdfs::PdfManager;
use std::collections::BTreeSet;
use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use zip::write::SimpleFileOptions;

type BoxError = Box<dyn std::error::Error>;

#[derive(serde::Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ExportInfo {
    pub name: String,
    pub files: usize,
    pub pdfs: usize,
    /// PDFs listed in the desk whose bytes aren't on this device; the
    /// zip has their entries only.
    pub missing_pdfs: usize,
    pub bytes: u64,
}

/// Deletes the file it names when dropped.
struct TempFile(PathBuf);
impl Drop for TempFile {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

impl DeskStore {
    pub(crate) fn image_manager(&self) -> ImageManager {
        ImageManager::new(self.data_dir().join("files").join("images"), self.desks_dir.clone())
    }

    /// Zip the desk to `dest`. The zip is made in the temp folder and
    /// copied over once complete, so a failure part-way never leaves
    /// something at `dest` that looks like an export. (Not beside `dest`
    /// and renamed: in the App Store build the save dialog grants that one
    /// path and nothing next to it.)
    pub fn export_desk(&self, desk_id: &str, dest: &Path, app: &serde_json::Value) -> Result<ExportInfo, BoxError> {
        let (temp, mut info) = self.export_to_temp(desk_id, app)?;
        match fs::copy(&temp.0, dest) {
            Ok(n) => info.bytes = n,
            Err(e) => {
                let _ = fs::remove_file(dest);
                return Err(e.into());
            }
        }
        Ok(info)
    }

    /// The same zip in memory, for the iPad's share sheet.
    pub fn export_desk_bytes(&self, desk_id: &str, app: &serde_json::Value) -> Result<Vec<u8>, BoxError> {
        let (temp, _) = self.export_to_temp(desk_id, app)?;
        Ok(fs::read(&temp.0)?)
    }

    fn export_to_temp(&self, desk_id: &str, app: &serde_json::Value) -> Result<(TempFile, ExportInfo), BoxError> {
        let root = self.desk_dir(desk_id);
        let tree = read_tree(&root).ok_or("the desk's folder can't be read")?;
        // A file iCloud hasn't delivered is a placeholder here, and an
        // export without it would look complete.
        let mut waiting = Vec::new();
        crate::desk_paths::walk_placeholders(&root, &root, &mut waiting);
        if let Some(first) = waiting.first() {
            return Err(format!(
                "{} of this desk's files haven't downloaded from iCloud yet ({}). Try again once they have.",
                waiting.len(),
                first
            )
            .into());
        }

        let name = crate::desk_recovery::desk_display_name(&root);
        let was_local = crate::desk_roots::root_for(&self.desks_dir, desk_id).is_some();
        let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
        let temp = TempFile(std::env::temp_dir().join(format!("ennous-export-{}.zip", uuid::Uuid::new_v4())));

        let (mut zip, mut files) = write_desk_envelope(
            BufWriter::new(File::create(&temp.0)?),
            &root,
            &name,
            desk_id,
            was_local,
            stamp,
            &|_| false,
            &|_| {},
        )?;
        let deflated = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        let stored = deflated.compression_method(zip::CompressionMethod::Stored).large_file(true);

        // Images are found by name in any desk, so a document that came
        // here from another one can be showing a picture this folder
        // doesn't hold.
        let images = self.image_manager();
        for name in borrowed_images(&root) {
            let Some(path) = images.find(&name) else { continue };
            zip.start_file(format!("desk/Images/{}", name), stored)?;
            std::io::copy(&mut File::open(path)?, &mut zip)?;
            files += 1;
        }

        zip.start_file(PDFS_ENTRY, deflated)?;
        zip.write_all(&serde_json::to_vec_pretty(&self.pdf_entries_for(&tree))?)?;
        let cache = PdfManager::new(&self.data_dir());
        let mut listed = Vec::new();
        desk_pdfs(&tree, &mut listed);
        let mut missing_pdfs = 0;
        for (file_id, _) in &listed {
            if !cache.exists(file_id) {
                missing_pdfs += 1;
            }
            for path in cache.files_of(file_id) {
                let file = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
                zip.start_file(format!("{}/{}", PDF_DIR, file), stored)?;
                std::io::copy(&mut File::open(&path)?, &mut zip)?;
            }
        }

        zip.start_file(APP_ENTRY, deflated)?;
        zip.write_all(&serde_json::to_vec_pretty(app)?)?;
        zip.finish()?.flush()?;

        let info = ExportInfo {
            name,
            files,
            pdfs: listed.len(),
            missing_pdfs,
            bytes: fs::metadata(&temp.0)?.len(),
        };
        crate::activity_log::note(
            "desks",
            "info",
            format!(
                "Exported desk \"{}\": {} files, {} PDFs ({} not on this device), {} KB",
                info.name,
                info.files,
                info.pdfs,
                info.missing_pdfs,
                info.bytes / 1024
            ),
        );
        Ok((temp, info))
    }
}

/// The images the desk's documents show that aren't in its own `Images/`.
fn borrowed_images(root: &Path) -> BTreeSet<String> {
    let mut entries = Vec::new();
    walk_all(root, root, &mut entries);
    let mut names = BTreeSet::new();
    for (rel, path) in &entries {
        if !rel.starts_with('.') && crate::desk_scan::kind_for_rel(rel).as_deref() == Some("document") {
            if let Ok(text) = fs::read_to_string(path) {
                names.extend(image_names(&text));
            }
        }
    }
    names.retain(|n| !root.join("Images").join(n).exists());
    names
}
