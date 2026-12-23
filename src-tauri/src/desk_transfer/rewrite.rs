//! What an import changes inside files: ids and image names, on top of
//! the Hush names `legacy::convert_text` brings up to date.

use std::borrow::Cow;
use std::collections::HashMap;

/// Every id in `ids` replaced wherever it appears in `text`.
///
/// Files name each other by id all over — `ennous-pdf://<fileId>/…` links,
/// a stack's columns, a notebook's embedded files, a project board — and a
/// UUID can't turn up by accident, so they are swapped wherever they are
/// rather than by knowing each format. An id that isn't a UUID is left:
/// it could be an ordinary word.
pub(super) fn replace_ids<'a>(text: &'a str, ids: &HashMap<String, String>) -> Cow<'a, str> {
    let bytes = text.as_bytes();
    let mut out = String::new();
    let (mut copied, mut i) = (0, 0);
    while i + UUID_LEN <= bytes.len() {
        if !is_uuid(&bytes[i..i + UUID_LEN]) {
            i += 1;
            continue;
        }
        if let Some(fresh) = ids.get(&text[i..i + UUID_LEN]) {
            out.push_str(&text[copied..i]);
            out.push_str(fresh);
            copied = i + UUID_LEN;
        }
        i += UUID_LEN;
    }
    if copied == 0 {
        return Cow::Borrowed(text);
    }
    out.push_str(&text[copied..]);
    Cow::Owned(out)
}

const UUID_LEN: usize = 36;

fn is_uuid(b: &[u8]) -> bool {
    // The dashes first: they rule out nearly everything in one look.
    b[8] == b'-'
        && b[13] == b'-'
        && b[18] == b'-'
        && b[23] == b'-'
        && b.iter().enumerate().all(|(i, c)| matches!(i, 8 | 13 | 18 | 23) || c.is_ascii_hexdigit())
}

/// Where each `![alt](target)` in `text` has its file name, as byte
/// ranges — quotes and an `images/` prefix left outside. The same shapes
/// as `IMAGE_MD_RE` in state-images.js.
fn image_spans(text: &str) -> Vec<std::ops::Range<usize>> {
    let mut out = Vec::new();
    let mut from = 0;
    while let Some(at) = text[from..].find("![").map(|i| from + i) {
        from = at + 2;
        let Some(close) = text[from..].find(']').map(|i| from + i) else { break };
        if !text[close..].starts_with("](") {
            continue;
        }
        let rest = &text[close + 2..];
        let mut start = close + 2 + (rest.len() - rest.trim_start().len());
        let end = if text[start..].starts_with('"') {
            start += 1;
            text[start..].find('"')
        } else {
            text[start..].find(|c: char| c.is_whitespace() || "()\"".contains(c))
        };
        let Some(end) = end.map(|i| start + i) else { continue };
        if text[start..end].starts_with("images/") {
            start += "images/".len();
        }
        if start < end {
            out.push(start..end);
        }
        from = end;
    }
    out
}

/// The image files a document's text shows. Web addresses aren't files.
pub(super) fn image_names(text: &str) -> Vec<String> {
    image_spans(text)
        .into_iter()
        .map(|r| text[r].to_string())
        .filter(|n| !n.contains(['/', '\\', ':']))
        .collect()
}

/// Point image references at new file names. A name that needs quoting
/// (it has a space or a parenthesis, as ` (2)` does) gets quotes.
pub(super) fn rename_images<'a>(text: &'a str, names: &HashMap<String, String>) -> Cow<'a, str> {
    if names.is_empty() {
        return Cow::Borrowed(text);
    }
    let mut out = String::new();
    let mut copied = 0;
    for span in image_spans(text) {
        let Some(fresh) = names.get(&text[span.clone()]) else { continue };
        // Back over the prefix, so the quotes go around the whole target.
        let prefix = if text[..span.start].ends_with("images/") { "images/" } else { "" };
        let start = span.start - prefix.len();
        let quoted = text[..start].ends_with('"');
        let wrap = if !quoted && fresh.contains([' ', '(', ')']) { "\"" } else { "" };
        out.push_str(&text[copied..start]);
        for part in [wrap, prefix, fresh, wrap] {
            out.push_str(part);
        }
        copied = span.end;
    }
    if copied == 0 {
        return Cow::Borrowed(text);
    }
    out.push_str(&text[copied..]);
    Cow::Owned(out)
}
