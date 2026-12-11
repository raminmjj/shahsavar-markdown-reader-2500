#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::{Path, PathBuf};
use std::sync::Mutex;

struct PendingFile(Mutex<Option<PathBuf>>);

fn is_markdown(path: &Path) -> bool {
    path.extension()
        .and_then(|value| value.to_str())
        .is_some_and(|value| {
            value.eq_ignore_ascii_case("md") || value.eq_ignore_ascii_case("markdown")
        })
}

fn command_line_file() -> Option<PathBuf> {
    std::env::args_os()
        .skip(1)
        .filter_map(|argument| {
            let value = argument.to_str()?;
            if value.starts_with("file://") {
                tauri::Url::parse(value).ok()?.to_file_path().ok()
            } else {
                Some(PathBuf::from(argument))
            }
        })
        .find(|path| is_markdown(path))
}

#[tauri::command]
fn launch_file(pending: tauri::State<'_, PendingFile>) -> Option<String> {
    pending
        .0
        .lock()
        .ok()?
        .take()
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
    let app = tauri::Builder::default()
        .manage(PendingFile(Mutex::new(command_line_file())))
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![launch_file, read_markdown])
        .build(tauri::generate_context!())
        .expect("error while running Shahsavar Markdown Reader 2500");

    app.run(|_app, _event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = _event {
            use tauri::{Emitter, Manager};

            let file = urls
                .into_iter()
                .filter_map(|url| url.to_file_path().ok())
                .find(|path| is_markdown(path));
            if let Some(file) = file {
                let pending = _app.state::<PendingFile>();
                if let Ok(mut slot) = pending.0.lock() {
                    *slot = Some(file);
                }
                let _ = _app.emit("markdown-opened", ());
            }
        }
    });
}
