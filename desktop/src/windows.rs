//! The app's windows: the page, and texts such as licenses.

use std::{
    path::PathBuf,
    sync::{
        Mutex,
        atomic::{AtomicU32, Ordering},
        mpsc,
    },
    time::Duration,
};

use tauri::{
    AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Wry,
    webview::{NewWindowResponse, PageLoadEvent},
};

use crate::{launch::Launch, messages};

/// The folder of WebView2's data, the same for every window.
pub struct DataFolder(pub PathBuf);

/// The first is what Tauri sets by itself, which this replaces. The second keeps the WebView2 Runtime from
/// asking Microsoft's configuration services on every start. Connections of the page are not affected.
const BROWSER: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --disable-background-networking";

type Builder<'a> = WebviewWindowBuilder<'a, Wry, AppHandle>;

/// The app's own address. Frozen: projects are stored under it.
fn is_ours(address: &Url) -> bool {
    address.scheme() == "http" && address.host_str() == Some("tauri.localhost")
}

/// Web links leave the app. Whatever else a page asks for goes nowhere.
fn open_link(address: &Url) {
    if matches!(address.scheme(), "http" | "https" | "mailto") {
        crate::open_outside(address.as_str());
    }
}

fn builder<'a>(app: &'a AppHandle, kind: &str, address: WebviewUrl) -> Builder<'a> {
    static NEXT: AtomicU32 = AtomicU32::new(1);
    let label = format!("{kind}-{}", NEXT.fetch_add(1, Ordering::Relaxed));
    let links = app.clone();
    WebviewWindowBuilder::new(app, label, address)
        .title(messages::NAME)
        .data_directory(app.state::<DataFolder>().0.clone())
        .additional_browser_args(BROWSER)
        .disable_drag_drop_handler()
        .zoom_hotkeys_enabled(true)
        .on_navigation(|address| {
            // Tauri asks about its own start address, too.
            let stays = is_ours(address) || address.as_str() == "about:blank";
            if !stays {
                open_link(address);
            }
            stays
        })
        .on_new_window(move |address, _| {
            if is_ours(&address) {
                let app = links.clone();
                // A window cannot be built while WebView2 waits for this answer.
                std::thread::spawn(move || open_text(&app, &address));
            } else {
                open_link(&address);
            }
            NewWindowResponse::Deny
        })
}

/// Shows a file of the page, such as its licenses, in a window without the page's tools.
fn open_text(app: &AppHandle, address: &Url) {
    let path = address.path().trim_start_matches('/');
    let name = path.rsplit('/').next().unwrap_or_default();
    let window = builder(app, "text", WebviewUrl::App(path.into()))
        .title(format!("{name} - {}", messages::NAME))
        .inner_size(900.0, 700.0)
        .build();
    if let Err(error) = window {
        messages::tell(None, &format!("{name} could not be shown. {error}"));
    }
}

/// "harbour - RzWeb" on the page is "harbour - RzWeb Desktop" on the window.
fn title(page: &str) -> String {
    match page.strip_suffix(" - RzWeb") {
        Some(name) => format!("{name} - {}", messages::NAME),
        None => messages::NAME.into(),
    }
}

pub fn open_page(app: &AppHandle, file: Option<PathBuf>) -> tauri::Result<WebviewWindow> {
    // Taken by the first load, so that a reload does not open the file again.
    let file = Mutex::new(file);
    let window = builder(app, "page", WebviewUrl::App("index.html".into()))
        .inner_size(1280.0, 800.0)
        .min_inner_size(480.0, 360.0)
        .initialization_script(include_str!("bridge.js"))
        .on_document_title_changed(|window, page| {
            let _ = window.set_title(&title(&page));
        })
        .on_page_load(move |window, load| {
            if load.event() != PageLoadEvent::Finished {
                return;
            }
            let Some(file) = file.lock().ok().and_then(|mut file| file.take()) else {
                return;
            };
            let place = window.clone();
            let _ = window.with_webview(move |webview| {
                if let Err(error) = crate::hand_over(&webview, &file) {
                    let text = format!(
                        "{} could not be handed to the page. Use Choose file instead, or update the WebView2 Runtime.\n\n{error}",
                        file.display()
                    );
                    messages::tell(Some(&place), &text);
                }
            });
        })
        .build()?;
    let saving = window.clone();
    window.with_webview(move |webview| {
        let place = saving.clone();
        if let Err(error) = crate::ask_where_to_save(&webview, saving) {
            messages::tell(
                Some(&place),
                &format!("Saving files does not work. {error}"),
            );
        }
    })?;
    let closing = window.clone();
    let asked = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    window.on_window_event(move |event| {
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            if !asked.swap(true, Ordering::Relaxed) {
                let (window, asked) = (closing.clone(), asked.clone());
                std::thread::spawn(move || {
                    if may_close(&window) {
                        let _ = window.destroy();
                    }
                    asked.store(false, Ordering::Relaxed);
                });
            }
        }
    });
    Ok(window)
}

/// Asks the page what it would ask on leaving, which closing a native window skips.
fn may_close(window: &WebviewWindow) -> bool {
    let (answer, answers) = mpsc::channel();
    let question = "!window.dispatchEvent(new Event('beforeunload', { cancelable: true }))";
    let sent = window.eval_with_callback(question, move |unsaved| {
        let _ = answer.send(unsaved == "true");
    });
    if sent.is_err() {
        return true;
    }
    match answers.recv_timeout(Duration::from_secs(3)) {
        Ok(false) => true,
        Ok(true) => messages::ask(
            window,
            "This window has work that is not saved. Close it and lose that work?",
        ),
        Err(_) => messages::ask(window, "The page does not answer. Close its window anyway?"),
    }
}

/// Opens what a launch names. `first` is the launch that started the app, which always gets a window.
pub fn open_launch(app: &AppHandle, launch: Launch, first: bool) -> tauri::Result<()> {
    let mut last = None;
    let nothing = launch.files.is_empty();
    for file in launch.files {
        last = Some(open_page(app, Some(file))?);
    }
    if nothing && (first || launch.problems.is_empty()) {
        last = Some(open_page(app, None)?);
    }
    if let Some(window) = &last {
        let _ = window.set_focus();
    }
    if !launch.problems.is_empty() {
        messages::tell(last.as_ref(), &launch.problems.join("\n"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_own_address_stays_in_the_app() {
        for (address, ours) in [
            ("http://tauri.localhost/licenses.txt", true),
            ("https://tauri.localhost/", false),
            ("http://tauri.localhost.example.com/", false),
            ("http://localhost/", false),
            ("https://github.com/IndAlok/rzweb", false),
            ("file:///C:/Windows/win.ini", false),
        ] {
            assert_eq!(is_ours(&Url::parse(address).unwrap()), ours, "{address}");
        }
    }

    #[test]
    fn titles_name_the_app() {
        assert_eq!(title("harbour - RzWeb"), "harbour - RzWeb Desktop");
        assert_eq!(title("RzWeb - Rizin Web Interface"), "RzWeb Desktop");
    }
}
