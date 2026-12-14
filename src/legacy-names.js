/**
 * Names from when the app was called Hush.
 *
 * Files saved under that name carry `.hushnote` / `.hushstack` /
 * `.hushproject` extensions and a `"format": "hushnote"` (etc.) tag.
 * Ennous writes only the new names and reads both. The Rust side keeps
 * the same list in `src-tauri/src/legacy.rs`.
 */

const LEGACY_EXTS = { hushnote: "ennousnote", hushstack: "ennousstack", hushproject: "ennousproject", husharchive: "ennousarchive" };

/** The current spelling of a file extension, with or without its dot,
 *  lower-cased. Anything that isn't a Hush extension comes back as is. */
export function currentExt(ext) {
  const lower = String(ext || "").toLowerCase();
  const dot = lower.startsWith(".") ? "." : "";
  const bare = dot ? lower.slice(1) : lower;
  return dot + (LEGACY_EXTS[bare] || bare);
}

/** True for a notebook / stack / project `format` tag, old or new.
 *  `kind` is "note", "stack" or "project". */
export function isFormat(value, kind) {
  return value === `ennous${kind}` || value === `hush${kind}`;
}
