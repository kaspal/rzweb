//! What only Windows and WebView2 have.

use std::{cell::RefCell, collections::HashMap, path::Path, sync::atomic::AtomicU32};

use tauri::{WebviewWindow, webview::PlatformWebview};
use webview2_com::{DownloadStartingEventHandler, Microsoft::Web::WebView2::Win32::*};
use webview2_com::{PermissionRequestedEventHandler, StateChangedEventHandler, take_pwstr};
use windows::{
    Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
    core::{HSTRING, IUnknown, Interface, PWSTR, Result, h},
};

/// Opens an address with the user's default program for it.
pub fn open_outside(address: &str) {
    let address = HSTRING::from(address);
    unsafe { ShellExecuteW(None, h!("open"), &address, None, None, SW_SHOWNORMAL) };
}

/// Sends the page a read-only handle to one file. The page reads the file itself, so its size does not matter.
pub fn hand_over(webview: &PlatformWebview, file: &Path) -> Result<()> {
    unsafe {
        let environment: ICoreWebView2Environment14 = webview.environment().cast()?;
        let handle = environment.CreateWebFileSystemFileHandle(
            &HSTRING::from(file),
            COREWEBVIEW2_FILE_SYSTEM_HANDLE_PERMISSION_READ_ONLY,
        )?;
        let mut items = [Some(handle.cast::<IUnknown>()?)];
        let mut objects = None;
        environment.CreateObjectCollection(1, items.as_mut_ptr(), &mut objects)?;
        let objects = objects
            .map(|objects| objects.cast::<ICoreWebView2ObjectCollectionView>())
            .transpose()?;
        let page: ICoreWebView2_23 = webview.controller().CoreWebView2()?.cast()?;
        page.PostWebMessageAsJsonWithAdditionalObjects(h!("\"launch-file\""), objects.as_ref())
    }
}

type Waiting = (
    ICoreWebView2DownloadStartingEventArgs,
    ICoreWebView2Deferral,
);

thread_local! {
    /// Downloads whose dialog is open. WebView2's objects stay on the main thread.
    static WAITING: RefCell<HashMap<u32, Waiting>> = RefCell::default();
}

/// Asks where to save each file that the page offers. Tauri's own handler cannot wait for an answer.
pub fn ask_where_to_save(webview: &PlatformWebview, window: WebviewWindow) -> Result<()> {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let started = move |_, args: Option<ICoreWebView2DownloadStartingEventArgs>| {
        let Some(args) = args else { return Ok(()) };
        let mut path = PWSTR::null();
        let (operation, deferral) = unsafe {
            args.SetHandled(true)?;
            args.ResultFilePath(&mut path)?;
            (args.DownloadOperation()?, args.GetDeferral()?)
        };
        let path = take_pwstr(path);
        tell_failure(&operation, window.clone())?;

        let id = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        WAITING.with_borrow_mut(|waiting| waiting.insert(id, (args, deferral)));
        let window = window.clone();
        std::thread::spawn(move || {
            let chosen = crate::messages::save_as(&window, Path::new(&path));
            let _ = window.run_on_main_thread(move || {
                let waiting = WAITING.with_borrow_mut(|waiting| waiting.remove(&id));
                if let Some((args, deferral)) = waiting {
                    unsafe {
                        let _ = match chosen {
                            Some(file) => args.SetResultFilePath(&HSTRING::from(file.as_path())),
                            None => args.SetCancel(true),
                        };
                        let _ = deferral.Complete();
                    }
                }
            });
        });
        Ok(())
    };
    unsafe {
        let page: ICoreWebView2_4 = webview.controller().CoreWebView2()?.cast()?;
        let handler = DownloadStartingEventHandler::create(Box::new(started));
        page.add_DownloadStarting(&handler, &mut 0)?;
        page.add_PermissionRequested(
            &PermissionRequestedEventHandler::create(Box::new(|_, args| allow_downloads(args))),
            &mut 0,
        )
    }
}

/// WebView2 asks before a second download. The save dialog already asks about each one.
fn allow_downloads(args: Option<ICoreWebView2PermissionRequestedEventArgs>) -> Result<()> {
    let Some(args) = args else { return Ok(()) };
    let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
    unsafe {
        args.PermissionKind(&mut kind)?;
        if kind == COREWEBVIEW2_PERMISSION_KIND_MULTIPLE_AUTOMATIC_DOWNLOADS {
            args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
        }
    }
    Ok(())
}

fn tell_failure(operation: &ICoreWebView2DownloadOperation, window: WebviewWindow) -> Result<()> {
    let changed = move |operation: Option<ICoreWebView2DownloadOperation>, _| {
        let Some(operation) = operation else {
            return Ok(());
        };
        let mut state = COREWEBVIEW2_DOWNLOAD_STATE::default();
        let mut reason = COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON::default();
        let mut path = PWSTR::null();
        unsafe {
            operation.State(&mut state)?;
            operation.InterruptReason(&mut reason)?;
            operation.ResultFilePath(&mut path)?;
        }
        let path = take_pwstr(path);
        if state == COREWEBVIEW2_DOWNLOAD_STATE_INTERRUPTED
            && reason != COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_USER_CANCELED
        {
            let why = match reason {
                COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_FILE_NO_SPACE => "The disk is full.",
                COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_FILE_ACCESS_DENIED => {
                    "Windows does not allow writing there."
                }
                _ => "Try another folder.",
            };
            crate::messages::tell(Some(&window), &format!("{path} was not saved. {why}"));
        }
        Ok(())
    };
    let handler = StateChangedEventHandler::create(Box::new(changed));
    unsafe { operation.add_StateChanged(&handler, &mut 0) }
}
