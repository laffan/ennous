//! Export Desk / Import Desk — a whole desk as one zip, for taking to
//! another device or handing to someone.
//!
//! An export is the archive envelope (desk_archive.rs) plus what a desk
//! needs but keeps outside its folder, which an archive or a backup never
//! has to carry because it comes back to the device it was made on:
//!
//! ```text
//! archive.json          the manifest (name, desk id, when)
//! desk/…                the desk's folder, dotfiles and versions included
//! pdfs.json             the registry entries of its PDFs
//! pdfs/<fileId>.pdf     … their bytes, with .cover and .meta.json
//! app.json              what the app's settings hold about it (styles,
//!                       stickies on its files) — written and read by JS
//! ```
//!
//! An import (`import.rs`) takes any zip with a desk in it — an export, a
//! desk archive, a backup, a desk's folder compressed in the Finder, a
//! Backup App Data zip — written by Ennous or by Hush, and builds new
//! internal desks from it. Nothing about a zip is trusted: it may come
//! from someone else.

mod export;
mod import;
mod rewrite;

pub use export::ExportInfo;
pub use import::ImportedDesk;

/// The app settings that belong to the desk, at the zip root.
const APP_ENTRY: &str = "app.json";
/// The folder PDF binaries go in, at the zip root.
const PDF_DIR: &str = "pdfs";

#[cfg(test)]
#[path = "desk_transfer/tests.rs"]
mod tests;
