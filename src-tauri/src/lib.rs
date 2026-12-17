//! The shell around the whiteboard page: a window, and files on disk.

mod files;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(files::PickedFiles::default())
        .invoke_handler(tauri::generate_handler![
            files::pick_open_file,
            files::pick_save_path,
            files::read_file,
            files::write_file,
        ])
        .run(tauri::generate_context!())
        .expect("could not start Whiteboard");
}
