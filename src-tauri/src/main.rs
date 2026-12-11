#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::{Path, PathBuf};

fn is_markdown(path: &Path) -> bool {
    path.extension()
        .and_then(|value| value.to_str())
        .is_some_and(|value| {
            value.eq_ignore_ascii_case("md") || value.eq_ignore_ascii_case("markdown")
        })
}

#[tauri::command]
fn launch_file() -> Option<String> {
    std::env::args_os()
        .skip(1)
        .map(PathBuf::from)
        .find(|path| is_markdown(path))
        .and_then(|path| path.into_os_string().into_string().ok())
}

#[tauri::command]
async fn read_markdown(path: String) -> Result<(String, String), String> {
    let path = Path::new(&path);
    if !is_markdown(path) {
        return Err("unsupported_file".into());
    }

    match std::fs::read_to_string(path) {
        Ok(text) => {
            let filename = path.file_name().ok_or("file_read_error")?;
            Ok((filename.to_string_lossy().into_owned(), text))
        }
        Err(error) if error.kind() == std::io::ErrorKind::InvalidData => Err("invalid_utf8".into()),
        Err(_) => Err("file_read_error".into()),
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![launch_file, read_markdown])
        .run(tauri::generate_context!())
        .expect("error while running Shahsavar Markdown Reader 2500");
}
