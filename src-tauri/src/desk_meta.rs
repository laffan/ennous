//! Per-desk metadata that travels with the desk.
//!
//! A "small JSON applied field-by-field" in the sense of the Local Desks
//! design rules (a lost write race in a synced folder costs a
//! preference, never content):
//!
//! - **`.ennousdesk` `meta` object** — the desk-scoped preferences that
//!   used to live in app-wide `settings.desksMeta` plus desk-scoped
//!   sticky notes: `{ styleId, ratchet, lastFileId, lastFileType, icon, showName, stickies }`.
//!   The JS side write-throughs on change and pulls (disk wins) at boot
//!   and after every reconcile, so handing a desk to another install
//!   carries its style choice, last-open file, and stickies along.
//!
//! (`.ennous/gdoc-links.json`, the Google Doc link map, went with the
//! Google Docs integration. A desk that still has one carries it as an
//! unread file.)

use crate::desk_store::DeskStore;
use serde_json::Value;
use std::fs;

type BoxError = Box<dyn std::error::Error>;

impl DeskStore {
    // ===== .ennousdesk "meta" =====

    /// The desk's `meta` object (style, last file, stickies), or `{}`.
    pub fn load_desk_meta(&self, desk_id: &str) -> Value {
        fs::read_to_string(self.desk_dir(desk_id).join(".ennousdesk"))
            .ok()
            .and_then(|s| serde_json::from_str::<Value>(&s).ok())
            .and_then(|v| v.get("meta").cloned())
            .unwrap_or_else(|| serde_json::json!({}))
    }

    /// Field-merge `patch` into the desk's `meta` object. Values are
    /// stored verbatim — `null` included, since "no last file" and "the
    /// Default style" are explicit choices, not absences. The rest of
    /// `.ennousdesk` is left untouched.
    pub fn merge_desk_meta(&self, desk_id: &str, patch: &Value) -> Result<(), BoxError> {
        let path = self.desk_dir(desk_id).join(".ennousdesk");
        let mut doc: Value = fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .ok_or_else(|| format!("no .ennousdesk for desk {}", desk_id))?;
        let meta = doc
            .as_object_mut()
            .ok_or("malformed .ennousdesk")?
            .entry("meta")
            .or_insert_with(|| serde_json::json!({}));
        let Some(meta_obj) = meta.as_object_mut() else {
            return Err("malformed .ennousdesk meta".into());
        };
        let Some(patch_obj) = patch.as_object() else {
            return Err("meta patch must be an object".into());
        };
        let mut changed = false;
        for (k, v) in patch_obj {
            if meta_obj.get(k) != Some(v) {
                meta_obj.insert(k.clone(), v.clone());
                changed = true;
            }
        }
        if changed {
            crate::atomic::write_atomic_str(&path, &serde_json::to_string_pretty(&doc)?)?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use crate::desk_store::DeskStore;
    use crate::TreeNode;
    use serde_json::json;

    fn seeded_store() -> (tempfile::TempDir, DeskStore) {
        let dir = tempfile::tempdir().unwrap();
        let store = DeskStore::new(dir.path());
        store.stage_new("f1").unwrap();
        store.write_by_id("f1", "body").unwrap();
        let doc = TreeNode {
            id: "n1".into(),
            name: "Doc".into(),
            node_type: "document".into(),
            file_id: Some("f1".into()),
            children: Vec::new(),
            flagged: false,
            sync_folder_id: None,
            locked_style_id: None,
            use_as_note: false,
            zotero_att_key: None,
            bg_color: None,
            show_numbers: false,
            gutter: false,
            proofread: false,
            ..Default::default()
        };
        let desk = TreeNode { id: "d1".into(), name: "Personal".into(), node_type: "desk".into(), children: vec![doc], ..doc_defaults() };
        store.save_forest(&[desk]).unwrap();
        (dir, store)
    }

    fn doc_defaults() -> TreeNode {
        TreeNode {
            id: String::new(),
            name: String::new(),
            node_type: String::new(),
            file_id: None,
            children: Vec::new(),
            flagged: false,
            sync_folder_id: None,
            locked_style_id: None,
            use_as_note: false,
            zotero_att_key: None,
            bg_color: None,
            show_numbers: false,
            gutter: false,
            proofread: false,
            ..Default::default()
        }
    }

    #[test]
    fn desk_meta_merges_and_survives_forest_saves() {
        let (_dir, store) = seeded_store();
        store
            .merge_desk_meta("d1", &json!({ "styleId": "s9", "lastFileId": "f1" }))
            .unwrap();
        store.merge_desk_meta("d1", &json!({ "lastFileId": null })).unwrap();

        // A tree save rewrites .ennousdesk — meta must ride through.
        let forest = store.load_forest().unwrap();
        store.save_forest(&forest).unwrap();

        let meta = store.load_desk_meta("d1");
        assert_eq!(meta.get("styleId"), Some(&json!("s9")));
        assert_eq!(meta.get("lastFileId"), Some(&json!(null)));
    }
}
