//! Export → import round trips, and imports of what Hush left behind.

use super::rewrite::{image_names, rename_images, replace_ids};
use crate::desk_store::DeskStore;
use crate::pdfs::PdfManager;
use crate::TreeNode;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};
use zip::write::SimpleFileOptions;

const DESK: &str = "0a0a0a0a-1111-4222-8333-444444444444";
const DOC: &str = "d0c00001-1111-4222-8333-444444444444";
const NOTEBOOK: &str = "b00c0002-1111-4222-8333-444444444444";
const STACK: &str = "57ac0003-1111-4222-8333-444444444444";
const PDF: &str = "bdf00004-1111-4222-8333-444444444444";
const PROJECT: &str = "b4070005-1111-4222-8333-444444444444";
const MARK: &str = "3a4c0006-1111-4222-8333-444444444444";

fn node(id: &str, kind: &str, name: &str, file_id: Option<&str>, children: Vec<TreeNode>) -> TreeNode {
    TreeNode {
        id: id.into(),
        name: name.into(),
        node_type: kind.into(),
        file_id: file_id.map(Into::into),
        children,
        ..Default::default()
    }
}

fn desk_tree(name: &str) -> TreeNode {
    let special = |k: &str, kind: &str, n: &str, kids| node(&format!("{}:{}", k, DESK), kind, n, None, kids);
    let mut project = node(
        PROJECT,
        "project",
        "Essay",
        None,
        vec![node("n1", "document", "Café draft", Some(DOC), vec![]), node("n2", "notebook", "Sketch", Some(NOTEBOOK), vec![])],
    );
    project.board = Some(json!({ "overviewDocId": DOC }));
    let mut pdf = node("n4", "pdf", "Weil 1947", Some(PDF), vec![]);
    pdf.zotero_att_key = Some("ATT1".into());
    node(
        DESK,
        "desk",
        name,
        None,
        vec![
            special("__inbox__", "project", "Inbox", vec![]),
            project,
            node("n3", "stack", "Pile", Some(STACK), vec![]),
            pdf,
            special("__images__", "folder", "Images", vec![node("n5", "image", "wall.png", Some("wall.png"), vec![])]),
            special("__trash__", "folder", "Trash", vec![]),
        ],
    )
}

/// The files of `desk_tree`, in the names and formats of `app` ("ennous"
/// or "hush"), as (path, bytes).
fn desk_files(app: &str) -> Vec<(String, Vec<u8>)> {
    let notebook = {
        let data = format!(
            r#"{{"format":"{app}note","version":1,"shapes":[{{"id":"s1","type":"text","text":"[p]({app}-pdf://{PDF}/{MARK})"}}]}}"#
        );
        zip_of(&[("data.json", data.as_bytes()), ("images/img_1.png", b"shape")])
    };
    let doc = format!(
        "# Draft\n\nHush, said the wall.\n\n[p 3]({app}-pdf://{PDF}/{MARK}) [board]({app}-nb://{NOTEBOOK}/{MARK})\n\
         [sec]({app}-section://{DOC})\n\n![wall](wall.png)\n"
    );
    let index = json!({ "format": format!("{app}-index"), "version": 1, "files": {
        DOC: "Essay/Café draft.md", NOTEBOOK: format!("Essay/Sketch.{app}note"),
        STACK: format!("Pile.{app}stack"), "wall.png": "Images/wall.png",
    }});
    let meta = json!({ "format": format!("{app}-desk"), "version": 1, "id": DESK, "name": "Thesis", "meta": {
        "styleId": "style_1", "lastFileId": DOC, "lastFileType": "document",
        "stickies": [{ "id": "st1", "kind": "desk", "target": DESK, "text": "ring M." }],
        "todos": [{ "id": "td1", "deskId": DESK, "title": "Cut it", "fileId": DOC }],
    }});
    let stack = json!({ "format": format!("{app}stack"), "version": 1, "items": [
        { "id": "c1", "fileId": NOTEBOOK, "fileType": "notebook" }, { "id": "c2", "fileId": PROJECT, "fileType": "project" },
    ]});
    vec![
        (format!(".{app}desk"), meta.to_string().into_bytes()),
        (format!(".{app}/tree.json"), serde_json::to_vec(&desk_tree("Thesis")).unwrap()),
        (format!(".{app}/index.json"), index.to_string().into_bytes()),
        (format!(".{app}/hashes.json"), b"{\"hashes\":{}}".to_vec()),
        (format!(".{app}/versions/{DOC}/1700000000000-dev.snap"), doc.replace("Draft", "Older").into_bytes()),
        ("Essay/Café draft.md".into(), doc.into_bytes()),
        (format!("Essay/Sketch.{app}note"), notebook),
        (format!("Pile.{app}stack"), stack.to_string().into_bytes()),
        ("Images/wall.png".into(), b"the wall".to_vec()),
    ]
}

fn zip_of<N: AsRef<str>, B: AsRef<[u8]>>(files: &[(N, B)]) -> Vec<u8> {
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for (name, bytes) in files {
        zip.start_file(name.as_ref(), SimpleFileOptions::default()).unwrap();
        zip.write_all(bytes.as_ref()).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

fn under(prefix: &str, files: Vec<(String, Vec<u8>)>) -> Vec<(String, Vec<u8>)> {
    files.into_iter().map(|(n, b)| (format!("{prefix}{n}"), b)).collect()
}

fn store() -> (tempfile::TempDir, DeskStore) {
    let dir = tempfile::tempdir().unwrap();
    let store = DeskStore::new(dir.path());
    (dir, store)
}

/// `desk_tree` as a live desk, with its PDF in the cache.
fn seed(dir: &Path, store: &DeskStore) {
    for (rel, bytes) in desk_files("ennous") {
        let path = dir.join("desks").join(DESK).join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, bytes).unwrap();
    }
    store.append_to_order(DESK).unwrap();
    let cache = PdfManager::new(&dir.to_path_buf());
    cache.save(PDF, b"%PDF-1.4 weil").unwrap();
    cache.save_cover(PDF, b"cover").unwrap();
    cache
        .save_registry(&json!({ "items": { PDF: { "fileId": PDF, "title": "Gravity and Grace", "zoteroAttKey": "ATT1",
            "bookmarks": [{ "id": MARK, "name": "p 3", "page": 3 }] } } }).to_string())
        .unwrap();
}

fn find<'a>(node: &'a TreeNode, name: &str) -> &'a TreeNode {
    fn go<'a>(n: &'a TreeNode, name: &str) -> Option<&'a TreeNode> {
        if n.name == name { Some(n) } else { n.children.iter().find_map(|c| go(c, name)) }
    }
    go(node, name).unwrap_or_else(|| panic!("no {name} in the tree"))
}

fn file_id(node: &TreeNode, name: &str) -> String {
    find(node, name).file_id.clone().unwrap()
}

fn loaded(store: &DeskStore, id: &str) -> TreeNode {
    store.load_forest().unwrap().into_iter().find(|d| d.id == id).expect("the desk is in the forest")
}

fn every_file(dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    crate::desk_archive::walk_all(dir, dir, &mut out);
    out.into_iter().map(|(_, p)| p).collect()
}

/// Everything `desk_tree` holds came across: readable, linked to its own
/// copies, and with none of the ids it left with.
fn assert_whole(dir: &Path, store: &DeskStore, desk_id: &str, pdf_id: &str) {
    let desk = loaded(store, desk_id);
    let (doc, notebook, stack) = (file_id(&desk, "Café draft"), file_id(&desk, "Sketch"), file_id(&desk, "Pile"));
    assert_eq!(file_id(&desk, "Weil 1947"), pdf_id);
    for (old, fresh) in [(DOC, &doc), (NOTEBOOK, &notebook), (STACK, &stack), (PDF, &pdf_id.to_string())] {
        assert_ne!(old, fresh);
    }

    let text = store.read_by_id(&doc).unwrap().0;
    assert!(text.contains(&format!("(ennous-pdf://{pdf_id}/{MARK})")), "{text}");
    assert!(text.contains(&format!("(ennous-nb://{notebook}/{MARK})")), "{text}");
    assert!(text.contains(&format!("(ennous-section://{doc})")), "{text}");
    assert!(text.contains("Hush, said the wall."), "prose is the user's");

    // Through the store, as the app opens it, and with its image kept.
    let board: Value = serde_json::from_str(&store.read_by_id(&notebook).unwrap().0).unwrap();
    assert_eq!(board["format"], "ennousnote");
    assert!(board.to_string().contains(&format!("ennous-pdf://{pdf_id}/")));

    let pile: Value = serde_json::from_str(&store.read_by_id(&stack).unwrap().0).unwrap();
    assert_eq!(pile["format"], "ennousstack");
    assert_eq!(pile["items"][0]["fileId"], json!(notebook));
    assert_eq!(pile["items"][1]["fileId"], json!(find(&desk, "Essay").id), "a stack names a project by its row");
    assert_eq!(find(&desk, "Essay").board.as_ref().unwrap()["overviewDocId"], json!(doc));

    let root = dir.join("desks").join(desk_id);
    let versions = root.join(".ennous/versions").join(&doc);
    let old = fs::read_to_string(versions.join("1700000000000-dev.snap")).unwrap();
    assert!(old.contains("# Older") && old.contains(&format!("ennous-pdf://{pdf_id}/")), "{old}");

    let meta = store.load_desk_meta(desk_id);
    assert_eq!(meta["lastFileId"], json!(doc));
    assert_eq!(meta["stickies"][0]["target"], json!(desk_id));
    assert_ne!(meta["stickies"][0]["id"], "st1");
    assert_eq!((&meta["todos"][0]["deskId"], &meta["todos"][0]["fileId"]), (&json!(desk_id), &json!(doc)));

    // Nothing under the old ids or the old names, anywhere.
    for path in every_file(&root) {
        let name = path.strip_prefix(&root).unwrap().to_string_lossy().into_owned();
        assert!(!name.contains("hush"), "{name}");
        let mut bytes = fs::read(&path).unwrap();
        if name.ends_with("ennousnote") {
            bytes = crate::ennousnote::read_data_json(&bytes).unwrap().into_bytes();
        }
        let text = String::from_utf8_lossy(&bytes);
        for old in [DESK, DOC, NOTEBOOK, STACK, PDF, PROJECT, "hush"] {
            assert!(!text.contains(old), "{old} is still in {name}: {text}");
        }
    }

    // A tree save finds everything where it should be: nothing moves.
    let before = every_file(&root);
    store.save_forest(&store.load_forest().unwrap()).unwrap();
    assert_eq!(before, every_file(&root));
}

#[test]
fn an_export_is_a_whole_desk_on_another_device() {
    let (a, from) = store();
    seed(a.path(), &from);
    let out = a.path().join("Thesis.zip");
    let app = json!({ "stickies": [{ "id": "x", "kind": "file", "target": format!("doc:{DOC}") }] });
    let info = from.export_desk(DESK, &out, &app).unwrap();
    assert_eq!((info.name.as_str(), info.pdfs, info.missing_pdfs), ("Thesis", 1, 0));
    assert_eq!(info.bytes, fs::metadata(&out).unwrap().len());

    let (b, to) = store();
    let desks = to.import_desks(File::open(&out).unwrap()).unwrap();
    assert_eq!(desks.len(), 1);
    let got = &desks[0];
    assert_eq!((got.name.as_str(), got.from_hush, got.missing.len()), ("Thesis", false, 0));
    let pdf = &got.pdfs[0];
    assert!(pdf.cached);
    assert_eq!((&pdf.entry["title"], &pdf.entry["bookmarks"][0]["id"]), (&json!("Gravity and Grace"), &json!(MARK)));
    assert_eq!(pdf.entry["fileId"], json!(pdf.file_id));
    let cache = PdfManager::new(&b.path().to_path_buf());
    assert_eq!(cache.load(&pdf.file_id).unwrap(), b"%PDF-1.4 weil");
    assert_eq!(cache.load_cover(&pdf.file_id).unwrap().unwrap(), b"cover");
    let doc = file_id(&loaded(&to, &got.desk_id), "Café draft");
    assert_eq!(got.app["stickies"][0]["target"], json!(format!("doc:{doc}")));
    assert_whole(b.path(), &to, &got.desk_id, &pdf.file_id);
    assert!(!b.path().join("desks/.importing").exists());

    // The bytes the iPad shares are the same zip.
    let bytes = from.export_desk_bytes(DESK, &app).unwrap();
    assert_eq!(to.import_desks(Cursor::new(bytes)).unwrap()[0].name, "Thesis (2)");
}

#[test]
fn an_import_beside_the_desk_it_came_from_shares_nothing_with_it() {
    let (dir, store) = store();
    seed(dir.path(), &store);
    let out = dir.path().join("out.zip");
    store.export_desk(DESK, &out, &json!({})).unwrap();
    let content = || {
        let root = dir.path().join("desks").join(DESK);
        let own = every_file(&root).into_iter().filter(|p| !p.strip_prefix(&root).unwrap().starts_with(".ennous"));
        own.map(|p| (p.clone(), fs::read(p).unwrap())).filter(|(p, _)| !p.ends_with(".ennousdesk")).collect::<HashMap<_, _>>()
    };
    let before = content();

    let desks = store.import_desks(File::open(&out).unwrap()).unwrap();
    assert_eq!(desks[0].name, "Thesis (2)");
    assert_whole(dir.path(), &store, &desks[0].desk_id, &desks[0].pdfs[0].file_id);
    // The same picture under the same name: one name still means one image.
    assert!(dir.path().join("desks").join(&desks[0].desk_id).join("Images/wall.png").exists());

    let original = loaded(&store, DESK);
    assert_eq!(file_id(&original, "Café draft"), DOC);
    assert_eq!(before.len(), 4);
    assert_eq!(before, content());
}

#[test]
fn a_hush_archive_imports_as_an_ennous_desk() {
    let mut files = under("desk/", desk_files("hush"));
    files.push(("archive.json".into(), br#"{"format":"hush-desk-archive","name":"Thesis"}"#.to_vec()));
    let (dir, store) = store();
    let desks = store.import_desks(Cursor::new(zip_of(&files))).unwrap();
    let got = &desks[0];
    assert!(got.from_hush);
    assert_eq!((got.name.as_str(), got.missing.len(), got.files), ("Thesis", 0, 4));
    // No bytes in the zip or here: the row stays, with what Zotero needs.
    assert!(!got.pdfs[0].cached);
    assert_eq!(got.pdfs[0].entry["zoteroAttKey"], "ATT1");
    assert_whole(dir.path(), &store, &got.desk_id, &got.pdfs[0].file_id);
}

/// A local Hush desk's folder, compressed in the Finder: a folder at the
/// top, `__MACOSX` beside it, and UTF-8 names without the UTF-8 flag.
#[test]
fn a_hush_folder_zipped_in_the_finder_imports() {
    let mut files = under("Thesis/", desk_files("hush"));
    files.push(("__MACOSX/Thesis/._.hushdesk".into(), b"junk".to_vec()));
    files.push(("Thesis/.DS_Store".into(), b"junk".to_vec()));
    // Dropped in the folder while Hush was shut, so nothing lists it.
    files.push(("Thesis/Notes/Loose.hushnote".into(), zip_of(&[("data.json", r#"{"format":"hushnote","shapes":[]}"#)])));
    let mut zip = zip_of(&files);
    for i in 0..zip.len() - 10 {
        let flags = match &zip[i..i + 4] {
            b"PK\x03\x04" => i + 7,
            b"PK\x01\x02" => i + 9,
            _ => continue,
        };
        zip[flags] &= !0x08;
    }
    let (dir, store) = store();
    let desks = store.import_desks(Cursor::new(zip)).unwrap();
    let got = &desks[0];
    assert!(got.from_hush && got.missing.is_empty(), "{:?}", got.missing);
    assert_whole(dir.path(), &store, &got.desk_id, &got.pdfs[0].file_id);
    let desk = loaded(&store, &got.desk_id);
    assert_eq!(find(&desk, "Notes").children[0].name, "Loose");
    let loose = store.read_by_id(&file_id(&desk, "Loose")).unwrap().0;
    assert!(loose.contains("\"ennousnote\""), "{loose}");
}

/// A folder both apps wrote to has both sets of sidecars.
#[test]
fn what_only_the_hush_sidecars_hold_is_kept() {
    let mut files = desk_files("ennous");
    files.push((".hushdesk".into(), b"{}".to_vec()));
    files.push((".hush/tree.json".into(), b"{}".to_vec()));
    files.push((format!(".hush/versions/{DOC}/1600000000000-old.snap"), b"# Oldest".to_vec()));
    let (dir, store) = store();
    let desks = store.import_desks(Cursor::new(zip_of(&files))).unwrap();
    let doc = file_id(&loaded(&store, &desks[0].desk_id), "Café draft");
    let versions = dir.path().join("desks").join(&desks[0].desk_id).join(".ennous/versions").join(doc);
    assert_eq!(fs::read_dir(versions).unwrap().count(), 2);
    assert_whole(dir.path(), &store, &desks[0].desk_id, &desks[0].pdfs[0].file_id);
}

#[test]
fn a_desk_without_its_built_in_folders_gets_them() {
    let id = "0b0b0b0b-1111-4222-8333-444444444444";
    let tree = node(id, "desk", "Old", None, vec![node("i", "folder", "images", None, vec![])]);
    let files = [
        (".hush/tree.json", serde_json::to_vec(&tree).unwrap()),
        ("images/a.png", b"a".to_vec()),
        ("Trash/gone.md", b"gone".to_vec()),
    ];
    let (_dir, store) = store();
    let desks = store.import_desks(Cursor::new(zip_of(&files))).unwrap();
    let desk = loaded(&store, &desks[0].desk_id);
    let mut ids: Vec<_> = desk.children.iter().map(|c| c.id.split(':').next().unwrap()).collect();
    ids.sort();
    assert_eq!(ids, ["__archive__", "__images__", "__inbox__", "__trash__"]);
    assert_eq!(find(&desk, "Trash").children[0].name, "gone");
    assert_eq!(find(&desk, "images").children[0].name, "a.png");
}

/// Hush's Backup App Data: every desk, and the PDFs and settings beside.
#[test]
fn an_app_data_backup_imports_every_desk_in_it() {
    let mut files = under(&format!("desks/{DESK}/"), desk_files("hush"));
    let second = "0b0b0b0b-1111-4222-8333-444444444444";
    let small = node(second, "desk", "Letters", None, vec![node("m1", "document", "To M", Some("to-m"), vec![])]);
    files.push((format!("desks/{second}/.hush/tree.json"), serde_json::to_vec(&small).unwrap()));
    files.push((format!("desks/{second}/.hush/index.json"), br#"{"files":{"to-m":"To M.md"}}"#.to_vec()));
    files.push((format!("desks/{second}/To M.md"), b"Dear M.".to_vec()));
    files.push(("desks/.staging/desk/.hush/tree.json".into(), b"{}".to_vec()));
    files.push((format!("files/pdfs/{PDF}.pdf"), b"%PDF weil".to_vec()));
    files.push(("files/pdfs/_registry.json".into(), json!({ "items": { PDF: { "title": "Gravity" } } }).to_string().into_bytes()));
    files.push(("settings.json".into(), json!({ "zoteroApiKey": "secret", "styles": [{ "id": "style_1" }],
        "stickyNotes": [{ "id": "q", "kind": "file", "target": format!("doc:{DOC}") }] }).to_string().into_bytes()));
    let (_dir, store) = store();
    let desks = store.import_desks(Cursor::new(zip_of(&files))).unwrap();
    let mut names: Vec<_> = desks.iter().map(|d| d.name.as_str()).collect();
    names.sort();
    assert_eq!(names, ["Letters", "Thesis"]);
    let thesis = desks.iter().find(|d| d.name == "Thesis").unwrap();
    assert!(thesis.pdfs[0].cached);
    assert_eq!(thesis.pdfs[0].entry["title"], "Gravity");
    assert_eq!(thesis.app["styles"][0]["id"], "style_1");
    assert!(!thesis.app.to_string().contains("secret") && !thesis.app.to_string().contains(DOC));
}

#[test]
fn an_image_whose_name_is_taken_is_renamed_with_its_references() {
    let (dir, store) = store();
    let other = dir.path().join("desks/other");
    fs::create_dir_all(other.join("Images")).unwrap();
    fs::write(other.join("Images/wall.png"), "another wall").unwrap();
    let desks = store.import_desks(Cursor::new(zip_of(&desk_files("hush")))).unwrap();
    let desk = loaded(&store, &desks[0].desk_id);
    let doc = store.read_by_id(&file_id(&desk, "Café draft")).unwrap().0;
    assert!(doc.contains("![wall](\"wall (2).png\")"), "{doc}");
    assert_eq!(find(&desk, "wall (2).png").file_id.as_deref(), Some("wall (2).png"));
    let shown = store.image_manager().load_bytes("wall (2).png").unwrap().0;
    assert_eq!(shown, b"the wall");
    assert_eq!(store.image_manager().load_bytes("wall.png").unwrap().0, b"another wall");
}

/// A document sent over from another desk shows a picture that stayed
/// behind there.
#[test]
fn an_export_takes_the_images_its_documents_borrow() {
    let (a, from) = store();
    seed(a.path(), &from);
    fs::create_dir_all(a.path().join("desks/other/Images")).unwrap();
    fs::rename(a.path().join("desks").join(DESK).join("Images/wall.png"), a.path().join("desks/other/Images/wall.png")).unwrap();
    let out = a.path().join("out.zip");
    from.export_desk(DESK, &out, &json!({})).unwrap();
    let (_b, to) = store();
    let desks = to.import_desks(File::open(&out).unwrap()).unwrap();
    assert!(desks[0].missing.is_empty(), "{:?}", desks[0].missing);
    assert_eq!(to.image_manager().load_bytes("wall.png").unwrap().0, b"the wall");
}

#[test]
fn a_zip_cannot_reach_outside_its_desk() {
    let (dir, store) = store();
    fs::write(dir.path().join("settings.json"), "mine").unwrap();
    let mut files = desk_files("ennous");
    files.push(("../../../settings.json".into(), b"theirs".to_vec()));
    files.push(("/tmp/ennous-import-escape".into(), b"theirs".to_vec()));
    let at = files.iter().position(|(n, _)| n == ".ennous/index.json").unwrap();
    files[at].1 = json!({ "files": { DOC: "../../../settings.json", NOTEBOOK: ".ennous/tree.json" } }).to_string().into_bytes();
    let desks = store.import_desks(Cursor::new(zip_of(&files))).unwrap();
    assert_eq!(fs::read_to_string(dir.path().join("settings.json")).unwrap(), "mine");
    assert!(!Path::new("/tmp/ennous-import-escape").exists());
    // And the files are found by where the tree puts them instead.
    assert_whole(dir.path(), &store, &desks[0].desk_id, &desks[0].pdfs[0].file_id);
}

#[test]
fn rows_whose_files_are_not_in_the_zip_are_reported() {
    let files: Vec<_> = desk_files("hush").into_iter().filter(|(n, _)| !n.starts_with("Pile")).collect();
    let (_dir, store) = store();
    let desks = store.import_desks(Cursor::new(zip_of(&files))).unwrap();
    assert_eq!(desks[0].missing, ["Pile"]);
}

#[test]
fn a_zip_without_a_desk_or_with_a_broken_one_changes_nothing() {
    let (dir, store) = store();
    let none = zip_of(&[("notes/a.md", "a")]);
    assert!(store.import_desks(Cursor::new(none)).unwrap_err().to_string().contains("no desk"));
    assert!(store.import_desks(Cursor::new(b"not a zip".to_vec())).is_err());
    let mut files = under("desks/aaaa/", desk_files("ennous"));
    files.push(("desks/bbbbbb/.ennous/tree.json".into(), b"{ cut sho".to_vec()));
    assert!(store.import_desks(Cursor::new(zip_of(&files))).unwrap_err().to_string().contains("damaged"));
    assert!(store.load_forest().unwrap().is_empty(), "all or none");
    assert!(!dir.path().join("desks/.importing").exists());
    let pdfs = every_file(&dir.path().join("files/pdfs"));
    assert!(pdfs.is_empty(), "{pdfs:?}");
}

#[test]
fn a_zip_holds_a_name_a_date_and_the_desk() {
    let (a, from) = store();
    seed(a.path(), &from);
    let out = a.path().join("out.zip");
    from.export_desk(DESK, &out, &json!({})).unwrap();
    let mut zip = zip::ZipArchive::new(File::open(&out).unwrap()).unwrap();
    let mut raw = String::new();
    zip.by_name("archive.json").unwrap().read_to_string(&mut raw).unwrap();
    assert_eq!(serde_json::from_str::<Value>(&raw).unwrap()["name"], "Thesis");
    for name in ["desk/.ennousdesk", "desk/Essay/Café draft.md", "pdfs.json", "app.json", &format!("pdfs/{PDF}.pdf")] {
        assert!(zip.by_name(name).is_ok(), "{name}");
    }
}

#[test]
fn text_rewrites_touch_only_what_they_name() {
    let ids = HashMap::from([(DOC.to_string(), "NEW".to_string()), ("short".to_string(), "x".to_string())]);
    assert_eq!(replace_ids(&format!("é{DOC}-{DOC}/{PDF} short"), &ids), format!("éNEW-NEW/{PDF} short"));
    assert_eq!(replace_ids("nothing", &ids), "nothing");

    let text = "![a](one.png) ![b]( \"two (2).png\" ) ![c](images/one.png \"t\") [d](one.png) ![e](https://x.y/one.png) ![f";
    assert_eq!(image_names(text), ["one.png", "two (2).png", "one.png"]);
    let names = HashMap::from([("one.png".to_string(), "one (2).png".to_string()), ("two (2).png".to_string(), "two.png".to_string())]);
    assert_eq!(
        rename_images(text, &names),
        "![a](\"one (2).png\") ![b]( \"two.png\" ) ![c](\"images/one (2).png\" \"t\") [d](one.png) ![e](https://x.y/one.png) ![f"
    );
}

// ===== Folders =====

fn write_all(root: &Path, files: &[(String, Vec<u8>)]) {
    for (rel, bytes) in files {
        let path = root.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, bytes).unwrap();
    }
}

fn contents(root: &Path) -> HashMap<PathBuf, Vec<u8>> {
    every_file(root).into_iter().map(|p| (p.clone(), fs::read(p).unwrap())).collect()
}

/// A folder of `files`, imported. The folder has to come out as it was.
fn import_folder(name: &str, files: &[(String, Vec<u8>)]) -> (tempfile::TempDir, DeskStore, super::ImportedDesk) {
    let outside = tempfile::tempdir().unwrap();
    let folder = outside.path().join(name);
    write_all(&folder, files);
    let before = contents(&folder);
    let (dir, store) = store();
    assert_eq!(super::peek_path(&folder).unwrap().desks.len(), 1);
    let mut desks = store.import_path(&folder).unwrap();
    assert_eq!(desks.len(), 1);
    assert_eq!(before, contents(&folder), "the folder is only read");
    (dir, store, desks.remove(0))
}

#[test]
fn a_folder_that_is_a_desk_is_copied_whole() {
    for app in ["ennous", "hush"] {
        let (dir, store, got) = import_folder("Thesis", &desk_files(app));
        assert_eq!((got.name.as_str(), got.from_hush, got.plain), ("Thesis", app == "hush", false));
        assert!(got.missing.is_empty() && got.skipped.is_empty());
        assert_whole(dir.path(), &store, &got.desk_id, &got.pdfs[0].file_id);
    }
}

/// Safari unpacks the zips it downloads.
#[test]
fn an_unpacked_export_brings_its_pdfs() {
    let mut files = under("desk/", desk_files("ennous"));
    files.push(("archive.json".into(), b"{}".to_vec()));
    files.push((format!("pdfs/{PDF}.pdf"), b"%PDF weil".to_vec()));
    files.push(("app.json".into(), br#"{"styles":[{"id":"style_1"}]}"#.to_vec()));
    let (dir, store, got) = import_folder("Thesis 2026-12-24", &files);
    assert_eq!((got.name.as_str(), got.plain), ("Thesis", false));
    assert!(got.pdfs[0].cached);
    assert_eq!(got.app["styles"][0]["id"], "style_1");
    assert_whole(dir.path(), &store, &got.desk_id, &got.pdfs[0].file_id);
}

#[test]
fn any_other_folder_becomes_a_desk_of_copies() {
    let text = |s: &str| s.as_bytes().to_vec();
    let mut files: Vec<(String, Vec<u8>)> = vec![
        ("Top.md".into(), text("# Top ![w](wall.png)")),
        ("Chapters/One.txt".into(), text("one")),
        ("Chapters/Deep/Two.markdown".into(), text("two")),
        ("images/wall.png".into(), text("the wall")),
        ("archive/Old.md".into(), text("old")),
        ("Reading/Weil.PDF".into(), text("%PDF weil")),
        ("Reading/notes.docx".into(), text("word")),
        (".obsidian/app.md".into(), text("not a document")),
        (".git/HEAD".into(), text("ref")),
    ];
    // A desk further in is a folder like the others.
    files.extend(under("Older desk/", vec![(".ennous/tree.json".into(), text("{}")), ("Kept.md".into(), text("kept"))]));
    let (dir, store, got) = import_folder("My notes", &files);
    assert_eq!((got.name.as_str(), got.plain, got.from_hush), ("My notes", true, false));
    assert_eq!(got.skipped, ["notes.docx"]);
    assert_eq!(got.files, 6);

    let desk = loaded(&store, &got.desk_id);
    for (name, body) in [("One", "one"), ("Two", "two"), ("Old", "old"), ("Kept", "kept")] {
        assert_eq!(store.read_by_id(&file_id(&desk, name)).unwrap().0, body);
    }
    // Its own `images` and `archive` are the desk's.
    for (special, inside) in [("__images__", "wall.png"), ("__archive__", "Old"), ("__pdfs__", "Weil")] {
        let folder = desk.children.iter().find(|c| c.id == format!("{special}:{}", got.desk_id)).expect(special);
        assert_eq!(folder.children[0].name, inside);
    }
    assert_eq!(find(&desk, "Weil").file_id.as_ref(), Some(&got.pdfs[0].file_id));
    assert!(got.pdfs[0].cached);
    assert_eq!(got.pdfs[0].entry["title"], "Weil");
    assert_eq!(PdfManager::new(&dir.path().to_path_buf()).load(&got.pdfs[0].file_id).unwrap(), b"%PDF weil");
    let own: Vec<_> = every_file(&dir.path().join("desks").join(&got.desk_id));
    assert!(!own.iter().any(|p| p.to_string_lossy().contains("pdf") || p.to_string_lossy().contains("obsidian")), "{own:?}");
}

#[cfg(unix)]
#[test]
fn a_folder_that_links_back_to_itself_is_copied_once_with_its_dates() {
    let outside = tempfile::tempdir().unwrap();
    let doc = outside.path().join("a.md");
    fs::write(&doc, "a").unwrap();
    let then = std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_600_000_000);
    File::options().write(true).open(&doc).unwrap().set_modified(then).unwrap();
    std::os::unix::fs::symlink(outside.path(), outside.path().join("again")).unwrap();
    let (dir, store) = store();
    let desks = store.import_path(outside.path()).unwrap();
    assert_eq!(desks[0].files, 1);
    let copy = dir.path().join("desks").join(&desks[0].desk_id).join("a.md");
    assert_eq!(fs::metadata(copy).unwrap().modified().unwrap(), then);
}

#[test]
fn a_folder_still_on_its_way_from_icloud_is_refused() {
    let outside = tempfile::tempdir().unwrap();
    let (dir, store) = store();
    // A document, then the file that says the folder is a desk.
    for (waiting, name) in [("Notes/.b.md.icloud", "Notes/b.md"), (".ennous/.tree.json.icloud", ".ennous/tree.json")] {
        let folder = outside.path().join(name.replace('/', "-"));
        write_all(&folder, &[("a.md".into(), b"a".to_vec()), (waiting.into(), vec![])]);
        let peek = super::peek_path(&folder).unwrap();
        assert_eq!(peek.pending, [folder.join(name).to_string_lossy()]);
        assert!(store.import_path(&folder).unwrap_err().to_string().contains("downloaded"));
        assert_eq!(peek.desks.len(), usize::from(name == "Notes/b.md"), "a desk isn't mistaken for a folder of files");
    }
    let nothing = outside.path().join("nothing");
    write_all(&nothing, &[("a.docx".into(), vec![]), (".b.docx.icloud".into(), vec![])]);
    assert!(super::peek_path(&nothing).unwrap_err().to_string().contains("nothing in that folder"));
    assert!(store.load_forest().unwrap().is_empty());
    assert!(!dir.path().join("desks/.importing").exists());
}

#[test]
fn a_peek_names_every_desk_in_a_zip() {
    let mut files = under("desks/a/", desk_files("hush"));
    let small = node("b", "desk", "Letters", None, vec![]);
    files.push(("desks/b/.hush/tree.json".into(), serde_json::to_vec(&small).unwrap()));
    let mut names = super::peek_zip(Cursor::new(zip_of(&files))).unwrap().desks;
    names.sort();
    assert_eq!(names, ["Letters", "Thesis"]);
    assert!(super::peek_zip(Cursor::new(zip_of(&[("a.md", "a")]))).unwrap_err().to_string().contains("no desk"));
}
