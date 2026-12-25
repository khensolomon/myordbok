//! The MyOrdbok app: the web app's own files (dist/tauri, from
//! `node scripts/build.js --target tauri --api …`) in a web view, with the
//! plugins the pages call through `window.__TAURI__`:
//!
//! - http: requests to the API, made natively (app/platform/tauri/http.js);
//! - opener: links that leave the app, in the system browser
//!   (app/platform/tauri/boot.js);
//! - haptics: a light tap felt on the tabs and the buttons that keep
//!   something (app/platform/tauri/boot.js); nothing on a computer.
//! - iap: the store's payments (App Store, Google Play) for supporting
//!   MyOrdbok, and what the store account bought before
//!   (app/core/support.js); nothing is unlocked by them.
//! - deep-link: the website's links that open in the app once installed
//!   (Android App Links, iOS Universal Links: plugins.deep-link of
//!   tauri.conf.json, shared/stores.js), each shown as its page
//!   (app/platform/tauri/boot.js).
//!
//! On a computer the window has the app's own menu bar (`menu_bar`): each
//! item is sent to the page as the event "mo:menu" with the item's id, and
//! app/core/desktop.js does what the id names, as it does for the same keys
//! pressed in the page. The menu's accelerators are those keys, so the
//! menu, not the page, hears them first. The window's size and place are
//! remembered between runs (tauri-plugin-window-state).
//!
//! On iOS the web view's own swipe from the edge goes back through the
//! pages, as in Safari: the pages keep their history with pushState
//! (app/core/router.js), which the web view follows. As in an iOS app, the
//! first page of a tab has nothing to go back to: the pages turn the swipe
//! off there and on again elsewhere (`back_swipe`, from
//! app/platform/tauri/boot.js). Android's back gesture and button go back
//! by themselves (wry's WryActivity).

/// The web view's back swipe, on or off (iOS; elsewhere nothing to do).
#[tauri::command]
fn back_swipe(webview: tauri::Webview, on: bool) -> Result<(), String> {
    #[cfg(target_os = "ios")]
    webview
        .with_webview(move |inner| {
            let view = inner.inner().cast::<objc2::runtime::AnyObject>();
            unsafe {
                let _: () = objc2::msg_send![&*view, setAllowsBackForwardNavigationGestures: on];
            }
        })
        .map_err(|err| err.to_string())?;
    #[cfg(not(target_os = "ios"))]
    let _ = (webview, on);
    Ok(())
}

/// The menu bar: the app's, File, Edit (the web view's own editing), View,
/// Go, Word, Window and Help. Ids are what app/core/desktop.js acts on.
#[cfg(desktop)]
fn menu_bar(app: &tauri::AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu};
    let item = |id: &str, text: &str, keys: Option<&str>| MenuItem::with_id(app, id, text, true, keys);
    let app_menu = Submenu::with_items(
        app,
        "MyOrdbok",
        true,
        &[
            // The standard panel: icon, name and version come from the bundle; the
            // rest is said here. The About page itself is under Help.
            &PredefinedMenuItem::about(
                app,
                Some("About MyOrdbok"),
                Some(AboutMetadata {
                    copyright: Some("© 2010–2026 MyOrdbok".into()),
                    credits: Some("An English–Myanmar dictionary, free for everyone.\nmyordbok.com".into()),
                    ..AboutMetadata::default()
                }),
            )?,
            &PredefinedMenuItem::separator(app)?,
            &item("settings", "Settings…", Some("CmdOrCtrl+,"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, None)?,
        ],
    )?;
    let file = Submenu::with_items(app, "File", true, &[&item("print", "Print…", Some("CmdOrCtrl+P"))?, &PredefinedMenuItem::separator(app)?, &PredefinedMenuItem::close_window(app, None)?])?;
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &item("search", "Find a Word", Some("CmdOrCtrl+F"))?,
        ],
    )?;
    let view = Submenu::with_items(
        app,
        "View",
        true,
        &[
            &item("list", "Show or Hide the List", Some("CmdOrCtrl+Alt+S"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::fullscreen(app, None)?,
        ],
    )?;
    let go = Submenu::with_items(
        app,
        "Go",
        true,
        &[
            &item("back", "Back", Some("CmdOrCtrl+["))?,
            &item("forward", "Forward", Some("CmdOrCtrl+]"))?,
            &PredefinedMenuItem::separator(app)?,
            &item("home", "Home", Some("CmdOrCtrl+1"))?,
            &item("grammar", "Grammar", Some("CmdOrCtrl+2"))?,
            &item("practice", "Practice", Some("CmdOrCtrl+3"))?,
            &item("liked", "Liked", Some("CmdOrCtrl+4"))?,
        ],
    )?;
    let word = Submenu::with_items(
        app,
        "Word",
        true,
        &[
            &item("listen", "Listen", Some("CmdOrCtrl+L"))?,
            &item("like", "Like or Unlike", Some("CmdOrCtrl+D"))?,
        ],
    )?;
    let window = Submenu::with_items(
        app,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, Some("Zoom"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;
    let help = Submenu::with_items(
        app,
        "Help",
        true,
        &[&item("about", "About the Dictionary", None)?, &item("privacy", "Privacy", None)?, &PredefinedMenuItem::separator(app)?, &item("website", "MyOrdbok on the Web", None)?],
    )?;
    Menu::with_items(app, &[&app_menu, &file, &edit, &view, &go, &word, &window, &help])
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_window_state::Builder::new().build());
    builder
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_haptics::init())
        .plugin(tauri_plugin_iap::init())
        .plugin(tauri_plugin_web_sheet::init())
        .plugin(tauri_plugin_deep_link::init())
        .invoke_handler(tauri::generate_handler![back_swipe])
        .setup(|_app| {
            #[cfg(desktop)]
            {
                let handle = _app.handle().clone();
                _app.set_menu(menu_bar(&handle)?)?;
                _app.on_menu_event(|app, event| {
                    use tauri::Emitter;
                    let id = event.id().0.clone();
                    if id == "website" {
                        use tauri_plugin_opener::OpenerExt;
                        if let Err(err) = app.opener().open_url("https://myordbok.com/", None::<&str>) {
                            eprintln!("The website could not be opened: {err}");
                        }
                        return;
                    }
                    if let Err(err) = app.emit("mo:menu", id) {
                        eprintln!("The menu's choice did not reach the page: {err}");
                    }
                });
            }
            #[cfg(target_os = "ios")]
            {
                use tauri::Manager;
                let window = _app
                    .get_webview_window("main")
                    .ok_or("the main window is missing: back swipe not turned on")?;
                window.with_webview(|webview| {
                    // A WKWebView (wry); its property, set on the main thread.
                    let view = webview.inner().cast::<objc2::runtime::AnyObject>();
                    unsafe {
                        let _: () = objc2::msg_send![&*view, setAllowsBackForwardNavigationGestures: true];
                    }
                })?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("MyOrdbok could not start");
}
