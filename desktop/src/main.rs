#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod data;
mod page;

use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

fn main() {
    let mut context = tauri::generate_context!();
    context.set_assets(Box::new(page::Page::embedded()));
    tauri::Builder::default()
        .setup(|app| {
            let program = std::env::current_exe()?;
            let beside = program.parent().ok_or("the program has no folder")?;
            let folder = data::folder(
                beside,
                &app.path().local_data_dir()?,
                &app.config().identifier,
            );
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("RzWeb Desktop")
                .inner_size(1280.0, 800.0)
                .data_directory(folder)
                .disable_drag_drop_handler()
                .build()?;
            Ok(())
        })
        .run(context)
        .expect("RzWeb Desktop could not start");
}
