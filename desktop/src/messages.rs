//! The app's own dialogs. Those for a window wait on a thread, as the main one keeps the page alive.

use std::path::{Path, PathBuf};

use rfd::{FileDialog, MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
use tauri::WebviewWindow;

pub const NAME: &str = "RzWeb Desktop";
/// Microsoft's page for the WebView2 Runtime.
const WEBVIEW2: &str = "https://developer.microsoft.com/microsoft-edge/webview2/#download-section";

fn message(text: &str, level: MessageLevel) -> MessageDialog {
    MessageDialog::new()
        .set_title(NAME)
        .set_description(text)
        .set_level(level)
}

/// Shows a message without waiting for its answer.
pub fn tell(window: Option<&WebviewWindow>, text: &str) {
    let mut dialog = message(text, MessageLevel::Warning);
    if let Some(window) = window {
        dialog = dialog.set_parent(window);
    }
    std::thread::spawn(move || dialog.show());
}

/// Shows why the app cannot start, and waits.
pub fn stop(text: &str) {
    message(text, MessageLevel::Error).show();
}

pub fn offer_webview2() {
    let text = "RzWeb Desktop needs the Microsoft Edge WebView2 Runtime, which this computer does not have.\n\n\
        Open Microsoft's download page? Choose the Evergreen Bootstrapper there, then start RzWeb Desktop again.";
    let answer = message(text, MessageLevel::Error)
        .set_buttons(MessageButtons::YesNo)
        .show();
    if answer == MessageDialogResult::Yes {
        crate::open_outside(WEBVIEW2);
    }
}

/// Asks a question and waits. True for yes.
pub fn ask(window: &WebviewWindow, text: &str) -> bool {
    message(text, MessageLevel::Warning)
        .set_buttons(MessageButtons::YesNo)
        .set_parent(window)
        .show()
        == MessageDialogResult::Yes
}

pub fn save_as(window: &WebviewWindow, suggested: &Path) -> Option<PathBuf> {
    let name = suggested.file_name().unwrap_or_default().to_string_lossy();
    let mut dialog = FileDialog::new()
        .set_parent(window)
        .set_title("Save as")
        .set_file_name(name);
    if let Some(ending) = suggested.extension().and_then(|ending| ending.to_str()) {
        dialog = dialog.add_filter(format!("{} file", ending.to_uppercase()), &[ending]);
    }
    dialog.add_filter("All files", &["*"]).save_file()
}
