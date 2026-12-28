//! iCloud desks, with a temporary folder standing in for the container:
//! nothing here is signed for iCloud, and CI isn't on a Mac.

use super::*;
use std::fs;

/// A desk folder as another device leaves it.
fn desk_folder(documents: &Path, name: &str, id: &str) -> PathBuf {
    let dir = documents.join(name);
    fs::create_dir_all(dir.join(".ennous")).unwrap();
    let node = serde_json::json!({ "id": id, "name": name, "type": "desk", "children": [] });
    fs::write(dir.join(".ennous/tree.json"), node.to_string()).unwrap();
    fs::write(dir.join(".ennous/index.json"), r#"{"format":"ennous-index","version":1,"files":{}}"#).unwrap();
    fs::write(dir.join(".ennousdesk"), serde_json::json!({ "id": id, "name": name }).to_string()).unwrap();
    dir
}

fn setup() -> (tempfile::TempDir, tempfile::TempDir, DeskStore) {
    let data = tempfile::tempdir().unwrap();
    let store = DeskStore::new(data.path());
    (data, tempfile::tempdir().unwrap(), store)
}

fn root_of(store: &DeskStore, id: &str) -> Option<PathBuf> {
    store.list_roots().get(id).map(PathBuf::from)
}

#[test]
fn a_build_without_icloud_has_nothing_to_say_about_it() {
    // What every system but Apple's answers, and the frontend shows nothing.
    if cfg!(not(any(target_os = "macos", target_os = "ios"))) {
        assert_eq!(status(), Status { state: Availability::Unsupported });
        assert_eq!(documents_dir(), None);
    }
    let json = serde_json::to_value(Status { state: Availability::Unsupported }).unwrap();
    assert_eq!(json, serde_json::json!({ "state": "unsupported" }));
}

#[test]
fn only_a_path_in_our_own_container_is_an_icloud_desk() {
    for yes in [
        "/Users/a/Library/Mobile Documents/iCloud~io~natelaffan~ennouswriter/Documents/Essays",
        "/private/var/mobile/Library/Mobile Documents/iCloud~io~natelaffan~ennouswriter/Documents/Essays",
    ] {
        assert!(is_container_path(Path::new(yes)), "{yes}");
    }
    for no in [
        // The user's own iCloud Drive: a folder they picked.
        "/Users/a/Library/Mobile Documents/com~apple~CloudDocs/Essays",
        "/Users/a/iCloud~io~natelaffan~ennouswriter/Essays",
        "/Users/a/Dropbox/Essays",
        "C:\\Users\\a\\iCloudDrive\\Essays",
    ] {
        assert!(!is_container_path(Path::new(no)), "{no}");
    }
}

#[test]
fn a_desk_never_lands_on_a_folder_that_is_there() {
    let docs = tempfile::tempdir().unwrap();
    assert_eq!(free_folder(docs.path(), "Essays"), docs.path().join("Essays"));
    fs::create_dir(docs.path().join("Essays")).unwrap();
    fs::create_dir(docs.path().join("Essays (2)")).unwrap();
    assert_eq!(free_folder(docs.path(), "Essays"), docs.path().join("Essays (3)"));
    // One folder, inside the container, whatever the desk is called.
    assert_eq!(free_folder(docs.path(), "../a/b"), docs.path().join("-a-b"));
    assert_eq!(free_folder(docs.path(), "  "), docs.path().join("Untitled"));
}

#[test]
fn desks_from_other_devices_are_listed_until_they_are_open_here() {
    let (_data, docs, store) = setup();
    let essays = desk_folder(docs.path(), "Essays", "e1");
    // Not delivered yet: still a desk, only not one that can be read.
    fs::create_dir_all(docs.path().join("Letters")).unwrap();
    fs::write(docs.path().join("Letters/..ennousdesk.icloud"), "").unwrap();
    // The user's own things in the same place.
    fs::create_dir_all(docs.path().join("Scans")).unwrap();
    fs::write(docs.path().join("Scans/page.md"), "x").unwrap();
    fs::write(docs.path().join("note.md"), "x").unwrap();

    let names = |s: &DeskStore| -> Vec<(String, bool)> {
        s.icloud_desks_waiting(docs.path()).into_iter().map(|w| (w.name, w.ready)).collect()
    };
    assert_eq!(names(&store), [("Essays".to_string(), true), ("Letters".to_string(), false)]);

    store.open_folder_as_desk(&essays, None).unwrap();
    assert_eq!(names(&store), [("Letters".to_string(), false)]);
    // Closed on this device, the folder stays and is offered again.
    crate::desk_roots::unregister(&store.desks_dir, "e1");
    assert!(essays.join(".ennousdesk").exists());
    assert_eq!(names(&store).len(), 2);
}

#[test]
fn a_desk_renamed_on_another_device_is_followed_by_its_id() {
    let (_data, docs, store) = setup();
    let old = desk_folder(docs.path(), "Esays", "e1");
    store.open_folder_as_desk(&old, None).unwrap();
    assert_eq!(store.follow_moved_icloud_desks(docs.path()), [], "it is where it was");

    let new = docs.path().join("Essays");
    fs::rename(&old, &new).unwrap();
    desk_folder(docs.path(), "Another", "a1");
    let moved = store.follow_moved_icloud_desks(docs.path());
    assert_eq!(moved.len(), 1);
    assert_eq!((moved[0].desk_id.as_str(), Path::new(&moved[0].path)), ("e1", new.as_path()));
    assert_eq!(root_of(&store, "e1"), Some(new));
    assert_eq!(root_of(&store, "a1"), None, "a desk nobody opened stays unopened");
}

#[test]
fn a_missing_desk_is_not_guessed_at() {
    let (_data, docs, store) = setup();
    let old = desk_folder(docs.path(), "Essays", "e1");
    store.open_folder_as_desk(&old, None).unwrap();
    fs::remove_dir_all(&old).unwrap();

    // Nothing carries its id.
    desk_folder(docs.path(), "Another", "a1");
    assert_eq!(store.follow_moved_icloud_desks(docs.path()), []);
    // Two folders do.
    desk_folder(docs.path(), "Essays copy", "e1");
    desk_folder(docs.path(), "Essays copy 2", "e1");
    assert_eq!(store.follow_moved_icloud_desks(docs.path()), []);
    assert_eq!(root_of(&store, "e1"), Some(old), "the registration is kept");
}

#[test]
fn a_folder_the_user_picked_is_never_repointed_into_icloud() {
    let (_data, docs, store) = setup();
    let elsewhere = tempfile::tempdir().unwrap();
    let mine = desk_folder(elsewhere.path(), "Essays", "e1");
    store.open_folder_as_desk(&mine, None).unwrap();
    fs::remove_dir_all(&mine).unwrap();
    desk_folder(docs.path(), "Essays", "e1");
    assert_eq!(store.follow_moved_icloud_desks(docs.path()), []);
    assert_eq!(root_of(&store, "e1"), Some(mine));
}

#[test]
fn a_desk_goes_into_the_container_and_comes_back_whole() {
    let (_data, docs, store) = setup();
    let elsewhere = tempfile::tempdir().unwrap();
    let start = desk_folder(elsewhere.path(), "Essays", "e1");
    fs::write(start.join("Doc.md"), "body").unwrap();
    store.open_folder_as_desk(&start, None).unwrap();

    let inside = free_folder(docs.path(), "Essays");
    store.move_desk_root("e1", &inside, None).unwrap();
    assert_eq!(root_of(&store, "e1"), Some(inside.clone()));
    assert_eq!(fs::read_to_string(inside.join("Doc.md")).unwrap(), "body");

    let internal = store.make_desk_internal("e1").unwrap();
    assert_eq!(fs::read_to_string(internal.join("Doc.md")).unwrap(), "body");
    assert!(!inside.exists());

    store.make_desk_local("e1", &free_folder(docs.path(), "Essays"), None).unwrap();
    assert_eq!(fs::read_to_string(inside.join("Doc.md")).unwrap(), "body");
}

/// iCloud's losing side of a conflict, through the pass every provider's
/// conflicted copy takes. What iCloud itself hands over needs a Mac.
#[test]
fn a_conflict_version_is_folded_in_with_both_sides_kept() {
    let (_data, docs, store) = setup();
    let desk = desk_folder(docs.path(), "Essays", "e1");
    let doc = desk.join("Doc.md");
    fs::write(&doc, "from the iPad").unwrap();
    fs::write(
        desk.join(".ennous/index.json"),
        r#"{"format":"ennous-index","version":1,"files":{"f1":"Doc.md"}}"#,
    )
    .unwrap();
    store.open_folder_as_desk(&desk, None).unwrap();
    let index: std::collections::HashMap<String, String> = [("f1".to_string(), "Doc.md".to_string())].into();

    // Kept somewhere of iCloud's own, saved after the side that won.
    let theirs = tempfile::tempdir().unwrap();
    let version = theirs.path().join("a1b2");
    fs::write(&version, "from the Mac").unwrap();
    let later = std::time::SystemTime::now() + Duration::from_secs(60);
    assert!(keep_version(&doc, &version, Some(later)));
    let sibling = desk.join("Doc (iCloud conflicted copy).md");
    assert_eq!(fs::read_to_string(&sibling).unwrap(), "from the Mac");
    assert_eq!(
        crate::desk_conflicts::original_for_conflict("Doc (iCloud conflicted copy).md").as_deref(),
        Some("Doc.md"),
    );
    assert_eq!(conflict_sibling(&doc), desk.join("Doc (iCloud conflicted copy 2).md"));

    assert_eq!(store.adopt_conflicted_copies("e1", &index), 1);
    assert!(!sibling.exists());
    assert_eq!(fs::read_to_string(&doc).unwrap(), "from the Mac", "the newer is on screen");
    // One saved before what is on screen only goes into Versions.
    fs::write(&version, "older").unwrap();
    assert!(keep_version(&doc, &version, Some(std::time::UNIX_EPOCH + Duration::from_secs(1000))));
    assert_eq!(store.adopt_conflicted_copies("e1", &index), 1);
    assert_eq!(fs::read_to_string(&doc).unwrap(), "from the Mac");
    // Not downloaded yet: nothing is written, so it isn't marked resolved.
    assert!(!keep_version(&doc, &theirs.path().join("absent"), None));
    assert!(!desk.join("Doc (iCloud conflicted copy).md").exists());
}

/// Leaving iCloud with a file that is only a placeholder here would lose
/// its content everywhere.
#[test]
fn a_desk_with_files_still_in_icloud_stays_where_it_is() {
    let (_data, home, store) = setup();
    let docs = home.path().join("Mobile Documents").join(CONTAINER_DIR).join("Documents");
    let desk = desk_folder(&docs, "Essays", "e1");
    fs::write(desk.join("Doc.md"), "body").unwrap();
    fs::create_dir_all(desk.join("Inbox")).unwrap();
    store.open_folder_as_desk(&desk, None).unwrap();
    let waiting = desk.join("Inbox/.Long.md.icloud");
    fs::write(&waiting, "").unwrap();

    let elsewhere = home.path().join("Out");
    for refused in [
        store.move_desk_root("e1", &elsewhere, None).map(|_| ()),
        store.make_desk_internal("e1").map(|_| ()),
        store.copy_desk_to_internal("e1", "Copy").map(|_| ()),
    ] {
        let why = refused.unwrap_err().to_string();
        assert!(why.starts_with("One of this desk's files isn't on this device yet"), "{why}");
    }
    assert_eq!(root_of(&store, "e1"), Some(desk.clone()));
    assert!(waiting.exists() && desk.join("Doc.md").exists());

    fs::remove_file(&waiting).unwrap();
    fs::write(desk.join("Inbox/Long.md"), "long").unwrap();
    store.move_desk_root("e1", &elsewhere, None).unwrap();
    assert_eq!(fs::read_to_string(elsewhere.join("Inbox/Long.md")).unwrap(), "long");
}
