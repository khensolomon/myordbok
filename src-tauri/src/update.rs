//! The desktop app keeping itself current (tauri-plugin-updater; nothing on
//! iOS and Android, where the store updates the app).
//!
//! Each desktop release (the App workflow, `desktop build mac`;
//! docs/deploy.md, The desktop app) publishes `latest.json` on GitHub: the
//! version, `26.12.23+1243`, and for each system the download and its
//! signature, made with the release's private key. The public key is in
//! src-tauri/tauri.desktop.json; a download whose signature does not match
//! it is refused by the plugin.
//!
//! semver takes `+1243` as build metadata and calls two builds of one day
//! equal, so the comparison here reads the build too: the pages pass their
//! own full version (`<meta name="mo-version">`), and a release is newer
//! when its day is later or, on the same day, its build is higher.

use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime, State};
use tauri_plugin_updater::{Update, UpdaterExt};

/// The update the last check found, kept until the pages ask to install it.
#[derive(Default)]
pub struct Pending(Mutex<Option<Update>>);

#[derive(Serialize)]
pub struct Checked {
    /// The release's version, `26.12.24+1250`; the running one when nothing is newer.
    latest: String,
    newer: bool,
}

/// `26.12.23+1243` → (26, 12, 23, 1243); a version without a build counts as build 0.
fn parts(version: &str) -> Option<[u64; 4]> {
    let (day, build) = match version.split_once('+') {
        Some((d, b)) => (d, b.parse().ok()?),
        None => (version, 0),
    };
    let mut it = day.split('.').map(|p| p.parse::<u64>().ok());
    let y = it.next()??;
    let m = it.next()??;
    let d = it.next()??;
    if it.next().is_some() {
        return None;
    }
    Some([y, m, d, build])
}

/// Is `latest` a later release than `current`? Unreadable versions are never newer.
pub fn is_newer(latest: &str, current: &str) -> bool {
    match (parts(latest), parts(current)) {
        (Some(a), Some(b)) => a > b,
        _ => false,
    }
}

/// Asks the release feed for a newer version than `current`, the pages' own.
#[tauri::command]
pub async fn check_update<R: Runtime>(app: AppHandle<R>, pending: State<'_, Pending>, current: String) -> Result<Checked, String> {
    if parts(&current).is_none() {
        return Err(format!("check_update: the app's version \"{current}\" is not year.month.day+build"));
    }
    let mine = current.clone();
    let updater = app
        .updater_builder()
        .version_comparator(move |_installed, release| is_newer(&release.version.to_string(), &mine))
        .build()
        .map_err(|err| format!("check_update: {err}"))?;
    let found = updater.check().await.map_err(|err| format!("check_update: {err}"))?;
    let checked = match &found {
        Some(update) => Checked { latest: update.version.clone(), newer: true },
        None => Checked { latest: current, newer: false },
    };
    *pending.0.lock().map_err(|_| "check_update: the pending update is poisoned".to_string())? = found;
    Ok(checked)
}

/// Downloads, verifies and installs the update the last check found, then
/// starts the new version (on Windows the installer closes the app itself).
#[tauri::command]
pub async fn install_update<R: Runtime>(app: AppHandle<R>, pending: State<'_, Pending>) -> Result<(), String> {
    let update = pending
        .0
        .lock()
        .map_err(|_| "install_update: the pending update is poisoned".to_string())?
        .take()
        .ok_or("install_update: no update is waiting; check first")?;
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|err| format!("install_update: {err}"))?;
    app.restart();
}

pub fn manage<R: Runtime>(app: &AppHandle<R>) {
    app.manage(Pending::default());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_later_day_or_a_higher_build_is_newer() {
        assert!(is_newer("26.12.24+1250", "26.12.23+1243"));
        assert!(is_newer("26.12.23+1244", "26.12.23+1243"));
        assert!(!is_newer("26.12.23+1243", "26.12.23+1243"));
        assert!(!is_newer("26.12.22+1300", "26.12.23+1243"));
        assert!(is_newer("27.1.1", "26.12.23+1243"));
        assert!(!is_newer("latest", "26.12.23+1243"));
    }
}
