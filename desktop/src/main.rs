#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod data;
mod launch;
mod messages;
mod page;
#[cfg(windows)]
mod win;
mod windows;

use launch::Launch;
#[cfg(windows)]
use win::{ask_where_to_save, hand_over, open_outside};

fn main() {
    if tauri::webview_version().is_err() {
        return messages::offer_webview2();
    }
    if let Err(error) = start() {
        messages::stop(&format!("RzWeb Desktop could not start.\n\n{error}"));
        std::process::exit(1);
    }
}

fn start() -> Result<(), Box<dyn std::error::Error>> {
    let mut context = tauri::generate_context!();
    context.set_assets(Box::new(page::Page::embedded()));

    let program = std::env::current_exe()?;
    let beside = program.parent().ok_or("The program has no folder.")?;
    let local = std::env::var_os("LOCALAPPDATA").ok_or("LOCALAPPDATA is not set.")?;
    let identifier = context.config().identifier.clone();
    let data = data::locate(beside, local.as_ref(), &identifier);
    data.prepare().map_err(|error| {
        let folder = data.folder.display();
        if data.portable {
            format!("Portable mode is on, because portable.txt is beside the program, but this folder cannot be written:\n{folder}\n\n{error}\n\nMove the program to a folder that you can write to, or remove portable.txt to keep the data in your user profile.")
        } else {
            format!("The data folder cannot be written:\n{folder}\n\n{error}")
        }
    })?;
    context.config_mut().identifier = data.instance(&identifier);

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(
            |app, arguments, folder| {
                let names = arguments.into_iter().skip(1).map(Into::into);
                let launch = Launch::read(names, folder.as_ref());
                let app = app.clone();
                // A window cannot be built while the message of the second launch is being answered.
                std::thread::spawn(move || {
                    if let Err(error) = windows::open_launch(&app, launch, false) {
                        messages::tell(None, &format!("No window could be opened. {error}"));
                    }
                });
            },
        ))
        .manage(windows::DataFolder(data.folder))
        .setup(|app| {
            let launch = Launch::read(std::env::args_os().skip(1), &std::env::current_dir()?);
            Ok(windows::open_launch(app.handle(), launch, true)?)
        })
        .run(context)?;
    Ok(())
}
