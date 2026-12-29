//! Items from Jot: left whole, filed once, and in the desk's tree after
//! the reconcile that every file a desk didn't write goes through.

use super::*;
use crate::desk_roots::desk_specials;
use crate::TreeNode;
use serde_json::json;

const ME: &str = "aaaa000011112222";

fn desks() -> Vec<DeskName> {
    ["d1", "d2"].map(|id| DeskName { id: id.into(), name: id.to_uppercase() }).to_vec()
}

fn setup() -> (tempfile::TempDir, DeskStore, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let store = DeskStore::new(dir.path());
    let forest: Vec<TreeNode> = desks()
        .into_iter()
        .map(|d| TreeNode { children: desk_specials(&d.id), id: d.id, name: d.name, node_type: "desk".into(), ..Default::default() })
        .collect();
    store.save_forest(&forest).unwrap();
    let mailbox = dir.path().join("handoff");
    fs::create_dir_all(mailbox.join("outbox")).unwrap();
    (dir, store, mailbox)
}

/// What Jot's `leave` writes.
fn leave(mailbox: &Path, send: &str, device: &str, desk: &str, body: &str, images: &[(&str, &str)]) -> PathBuf {
    let folder = mailbox.join("outbox").join(send);
    fs::create_dir_all(&folder).unwrap();
    fs::write(folder.join("body.md"), body).unwrap();
    for (name, bytes) in images {
        fs::write(folder.join(name), bytes).unwrap();
    }
    let request = json!({
        "version": 1, "id": send, "deviceId": device, "deskId": desk, "kind": "doc", "title": "A plan",
        "created": 1, "body": { "name": "body.md", "sha256": sha256(body.as_bytes()) },
        "images": images.iter().map(|(n, b)| json!({ "name": n, "sha256": sha256(b.as_bytes()) })).collect::<Vec<_>>(),
    });
    fs::write(folder.join("request.json"), request.to_string()).unwrap();
    folder
}

fn inbox(store: &DeskStore, desk: &str) -> Vec<String> {
    let (tree, _) = store.load_desk_tree_raw(desk).unwrap();
    let inbox = tree.children.iter().find(|n| n.name == "Inbox").unwrap();
    inbox.children.iter().map(|n| n.name.clone()).collect()
}

#[test]
fn an_item_is_filed_and_is_in_the_inbox() {
    let (dir, store, mailbox) = setup();
    let folder = leave(&mailbox, "1-a", ME, "d2", "A plan\n![](cow-1.png)", &[("cow-1.png", "moo")]);
    let arrived = take(&mailbox, ME, &store, &desks(), Some("d1"));
    assert_eq!(arrived, [Arrived { desk_id: "d2".into(), title: "A plan".into(), kind: "doc".into() }]);
    assert!(!folder.exists());
    assert_eq!(fs::read_to_string(dir.path().join("desks/d2/Images/cow-1.png")).unwrap(), "moo");
    assert_eq!(fs::read_to_string(dir.path().join("desks/d2/Inbox/A plan.md")).unwrap(), "A plan\n![](cow-1.png)");

    let report = store.reconcile_desk_from_disk("d2").unwrap();
    assert!(report.needs_tree_reload());
    assert_eq!(inbox(&store, "d2"), ["A plan"]);
    assert_eq!(inbox(&store, "d1"), Vec::<String>::new());
    // It is a document like any other: a save of the tree leaves it be.
    let (tree, _) = store.load_desk_tree_raw("d2").unwrap();
    store.save_forest(&[store.load_desk_tree_raw("d1").unwrap().0, tree]).unwrap();
    assert_eq!(fs::read_to_string(dir.path().join("desks/d2/Inbox/A plan.md")).unwrap(), "A plan\n![](cow-1.png)");
}

#[test]
fn an_item_waits_for_all_of_its_files() {
    let (_dir, store, mailbox) = setup();
    let folder = leave(&mailbox, "1-b", ME, "d1", "words", &[("cow-1.png", "moo")]);
    fs::remove_file(folder.join("cow-1.png")).unwrap();
    assert!(take(&mailbox, ME, &store, &desks(), None).is_empty());
    fs::write(folder.join("cow-1.png"), "mo").unwrap();
    assert!(take(&mailbox, ME, &store, &desks(), None).is_empty());
    assert!(!store.desk_dir("d1").join("Inbox/A plan.md").exists());
    fs::write(folder.join("cow-1.png"), "moo").unwrap();
    assert_eq!(take(&mailbox, ME, &store, &desks(), None).len(), 1);
}

#[test]
fn another_devices_item_is_left_alone() {
    let (_dir, store, mailbox) = setup();
    let folder = leave(&mailbox, "1-c", "bbbb", "d1", "words", &[]);
    assert!(take(&mailbox, ME, &store, &desks(), Some("d1")).is_empty());
    assert!(folder.join("body.md").exists());
}

#[test]
fn an_item_for_a_desk_that_is_gone_goes_to_the_one_on_screen() {
    let (_dir, store, mailbox) = setup();
    leave(&mailbox, "1-d", ME, "../../elsewhere", "words", &[]);
    assert!(take(&mailbox, ME, &store, &desks(), None).is_empty());
    assert_eq!(take(&mailbox, ME, &store, &desks(), Some("d1"))[0].desk_id, "d1");
}

#[test]
fn a_taken_name_is_numbered_and_the_same_item_is_filed_once() {
    let (_dir, store, mailbox) = setup();
    let inbox = store.desk_dir("d1").join("Inbox");
    fs::create_dir_all(&inbox).unwrap();
    fs::write(inbox.join("A plan.md"), "another plan").unwrap();
    leave(&mailbox, "1-e", ME, "d1", "words", &[]);
    assert_eq!(take(&mailbox, ME, &store, &desks(), None)[0].title, "A plan 2");
    // As after a quit before the folder was deleted.
    leave(&mailbox, "1-e", ME, "d1", "words", &[]);
    assert_eq!(take(&mailbox, ME, &store, &desks(), None)[0].title, "A plan 2");
    assert_eq!(fs::read_dir(&inbox).unwrap().count(), 2);
}

#[test]
fn a_request_cannot_write_outside_the_desk() {
    let (dir, store, mailbox) = setup();
    let folder = leave(&mailbox, "1-f", ME, "d1", "words", &[]);
    fs::write(mailbox.join("outbox/x.png"), "moo").unwrap();
    let request = json!({
        "version": 1, "id": "1-f", "deviceId": ME, "deskId": "d1", "kind": "doc", "title": "../../out",
        "body": { "name": "body.md", "sha256": sha256(b"words") },
        "images": [{ "name": "../x.png", "sha256": sha256(b"moo") }],
    });
    fs::write(folder.join("request.json"), request.to_string()).unwrap();
    assert!(take(&mailbox, ME, &store, &desks(), None).is_empty());
    let mut fixed = request;
    fixed["images"] = json!([]);
    fs::write(folder.join("request.json"), fixed.to_string()).unwrap();
    assert_eq!(take(&mailbox, ME, &store, &desks(), None).len(), 1);
    assert!(!dir.path().join("out.md").exists() && !dir.path().join("desks/out.md").exists());
}

#[test]
fn the_list_of_desks_is_written_when_it_says_something_new() {
    let (_dir, _store, mailbox) = setup();
    let file = mailbox.join(format!("desks/{ME}.json"));
    publish(&mailbox, ME, "iPad", &[], 5).unwrap();
    assert!(!file.exists());
    publish(&mailbox, ME, "iPad", &desks(), 5).unwrap();
    let first = fs::read_to_string(&file).unwrap();
    let list: serde_json::Value = serde_json::from_str(&first).unwrap();
    assert_eq!(list["deviceId"], ME);
    assert_eq!(list["desks"][1]["name"], "D2");
    publish(&mailbox, ME, "iPad", &desks(), 9).unwrap();
    assert_eq!(fs::read_to_string(&file).unwrap(), first);
    publish(&mailbox, ME, "iPad", &desks(), 9 + SAY_AGAIN_MS).unwrap();
    assert_ne!(fs::read_to_string(&file).unwrap(), first);
    publish(&mailbox, ME, "iPad", &[], 9 + SAY_AGAIN_MS).unwrap();
    assert!(!fs::read_to_string(&file).unwrap().contains("D2"));
}
