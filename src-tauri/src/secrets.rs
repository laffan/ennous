//! Credentials kept in the system keychain rather than in settings.json.
//!
//! On macOS and iOS the Zotero API key lives in the keychain (a generic
//! password, service `io.natelaffan.ennouswriter`). `AppSettings` still carries
//! it in memory, so the frontend and every command see the same field as
//! before; only the copy on disk changes (`settings.rs`, `load` and
//! `save`). A key found in an older settings.json moves to the keychain
//! the first time the settings load.
//!
//! Elsewhere (the Linux and Windows builds) there is no keychain here and
//! the key stays in settings.json, as it always has. So does it on Apple
//! platforms when the keychain refuses a write: losing the key would be
//! worse than leaving it where it was.

use std::borrow::Cow;

use crate::settings::AppSettings;

pub const ZOTERO_API_KEY: &str = "zotero-api-key";

/// After settings.json is read: a key still in the file moves to the
/// keychain; otherwise the keychain's key fills the in-memory field.
/// Returns true when the file should be written again, without the key.
pub fn adopt(settings: &mut AppSettings) -> bool {
    if !available() {
        return false;
    }
    if let Some(key) = settings.zotero_api_key.clone().filter(|k| !k.is_empty()) {
        return match set(ZOTERO_API_KEY, Some(&key)) {
            Ok(()) => true,
            Err(e) => {
                keychain_refused(&e);
                false
            }
        };
    }
    if let Ok(key) = imp::get(ZOTERO_API_KEY) {
        remember_read(ZOTERO_API_KEY, key.as_deref());
        settings.zotero_api_key = key;
    }
    false
}

/// The settings as they go to disk: the key leaves them when the
/// keychain has it. If the keychain refuses, it stays in the file.
pub fn for_disk(settings: &AppSettings) -> Cow<'_, AppSettings> {
    if !available() {
        return Cow::Borrowed(settings);
    }
    match set(ZOTERO_API_KEY, settings.zotero_api_key.as_deref()) {
        Ok(()) if settings.zotero_api_key.is_some() => {
            let mut copy = settings.clone();
            copy.zotero_api_key = None;
            Cow::Owned(copy)
        }
        Ok(()) => Cow::Borrowed(settings),
        Err(e) => {
            keychain_refused(&e);
            Cow::Borrowed(settings)
        }
    }
}

/// Logged once a launch: settings are saved often, and each save retries.
fn keychain_refused(error: &str) {
    static LOGGED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    if LOGGED.swap(true, std::sync::atomic::Ordering::Relaxed) {
        return;
    }
    crate::activity_log::note_detail(
        "keychain",
        "warn",
        "The keychain refused the Zotero API key; it stays in settings.json",
        serde_json::json!({ "error": error }),
    );
}

#[cfg(target_vendor = "apple")]
const SERVICE: &str = "io.natelaffan.ennouswriter";
/// The service name while the app was called Hush. Read once when the
/// current service has no entry, and copied across.
#[cfg(target_vendor = "apple")]
const LEGACY_SERVICE: &str = "com.hushwriter.app";

/// True where secrets go to the keychain.
pub fn available() -> bool {
    cfg!(target_vendor = "apple")
}

/// Store `value`, or remove the entry when it is None or empty. Writes
/// only when the value differs from the last one this process stored or
/// read, so the frequent settings saves don't touch the keychain. Never
/// removes an entry it hasn't seen: if reading the keychain failed at
/// launch, the field is empty in memory, and saving that must not delete
/// the key.
pub fn set(account: &str, value: Option<&str>) -> Result<(), String> {
    let value = value.filter(|v| !v.is_empty());
    let mut last = cache().lock().unwrap_or_else(|p| p.into_inner());
    match last.get(account) {
        Some(known) if known.as_deref() == value => return Ok(()),
        None if value.is_none() => return Ok(()),
        _ => {}
    }
    imp::set(account, value)?;
    last.insert(account.to_string(), value.map(str::to_string));
    Ok(())
}

/// Record a value just read from the keychain, so the next `set` of the
/// same value is skipped.
fn remember_read(account: &str, value: Option<&str>) {
    let mut last = cache().lock().unwrap_or_else(|p| p.into_inner());
    last.insert(account.to_string(), value.filter(|v| !v.is_empty()).map(str::to_string));
}

fn cache() -> &'static std::sync::Mutex<std::collections::HashMap<String, Option<String>>> {
    static CACHE: std::sync::OnceLock<std::sync::Mutex<std::collections::HashMap<String, Option<String>>>> =
        std::sync::OnceLock::new();
    CACHE.get_or_init(Default::default)
}

#[cfg(target_vendor = "apple")]
mod imp {
    use super::{LEGACY_SERVICE, SERVICE};
    use security_framework::passwords::{delete_generic_password, get_generic_password, set_generic_password};

    // errSecItemNotFound: asking for, or deleting, an entry that isn't there.
    const NOT_FOUND: i32 = -25300;

    /// Ok(None) when there is no entry; Err when the keychain failed.
    pub fn get(account: &str) -> Result<Option<String>, String> {
        match get_generic_password(SERVICE, account) {
            Ok(bytes) => Ok(String::from_utf8(bytes).ok().filter(|s| !s.is_empty())),
            Err(e) if e.code() == NOT_FOUND => Ok(legacy_get(account)),
            Err(e) => {
                crate::activity_log::note_detail(
                    "keychain",
                    "error",
                    "Couldn't read a saved credential from the keychain",
                    serde_json::json!({ "account": account, "error": e.to_string() }),
                );
                Err(e.to_string())
            }
        }
    }

    /// An entry saved under the Hush service name, copied to the current
    /// one. Any failure reads as "no entry".
    fn legacy_get(account: &str) -> Option<String> {
        let bytes = get_generic_password(LEGACY_SERVICE, account).ok()?;
        let value = String::from_utf8(bytes).ok().filter(|s| !s.is_empty())?;
        let _ = set_generic_password(SERVICE, account, value.as_bytes());
        Some(value)
    }

    pub fn set(account: &str, value: Option<&str>) -> Result<(), String> {
        let result = match value {
            Some(v) => set_generic_password(SERVICE, account, v.as_bytes()),
            None => match delete_generic_password(SERVICE, account) {
                Err(e) if e.code() == NOT_FOUND => Ok(()),
                other => other,
            },
        };
        result.map_err(|e| e.to_string())
    }
}

#[cfg(not(target_vendor = "apple"))]
mod imp {
    pub fn get(_account: &str) -> Result<Option<String>, String> {
        Err("no keychain on this platform".into())
    }
    pub fn set(_account: &str, _value: Option<&str>) -> Result<(), String> {
        Err("no keychain on this platform".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn without_a_keychain_the_key_stays_in_the_file() {
        if available() {
            return; // Apple hosts: this would touch the real keychain.
        }
        let mut settings = AppSettings::default();
        settings.zotero_api_key = Some("abc".into());
        assert!(!adopt(&mut settings));
        assert_eq!(settings.zotero_api_key.as_deref(), Some("abc"));
        let disk = for_disk(&settings);
        assert_eq!(disk.zotero_api_key.as_deref(), Some("abc"));
        let json = serde_json::to_string(&*disk).unwrap();
        assert!(json.contains("\"zoteroApiKey\":\"abc\""));
    }

    #[test]
    fn an_unseen_entry_is_never_deleted() {
        // No read and no write yet for this account: clearing it is a no-op
        // rather than a delete, whatever the platform.
        assert_eq!(set("never-read-in-this-process", None), Ok(()));
    }
}
